-- ============================================================================
-- SPORTS MANAGEMENT SYSTEM - COMPLETE POSTGRESQL / SUPABASE SCHEMA
-- Supports all 4 Universal Sport Categories dynamically via JSONB rules & scores
-- Includes RBAC profiles, RLS policies, Storage bucket policies, and seed data
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE SCHEMA IF NOT EXISTS private;
GRANT USAGE ON SCHEMA private TO anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 1. PROFILES & ROLE-BASED ACCESS CONTROL (RBAC)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
    id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    email text UNIQUE NOT NULL,
    full_name text NOT NULL,
    role text NOT NULL DEFAULT 'athlete'
        CHECK (role IN ('admin', 'scorekeeper', 'athlete')),
    avatar_url text,
    phone text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_profiles_role ON public.profiles(role);

CREATE OR REPLACE FUNCTION private.current_user_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT CASE
        WHEN (SELECT auth.uid()) IS NULL THEN 'anon'
        ELSE COALESCE(
            (SELECT role FROM public.profiles WHERE id = (SELECT auth.uid())),
            'athlete'
        )
    END;
$$;

GRANT EXECUTE ON FUNCTION private.current_user_role() TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION private.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    requested_role text;
    display_name text;
BEGIN
    requested_role := 'athlete';

    display_name := coalesce(
        nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
        split_part(coalesce(new.email, 'user@sports.local'), '@', 1)
    );

    INSERT INTO public.profiles (id, email, full_name, role)
    VALUES (new.id, coalesce(new.email, ''), display_name, requested_role)
    ON CONFLICT (id) DO UPDATE
        SET email = EXCLUDED.email,
            full_name = EXCLUDED.full_name,
            updated_at = now();

    RETURN new;
END;
$$;

REVOKE ALL ON FUNCTION private.handle_new_user() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION private.handle_new_user();

CREATE OR REPLACE FUNCTION private.guard_profile_role_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $$
BEGIN
    IF NEW.role IS DISTINCT FROM OLD.role THEN
        IF current_user NOT IN ('postgres', 'supabase_admin', 'service_role')
           AND current_setting('role', true) <> 'service_role'
           AND private.current_user_role() <> 'admin' THEN
            RAISE EXCEPTION 'Only administrators can change user roles.';
        END IF;
    END IF;
    NEW.updated_at := now();
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.guard_profile_role_change() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_profile_role_change ON public.profiles;
CREATE TRIGGER trg_guard_profile_role_change
    BEFORE UPDATE ON public.profiles
    FOR EACH ROW EXECUTE FUNCTION private.guard_profile_role_change();

-- ----------------------------------------------------------------------------
-- 2. TOURNAMENTS & MASTER SPORTS CATALOG (DYNAMIC SPORT RULES ENGINE)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.tournaments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text UNIQUE NOT NULL,
    season text NOT NULL DEFAULT '2026',
    start_date date NOT NULL,
    end_date date NOT NULL,
    status text NOT NULL DEFAULT 'active'
        CHECK (status IN ('upcoming', 'active', 'completed', 'archived')),
    description text,
    sport_id uuid REFERENCES public.sports(id) ON DELETE SET NULL,
    category_name text NOT NULL DEFAULT 'Open',
    format text NOT NULL DEFAULT 'MIXED'
        CHECK (format IN ('ROUND_ROBIN', 'KNOCKOUT', 'HEAT_RACE', 'MIXED')),
    included_sport_ids uuid[] NOT NULL DEFAULT '{}',
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK (end_date >= start_date)
);

CREATE INDEX IF NOT EXISTS idx_tournaments_sport ON public.tournaments(sport_id);

