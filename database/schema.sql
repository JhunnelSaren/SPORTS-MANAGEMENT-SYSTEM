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
        CHECK (role IN ('admin', 'coach', 'scorekeeper', 'athlete')),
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
    requested_role := lower(coalesce(new.raw_user_meta_data ->> 'role', 'athlete'));
    IF requested_role NOT IN ('admin', 'coach', 'scorekeeper', 'athlete') THEN
        requested_role := 'athlete';
    END IF;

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
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK (end_date >= start_date)
);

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
        CHECK (target_role IN ('all', 'admin', 'coach', 'scorekeeper', 'athlete')),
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

-- Profiles
DROP POLICY IF EXISTS "profiles_read_authenticated" ON public.profiles;
CREATE POLICY "profiles_read_authenticated" ON public.profiles
    FOR SELECT TO authenticated USING (true);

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

-- Athletes (Authenticated read, Admin & Coach write, Admin delete)
DROP POLICY IF EXISTS "athletes_read_authenticated" ON public.athletes;
CREATE POLICY "athletes_read_authenticated" ON public.athletes
    FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "athletes_admin_coach_insert" ON public.athletes;
CREATE POLICY "athletes_admin_coach_insert" ON public.athletes
    FOR INSERT TO authenticated
    WITH CHECK (private.current_user_role() IN ('admin', 'coach'));

DROP POLICY IF EXISTS "athletes_admin_coach_update" ON public.athletes;
CREATE POLICY "athletes_admin_coach_update" ON public.athletes
    FOR UPDATE TO authenticated
    USING (private.current_user_role() IN ('admin', 'coach'))
    WITH CHECK (private.current_user_role() IN ('admin', 'coach'));

DROP POLICY IF EXISTS "athletes_admin_delete" ON public.athletes;
CREATE POLICY "athletes_admin_delete" ON public.athletes
    FOR DELETE TO authenticated
    USING (private.current_user_role() = 'admin');

-- Teams (Public/auth read, Admin full access, Coach manages own teams)
DROP POLICY IF EXISTS "teams_read_all" ON public.teams;
CREATE POLICY "teams_read_all" ON public.teams
    FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "teams_admin_coach_insert" ON public.teams;
CREATE POLICY "teams_admin_coach_insert" ON public.teams
    FOR INSERT TO authenticated
    WITH CHECK (
        private.current_user_role() = 'admin'
        OR (private.current_user_role() = 'coach' AND (coach_id = (SELECT auth.uid()) OR coach_id IS NULL))
    );

DROP POLICY IF EXISTS "teams_admin_coach_update" ON public.teams;
CREATE POLICY "teams_admin_coach_update" ON public.teams
    FOR UPDATE TO authenticated
    USING (
        private.current_user_role() = 'admin'
        OR (private.current_user_role() = 'coach' AND coach_id = (SELECT auth.uid()))
    )
    WITH CHECK (
        private.current_user_role() = 'admin'
        OR (private.current_user_role() = 'coach' AND coach_id = (SELECT auth.uid()))
    );

DROP POLICY IF EXISTS "teams_admin_delete" ON public.teams;
CREATE POLICY "teams_admin_delete" ON public.teams
    FOR DELETE TO authenticated
    USING (private.current_user_role() = 'admin');

-- Team Rosters
DROP POLICY IF EXISTS "rosters_read_all" ON public.team_rosters;
CREATE POLICY "rosters_read_all" ON public.team_rosters
    FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "rosters_admin_coach_manage" ON public.team_rosters;
DROP POLICY IF EXISTS "rosters_admin_coach_insert" ON public.team_rosters;
CREATE POLICY "rosters_admin_coach_insert" ON public.team_rosters
    FOR INSERT TO authenticated
    WITH CHECK (
        private.current_user_role() = 'admin'
        OR (
            private.current_user_role() = 'coach'
            AND EXISTS (
                SELECT 1 FROM public.teams t
                WHERE t.id = team_id AND t.coach_id = (SELECT auth.uid())
            )
        )
    );

DROP POLICY IF EXISTS "rosters_admin_coach_update" ON public.team_rosters;
CREATE POLICY "rosters_admin_coach_update" ON public.team_rosters
    FOR UPDATE TO authenticated
    USING (
        private.current_user_role() = 'admin'
        OR (
            private.current_user_role() = 'coach'
            AND EXISTS (
                SELECT 1 FROM public.teams t
                WHERE t.id = team_id AND t.coach_id = (SELECT auth.uid())
            )
        )
    )
    WITH CHECK (
        private.current_user_role() = 'admin'
        OR (
            private.current_user_role() = 'coach'
            AND EXISTS (
                SELECT 1 FROM public.teams t
                WHERE t.id = team_id AND t.coach_id = (SELECT auth.uid())
            )
        )
    );

DROP POLICY IF EXISTS "rosters_admin_coach_delete" ON public.team_rosters;
CREATE POLICY "rosters_admin_coach_delete" ON public.team_rosters
    FOR DELETE TO authenticated
    USING (
        private.current_user_role() = 'admin'
        OR (
            private.current_user_role() = 'coach'
            AND EXISTS (
                SELECT 1 FROM public.teams t
                WHERE t.id = team_id AND t.coach_id = (SELECT auth.uid())
            )
        )
    );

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
    USING (private.current_user_role() IN ('admin', 'coach', 'scorekeeper'))
    WITH CHECK (private.current_user_role() IN ('admin', 'coach', 'scorekeeper'));

DROP POLICY IF EXISTS "equipment_logs_read" ON public.equipment_logs;
CREATE POLICY "equipment_logs_read" ON public.equipment_logs
    FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "equipment_logs_staff_insert" ON public.equipment_logs;
CREATE POLICY "equipment_logs_staff_insert" ON public.equipment_logs
    FOR INSERT TO authenticated
    WITH CHECK (private.current_user_role() IN ('admin', 'coach', 'scorekeeper'));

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
        AND private.current_user_role() IN ('admin', 'coach')
    );

DROP POLICY IF EXISTS "sports_media_staff_update" ON storage.objects;
CREATE POLICY "sports_media_staff_update" ON storage.objects
    FOR UPDATE TO authenticated
    USING (
        bucket_id = 'sports-media'
        AND private.current_user_role() IN ('admin', 'coach')
    )
    WITH CHECK (
        bucket_id = 'sports-media'
        AND private.current_user_role() IN ('admin', 'coach')
    );

DROP POLICY IF EXISTS "sports_media_admin_delete" ON storage.objects;
CREATE POLICY "sports_media_admin_delete" ON storage.objects
    FOR DELETE TO authenticated
    USING (
        bucket_id = 'sports-media'
        AND private.current_user_role() = 'admin'
    );

-- ----------------------------------------------------------------------------
-- 10. PRE-SEEDED MASTER SPORTS DATA (ALL 4 UNIVERSAL SPORT CATEGORIES)
-- ----------------------------------------------------------------------------
INSERT INTO public.sports (
    id, name, slug, category, participant_type, scoring_type,
    min_players, max_players, divisions, rules_config
)
VALUES
    -- Category 1: Team & Ball/Net Sports
    (
        'b0000000-0000-4000-8000-000000000001',
        'Basketball', 'basketball', 'team_ball_net', 'team', 'points',
        5, 15,
        '["Men''s", "Women''s", "U18 Boys", "U18 Girls"]'::jsonb,
        '{"periods": 4, "period_label": "Quarter", "overtime_allowed": true, "allow_draw": false, "win_points": 2, "loss_points": 1, "draw_points": 0}'::jsonb
    ),
    (
        'b0000000-0000-4000-8000-000000000002',
        '3x3 Basketball', '3x3-basketball', 'team_ball_net', 'team', 'points',
        3, 4,
        '["Men''s", "Women''s", "Mixed"]'::jsonb,
        '{"periods": 1, "period_label": "Regulation", "overtime_allowed": true, "target_score": 21, "allow_draw": false, "win_points": 2, "loss_points": 1, "draw_points": 0}'::jsonb
    ),
    (
        'b0000000-0000-4000-8000-000000000003',
        'Volleyball', 'volleyball', 'team_ball_net', 'team', 'sets',
        6, 14,
        '["Men''s", "Women''s", "Mixed"]'::jsonb,
        '{"best_of_sets": 5, "points_per_set": 25, "deciding_set_points": 15, "win_by": 2, "win_points": 3, "loss_points": 0}'::jsonb
    ),
    (
        'b0000000-0000-4000-8000-000000000004',
        'Beach Volleyball', 'beach-volleyball', 'team_ball_net', 'doubles', 'sets',
        2, 2,
        '["Men''s", "Women''s", "Mixed"]'::jsonb,
        '{"best_of_sets": 3, "points_per_set": 21, "deciding_set_points": 15, "win_by": 2, "win_points": 2, "loss_points": 1}'::jsonb
    ),
    (
        'b0000000-0000-4000-8000-000000000005',
        'Football', 'football', 'team_ball_net', 'team', 'points',
        11, 22,
        '["Men''s", "Women''s", "U21"]'::jsonb,
        '{"periods": 2, "period_label": "Half", "overtime_allowed": true, "allow_draw": true, "win_points": 3, "draw_points": 1, "loss_points": 0}'::jsonb
    ),
    (
        'b0000000-0000-4000-8000-000000000006',
        'Futsal', 'futsal', 'team_ball_net', 'team', 'points',
        5, 14,
        '["Men''s", "Women''s", "Mixed"]'::jsonb,
        '{"periods": 2, "period_label": "Half", "overtime_allowed": true, "allow_draw": true, "win_points": 3, "draw_points": 1, "loss_points": 0}'::jsonb
    ),
    (
        'b0000000-0000-4000-8000-000000000007',
        'Sepak Takraw', 'sepak-takraw', 'team_ball_net', 'team', 'sets',
        3, 5,
        '["Men''s Regu", "Women''s Regu", "Mixed Quadrant"]'::jsonb,
        '{"best_of_sets": 3, "points_per_set": 21, "deciding_set_points": 15, "win_by": 2, "win_points": 3, "loss_points": 0}'::jsonb
    ),
    (
        'b0000000-0000-4000-8000-000000000008',
        'Softball', 'softball', 'team_ball_net', 'team', 'points',
        9, 18,
        '["Women''s", "Men''s", "Co-ed"]'::jsonb,
        '{"periods": 7, "period_label": "Inning", "overtime_allowed": true, "allow_draw": false, "win_points": 2, "loss_points": 0, "draw_points": 0}'::jsonb
    ),
    (
        'b0000000-0000-4000-8000-000000000009',
        'Baseball', 'baseball', 'team_ball_net', 'team', 'points',
        9, 20,
        '["Men''s", "U18 Boys"]'::jsonb,
        '{"periods": 9, "period_label": "Inning", "overtime_allowed": true, "allow_draw": false, "win_points": 2, "loss_points": 0, "draw_points": 0}'::jsonb
    ),

    -- Category 2: Individual & Dual Racket/Combat Sports
    (
        'b0000000-0000-4000-8000-000000000010',
        'Badminton', 'badminton', 'individual_dual_combat', 'doubles', 'sets',
        1, 2,
        '["Men''s Singles", "Women''s Singles", "Men''s Doubles", "Women''s Doubles", "Mixed Doubles"]'::jsonb,
        '{"best_of_sets": 3, "points_per_set": 21, "cap_points": 30, "win_by": 2, "win_points": 2, "loss_points": 0}'::jsonb
    ),
    (
        'b0000000-0000-4000-8000-000000000011',
        'Table Tennis', 'table-tennis', 'individual_dual_combat', 'individual', 'sets',
        1, 2,
        '["Men''s Singles", "Women''s Singles", "Men''s Doubles", "Women''s Doubles", "Mixed Doubles"]'::jsonb,
        '{"best_of_sets": 5, "points_per_set": 11, "win_by": 2, "win_points": 2, "loss_points": 0}'::jsonb
    ),
    (
        'b0000000-0000-4000-8000-000000000012',
        'Lawn Tennis', 'lawn-tennis', 'individual_dual_combat', 'individual', 'sets',
        1, 2,
        '["Men''s Singles", "Women''s Singles", "Men''s Doubles", "Women''s Doubles", "Mixed Doubles"]'::jsonb,
        '{"best_of_sets": 3, "points_per_set": 6, "win_by": 2, "tiebreak": true, "win_points": 2, "loss_points": 0}'::jsonb
    ),
    (
        'b0000000-0000-4000-8000-000000000013',
        'Arnis', 'arnis', 'individual_dual_combat', 'individual', 'rounds',
        1, 1,
        '["Men''s Pinweight (<50kg)", "Men''s Bantamweight (50-55kg)", "Men''s Featherweight (55-60kg)", "Women''s Pinweight (<45kg)", "Women''s Bantamweight (45-50kg)", "Anyo Individual"]'::jsonb,
        '{"rounds": 3, "round_label": "Round", "allow_ko": true, "decisions": ["PTS", "KO", "TKO", "DQ", "WD"], "win_points": 2, "loss_points": 0}'::jsonb
    ),
    (
        'b0000000-0000-4000-8000-000000000014',
        'Taekwondo', 'taekwondo', 'individual_dual_combat', 'individual', 'rounds',
        1, 1,
        '["Men''s Finweight (-54kg)", "Men''s Flyweight (-58kg)", "Men''s Bantamweight (-63kg)", "Men''s Featherweight (-68kg)", "Women''s Finweight (-46kg)", "Women''s Flyweight (-49kg)", "Women''s Bantamweight (-53kg)", "Poomsae Individual"]'::jsonb,
        '{"rounds": 3, "round_label": "Round", "allow_ko": true, "decisions": ["PTS", "PTG", "RSC", "KO", "DQ", "WD"], "win_points": 2, "loss_points": 0}'::jsonb
    ),
    (
        'b0000000-0000-4000-8000-000000000015',
        'Karate', 'karate', 'individual_dual_combat', 'individual', 'rounds',
        1, 1,
        '["Men''s Kumite -60kg", "Men''s Kumite -67kg", "Men''s Kumite -75kg", "Women''s Kumite -50kg", "Women''s Kumite -55kg", "Women''s Kumite -61kg", "Kata Individual"]'::jsonb,
        '{"rounds": 1, "round_label": "Bout", "allow_ko": true, "decisions": ["PTS", "SENSHU", "HANTEI", "KIKEN", "SHIKKAKU"], "win_points": 2, "loss_points": 0}'::jsonb
    ),
    (
        'b0000000-0000-4000-8000-000000000016',
        'Boxing', 'boxing', 'individual_dual_combat', 'individual', 'rounds',
        1, 1,
        '["Men''s Flyweight (51kg)", "Men''s Featherweight (57kg)", "Men''s Lightweight (63.5kg)", "Men''s Welterweight (71kg)", "Women''s Light Flyweight (50kg)", "Women''s Bantamweight (54kg)", "Women''s Featherweight (57kg)"]'::jsonb,
        '{"rounds": 3, "round_label": "Round", "allow_ko": true, "decisions": ["UD", "SD", "MD", "KO", "TKO", "RSC", "DQ"], "win_points": 2, "loss_points": 0}'::jsonb
    ),

    -- Category 3: Timed, Measured & Race Sports
    (
        'b0000000-0000-4000-8000-000000000017',
        'Track & Field - Sprints', 'track-sprints', 'timed_measured_race', 'individual', 'time_asc',
        1, 1,
        '["Men''s 100m", "Women''s 100m", "Men''s 200m", "Women''s 200m", "Men''s 400m", "Women''s 400m"]'::jsonb,
        '{"unit": "seconds", "lanes": 8, "direction": "asc", "medal_points": [10, 8, 6, 5, 4, 3, 2, 1]}'::jsonb
    ),
    (
        'b0000000-0000-4000-8000-000000000018',
        'Track & Field - Relays', 'track-relays', 'timed_measured_race', 'team', 'time_asc',
        4, 6,
        '["Men''s 4x100m", "Women''s 4x100m", "Men''s 4x400m", "Women''s 4x400m", "Mixed 4x400m"]'::jsonb,
        '{"unit": "seconds", "lanes": 8, "direction": "asc", "medal_points": [10, 8, 6, 5, 4, 3, 2, 1]}'::jsonb
    ),
    (
        'b0000000-0000-4000-8000-000000000019',
        'Track & Field - Jumps & Throws', 'track-jumps-throws', 'timed_measured_race', 'individual', 'distance_desc',
        1, 1,
        '["Men''s Long Jump", "Women''s Long Jump", "Men''s High Jump", "Women''s High Jump", "Men''s Shot Put", "Women''s Javelin Throw", "Men''s Discus Throw"]'::jsonb,
        '{"unit": "meters", "attempts": 3, "direction": "desc", "medal_points": [10, 8, 6, 5, 4, 3, 2, 1]}'::jsonb
    ),
    (
        'b0000000-0000-4000-8000-000000000020',
        'Swimming', 'swimming', 'timed_measured_race', 'individual', 'time_asc',
        1, 4,
        '["Men''s 50m Freestyle", "Women''s 50m Freestyle", "Men''s 100m Backstroke", "Women''s 100m Breaststroke", "Men''s 100m Butterfly", "Mixed 4x100m Medley Relay"]'::jsonb,
        '{"unit": "seconds", "lanes": 8, "direction": "asc", "medal_points": [10, 8, 6, 5, 4, 3, 2, 1]}'::jsonb
    ),
    (
        'b0000000-0000-4000-8000-000000000021',
        'Cycling', 'cycling', 'timed_measured_race', 'individual', 'time_asc',
        1, 1,
        '["Men''s Individual Time Trial", "Women''s Individual Time Trial", "Men''s Road Race", "Women''s Road Race", "Criterium Open"]'::jsonb,
        '{"unit": "seconds", "lanes": 12, "direction": "asc", "medal_points": [10, 8, 6, 5, 4, 3, 2, 1]}'::jsonb
    ),

    -- Category 4: Mind, Judged & Esports
    (
        'b0000000-0000-4000-8000-000000000022',
        'Chess', 'chess', 'mind_judged_esports', 'individual', 'match_points',
        1, 1,
        '["Men''s Standard", "Women''s Standard", "Rapid Open", "Blitz Open"]'::jsonb,
        '{"format": "chess", "win_points": 1.0, "draw_points": 0.5, "loss_points": 0.0, "allow_draw": true}'::jsonb
    ),
    (
        'b0000000-0000-4000-8000-000000000023',
        'Dancesport', 'dancesport', 'mind_judged_esports', 'doubles', 'judged_score',
        2, 2,
        '["Adult Standard", "Adult Latin", "Youth Standard", "Youth Latin"]'::jsonb,
        '{"criteria": ["Posture & Hold", "Musicality", "Footwork & Technique", "Floorcraft & Expression"], "max_score": 10, "judges": 5, "medal_points": [10, 8, 6, 5, 4, 3, 2, 1]}'::jsonb
    ),
    (
        'b0000000-0000-4000-8000-000000000024',
        'Cheerleading', 'cheerleading', 'mind_judged_esports', 'team', 'judged_score',
        8, 24,
        '["Coed Premier", "All-Girl Elite", "Cheer Dance"]'::jsonb,
        '{"criteria": ["Stunts & Pyramids", "Tumbling & Jumps", "Choreography", "Crowd Appeal & Sync"], "max_score": 25, "judges": 5, "medal_points": [10, 8, 6, 5, 4, 3, 2, 1]}'::jsonb
    ),
    (
        'b0000000-0000-4000-8000-000000000025',
        'Esports - MLBB', 'esports-mlbb', 'mind_judged_esports', 'team', 'match_points',
        5, 7,
        '["Open Varsity", "Women''s Division"]'::jsonb,
        '{"format": "series_maps", "best_of": 3, "map_label": "Game", "win_points": 3, "draw_points": 1, "loss_points": 0, "allow_draw": false}'::jsonb
    ),
    (
        'b0000000-0000-4000-8000-000000000026',
        'Esports - Valorant', 'esports-valorant', 'mind_judged_esports', 'team', 'match_points',
        5, 7,
        '["Open Varsity", "Mixed Collegiate"]'::jsonb,
        '{"format": "series_maps", "best_of": 3, "map_label": "Map", "win_points": 3, "draw_points": 1, "loss_points": 0, "allow_draw": false}'::jsonb
    ),
    (
        'b0000000-0000-4000-8000-000000000027',
        'Esports - Dota 2', 'esports-dota-2', 'mind_judged_esports', 'team', 'match_points',
        5, 7,
        '["Open Varsity"]'::jsonb,
        '{"format": "series_maps", "best_of": 3, "map_label": "Game", "win_points": 3, "draw_points": 1, "loss_points": 0, "allow_draw": false}'::jsonb
    )