CREATE TABLE IF NOT EXISTS public.sports (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text UNIQUE NOT NULL,
    slug text UNIQUE NOT NULL,
    category text NOT NULL
        CHECK (category IN (
            'team_ball_net',
            'individual_dual_combat',
            'timed_measured_race',
            'mind_judged_esports'
        )),
    participant_type text NOT NULL
        CHECK (participant_type IN ('team', 'individual', 'doubles')),
    scoring_type text NOT NULL
        CHECK (scoring_type IN (
            'points',
            'sets',
            'rounds',
            'time_asc',
            'distance_desc',
            'match_points',
            'judged_score'
        )),
    min_players integer NOT NULL DEFAULT 1 CHECK (min_players >= 1),
    max_players integer NOT NULL DEFAULT 1 CHECK (max_players >= min_players),
    divisions jsonb NOT NULL DEFAULT '["Men''s", "Women''s", "Mixed"]'::jsonb,
    rules_config jsonb NOT NULL DEFAULT '{}'::jsonb,
    is_active boolean NOT NULL DEFAULT true,
    created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_sports_category ON public.sports(category);
CREATE INDEX IF NOT EXISTS idx_sports_scoring_type ON public.sports(scoring_type);

-- ----------------------------------------------------------------------------
-- 3. ATHLETES, TEAMS & ROSTERS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.athletes (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    profile_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    full_name text NOT NULL,
    email text,
    jersey_number integer CHECK (jersey_number IS NULL OR (jersey_number >= 0 AND jersey_number <= 999)),
    position text,
    primary_sport_id uuid REFERENCES public.sports(id) ON DELETE SET NULL,
    division text DEFAULT 'Men''s',
    date_of_birth date,
    medical_clearance boolean NOT NULL DEFAULT false,
    is_eligible boolean NOT NULL DEFAULT true,
    photo_url text,
    notes text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_athletes_sport ON public.athletes(primary_sport_id);
CREATE INDEX IF NOT EXISTS idx_athletes_eligible ON public.athletes(is_eligible, medical_clearance);

CREATE TABLE IF NOT EXISTS public.teams (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tournament_id uuid NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
    sport_id uuid NOT NULL REFERENCES public.sports(id) ON DELETE CASCADE,
    name text NOT NULL,
    short_code text,
    division text NOT NULL DEFAULT 'Open',
    coach_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    logo_url text,
    status text NOT NULL DEFAULT 'active'
        CHECK (status IN ('pending', 'active', 'disqualified', 'withdrawn')),
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_active_team_name
    ON public.teams (tournament_id, sport_id, division, lower(name))
    WHERE status = 'active';
CREATE INDEX IF NOT EXISTS idx_teams_tournament_sport ON public.teams(tournament_id, sport_id);
CREATE INDEX IF NOT EXISTS idx_teams_coach ON public.teams(coach_id);

CREATE TABLE IF NOT EXISTS public.team_rosters (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
    athlete_id uuid NOT NULL REFERENCES public.athletes(id) ON DELETE CASCADE,
    tournament_id uuid NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
    sport_id uuid NOT NULL REFERENCES public.sports(id) ON DELETE CASCADE,
    jersey_number integer CHECK (jersey_number IS NULL OR (jersey_number >= 0 AND jersey_number <= 999)),
    role_in_team text DEFAULT 'Player',
    is_active boolean NOT NULL DEFAULT true,
    joined_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (team_id, athlete_id)
);

-- Enforce zero duplicate active registrations per athlete within the same tournament & sport
CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_athlete_active_tournament_sport
    ON public.team_rosters (tournament_id, sport_id, athlete_id)
    WHERE is_active = true;
CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_active_team_jersey
    ON public.team_rosters (team_id, jersey_number)
    WHERE is_active = true AND jersey_number IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_rosters_team ON public.team_rosters(team_id);

-- ----------------------------------------------------------------------------
-- 4. VENUES & FACILITY BOOKING
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.venues (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text UNIQUE NOT NULL,
    venue_type text NOT NULL,
    location text NOT NULL,
    capacity integer NOT NULL DEFAULT 100 CHECK (capacity >= 0),
    supported_sports jsonb NOT NULL DEFAULT '[]'::jsonb,
    status text NOT NULL DEFAULT 'available'
        CHECK (status IN ('available', 'maintenance', 'reserved')),
    created_at timestamptz NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 5. MATCHES, BRACKETS, HEATS & DYNAMIC JSONB SCORING
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.matches (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tournament_id uuid NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
    sport_id uuid NOT NULL REFERENCES public.sports(id) ON DELETE CASCADE,
    venue_id uuid REFERENCES public.venues(id) ON DELETE SET NULL,
    division text NOT NULL DEFAULT 'Open',
    match_format text NOT NULL DEFAULT 'head_to_head'
        CHECK (match_format IN ('round_robin', 'single_elimination', 'heat_race', 'head_to_head')),
    round_number integer NOT NULL DEFAULT 1 CHECK (round_number >= 1),
    match_number integer NOT NULL DEFAULT 1 CHECK (match_number >= 1),
    bracket_slot text,
    next_match_id uuid REFERENCES public.matches(id) ON DELETE SET NULL,
    next_match_slot text CHECK (next_match_slot IS NULL OR next_match_slot IN ('team_a', 'team_b')),
    team_a_id uuid REFERENCES public.teams(id) ON DELETE SET NULL,
    team_b_id uuid REFERENCES public.teams(id) ON DELETE SET NULL,
    winner_team_id uuid REFERENCES public.teams(id) ON DELETE SET NULL,
    is_draw boolean NOT NULL DEFAULT false,
    scheduled_start timestamptz NOT NULL,
    scheduled_end timestamptz NOT NULL,
    status text NOT NULL DEFAULT 'scheduled'
        CHECK (status IN ('scheduled', 'live', 'completed', 'postponed', 'cancelled')),
    score_details jsonb NOT NULL DEFAULT '{}'::jsonb,
    notes text,
    updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK (scheduled_end > scheduled_start)
);

CREATE INDEX IF NOT EXISTS idx_matches_tournament_sport ON public.matches(tournament_id, sport_id);
CREATE INDEX IF NOT EXISTS idx_matches_venue_time ON public.matches(venue_id, scheduled_start, scheduled_end);
CREATE INDEX IF NOT EXISTS idx_matches_status ON public.matches(status);
CREATE INDEX IF NOT EXISTS idx_matches_teams ON public.matches(team_a_id, team_b_id);

CREATE TABLE IF NOT EXISTS public.match_participants (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    match_id uuid NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
    team_id uuid REFERENCES public.teams(id) ON DELETE CASCADE,
    athlete_id uuid REFERENCES public.athletes(id) ON DELETE CASCADE,
    lane_or_order integer,
    result_value numeric,
    result_display text,
    placement integer CHECK (placement IS NULL OR placement >= 1),
    points_awarded numeric NOT NULL DEFAULT 0,
    status text NOT NULL DEFAULT 'registered'
        CHECK (status IN ('registered', 'finished', 'dns', 'dnf', 'dq')),
    metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
    CHECK (team_id IS NOT NULL OR athlete_id IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_match_participants_match ON public.match_participants(match_id);
CREATE INDEX IF NOT EXISTS idx_match_participants_team ON public.match_participants(team_id);
CREATE INDEX IF NOT EXISTS idx_match_participants_athlete ON public.match_participants(athlete_id);

-- ----------------------------------------------------------------------------
-- 6. EQUIPMENT INVENTORY & ANNOUNCEMENTS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.equipment (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL,
    sport_id uuid REFERENCES public.sports(id) ON DELETE SET NULL,
    category text NOT NULL DEFAULT 'General',
    total_quantity integer NOT NULL DEFAULT 1 CHECK (total_quantity >= 0),
    available_quantity integer NOT NULL DEFAULT 1
        CHECK (available_quantity >= 0 AND available_quantity <= total_quantity),
    condition text NOT NULL DEFAULT 'good'
        CHECK (condition IN ('new', 'good', 'fair', 'damaged', 'retired')),
    status text NOT NULL DEFAULT 'available'
        CHECK (status IN ('available', 'checked_out', 'maintenance')),
    checked_out_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    checked_out_to_team_id uuid REFERENCES public.teams(id) ON DELETE SET NULL,
    checked_out_at timestamptz,
    notes text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.equipment_logs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    equipment_id uuid NOT NULL REFERENCES public.equipment(id) ON DELETE CASCADE,
    action text NOT NULL CHECK (action IN ('check_out', 'check_in', 'adjustment')),
    quantity integer NOT NULL CHECK (quantity > 0),
    actor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    borrower_name text,
    team_id uuid REFERENCES public.teams(id) ON DELETE SET NULL,
    notes text,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_equipment_logs_item ON public.equipment_logs(equipment_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.announcements (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tournament_id uuid REFERENCES public.tournaments(id) ON DELETE SET NULL,
    title text NOT NULL,
    body text NOT NULL,
    priority text NOT NULL DEFAULT 'normal'
        CHECK (priority IN ('normal', 'important', 'urgent')),
    target_role text NOT NULL DEFAULT 'all'
        CHECK (target_role IN ('all', 'admin', 'scorekeeper', 'athlete')),
    is_pinned boolean NOT NULL DEFAULT false,
    author_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    published_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_announcements_published ON public.announcements(is_pinned DESC, published_at DESC);

-- ----------------------------------------------------------------------------
-- 7. ADDITIONAL FK INDEXES & UPDATED_AT TIMESTAMP TRIGGERS
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_sports_created_by ON public.sports(created_by);
CREATE INDEX IF NOT EXISTS idx_athletes_profile ON public.athletes(profile_id);
CREATE INDEX IF NOT EXISTS idx_team_rosters_athlete ON public.team_rosters(athlete_id);
CREATE INDEX IF NOT EXISTS idx_team_rosters_sport ON public.team_rosters(sport_id);
CREATE INDEX IF NOT EXISTS idx_matches_winner ON public.matches(winner_team_id);
CREATE INDEX IF NOT EXISTS idx_matches_next_match ON public.matches(next_match_id);
CREATE INDEX IF NOT EXISTS idx_matches_updated_by ON public.matches(updated_by);
CREATE INDEX IF NOT EXISTS idx_equipment_sport ON public.equipment(sport_id);
CREATE INDEX IF NOT EXISTS idx_equipment_checked_out_by ON public.equipment(checked_out_by);
CREATE INDEX IF NOT EXISTS idx_equipment_team ON public.equipment(checked_out_to_team_id);
CREATE INDEX IF NOT EXISTS idx_equipment_logs_actor ON public.equipment_logs(actor_id);
CREATE INDEX IF NOT EXISTS idx_equipment_logs_team ON public.equipment_logs(team_id);
CREATE INDEX IF NOT EXISTS idx_announcements_tournament ON public.announcements(tournament_id);
CREATE INDEX IF NOT EXISTS idx_announcements_author ON public.announcements(author_id);

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_athletes_updated_at ON public.athletes;
CREATE TRIGGER trg_athletes_updated_at
    BEFORE UPDATE ON public.athletes
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_matches_updated_at ON public.matches;
CREATE TRIGGER trg_matches_updated_at
    BEFORE UPDATE ON public.matches
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_equipment_updated_at ON public.equipment;
CREATE TRIGGER trg_equipment_updated_at
    BEFORE UPDATE ON public.equipment
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 8. DATA API GRANTS & ROW LEVEL SECURITY (RLS) POLICIES
-- ----------------------------------------------------------------------------
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT SELECT ON public.tournaments, public.sports, public.teams, public.venues,
    public.matches, public.match_participants, public.announcements TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.profiles, public.tournaments, public.sports,
    public.athletes, public.teams, public.team_rosters, public.venues, public.matches,
    public.match_participants, public.equipment, public.equipment_logs, public.announcements TO authenticated;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated, service_role;

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tournaments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.athletes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_rosters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.venues ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.matches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.match_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.equipment ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.equipment_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.announcements ENABLE ROW LEVEL SECURITY;

-- Profiles (Self read or Admin read)
DROP POLICY IF EXISTS "profiles_read_authenticated" ON public.profiles;
CREATE POLICY "profiles_read_authenticated" ON public.profiles
    FOR SELECT TO authenticated
    USING (id = (SELECT auth.uid()) OR private.current_user_role() = 'admin');

DROP POLICY IF EXISTS "profiles_update_self_or_admin" ON public.profiles;
CREATE POLICY "profiles_update_self_or_admin" ON public.profiles
    FOR UPDATE TO authenticated
    USING (id = (SELECT auth.uid()) OR private.current_user_role() = 'admin')
    WITH CHECK (id = (SELECT auth.uid()) OR private.current_user_role() = 'admin');

-- Tournaments (Public read, Admin write)
DROP POLICY IF EXISTS "tournaments_read_all" ON public.tournaments;
CREATE POLICY "tournaments_read_all" ON public.tournaments
    FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "tournaments_admin_write" ON public.tournaments;
DROP POLICY IF EXISTS "tournaments_admin_insert" ON public.tournaments;
CREATE POLICY "tournaments_admin_insert" ON public.tournaments
    FOR INSERT TO authenticated
    WITH CHECK (private.current_user_role() = 'admin');

DROP POLICY IF EXISTS "tournaments_admin_update" ON public.tournaments;
CREATE POLICY "tournaments_admin_update" ON public.tournaments
    FOR UPDATE TO authenticated
    USING (private.current_user_role() = 'admin')
    WITH CHECK (private.current_user_role() = 'admin');

DROP POLICY IF EXISTS "tournaments_admin_delete" ON public.tournaments;
CREATE POLICY "tournaments_admin_delete" ON public.tournaments
    FOR DELETE TO authenticated
    USING (private.current_user_role() = 'admin');

-- Sports Catalog (Public read, Admin write)
DROP POLICY IF EXISTS "sports_read_all" ON public.sports;
CREATE POLICY "sports_read_all" ON public.sports
    FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "sports_admin_write" ON public.sports;
DROP POLICY IF EXISTS "sports_admin_insert" ON public.sports;
CREATE POLICY "sports_admin_insert" ON public.sports
    FOR INSERT TO authenticated
    WITH CHECK (private.current_user_role() = 'admin');

DROP POLICY IF EXISTS "sports_admin_update" ON public.sports;
CREATE POLICY "sports_admin_update" ON public.sports
    FOR UPDATE TO authenticated
    USING (private.current_user_role() = 'admin')
    WITH CHECK (private.current_user_role() = 'admin');

DROP POLICY IF EXISTS "sports_admin_delete" ON public.sports;
CREATE POLICY "sports_admin_delete" ON public.sports
    FOR DELETE TO authenticated
    USING (private.current_user_role() = 'admin');

-- Athletes (Authenticated read, Admin write & delete)
DROP POLICY IF EXISTS "athletes_read_authenticated" ON public.athletes;
CREATE POLICY "athletes_read_authenticated" ON public.athletes
    FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "athletes_admin_coach_insert" ON public.athletes;
DROP POLICY IF EXISTS "athletes_admin_insert" ON public.athletes;
CREATE POLICY "athletes_admin_insert" ON public.athletes
    FOR INSERT TO authenticated
    WITH CHECK (private.current_user_role() = 'admin');

DROP POLICY IF EXISTS "athletes_admin_coach_update" ON public.athletes;
DROP POLICY IF EXISTS "athletes_admin_update" ON public.athletes;
CREATE POLICY "athletes_admin_update" ON public.athletes
    FOR UPDATE TO authenticated
    USING (private.current_user_role() = 'admin')
    WITH CHECK (private.current_user_role() = 'admin');

DROP POLICY IF EXISTS "athletes_admin_delete" ON public.athletes;
CREATE POLICY "athletes_admin_delete" ON public.athletes
    FOR DELETE TO authenticated
    USING (private.current_user_role() = 'admin');

-- Teams (Public/auth read, Admin full access)
DROP POLICY IF EXISTS "teams_read_all" ON public.teams;
CREATE POLICY "teams_read_all" ON public.teams
    FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "teams_admin_coach_insert" ON public.teams;
DROP POLICY IF EXISTS "teams_admin_insert" ON public.teams;
CREATE POLICY "teams_admin_insert" ON public.teams
    FOR INSERT TO authenticated
    WITH CHECK (private.current_user_role() = 'admin');

DROP POLICY IF EXISTS "teams_admin_coach_update" ON public.teams;
DROP POLICY IF EXISTS "teams_admin_update" ON public.teams;
CREATE POLICY "teams_admin_update" ON public.teams
    FOR UPDATE TO authenticated
    USING (private.current_user_role() = 'admin')
    WITH CHECK (private.current_user_role() = 'admin');

DROP POLICY IF EXISTS "teams_admin_delete" ON public.teams;
CREATE POLICY "teams_admin_delete" ON public.teams
    FOR DELETE TO authenticated
    USING (private.current_user_role() = 'admin');

-- Team Rosters (Authenticated read, Admin manage)
DROP POLICY IF EXISTS "rosters_read_all" ON public.team_rosters;
CREATE POLICY "rosters_read_all" ON public.team_rosters
    FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "rosters_admin_coach_manage" ON public.team_rosters;
DROP POLICY IF EXISTS "rosters_admin_coach_insert" ON public.team_rosters;
DROP POLICY IF EXISTS "rosters_admin_insert" ON public.team_rosters;
CREATE POLICY "rosters_admin_insert" ON public.team_rosters
    FOR INSERT TO authenticated
    WITH CHECK (private.current_user_role() = 'admin');

DROP POLICY IF EXISTS "rosters_admin_coach_update" ON public.team_rosters;
DROP POLICY IF EXISTS "rosters_admin_update" ON public.team_rosters;
CREATE POLICY "rosters_admin_update" ON public.team_rosters
    FOR UPDATE TO authenticated
    USING (private.current_user_role() = 'admin')
    WITH CHECK (private.current_user_role() = 'admin');

DROP POLICY IF EXISTS "rosters_admin_coach_delete" ON public.team_rosters;
DROP POLICY IF EXISTS "rosters_admin_delete" ON public.team_rosters;
CREATE POLICY "rosters_admin_delete" ON public.team_rosters
    FOR DELETE TO authenticated
    USING (private.current_user_role() = 'admin');

-- Venues (Public read, Admin write)
DROP POLICY IF EXISTS "venues_read_all" ON public.venues;
CREATE POLICY "venues_read_all" ON public.venues
    FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "venues_admin_write" ON public.venues;
DROP POLICY IF EXISTS "venues_admin_insert" ON public.venues;
CREATE POLICY "venues_admin_insert" ON public.venues
    FOR INSERT TO authenticated
    WITH CHECK (private.current_user_role() = 'admin');

DROP POLICY IF EXISTS "venues_admin_update" ON public.venues;
CREATE POLICY "venues_admin_update" ON public.venues
    FOR UPDATE TO authenticated
    USING (private.current_user_role() = 'admin')
    WITH CHECK (private.current_user_role() = 'admin');

DROP POLICY IF EXISTS "venues_admin_delete" ON public.venues;
CREATE POLICY "venues_admin_delete" ON public.venues
    FOR DELETE TO authenticated
    USING (private.current_user_role() = 'admin');

-- Matches (Public read, Admin full CRUD, Scorekeeper update scores)
DROP POLICY IF EXISTS "matches_read_all" ON public.matches;
CREATE POLICY "matches_read_all" ON public.matches
    FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "matches_admin_insert" ON public.matches;
CREATE POLICY "matches_admin_insert" ON public.matches
    FOR INSERT TO authenticated
    WITH CHECK (private.current_user_role() = 'admin');

DROP POLICY IF EXISTS "matches_admin_scorekeeper_update" ON public.matches;
CREATE POLICY "matches_admin_scorekeeper_update" ON public.matches
    FOR UPDATE TO authenticated
    USING (private.current_user_role() IN ('admin', 'scorekeeper'))
    WITH CHECK (private.current_user_role() IN ('admin', 'scorekeeper'));

DROP POLICY IF EXISTS "matches_admin_delete" ON public.matches;
CREATE POLICY "matches_admin_delete" ON public.matches
    FOR DELETE TO authenticated
    USING (private.current_user_role() = 'admin');

-- Match Participants (Public read, Admin full CRUD, Scorekeeper update results)
DROP POLICY IF EXISTS "match_participants_read_all" ON public.match_participants;
CREATE POLICY "match_participants_read_all" ON public.match_participants
    FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "match_participants_admin_insert" ON public.match_participants;
CREATE POLICY "match_participants_admin_insert" ON public.match_participants
    FOR INSERT TO authenticated
    WITH CHECK (private.current_user_role() = 'admin');

DROP POLICY IF EXISTS "match_participants_admin_scorekeeper_update" ON public.match_participants;
CREATE POLICY "match_participants_admin_scorekeeper_update" ON public.match_participants
    FOR UPDATE TO authenticated
    USING (private.current_user_role() IN ('admin', 'scorekeeper'))
    WITH CHECK (private.current_user_role() IN ('admin', 'scorekeeper'));

DROP POLICY IF EXISTS "match_participants_admin_delete" ON public.match_participants;
CREATE POLICY "match_participants_admin_delete" ON public.match_participants
    FOR DELETE TO authenticated
    USING (private.current_user_role() = 'admin');

-- Equipment & Logs
DROP POLICY IF EXISTS "equipment_read_authenticated" ON public.equipment;
CREATE POLICY "equipment_read_authenticated" ON public.equipment
    FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "equipment_admin_insert_delete" ON public.equipment;
CREATE POLICY "equipment_admin_insert_delete" ON public.equipment
    FOR INSERT TO authenticated
    WITH CHECK (private.current_user_role() = 'admin');

DROP POLICY IF EXISTS "equipment_admin_delete" ON public.equipment;
CREATE POLICY "equipment_admin_delete" ON public.equipment
    FOR DELETE TO authenticated
    USING (private.current_user_role() = 'admin');

DROP POLICY IF EXISTS "equipment_staff_update" ON public.equipment;
CREATE POLICY "equipment_staff_update" ON public.equipment
    FOR UPDATE TO authenticated
    USING (private.current_user_role() IN ('admin', 'scorekeeper'))
    WITH CHECK (private.current_user_role() IN ('admin', 'scorekeeper'));

DROP POLICY IF EXISTS "equipment_logs_read" ON public.equipment_logs;
CREATE POLICY "equipment_logs_read" ON public.equipment_logs
    FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "equipment_logs_staff_insert" ON public.equipment_logs;
CREATE POLICY "equipment_logs_staff_insert" ON public.equipment_logs
    FOR INSERT TO authenticated
    WITH CHECK (private.current_user_role() IN ('admin', 'scorekeeper'));

-- Announcements
DROP POLICY IF EXISTS "announcements_read_role_filtered" ON public.announcements;
CREATE POLICY "announcements_read_role_filtered" ON public.announcements
    FOR SELECT TO anon, authenticated
    USING (
        target_role = 'all'
        OR private.current_user_role() = 'admin'
        OR target_role = private.current_user_role()
    );

DROP POLICY IF EXISTS "announcements_admin_write" ON public.announcements;
DROP POLICY IF EXISTS "announcements_admin_insert" ON public.announcements;
CREATE POLICY "announcements_admin_insert" ON public.announcements
    FOR INSERT TO authenticated
    WITH CHECK (private.current_user_role() = 'admin');

DROP POLICY IF EXISTS "announcements_admin_update" ON public.announcements;
CREATE POLICY "announcements_admin_update" ON public.announcements
    FOR UPDATE TO authenticated
    USING (private.current_user_role() = 'admin')
    WITH CHECK (private.current_user_role() = 'admin');

DROP POLICY IF EXISTS "announcements_admin_delete" ON public.announcements;
CREATE POLICY "announcements_admin_delete" ON public.announcements
    FOR DELETE TO authenticated
    USING (private.current_user_role() = 'admin');

-- ----------------------------------------------------------------------------
-- 9. SUPABASE STORAGE BUCKET FOR ATHLETE PHOTOS & TEAM LOGOS
-- ----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'sports-media',
    'sports-media',
    true,
    5242880,
    ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/svg+xml']
)
ON CONFLICT (id) DO UPDATE
    SET public = EXCLUDED.public,
        file_size_limit = EXCLUDED.file_size_limit,
        allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "sports_media_public_read" ON storage.objects;
CREATE POLICY "sports_media_public_read" ON storage.objects
    FOR SELECT TO public
    USING (bucket_id = 'sports-media');

DROP POLICY IF EXISTS "sports_media_staff_upload" ON storage.objects;
CREATE POLICY "sports_media_staff_upload" ON storage.objects
    FOR INSERT TO authenticated
    WITH CHECK (
        bucket_id = 'sports-media'
        AND private.current_user_role() = 'admin'
    );

DROP POLICY IF EXISTS "sports_media_staff_update" ON storage.objects;
CREATE POLICY "sports_media_staff_update" ON storage.objects
    FOR UPDATE TO authenticated
    USING (
        bucket_id = 'sports-media'
        AND private.current_user_role() = 'admin'
    )
    WITH CHECK (
        bucket_id = 'sports-media'
        AND private.current_user_role() = 'admin'
    );

DROP POLICY IF EXISTS "sports_media_admin_delete" ON storage.objects;
CREATE POLICY "sports_media_admin_delete" ON storage.objects
    FOR DELETE TO authenticated
    USING (
        bucket_id = 'sports-media'
        AND private.current_user_role() = 'admin'
    );

-- ----------------------------------------------------------------------------
-- 10. CLEAN EMPTY INITIAL DATA SLATE
-- Organizers add their own sports, events, teams, athletes, venues, equipment,
-- and schedule announcements directly from the application UI.
-- ----------------------------------------------------------------------------

-- ----------------------------------------------------------------------------
-- 12. EVENTS, INCLUDED SPORTS, REGISTRATIONS, ATTENDANCE, STATS & AUDIT
-- ----------------------------------------------------------------------------
ALTER TABLE public.sports
    ADD COLUMN IF NOT EXISTS sport_code text,
    ADD COLUMN IF NOT EXISTS description text;

UPDATE public.sports
SET sport_code = upper(regexp_replace(left(slug, 6), '[^a-zA-Z0-9]', '', 'g'))
WHERE sport_code IS NULL;

ALTER TABLE public.athletes
    ADD COLUMN IF NOT EXISTS player_number text,
    ADD COLUMN IF NOT EXISTS gender text NOT NULL DEFAULT 'Open',
    ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'ACTIVE'
        CHECK (status IN ('ACTIVE', 'INACTIVE'));

WITH numbered AS (
    SELECT id, row_number() OVER (ORDER BY created_at, id) AS rn
    FROM public.athletes
    WHERE player_number IS NULL
)
UPDATE public.athletes a
SET player_number = 'PLR-' || lpad(n.rn::text, 4, '0')
FROM numbered n
WHERE a.id = n.id;

CREATE UNIQUE INDEX IF NOT EXISTS idx_athletes_player_number
    ON public.athletes(player_number)
    WHERE player_number IS NOT NULL;

ALTER TABLE public.teams
    ADD COLUMN IF NOT EXISTS captain_player_id uuid REFERENCES public.athletes(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS manager_name text;

CREATE INDEX IF NOT EXISTS idx_teams_captain ON public.teams(captain_player_id);

CREATE TABLE IF NOT EXISTS public.event_sports (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id uuid NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
    sport_id uuid NOT NULL REFERENCES public.sports(id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (event_id, sport_id)
);

CREATE INDEX IF NOT EXISTS idx_event_sports_event ON public.event_sports(event_id);
CREATE INDEX IF NOT EXISTS idx_event_sports_sport ON public.event_sports(sport_id);

CREATE TABLE IF NOT EXISTS public.tournament_registrations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tournament_id uuid NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
    team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
    registration_date timestamptz NOT NULL DEFAULT now(),
    status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
    reviewed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    notes text,
    UNIQUE (tournament_id, team_id)
);

CREATE INDEX IF NOT EXISTS idx_registrations_tournament ON public.tournament_registrations(tournament_id, status);
CREATE INDEX IF NOT EXISTS idx_registrations_team ON public.tournament_registrations(team_id);
CREATE INDEX IF NOT EXISTS idx_registrations_reviewer ON public.tournament_registrations(reviewed_by);

CREATE TABLE IF NOT EXISTS public.attendance (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    game_id uuid NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
    player_id uuid NOT NULL REFERENCES public.athletes(id) ON DELETE CASCADE,
    team_id uuid REFERENCES public.teams(id) ON DELETE SET NULL,
    status text NOT NULL DEFAULT 'PRESENT' CHECK (status IN ('PRESENT', 'ABSENT', 'EXCUSED')),
    notes text,
    recorded_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    recorded_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (game_id, player_id)
);

CREATE INDEX IF NOT EXISTS idx_attendance_game ON public.attendance(game_id);
CREATE INDEX IF NOT EXISTS idx_attendance_player ON public.attendance(player_id);
CREATE INDEX IF NOT EXISTS idx_attendance_team ON public.attendance(team_id);
CREATE INDEX IF NOT EXISTS idx_attendance_recorded_by ON public.attendance(recorded_by);

CREATE TABLE IF NOT EXISTS public.player_statistics (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    game_id uuid NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
    player_id uuid NOT NULL REFERENCES public.athletes(id) ON DELETE CASCADE,
    team_id uuid REFERENCES public.teams(id) ON DELETE SET NULL,
    points integer NOT NULL DEFAULT 0 CHECK (points >= 0),
    assists integer NOT NULL DEFAULT 0 CHECK (assists >= 0),
    fouls integer NOT NULL DEFAULT 0 CHECK (fouls >= 0),
    minutes_played integer NOT NULL DEFAULT 0 CHECK (minutes_played >= 0),
    extra_stats jsonb NOT NULL DEFAULT '{}'::jsonb,
    recorded_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    recorded_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (game_id, player_id)
);

CREATE INDEX IF NOT EXISTS idx_player_stats_game ON public.player_statistics(game_id);
CREATE INDEX IF NOT EXISTS idx_player_stats_player ON public.player_statistics(player_id);
CREATE INDEX IF NOT EXISTS idx_player_stats_team ON public.player_statistics(team_id);
CREATE INDEX IF NOT EXISTS idx_player_stats_recorded_by ON public.player_statistics(recorded_by);

CREATE TABLE IF NOT EXISTS public.activity_logs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    actor_name text,
    actor_role text,
    action text NOT NULL,
    entity_type text NOT NULL,
    entity_id text,
    summary text NOT NULL,
    reason text,
    details jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_activity_logs_created ON public.activity_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_activity_logs_entity ON public.activity_logs(entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_activity_logs_actor ON public.activity_logs(actor_id);

GRANT SELECT ON public.event_sports, public.tournament_registrations, public.player_statistics TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.event_sports, public.tournament_registrations,
    public.attendance, public.player_statistics, public.activity_logs TO authenticated;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;

ALTER TABLE public.event_sports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tournament_registrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.player_statistics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activity_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "event_sports_read_all" ON public.event_sports;
CREATE POLICY "event_sports_read_all" ON public.event_sports
    FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "event_sports_admin_insert" ON public.event_sports;
CREATE POLICY "event_sports_admin_insert" ON public.event_sports
    FOR INSERT TO authenticated WITH CHECK (private.current_user_role() = 'admin');
DROP POLICY IF EXISTS "event_sports_admin_delete" ON public.event_sports;
CREATE POLICY "event_sports_admin_delete" ON public.event_sports
    FOR DELETE TO authenticated USING (private.current_user_role() = 'admin');

DROP POLICY IF EXISTS "registrations_read_all" ON public.tournament_registrations;
CREATE POLICY "registrations_read_all" ON public.tournament_registrations
    FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "registrations_admin_insert" ON public.tournament_registrations;
CREATE POLICY "registrations_admin_insert" ON public.tournament_registrations
    FOR INSERT TO authenticated WITH CHECK (private.current_user_role() = 'admin');
DROP POLICY IF EXISTS "registrations_admin_update" ON public.tournament_registrations;
CREATE POLICY "registrations_admin_update" ON public.tournament_registrations
    FOR UPDATE TO authenticated
    USING (private.current_user_role() = 'admin')
    WITH CHECK (private.current_user_role() = 'admin');
DROP POLICY IF EXISTS "registrations_admin_delete" ON public.tournament_registrations;
CREATE POLICY "registrations_admin_delete" ON public.tournament_registrations
    FOR DELETE TO authenticated USING (private.current_user_role() = 'admin');

DROP POLICY IF EXISTS "attendance_read_authenticated" ON public.attendance;
CREATE POLICY "attendance_read_authenticated" ON public.attendance
    FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "attendance_staff_insert" ON public.attendance;
CREATE POLICY "attendance_staff_insert" ON public.attendance
    FOR INSERT TO authenticated WITH CHECK (private.current_user_role() IN ('admin', 'scorekeeper'));
DROP POLICY IF EXISTS "attendance_staff_update" ON public.attendance;
CREATE POLICY "attendance_staff_update" ON public.attendance
    FOR UPDATE TO authenticated
    USING (private.current_user_role() IN ('admin', 'scorekeeper'))
    WITH CHECK (private.current_user_role() IN ('admin', 'scorekeeper'));
DROP POLICY IF EXISTS "attendance_admin_delete" ON public.attendance;
CREATE POLICY "attendance_admin_delete" ON public.attendance
    FOR DELETE TO authenticated USING (private.current_user_role() = 'admin');

DROP POLICY IF EXISTS "player_stats_read_all" ON public.player_statistics;
CREATE POLICY "player_stats_read_all" ON public.player_statistics
    FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "player_stats_staff_insert" ON public.player_statistics;
CREATE POLICY "player_stats_staff_insert" ON public.player_statistics
    FOR INSERT TO authenticated WITH CHECK (private.current_user_role() IN ('admin', 'scorekeeper'));
DROP POLICY IF EXISTS "player_stats_staff_update" ON public.player_statistics;
CREATE POLICY "player_stats_staff_update" ON public.player_statistics
    FOR UPDATE TO authenticated
    USING (private.current_user_role() IN ('admin', 'scorekeeper'))
    WITH CHECK (private.current_user_role() IN ('admin', 'scorekeeper'));
DROP POLICY IF EXISTS "player_stats_admin_delete" ON public.player_statistics;
CREATE POLICY "player_stats_admin_delete" ON public.player_statistics
    FOR DELETE TO authenticated USING (private.current_user_role() = 'admin');

DROP POLICY IF EXISTS "activity_logs_read_authenticated" ON public.activity_logs;
DROP POLICY IF EXISTS "activity_logs_read_admin" ON public.activity_logs;
CREATE POLICY "activity_logs_read_admin" ON public.activity_logs
    FOR SELECT TO authenticated USING (private.current_user_role() = 'admin');
DROP POLICY IF EXISTS "activity_logs_insert_authenticated" ON public.activity_logs;
CREATE POLICY "activity_logs_insert_authenticated" ON public.activity_logs
    FOR INSERT TO authenticated
    WITH CHECK (private.current_user_role() IN ('admin', 'scorekeeper', 'athlete'));

-- ============================================================================
-- Migration: Usernames (admin/scorekeeper/athlete), Editable Login Settings,
-- Event-Level Teams, Schedule Announcements, Admin User Management RPCs,
-- Admin-Only Audit Logs RLS & Clean Empty Data Slate.
-- Safe to run multiple times (idempotent).
-- ============================================================================

-- 1. Usernames & active status on public.profiles
ALTER TABLE public.profiles
    ADD COLUMN IF NOT EXISTS username text,
    ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;

UPDATE public.profiles SET username = 'admin' WHERE lower(email) = 'admin@sportsportal.com';
UPDATE public.profiles SET username = 'scorekeeper' WHERE lower(email) = 'scorekeeper@sportsportal.com';
UPDATE public.profiles SET username = 'athlete' WHERE lower(email) = 'athlete@sportsportal.com';

UPDATE public.profiles
SET username = lower(regexp_replace(split_part(email, '@', 1), '[^a-zA-Z0-9_.-]', '', 'g'))
WHERE username IS NULL OR trim(username) = '';

-- Deduplicate any colliding auto-derived usernames safely
WITH dupes AS (
    SELECT id, username,
           row_number() OVER (PARTITION BY lower(username) ORDER BY created_at, id) AS rn
    FROM public.profiles
)
UPDATE public.profiles p
SET username = p.username || '_' || d.rn::text
FROM dupes d
WHERE p.id = d.id AND d.rn > 1;

ALTER TABLE public.profiles ALTER COLUMN username SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_username_lower
    ON public.profiles (lower(username));

CREATE OR REPLACE FUNCTION private.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    requested_role text;
    display_name text;
    base_username text;
    final_username text;
    suffix int := 1;
BEGIN
    requested_role := lower(coalesce(new.raw_user_meta_data ->> 'role', 'athlete'));
    IF requested_role NOT IN ('admin', 'scorekeeper', 'athlete') THEN
        requested_role := 'athlete';
    END IF;

    display_name := coalesce(
        nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
        nullif(trim(new.raw_user_meta_data ->> 'username'), ''),
        split_part(coalesce(new.email, 'user@sportsportal.com'), '@', 1)
    );

    base_username := lower(regexp_replace(
        coalesce(
            nullif(trim(new.raw_user_meta_data ->> 'username'), ''),
            split_part(coalesce(new.email, 'user'), '@', 1)
        ),
        '[^a-zA-Z0-9_.-]',
        '',
        'g'
    ));
    IF length(base_username) < 2 THEN
        base_username := 'user_' || substr(replace(new.id::text, '-', ''), 1, 6);
    END IF;
    base_username := left(base_username, 28);
    final_username := base_username;

    WHILE EXISTS (
        SELECT 1 FROM public.profiles
        WHERE lower(username) = lower(final_username) AND id <> new.id
    ) LOOP
        suffix := suffix + 1;
        final_username := left(base_username, 24) || '_' || suffix::text;
    END LOOP;

    INSERT INTO public.profiles (id, email, username, full_name, role, is_active)
    VALUES (new.id, coalesce(new.email, ''), final_username, display_name, requested_role, true)
    ON CONFLICT (id) DO UPDATE
        SET email = EXCLUDED.email,
            full_name = EXCLUDED.full_name,
            updated_at = now();

    RETURN new;
END;
$$;

-- 2. Editable Login & Portal Copy Settings (public.site_settings)
CREATE TABLE IF NOT EXISTS public.site_settings (
    id text PRIMARY KEY,
    brand_name text NOT NULL DEFAULT 'SportPulse',
    hero_title text NOT NULL DEFAULT 'Modern Sports & Event Operations',
    hero_description text NOT NULL DEFAULT 'Create custom sports events, enroll participating teams, announce role-targeted schedules, generate per-sport brackets, and track live scores in real time.',
    feature_1_title text NOT NULL DEFAULT '1. Custom Events, Sports & Teams',
    feature_1_body text NOT NULL DEFAULT 'Build any event, choose included sports, and enroll participating teams in one clean setup flow.',
    feature_2_title text NOT NULL DEFAULT '2. Per-Sport Brackets & Role Schedules',
    feature_2_body text NOT NULL DEFAULT 'Generate elimination brackets or round-robin fixtures for each sport and publish role-targeted schedule notices.',
    feature_3_title text NOT NULL DEFAULT '3. Live Scoring, Stats & Audit Logs',
    feature_3_body text NOT NULL DEFAULT 'Record official match results dynamically with mandatory audit trails, attendance, box scores, and CSV exports.',
    hero_footer text NOT NULL DEFAULT 'Connected directly to Supabase PostgreSQL & FastAPI REST Services.',
    form_title text NOT NULL DEFAULT 'Welcome Back',
    form_subtitle text NOT NULL DEFAULT 'Sign in with your username and password to continue.',
    register_title text NOT NULL DEFAULT 'Create Your Account',
    register_description text NOT NULL DEFAULT 'Register with a username and email to join as an Athlete, Scorekeeper, or Organizer.',
    updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_site_settings_updated_by ON public.site_settings(updated_by);

INSERT INTO public.site_settings (id)
VALUES ('login_page')
ON CONFLICT (id) DO NOTHING;

GRANT SELECT ON public.site_settings TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.site_settings TO authenticated;
GRANT ALL ON public.site_settings TO service_role;

ALTER TABLE public.site_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "site_settings_read_all" ON public.site_settings;
CREATE POLICY "site_settings_read_all" ON public.site_settings
    FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "site_settings_admin_insert" ON public.site_settings;
CREATE POLICY "site_settings_admin_insert" ON public.site_settings
    FOR INSERT TO authenticated
    WITH CHECK (private.current_user_role() = 'admin');

DROP POLICY IF EXISTS "site_settings_admin_update" ON public.site_settings;
CREATE POLICY "site_settings_admin_update" ON public.site_settings
    FOR UPDATE TO authenticated
    USING (private.current_user_role() = 'admin')
    WITH CHECK (private.current_user_role() = 'admin');

DROP POLICY IF EXISTS "site_settings_admin_delete" ON public.site_settings;
CREATE POLICY "site_settings_admin_delete" ON public.site_settings
    FOR DELETE TO authenticated
    USING (private.current_user_role() = 'admin');

-- 3. Event-level teams metadata & team badge color
ALTER TABLE public.tournaments
    ADD COLUMN IF NOT EXISTS event_teams jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE public.teams
    ADD COLUMN IF NOT EXISTS color_hex text NOT NULL DEFAULT '#113b67';

-- 4. Schedule announcement metadata on public.announcements
ALTER TABLE public.announcements
    ADD COLUMN IF NOT EXISTS category text NOT NULL DEFAULT 'general'
        CHECK (category IN ('general', 'schedule', 'alert')),
    ADD COLUMN IF NOT EXISTS sport_id uuid REFERENCES public.sports(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS venue_name text,
    ADD COLUMN IF NOT EXISTS event_datetime timestamptz;

CREATE INDEX IF NOT EXISTS idx_announcements_sport ON public.announcements(sport_id);
CREATE INDEX IF NOT EXISTS idx_announcements_tournament ON public.announcements(tournament_id);

-- 5. Restrict System Audit Logs read access strictly to Admins
DROP POLICY IF EXISTS "activity_logs_read_authenticated" ON public.activity_logs;
DROP POLICY IF EXISTS "activity_logs_read_admin" ON public.activity_logs;
CREATE POLICY "activity_logs_read_admin" ON public.activity_logs
    FOR SELECT TO authenticated
    USING (private.current_user_role() = 'admin');

-- 6. Username Login Resolver & Admin User Management RPCs
CREATE OR REPLACE FUNCTION public.resolve_login_email(p_identifier text)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    cleaned text := lower(trim(coalesce(p_identifier, '')));
    rec record;
BEGIN
    IF cleaned = '' THEN
        RETURN NULL;
    END IF;

    IF position('@' IN cleaned) > 0 THEN
        SELECT email, is_active INTO rec
        FROM public.profiles
        WHERE lower(email) = cleaned
        LIMIT 1;
        IF FOUND THEN
            IF NOT coalesce(rec.is_active, true) THEN
                RAISE EXCEPTION 'ACCOUNT_DISABLED: This account has been deactivated by an administrator.';
            END IF;
            RETURN rec.email;
        END IF;
        RETURN cleaned;
    END IF;

    SELECT email, is_active INTO rec
    FROM public.profiles
    WHERE lower(username) = cleaned
    LIMIT 1;

    IF NOT FOUND THEN
        RETURN NULL;
    END IF;

    IF NOT coalesce(rec.is_active, true) THEN
        RAISE EXCEPTION 'ACCOUNT_DISABLED: This account has been deactivated by an administrator.';
    END IF;

    RETURN rec.email;
END;
$$;

REVOKE ALL ON FUNCTION public.resolve_login_email(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.resolve_login_email(text) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.admin_create_user(
    p_username text,
    p_email text,
    p_password text,
    p_full_name text,
    p_role text DEFAULT 'athlete'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    caller_role text;
    v_username text := lower(trim(coalesce(p_username, '')));
    v_email text := lower(trim(coalesce(p_email, '')));
    v_name text := trim(coalesce(p_full_name, ''));
    v_role text := lower(trim(coalesce(p_role, 'athlete')));
    v_uid uuid := gen_random_uuid();
    v_hash text;
    v_now timestamptz := now();
    v_profile jsonb;
BEGIN
    SELECT private.current_user_role() INTO caller_role;
    IF caller_role <> 'admin' THEN
        RAISE EXCEPTION 'Admin privileges required.' USING ERRCODE = '42501';
    END IF;

    IF v_username !~ '^[a-z0-9_.-]{2,32}$' THEN
        RAISE EXCEPTION 'Username must be 2-32 lowercase letters, numbers, dots, underscores, or hyphens.';
    END IF;
    IF v_email = '' THEN
        v_email := v_username || '@sportsportal.com';
    END IF;
    IF position('@' IN v_email) = 0 THEN
        RAISE EXCEPTION 'Please provide a valid email address.';
    END IF;
    IF length(coalesce(p_password, '')) < 6 THEN
        RAISE EXCEPTION 'Password must be at least 6 characters.';
    END IF;
    IF v_name = '' THEN
        v_name := v_username;
    END IF;
    IF v_role NOT IN ('admin', 'scorekeeper', 'athlete') THEN
        RAISE EXCEPTION 'Role must be admin, scorekeeper, or athlete.';
    END IF;

    IF EXISTS (SELECT 1 FROM public.profiles WHERE lower(username) = v_username) THEN
        RAISE EXCEPTION 'Username "%" is already taken.', v_username USING ERRCODE = '23505';
    END IF;
    IF EXISTS (SELECT 1 FROM auth.users WHERE lower(email) = v_email) THEN
        RAISE EXCEPTION 'Email "%" is already registered.', v_email USING ERRCODE = '23505';
    END IF;

    v_hash := extensions.crypt(p_password, extensions.gen_salt('bf', 10));

    INSERT INTO auth.users (
        instance_id, id, aud, role, email, encrypted_password,
        email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
        confirmation_token, recovery_token, email_change_token_new, email_change,
        created_at, updated_at, is_sso_user, is_anonymous
    )
    VALUES (
        '00000000-0000-0000-0000-000000000000'::uuid,
        v_uid,
        'authenticated',
        'authenticated',
        v_email,
        v_hash,
        v_now,
        '{"provider":"email","providers":["email"]}'::jsonb,
        jsonb_build_object('username', v_username, 'full_name', v_name, 'role', v_role),
        '', '', '', '',
        v_now, v_now, false, false
    );

    INSERT INTO auth.identities (
        id, user_id, provider_id, identity_data, provider,
        last_sign_in_at, created_at, updated_at
    )
    VALUES (
        gen_random_uuid(),
        v_uid,
        v_uid::text,
        jsonb_build_object('sub', v_uid::text, 'email', v_email, 'email_verified', true, 'phone_verified', false),
        'email',
        v_now, v_now, v_now
    );

    INSERT INTO public.profiles (id, email, username, full_name, role, is_active, created_at, updated_at)
    VALUES (v_uid, v_email, v_username, v_name, v_role, true, v_now, v_now)
    ON CONFLICT (id) DO UPDATE
        SET username = EXCLUDED.username,
            full_name = EXCLUDED.full_name,
            role = EXCLUDED.role,
            is_active = true,
            updated_at = v_now;

    SELECT jsonb_build_object(
        'id', id,
        'username', username,
        'email', email,
        'full_name', full_name,
        'role', role,
        'is_active', is_active,
        'avatar_url', avatar_url,
        'created_at', created_at
    )
    INTO v_profile
    FROM public.profiles
    WHERE id = v_uid;

    RETURN v_profile;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_create_user(text, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_create_user(text, text, text, text, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.admin_update_user(
    p_user_id uuid,
    p_username text DEFAULT NULL,
    p_full_name text DEFAULT NULL,
    p_role text DEFAULT NULL,
    p_is_active boolean DEFAULT NULL,
    p_new_password text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    caller_role text;
    caller_id uuid := (SELECT auth.uid());
    cur public.profiles%ROWTYPE;
    v_username text;
    v_name text;
    v_role text;
    v_active boolean;
    v_profile jsonb;
BEGIN
    SELECT private.current_user_role() INTO caller_role;
    IF caller_role <> 'admin' THEN
        RAISE EXCEPTION 'Admin privileges required.' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO cur FROM public.profiles WHERE id = p_user_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'User not found.';
    END IF;

    v_username := CASE WHEN p_username IS NOT NULL THEN lower(trim(p_username)) ELSE cur.username END;
    v_name := CASE WHEN p_full_name IS NOT NULL THEN trim(p_full_name) ELSE cur.full_name END;
    v_role := CASE WHEN p_role IS NOT NULL THEN lower(trim(p_role)) ELSE cur.role END;
    v_active := COALESCE(p_is_active, cur.is_active);

    IF v_username !~ '^[a-z0-9_.-]{2,32}$' THEN
        RAISE EXCEPTION 'Username must be 2-32 lowercase letters, numbers, dots, underscores, or hyphens.';
    END IF;
    IF v_role NOT IN ('admin', 'scorekeeper', 'athlete') THEN
        RAISE EXCEPTION 'Role must be admin, scorekeeper, or athlete.';
    END IF;
    IF p_user_id = caller_id AND (v_role <> 'admin' OR NOT v_active) THEN
        RAISE EXCEPTION 'You cannot demote or deactivate your own admin account.';
    END IF;
    IF EXISTS (SELECT 1 FROM public.profiles WHERE lower(username) = v_username AND id <> p_user_id) THEN
        RAISE EXCEPTION 'Username "%" is already taken.', v_username USING ERRCODE = '23505';
    END IF;
    IF p_new_password IS NOT NULL AND length(trim(p_new_password)) > 0 AND length(p_new_password) < 6 THEN
        RAISE EXCEPTION 'New password must be at least 6 characters.';
    END IF;

    UPDATE public.profiles
    SET username = v_username,
        full_name = v_name,
        role = v_role,
        is_active = v_active,
        updated_at = now()
    WHERE id = p_user_id;

    UPDATE auth.users
    SET raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb)
            || jsonb_build_object('username', v_username, 'full_name', v_name, 'role', v_role),
        encrypted_password = CASE
            WHEN p_new_password IS NOT NULL AND length(trim(p_new_password)) > 0 THEN
                extensions.crypt(p_new_password, extensions.gen_salt('bf', 10))
            ELSE encrypted_password
        END,
        updated_at = now()
    WHERE id = p_user_id;

    SELECT jsonb_build_object(
        'id', id,
        'username', username,
        'email', email,
        'full_name', full_name,
        'role', role,
        'is_active', is_active,
        'avatar_url', avatar_url,
        'created_at', created_at
    )
    INTO v_profile
    FROM public.profiles
    WHERE id = p_user_id;

    RETURN v_profile;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_update_user(uuid, text, text, text, boolean, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_update_user(uuid, text, text, text, boolean, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.admin_delete_user(p_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    caller_role text;
    caller_id uuid := (SELECT auth.uid());
BEGIN
    SELECT private.current_user_role() INTO caller_role;
    IF caller_role <> 'admin' THEN
        RAISE EXCEPTION 'Admin privileges required.' USING ERRCODE = '42501';
    END IF;

    IF p_user_id = caller_id THEN
        RAISE EXCEPTION 'You cannot delete your own admin account.';
    END IF;

    DELETE FROM auth.users WHERE id = p_user_id;
    IF NOT FOUND THEN
        DELETE FROM public.profiles WHERE id = p_user_id;
    END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_delete_user(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_delete_user(uuid) TO authenticated, service_role;