ON CONFLICT (slug) DO UPDATE
    SET name = EXCLUDED.name,
        category = EXCLUDED.category,
        participant_type = EXCLUDED.participant_type,
        scoring_type = EXCLUDED.scoring_type,
        min_players = EXCLUDED.min_players,
        max_players = EXCLUDED.max_players,
        divisions = EXCLUDED.divisions,
        rules_config = EXCLUDED.rules_config;

-- ----------------------------------------------------------------------------
-- 11. REALISTIC SAMPLE SEED DATA
-- ----------------------------------------------------------------------------
INSERT INTO public.tournaments (id, name, season, start_date, end_date, status, description)
VALUES (
    'a0000000-0000-4000-8000-000000000001',
    '2026 National Collegiate Sports Festival',
    '2026',
    current_date - 7,
    current_date + 21,
    'active',
    'Multi-sport championship featuring team ball sports, combat/racket events, track & aquatics heats, and mind/esports brackets.'
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.venues (id, name, venue_type, location, capacity, supported_sports, status)
VALUES
    ('c0000000-0000-4000-8000-000000000001', 'Main Arena Court A', 'Indoor Hardwood Court', 'North Athletic Complex', 4500, '["Basketball", "3x3 Basketball", "Volleyball", "Cheerleading"]'::jsonb, 'available'),
    ('c0000000-0000-4000-8000-000000000002', 'Olympic Track & Field Oval', 'Outdoor 400m Track & Field', 'Central Stadium', 8000, '["Track & Field - Sprints", "Track & Field - Relays", "Track & Field - Jumps & Throws", "Football"]'::jsonb, 'available'),
    ('c0000000-0000-4000-8000-000000000003', 'Aquatics Center 50m Pool', '8-Lane Olympic Pool', 'East Wing Aquatics', 2200, '["Swimming"]'::jsonb, 'available'),
    ('c0000000-0000-4000-8000-000000000004', 'Combat & Racket Pavilion', 'Multi-Mat Indoor Hall', 'South Sports Pavilion', 1800, '["Badminton", "Table Tennis", "Arnis", "Taekwondo", "Karate", "Boxing", "Sepak Takraw"]'::jsonb, 'available'),
    ('c0000000-0000-4000-8000-000000000005', 'Turf Pitch 1', 'FIFA-Grade Turf Field', 'West Field Grounds', 3000, '["Football", "Futsal", "Softball", "Baseball"]'::jsonb, 'available'),
    ('c0000000-0000-4000-8000-000000000006', 'Esports & Mind Arena', 'Digital Broadcast Stage', 'Innovation Hall B2', 900, '["Chess", "Esports - MLBB", "Esports - Valorant", "Esports - Dota 2", "Dancesport"]'::jsonb, 'available')
ON CONFLICT (id) DO NOTHING;

-- Sample Teams across all 4 sport categories
INSERT INTO public.teams (id, tournament_id, sport_id, name, short_code, division, status)
VALUES
    ('d0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'Titan Falcons', 'TF', 'Men''s', 'active'),
    ('d0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'Apex Spartans', 'AS', 'Men''s', 'active'),
    ('d0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'Metro Bulldogs', 'MB', 'Men''s', 'active'),
    ('d0000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'Coastal Mariners', 'CM', 'Men''s', 'active'),
    ('d0000000-0000-4000-8000-000000000005', 'a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000003', 'Lady Falcons', 'LF', 'Women''s', 'active'),
    ('d0000000-0000-4000-8000-000000000006', 'a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000003', 'Valkyrie Spikers', 'VS', 'Women''s', 'active'),
    ('d0000000-0000-4000-8000-000000000007', 'a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000010', 'Marco Reyes (Shuttle Club)', 'MR', 'Men''s Singles', 'active'),
    ('d0000000-0000-4000-8000-000000000008', 'a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000010', 'Liam Tan (Shuttle Club)', 'LT', 'Men''s Singles', 'active'),
    ('d0000000-0000-4000-8000-000000000009', 'a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000022', 'Elena Navarro', 'EN', 'Rapid Open', 'active'),
    ('d0000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000022', 'Daniel Cruz', 'DC', 'Rapid Open', 'active'),
    ('d0000000-0000-4000-8000-000000000011', 'a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000025', 'Cyber Phantoms', 'CPH', 'Open Varsity', 'active'),
    ('d0000000-0000-4000-8000-000000000012', 'a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000025', 'Nova Esports', 'NVA', 'Open Varsity', 'active')
ON CONFLICT (id) DO NOTHING;

-- Sample Athletes
INSERT INTO public.athletes (id, full_name, email, jersey_number, position, primary_sport_id, division, medical_clearance, is_eligible)
VALUES
    ('e0000000-0000-4000-8000-000000000001', 'Rafael Mendoza', 'rafael.mendoza@campus.edu', 7, 'Point Guard', 'b0000000-0000-4000-8000-000000000001', 'Men''s', true, true),
    ('e0000000-0000-4000-8000-000000000002', 'Gabriel Santos', 'gabriel.santos@campus.edu', 11, 'Shooting Guard', 'b0000000-0000-4000-8000-000000000001', 'Men''s', true, true),
    ('e0000000-0000-4000-8000-000000000003', 'Jayson Lim', 'jayson.lim@campus.edu', 23, 'Small Forward', 'b0000000-0000-4000-8000-000000000001', 'Men''s', true, true),
    ('e0000000-0000-4000-8000-000000000004', 'Carlo Villanueva', 'carlo.v@campus.edu', 15, 'Power Forward', 'b0000000-0000-4000-8000-000000000001', 'Men''s', true, true),
    ('e0000000-0000-4000-8000-000000000005', 'Andre Bautista', 'andre.b@campus.edu', 34, 'Center', 'b0000000-0000-4000-8000-000000000001', 'Men''s', true, true),
    ('e0000000-0000-4000-8000-000000000006', 'Marcus Dela Rosa', 'marcus.dr@campus.edu', 3, 'Point Guard', 'b0000000-0000-4000-8000-000000000001', 'Men''s', true, true),
    ('e0000000-0000-4000-8000-000000000007', 'Sofia Ramos', 'sofia.ramos@campus.edu', 9, 'Outside Hitter', 'b0000000-0000-4000-8000-000000000003', 'Women''s', true, true),
    ('e0000000-0000-4000-8000-000000000008', 'Camille Torres', 'camille.t@campus.edu', 12, 'Setter', 'b0000000-0000-4000-8000-000000000003', 'Women''s', true, true),
    ('e0000000-0000-4000-8000-000000000009', 'Marco Reyes', 'marco.reyes@campus.edu', 1, 'Singles', 'b0000000-0000-4000-8000-000000000010', 'Men''s Singles', true, true),
    ('e0000000-0000-4000-8000-000000000010', 'Liam Tan', 'liam.tan@campus.edu', 2, 'Singles', 'b0000000-0000-4000-8000-000000000010', 'Men''s Singles', true, true),
    ('e0000000-0000-4000-8000-000000000011', 'Noah Enriquez', 'noah.e@campus.edu', 101, 'Sprinter', 'b0000000-0000-4000-8000-000000000017', 'Men''s 100m', true, true),
    ('e0000000-0000-4000-8000-000000000012', 'Kenji Morales', 'kenji.m@campus.edu', 102, 'Sprinter', 'b0000000-0000-4000-8000-000000000017', 'Men''s 100m', true, true),
    ('e0000000-0000-4000-8000-000000000013', 'Ethan Pineda', 'ethan.p@campus.edu', 103, 'Sprinter', 'b0000000-0000-4000-8000-000000000017', 'Men''s 100m', true, true),
    ('e0000000-0000-4000-8000-000000000014', 'Lucas Mercado', 'lucas.m@campus.edu', 104, 'Sprinter', 'b0000000-0000-4000-8000-000000000017', 'Men''s 100m', true, true),
    ('e0000000-0000-4000-8000-000000000015', 'Elena Navarro', 'elena.n@campus.edu', NULL, 'Board 1', 'b0000000-0000-4000-8000-000000000022', 'Rapid Open', true, true),
    ('e0000000-0000-4000-8000-000000000016', 'Daniel Cruz', 'daniel.c@campus.edu', NULL, 'Board 1', 'b0000000-0000-4000-8000-000000000022', 'Rapid Open', true, true),
    ('e0000000-0000-4000-8000-000000000017', 'Kyla Soriano', 'kyla.s@campus.edu', 4, 'Swimmer', 'b0000000-0000-4000-8000-000000000020', 'Women''s 50m Freestyle', false, true)
ON CONFLICT (id) DO NOTHING;

-- Sample Rosters
INSERT INTO public.team_rosters (team_id, athlete_id, tournament_id, sport_id, jersey_number, role_in_team)
VALUES
    ('d0000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 7, 'Captain'),
    ('d0000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 11, 'Starter'),
    ('d0000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 23, 'Starter'),
    ('d0000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 15, 'Starter'),
    ('d0000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000005', 'a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 34, 'Starter'),
    ('d0000000-0000-4000-8000-000000000002', 'e0000000-0000-4000-8000-000000000006', 'a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 3, 'Captain'),
    ('d0000000-0000-4000-8000-000000000005', 'e0000000-0000-4000-8000-000000000007', 'a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000003', 9, 'Captain'),
    ('d0000000-0000-4000-8000-000000000005', 'e0000000-0000-4000-8000-000000000008', 'a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000003', 12, 'Setter'),
    ('d0000000-0000-4000-8000-000000000007', 'e0000000-0000-4000-8000-000000000009', 'a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000010', 1, 'Singles'),
    ('d0000000-0000-4000-8000-000000000008', 'e0000000-0000-4000-8000-000000000010', 'a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000010', 2, 'Singles'),
    ('d0000000-0000-4000-8000-000000000009', 'e0000000-0000-4000-8000-000000000015', 'a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000022', NULL, 'Player'),
    ('d0000000-0000-4000-8000-000000000010', 'e0000000-0000-4000-8000-000000000016', 'a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000022', NULL, 'Player')
ON CONFLICT (team_id, athlete_id) DO NOTHING;

-- Sample Matches (Completed + Live + Scheduled across all 4 categories)
INSERT INTO public.matches (
    id, tournament_id, sport_id, venue_id, division, match_format,
    round_number, match_number, bracket_slot,
    team_a_id, team_b_id, winner_team_id, is_draw,
    scheduled_start, scheduled_end, status, score_details
)
VALUES
    (
        'f0000000-0000-4000-8000-000000000001',
        'a0000000-0000-4000-8000-000000000001',
        'b0000000-0000-4000-8000-000000000001',
        'c0000000-0000-4000-8000-000000000001',
        'Men''s', 'round_robin', 1, 1, 'RR-1',
        'd0000000-0000-4000-8000-000000000001',
        'd0000000-0000-4000-8000-000000000002',
        'd0000000-0000-4000-8000-000000000001',
        false,
        now() - interval '2 days',
        now() - interval '2 days' + interval '90 minutes',
        'completed',
        '{"scoring_type": "points", "team_a_periods": [22, 18, 24, 20], "team_b_periods": [19, 20, 17, 21], "team_a_total": 84, "team_b_total": 77, "winner_side": "team_a"}'::jsonb
    ),
    (
        'f0000000-0000-4000-8000-000000000002',
        'a0000000-0000-4000-8000-000000000001',
        'b0000000-0000-4000-8000-000000000001',
        'c0000000-0000-4000-8000-000000000001',
        'Men''s', 'round_robin', 1, 2, 'RR-2',
        'd0000000-0000-4000-8000-000000000003',
        'd0000000-0000-4000-8000-000000000004',
        'd0000000-0000-4000-8000-000000000003',
        false,
        now() - interval '1 day',
        now() - interval '1 day' + interval '90 minutes',
        'completed',
        '{"scoring_type": "points", "team_a_periods": [25, 21, 19, 24], "team_b_periods": [18, 22, 20, 19], "team_a_total": 89, "team_b_total": 79, "winner_side": "team_a"}'::jsonb
    ),
    (
        'f0000000-0000-4000-8000-000000000003',
        'a0000000-0000-4000-8000-000000000001',
        'b0000000-0000-4000-8000-000000000001',
        'c0000000-0000-4000-8000-000000000001',
        'Men''s', 'round_robin', 2, 1, 'RR-3',
        'd0000000-0000-4000-8000-000000000001',
        'd0000000-0000-4000-8000-000000000003',
        NULL,
        false,
        now() + interval '1 day',
        now() + interval '1 day' + interval '90 minutes',
        'scheduled',
        '{}'::jsonb
    ),
    (
        'f0000000-0000-4000-8000-000000000004',
        'a0000000-0000-4000-8000-000000000001',
        'b0000000-0000-4000-8000-000000000003',
        'c0000000-0000-4000-8000-000000000001',
        'Women''s', 'head_to_head', 1, 1, 'Match 1',
        'd0000000-0000-4000-8000-000000000005',
        'd0000000-0000-4000-8000-000000000006',
        'd0000000-0000-4000-8000-000000000005',
        false,
        now() - interval '12 hours',
        now() - interval '10 hours',
        'completed',
        '{"scoring_type": "sets", "sets": [{"set_number": 1, "a": 25, "b": 21}, {"set_number": 2, "a": 23, "b": 25}, {"set_number": 3, "a": 25, "b": 18}, {"set_number": 4, "a": 25, "b": 20}], "sets_won_a": 3, "sets_won_b": 1, "winner_side": "team_a"}'::jsonb
    ),
    (
        'f0000000-0000-4000-8000-000000000005',
        'a0000000-0000-4000-8000-000000000001',
        'b0000000-0000-4000-8000-000000000010',
        'c0000000-0000-4000-8000-000000000004',
        'Men''s Singles', 'single_elimination', 1, 1, 'SF-1',
        'd0000000-0000-4000-8000-000000000007',
        'd0000000-0000-4000-8000-000000000008',
        NULL,
        false,
        now() - interval '20 minutes',
        now() + interval '40 minutes',
        'live',
        '{"scoring_type": "sets", "sets": [{"set_number": 1, "a": 21, "b": 17}, {"set_number": 2, "a": 14, "b": 16}], "sets_won_a": 1, "sets_won_b": 0}'::jsonb
    ),
    (
        'f0000000-0000-4000-8000-000000000006',
        'a0000000-0000-4000-8000-000000000001',
        'b0000000-0000-4000-8000-000000000017',
        'c0000000-0000-4000-8000-000000000002',
        'Men''s 100m', 'heat_race', 1, 1, 'Heat 1',
        NULL, NULL, NULL, false,
        now() - interval '6 hours',
        now() - interval '5 hours 30 minutes',
        'completed',
        '{"scoring_type": "time_asc", "unit": "seconds", "entries": [{"athlete_id": "e0000000-0000-4000-8000-000000000011", "name": "Noah Enriquez", "lane": 3, "time_seconds": 10.64, "result_display": "10.64s", "placement": 1, "status": "finished"}, {"athlete_id": "e0000000-0000-4000-8000-000000000012", "name": "Kenji Morales", "lane": 4, "time_seconds": 10.78, "result_display": "10.78s", "placement": 2, "status": "finished"}, {"athlete_id": "e0000000-0000-4000-8000-000000000013", "name": "Ethan Pineda", "lane": 5, "time_seconds": 10.95, "result_display": "10.95s", "placement": 3, "status": "finished"}, {"athlete_id": "e0000000-0000-4000-8000-000000000014", "name": "Lucas Mercado", "lane": 6, "time_seconds": 11.12, "result_display": "11.12s", "placement": 4, "status": "finished"}]}'::jsonb
    ),
    (
        'f0000000-0000-4000-8000-000000000007',
        'a0000000-0000-4000-8000-000000000001',
        'b0000000-0000-4000-8000-000000000022',
        'c0000000-0000-4000-8000-000000000006',
        'Rapid Open', 'round_robin', 1, 1, 'Board 1',
        'd0000000-0000-4000-8000-000000000009',
        'd0000000-0000-4000-8000-000000000010',
        NULL, true,
        now() - interval '3 hours',
        now() - interval '2 hours',
        'completed',
        '{"scoring_type": "match_points", "format": "chess", "result": "0.5-0.5", "a_points": 0.5, "b_points": 0.5, "winner_side": "draw"}'::jsonb
    ),
    (
        'f0000000-0000-4000-8000-000000000008',
        'a0000000-0000-4000-8000-000000000001',
        'b0000000-0000-4000-8000-000000000025',
        'c0000000-0000-4000-8000-000000000006',
        'Open Varsity', 'single_elimination', 1, 1, 'SF-1',
        'd0000000-0000-4000-8000-000000000011',
        'd0000000-0000-4000-8000-000000000012',
        NULL, false,
        now() + interval '2 days',
        now() + interval '2 days' + interval '2 hours',
        'scheduled',
        '{}'::jsonb
    )
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.match_participants (
    match_id, athlete_id, lane_or_order, result_value, result_display, placement, points_awarded, status
)
SELECT
    'f0000000-0000-4000-8000-000000000006',
    v.athlete_id, v.lane, v.val, v.disp, v.place, v.pts, 'finished'
FROM (
    VALUES
        ('e0000000-0000-4000-8000-000000000011'::uuid, 3, 10.64::numeric, '10.64s', 1, 10::numeric),
        ('e0000000-0000-4000-8000-000000000012'::uuid, 4, 10.78::numeric, '10.78s', 2, 8::numeric),
        ('e0000000-0000-4000-8000-000000000013'::uuid, 5, 10.95::numeric, '10.95s', 3, 6::numeric),
        ('e0000000-0000-4000-8000-000000000014'::uuid, 6, 11.12::numeric, '11.12s', 4, 5::numeric)
) AS v(athlete_id, lane, val, disp, place, pts)
WHERE NOT EXISTS (
    SELECT 1 FROM public.match_participants mp
    WHERE mp.match_id = 'f0000000-0000-4000-8000-000000000006'
      AND mp.athlete_id = v.athlete_id
);

-- Sample Equipment Inventory
INSERT INTO public.equipment (id, name, sport_id, category, total_quantity, available_quantity, condition, status, notes)
VALUES
    ('a1000000-0000-4000-8000-000000000001', 'FIBA Official Match Basketballs', 'b0000000-0000-4000-8000-000000000001', 'Balls', 20, 16, 'new', 'available', 'Stored in Main Arena Equipment Room A'),
    ('a1000000-0000-4000-8000-000000000002', 'Mikasa V200W Volleyballs', 'b0000000-0000-4000-8000-000000000003', 'Balls', 18, 15, 'good', 'available', 'Competition pressure checked'),
    ('a1000000-0000-4000-8000-000000000003', 'Yonex Aerosensa 50 Shuttlecock Tubes', 'b0000000-0000-4000-8000-000000000010', 'Shuttlecocks', 40, 28, 'new', 'available', 'Speed 77 tournament grade'),
    ('a1000000-0000-4000-8000-000000000004', 'Electronic Starting Blocks (Set of 8)', 'b0000000-0000-4000-8000-000000000017', 'Track Timing', 8, 8, 'good', 'available', 'Calibrated with photo-finish system'),
    ('a1000000-0000-4000-8000-000000000005', 'Taekwondo Electronic Body Protectors', 'b0000000-0000-4000-8000-000000000014', 'Protective Gear', 12, 10, 'good', 'available', 'Sizes S-XL with wireless transmitters'),
    ('a1000000-0000-4000-8000-000000000006', 'DGT 3000 Digital Chess Clocks', 'b0000000-0000-4000-8000-000000000022', 'Timers', 24, 20, 'new', 'available', 'FIDE increment presets loaded')
ON CONFLICT (id) DO NOTHING;

-- Sample Announcements
INSERT INTO public.announcements (id, tournament_id, title, body, priority, target_role, is_pinned)
VALUES
    (
        'a2000000-0000-4000-8000-000000000001',
        'a0000000-0000-4000-8000-000000000001',
        'Welcome to the 2026 National Collegiate Sports Festival',
        'All coaches must verify athlete medical clearances and finalized team rosters at least 2 hours prior to their opening match.',
        'important',
        'all',
        true
    ),
    (
        'a2000000-0000-4000-8000-000000000002',
        'a0000000-0000-4000-8000-000000000001',
        'Scorekeeper Briefing: Dynamic JSONB Live Scoring Active',
        'Scorekeepers can now record quarter/set/round breakdowns, track heat lane times, and chess draws directly in Live Scoring. Standings update automatically upon match finalization.',
        'normal',
        'scorekeeper',
        false
    ),
    (
        'a2000000-0000-4000-8000-000000000003',
        'a0000000-0000-4000-8000-000000000001',
        'Aquatics Medical Clearance Reminder',
        'Athletes pending medical clearance must submit signed forms before swimming heats begin tomorrow morning.',
        'urgent',
        'coach',
        false
    )
ON CONFLICT (id) DO NOTHING;


-- ----------------------------------------------------------------------------
-- 12. SCHOOL PALARO POINT SYSTEMS, DELEGATIONS & OVERALL TABULATION MATRIX
-- ----------------------------------------------------------------------------
ALTER TABLE public.sports
    ADD COLUMN IF NOT EXISTS event_tier text NOT NULL DEFAULT 'minor'
        CHECK (event_tier IN ('major', 'minor', 'swimming'));

ALTER TABLE public.sports
    ADD COLUMN IF NOT EXISTS point_scale jsonb NOT NULL
        DEFAULT '{"champion": 50, "first": 35, "second": 25, "third": 15}'::jsonb;

CREATE TABLE IF NOT EXISTS public.delegations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tournament_id uuid NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
    name text NOT NULL,
    short_code text NOT NULL,
    color_hex text NOT NULL DEFAULT '#2563eb',
    display_order integer NOT NULL DEFAULT 1,
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tournament_id, name)
);

CREATE INDEX IF NOT EXISTS idx_delegations_tournament ON public.delegations(tournament_id, display_order);

ALTER TABLE public.teams
    ADD COLUMN IF NOT EXISTS delegation_id uuid REFERENCES public.delegations(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_teams_delegation ON public.teams(delegation_id);

CREATE TABLE IF NOT EXISTS public.palaro_events (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tournament_id uuid NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
    sport_id uuid REFERENCES public.sports(id) ON DELETE SET NULL,
    name text NOT NULL,
    event_tier text NOT NULL CHECK (event_tier IN ('major', 'minor', 'swimming')),
    point_scale jsonb NOT NULL DEFAULT '{"champion": 100, "first": 75, "second": 50, "third": 25}'::jsonb,
    event_order integer NOT NULL DEFAULT 1,
    status text NOT NULL DEFAULT 'completed' CHECK (status IN ('upcoming', 'live', 'completed')),
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tournament_id, name)
);

CREATE INDEX IF NOT EXISTS idx_palaro_events_tournament ON public.palaro_events(tournament_id, event_order);
CREATE INDEX IF NOT EXISTS idx_palaro_events_sport ON public.palaro_events(sport_id);

CREATE TABLE IF NOT EXISTS public.palaro_scores (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id uuid NOT NULL REFERENCES public.palaro_events(id) ON DELETE CASCADE,
    delegation_id uuid NOT NULL REFERENCES public.delegations(id) ON DELETE CASCADE,
    placement text CHECK (placement IS NULL OR placement IN ('champion', 'first', 'second', 'third', 'custom')),
    points numeric(8,2) NOT NULL DEFAULT 0 CHECK (points >= 0),
    notes text,
    updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (event_id, delegation_id)
);

CREATE INDEX IF NOT EXISTS idx_palaro_scores_event ON public.palaro_scores(event_id);
CREATE INDEX IF NOT EXISTS idx_palaro_scores_delegation ON public.palaro_scores(delegation_id);
CREATE INDEX IF NOT EXISTS idx_palaro_scores_updated_by ON public.palaro_scores(updated_by);

DROP TRIGGER IF EXISTS trg_palaro_scores_updated_at ON public.palaro_scores;
CREATE TRIGGER trg_palaro_scores_updated_at
    BEFORE UPDATE ON public.palaro_scores
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

GRANT SELECT ON public.delegations, public.palaro_events, public.palaro_scores TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.delegations, public.palaro_events, public.palaro_scores TO authenticated;

ALTER TABLE public.delegations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.palaro_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.palaro_scores ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "delegations_read_all" ON public.delegations;
CREATE POLICY "delegations_read_all" ON public.delegations
    FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "delegations_admin_insert" ON public.delegations;
CREATE POLICY "delegations_admin_insert" ON public.delegations
    FOR INSERT TO authenticated WITH CHECK (private.current_user_role() = 'admin');
DROP POLICY IF EXISTS "delegations_admin_update" ON public.delegations;
CREATE POLICY "delegations_admin_update" ON public.delegations
    FOR UPDATE TO authenticated
    USING (private.current_user_role() = 'admin')
    WITH CHECK (private.current_user_role() = 'admin');
DROP POLICY IF EXISTS "delegations_admin_delete" ON public.delegations;
CREATE POLICY "delegations_admin_delete" ON public.delegations
    FOR DELETE TO authenticated USING (private.current_user_role() = 'admin');

DROP POLICY IF EXISTS "palaro_events_read_all" ON public.palaro_events;
CREATE POLICY "palaro_events_read_all" ON public.palaro_events
    FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "palaro_events_admin_insert" ON public.palaro_events;
CREATE POLICY "palaro_events_admin_insert" ON public.palaro_events
    FOR INSERT TO authenticated WITH CHECK (private.current_user_role() = 'admin');
DROP POLICY IF EXISTS "palaro_events_admin_update" ON public.palaro_events;
CREATE POLICY "palaro_events_admin_update" ON public.palaro_events
    FOR UPDATE TO authenticated
    USING (private.current_user_role() = 'admin')
    WITH CHECK (private.current_user_role() = 'admin');
DROP POLICY IF EXISTS "palaro_events_admin_delete" ON public.palaro_events;
CREATE POLICY "palaro_events_admin_delete" ON public.palaro_events
    FOR DELETE TO authenticated USING (private.current_user_role() = 'admin');

DROP POLICY IF EXISTS "palaro_scores_read_all" ON public.palaro_scores;
CREATE POLICY "palaro_scores_read_all" ON public.palaro_scores
    FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "palaro_scores_staff_insert" ON public.palaro_scores;
CREATE POLICY "palaro_scores_staff_insert" ON public.palaro_scores
    FOR INSERT TO authenticated WITH CHECK (private.current_user_role() IN ('admin', 'scorekeeper'));
DROP POLICY IF EXISTS "palaro_scores_staff_update" ON public.palaro_scores;
CREATE POLICY "palaro_scores_staff_update" ON public.palaro_scores
    FOR UPDATE TO authenticated
    USING (private.current_user_role() IN ('admin', 'scorekeeper'))
    WITH CHECK (private.current_user_role() IN ('admin', 'scorekeeper'));
DROP POLICY IF EXISTS "palaro_scores_admin_delete" ON public.palaro_scores;
CREATE POLICY "palaro_scores_admin_delete" ON public.palaro_scores
    FOR DELETE TO authenticated USING (private.current_user_role() = 'admin');

UPDATE public.tournaments
SET name = 'ACLC Palaro 2026 Sports Festival',
    description = 'School Palaro & multi-sport championship with Major (100/75/50/25), Minor (50/35/25/15), and Swimming (30/20/10/5) pointing.'
WHERE id = 'a0000000-0000-4000-8000-000000000001';

UPDATE public.sports
SET event_tier = 'major',
    point_scale = '{"champion": 100, "first": 75, "second": 50, "third": 25}'::jsonb
WHERE slug IN ('basketball', '3x3-basketball', 'volleyball', 'sepak-takraw', 'dancesport', 'esports-mlbb', 'esports-valorant', 'esports-dota-2');

UPDATE public.sports
SET event_tier = 'swimming',
    point_scale = '{"champion": 30, "first": 20, "second": 10, "third": 5}'::jsonb
WHERE slug = 'swimming';

INSERT INTO public.sports (id, name, slug, category, participant_type, scoring_type, min_players, max_players, divisions, rules_config, event_tier, point_scale)
VALUES
    ('b0000000-0000-4000-8000-000000000028', 'Pickleball', 'pickleball', 'individual_dual_combat', 'doubles', 'sets', 1, 2, '["Men''s", "Women''s", "Mixed"]'::jsonb, '{"best_of_sets": 3, "points_per_set": 11, "win_by": 2, "win_points": 2, "loss_points": 0}'::jsonb, 'minor', '{"champion": 50, "first": 35, "second": 25, "third": 15}'::jsonb),
    ('b0000000-0000-4000-8000-000000000029', 'Billiards', 'billiards', 'individual_dual_combat', 'individual', 'sets', 1, 2, '["Men''s Single", "Women''s Single", "Men''s Double", "Women''s Double"]'::jsonb, '{"best_of_sets": 5, "points_per_set": 1, "win_by": 1, "win_points": 2, "loss_points": 0}'::jsonb, 'minor', '{"champion": 50, "first": 35, "second": 25, "third": 15}'::jsonb),
    ('b0000000-0000-4000-8000-000000000030', 'Esports - CODM', 'esports-codm', 'mind_judged_esports', 'team', 'match_points', 5, 6, '["Open Varsity"]'::jsonb, '{"format": "series_maps", "best_of": 3, "map_label": "Map", "win_points": 3, "loss_points": 0}'::jsonb, 'major', '{"champion": 100, "first": 75, "second": 50, "third": 25}'::jsonb),
    ('b0000000-0000-4000-8000-000000000031', 'Mass Dance & Hiphop', 'mass-dance-hiphop', 'mind_judged_esports', 'team', 'judged_score', 6, 30, '["Mass Dance", "HIPHOP", "Dance 3rd Kind"]'::jsonb, '{"criteria": ["Choreography", "Synchronization", "Energy & Stage Presence", "Costume & Theme"], "max_score": 25}'::jsonb, 'major', '{"champion": 100, "first": 75, "second": 50, "third": 25}'::jsonb),
    ('b0000000-0000-4000-8000-000000000032', 'Laro ng Lahi & Cultural Events', 'laro-ng-lahi', 'mind_judged_esports', 'team', 'judged_score', 1, 20, '["Laro ng Lahi", "Pageant", "Vocal", "Parade & Banner"]'::jsonb, '{"criteria": ["Performance", "Teamwork", "Presentation"], "max_score": 10}'::jsonb, 'minor', '{"champion": 50, "first": 35, "second": 25, "third": 15}'::jsonb)
ON CONFLICT (slug) DO UPDATE
    SET event_tier = EXCLUDED.event_tier,
        point_scale = EXCLUDED.point_scale,
        divisions = EXCLUDED.divisions,
        rules_config = EXCLUDED.rules_config;

INSERT INTO public.delegations (id, tournament_id, name, short_code, color_hex, display_order)
VALUES
    ('d1000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 'Red Phoenix', 'RPX', '#dc2626', 1),
    ('d1000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000001', 'White Eagles', 'WEG', '#64748b', 2),
    ('d1000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000001', 'Blackbulls', 'BBL', '#18181b', 3),
    ('d1000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000001', 'Golden Dragons', 'GDR', '#d97706', 4)
ON CONFLICT (id) DO NOTHING;

WITH raw_events (ord, tier, name, rp, we, bb, gd) AS (
    VALUES
        (1, 'major', 'Basketball Men & 3x3 Mens', 125, 50, 175, 150),
        (2, 'major', 'Basketball Women', 50, 75, 25, 100),
        (3, 'major', 'Volleyball Men', 75, 100, 25, 50),
        (4, 'major', 'Volleyball Women', 50, 75, 25, 100),
        (5, 'major', 'Sepak Takraw Men', 75, 100, 50, 25),
        (6, 'major', 'Sepak Takraw Women', 25, 75, 50, 100),
        (7, 'major', 'E-Sports - DOTA 2 Men', 100, 25, 75, 50),
        (8, 'major', 'E-Sports - Mobile Legends Men', 25, 100, 75, 50),
        (9, 'major', 'E-Sports - Mobile Legends Women', 100, 0, 50, 75),
        (10, 'major', 'E-Sports - Mobile Legends Mixed', 100, 50, 75, 25),
        (11, 'major', 'E-Sports - CODM', 100, 75, 25, 50),
        (12, 'major', 'Mass Dance', 25, 50, 100, 75),
        (13, 'major', 'Dance Sport Men and Women', 75, 50, 100, 0),
        (14, 'major', 'MR. ACLC PALARO 2026', 0, 0, 175, 50),
        (15, 'major', 'MS. ACLC PALARO 2026', 0, 50, 100, 75),
        (16, 'major', 'HIPHOP', 100, 50, 75, 25),
        (17, 'major', 'Dance 3rd Kind', 0, 75, 100, 50),
        (18, 'minor', 'Badminton Men Single', 35, 50, 25, 15),
        (19, 'minor', 'Badminton Women Single', 50, 25, 35, 15),
        (20, 'minor', 'Badminton Men Double', 25, 50, 15, 35),
        (21, 'minor', 'Badminton Women Double', 50, 15, 35, 25),
        (22, 'minor', 'Table Tennis Men Single', 50, 25, 15, 35),
        (23, 'minor', 'Table Tennis Women Single', 25, 15, 50, 35),
        (24, 'minor', 'Table Tennis Mixed Double', 50, 15, 35, 25),
        (25, 'minor', 'Table Tennis Men Double', 50, 15, 25, 35),
        (26, 'minor', 'Table Tennis Women Double', 35, 15, 25, 50),
        (27, 'minor', 'Pickleball Mens', 15, 50, 25, 35),
        (28, 'minor', 'Pickleball Womens', 15, 50, 25, 35),
        (29, 'minor', 'Chess Men', 15, 25, 50, 35),
        (30, 'minor', 'Chess Women', 25, 15, 35, 50),
        (31, 'minor', 'Billiards Men Single', 25, 50, 15, 35),
        (32, 'minor', 'Billiards Women Single', 25, 50, 35, 15),
        (33, 'minor', 'Billiards Men Double', 25, 0, 50, 35),
        (34, 'minor', 'Billiards Women Double', 35, 50, 25, 15),
        (35, 'swimming', 'Swimming - Butterfly Men 50M', 10, 5, 20, 30),
        (36, 'swimming', 'Swimming - Butterfly Women 50M', 20, 10, 5, 30),
        (37, 'swimming', 'Swimming - Backstroke Men 50M', 0, 0, 0, 30),
        (38, 'swimming', 'Swimming - Backstroke Women 50M', 20, 10, 0, 30),
        (39, 'swimming', 'Swimming - Freestyle Men 50M', 5, 20, 10, 30),
        (40, 'swimming', 'Swimming - Freestyle Women 50M', 20, 5, 10, 30),
        (41, 'swimming', 'Swimming - Breaststroke Men 50M', 0, 20, 0, 30),
        (42, 'swimming', 'Swimming - Breaststroke Women 50M', 20, 0, 0, 30),
        (43, 'minor', 'Raising of Banners', 35, 25, 15, 50),
        (44, 'minor', 'Most Cohesive Team', 15, 35, 50, 25),
        (45, 'minor', 'Best in Uniform', 25, 35, 50, 15),
        (46, 'minor', 'Best in Banner Design', 25, 35, 50, 15),
        (47, 'minor', 'Best in Cosplay', 35, 50, 25, 15),
        (48, 'minor', 'Best in Team Parade', 10, 35, 50, 25),
        (49, 'minor', 'Vocal Solo', 25, 15, 35, 50),
        (50, 'minor', 'Vocal Duo', 35, 15, 25, 50),
        (51, 'minor', 'MUSE', 25, 15, 50, 35),
        (52, 'minor', 'LARO NG LAHI', 60, 60, 50, 30)
),
upserted_events AS (
    INSERT INTO public.palaro_events (tournament_id, name, event_tier, point_scale, event_order, status)
    SELECT
        'a0000000-0000-4000-8000-000000000001'::uuid,
        r.name,
        r.tier,
        CASE r.tier
            WHEN 'major' THEN '{"champion": 100, "first": 75, "second": 50, "third": 25}'::jsonb
            WHEN 'swimming' THEN '{"champion": 30, "first": 20, "second": 10, "third": 5}'::jsonb
            ELSE '{"champion": 50, "first": 35, "second": 25, "third": 15}'::jsonb
        END,
        r.ord,
        'completed'
    FROM raw_events r
    ON CONFLICT (tournament_id, name) DO UPDATE
        SET event_tier = EXCLUDED.event_tier,
            point_scale = EXCLUDED.point_scale,
            event_order = EXCLUDED.event_order
    RETURNING id, name, event_tier
),
score_rows AS (
    SELECT e.id AS event_id, e.event_tier, 'd1000000-0000-4000-8000-000000000001'::uuid AS delegation_id, r.rp AS pts FROM upserted_events e JOIN raw_events r ON r.name = e.name
    UNION ALL
    SELECT e.id, e.event_tier, 'd1000000-0000-4000-8000-000000000002'::uuid, r.we FROM upserted_events e JOIN raw_events r ON r.name = e.name
    UNION ALL
    SELECT e.id, e.event_tier, 'd1000000-0000-4000-8000-000000000003'::uuid, r.bb FROM upserted_events e JOIN raw_events r ON r.name = e.name
    UNION ALL
    SELECT e.id, e.event_tier, 'd1000000-0000-4000-8000-000000000004'::uuid, r.gd FROM upserted_events e JOIN raw_events r ON r.name = e.name
)
INSERT INTO public.palaro_scores (event_id, delegation_id, placement, points)
SELECT
    s.event_id,
    s.delegation_id,
    CASE
        WHEN s.pts = 0 THEN NULL
        WHEN s.event_tier = 'major' AND s.pts = 100 THEN 'champion'
        WHEN s.event_tier = 'major' AND s.pts = 75 THEN 'first'
        WHEN s.event_tier = 'major' AND s.pts = 50 THEN 'second'
        WHEN s.event_tier = 'major' AND s.pts = 25 THEN 'third'
        WHEN s.event_tier = 'minor' AND s.pts = 50 THEN 'champion'
        WHEN s.event_tier = 'minor' AND s.pts = 35 THEN 'first'
        WHEN s.event_tier = 'minor' AND s.pts = 25 THEN 'second'
        WHEN s.event_tier = 'minor' AND s.pts = 15 THEN 'third'
        WHEN s.event_tier = 'swimming' AND s.pts = 30 THEN 'champion'
        WHEN s.event_tier = 'swimming' AND s.pts = 20 THEN 'first'
        WHEN s.event_tier = 'swimming' AND s.pts = 10 THEN 'second'
        WHEN s.event_tier = 'swimming' AND s.pts = 5 THEN 'third'
        ELSE 'custom'
    END,
    s.pts
FROM score_rows s
WHERE s.pts > 0
ON CONFLICT (event_id, delegation_id) DO UPDATE
    SET placement = EXCLUDED.placement,
        points = EXCLUDED.points;
