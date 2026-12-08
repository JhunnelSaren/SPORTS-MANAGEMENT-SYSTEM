-- ============================================================================
-- Migration: Clean Events + Included Sports + 3-Role RBAC (No Palaro / No Coach)
-- Safe to run multiple times (fully idempotent).
-- ============================================================================

DROP TABLE IF EXISTS public.palaro_scores CASCADE;
DROP TABLE IF EXISTS public.palaro_events CASCADE;
DROP TABLE IF EXISTS public.delegations CASCADE;
DROP TABLE IF EXISTS public.coaches CASCADE;

DELETE FROM public.tournaments WHERE id = 'a0000000-0000-4000-8000-000000000001';
DELETE FROM public.announcements WHERE id IN (
    'a2000000-0000-4000-8000-000000000001',
    'a2000000-0000-4000-8000-000000000002',
    'a2000000-0000-4000-8000-000000000003'
);

UPDATE public.profiles SET role = 'admin' WHERE role = 'coach';
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_role_check;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_role_check CHECK (role IN ('admin', 'scorekeeper', 'athlete'));

UPDATE public.announcements SET target_role = 'all' WHERE target_role = 'coach';
ALTER TABLE public.announcements DROP CONSTRAINT IF EXISTS announcements_target_role_check;
ALTER TABLE public.announcements ADD CONSTRAINT announcements_target_role_check CHECK (target_role IN ('all', 'admin', 'scorekeeper', 'athlete'));

CREATE OR REPLACE FUNCTION private.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    requested_role text;
    display_name text;
BEGIN
    requested_role := lower(coalesce(new.raw_user_meta_data ->> 'role', 'athlete'));
    IF requested_role NOT IN ('admin', 'scorekeeper', 'athlete') THEN
        requested_role := 'athlete';
    END IF;

    display_name := coalesce(
        nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
        split_part(coalesce(new.email, 'user@sportsportal.com'), '@', 1)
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
    DROP COLUMN IF EXISTS delegation_id,
    DROP COLUMN IF EXISTS coach_record_id;

ALTER TABLE public.teams
    ADD COLUMN IF NOT EXISTS captain_player_id uuid REFERENCES public.athletes(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS manager_name text;

CREATE INDEX IF NOT EXISTS idx_teams_captain ON public.teams(captain_player_id);

ALTER TABLE public.tournaments
    ADD COLUMN IF NOT EXISTS sport_id uuid REFERENCES public.sports(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS category_name text NOT NULL DEFAULT 'Open',
    ADD COLUMN IF NOT EXISTS format text NOT NULL DEFAULT 'MIXED'
        CHECK (format IN ('ROUND_ROBIN', 'KNOCKOUT', 'HEAT_RACE', 'MIXED')),
    ADD COLUMN IF NOT EXISTS included_sport_ids uuid[] NOT NULL DEFAULT '{}';

CREATE INDEX IF NOT EXISTS idx_tournaments_sport ON public.tournaments(sport_id);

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
CREATE INDEX IF NOT EXISTS idx_registrations_reviewed_by ON public.tournament_registrations(reviewed_by);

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
CREATE INDEX IF NOT EXISTS idx_attendance_recorded_by ON public.attendance(recorded_by);
CREATE INDEX IF NOT EXISTS idx_attendance_team ON public.attendance(team_id);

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
CREATE INDEX IF NOT EXISTS idx_player_stats_recorded_by ON public.player_statistics(recorded_by);
CREATE INDEX IF NOT EXISTS idx_player_stats_team ON public.player_statistics(team_id);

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

DROP POLICY IF EXISTS "athletes_admin_coach_insert" ON public.athletes;
DROP POLICY IF EXISTS "athletes_admin_insert" ON public.athletes;
CREATE POLICY "athletes_admin_insert" ON public.athletes FOR INSERT TO authenticated WITH CHECK (private.current_user_role() = 'admin');
DROP POLICY IF EXISTS "athletes_admin_coach_update" ON public.athletes;
DROP POLICY IF EXISTS "athletes_admin_update" ON public.athletes;
CREATE POLICY "athletes_admin_update" ON public.athletes FOR UPDATE TO authenticated USING (private.current_user_role() = 'admin') WITH CHECK (private.current_user_role() = 'admin');

DROP POLICY IF EXISTS "teams_admin_coach_insert" ON public.teams;
DROP POLICY IF EXISTS "teams_admin_insert" ON public.teams;
CREATE POLICY "teams_admin_insert" ON public.teams FOR INSERT TO authenticated WITH CHECK (private.current_user_role() = 'admin');
DROP POLICY IF EXISTS "teams_admin_coach_update" ON public.teams;
DROP POLICY IF EXISTS "teams_admin_update" ON public.teams;
CREATE POLICY "teams_admin_update" ON public.teams FOR UPDATE TO authenticated USING (private.current_user_role() = 'admin') WITH CHECK (private.current_user_role() = 'admin');

DROP POLICY IF EXISTS "rosters_admin_coach_insert" ON public.team_rosters;
DROP POLICY IF EXISTS "rosters_admin_insert" ON public.team_rosters;
CREATE POLICY "rosters_admin_insert" ON public.team_rosters FOR INSERT TO authenticated WITH CHECK (private.current_user_role() = 'admin');
DROP POLICY IF EXISTS "rosters_admin_coach_update" ON public.team_rosters;
DROP POLICY IF EXISTS "rosters_admin_update" ON public.team_rosters;
CREATE POLICY "rosters_admin_update" ON public.team_rosters FOR UPDATE TO authenticated USING (private.current_user_role() = 'admin') WITH CHECK (private.current_user_role() = 'admin');
DROP POLICY IF EXISTS "rosters_admin_coach_delete" ON public.team_rosters;
DROP POLICY IF EXISTS "rosters_admin_delete" ON public.team_rosters;
CREATE POLICY "rosters_admin_delete" ON public.team_rosters FOR DELETE TO authenticated USING (private.current_user_role() = 'admin');

DROP POLICY IF EXISTS "equipment_staff_update" ON public.equipment;
CREATE POLICY "equipment_staff_update" ON public.equipment FOR UPDATE TO authenticated USING (private.current_user_role() IN ('admin', 'scorekeeper')) WITH CHECK (private.current_user_role() IN ('admin', 'scorekeeper'));
DROP POLICY IF EXISTS "equipment_logs_staff_insert" ON public.equipment_logs;
CREATE POLICY "equipment_logs_staff_insert" ON public.equipment_logs FOR INSERT TO authenticated WITH CHECK (private.current_user_role() IN ('admin', 'scorekeeper'));

DROP POLICY IF EXISTS "event_sports_read_all" ON public.event_sports;
CREATE POLICY "event_sports_read_all" ON public.event_sports FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "event_sports_admin_insert" ON public.event_sports;
CREATE POLICY "event_sports_admin_insert" ON public.event_sports FOR INSERT TO authenticated WITH CHECK (private.current_user_role() = 'admin');
DROP POLICY IF EXISTS "event_sports_admin_delete" ON public.event_sports;
CREATE POLICY "event_sports_admin_delete" ON public.event_sports FOR DELETE TO authenticated USING (private.current_user_role() = 'admin');

DROP POLICY IF EXISTS "registrations_read_all" ON public.tournament_registrations;
CREATE POLICY "registrations_read_all" ON public.tournament_registrations FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "registrations_admin_insert" ON public.tournament_registrations;
CREATE POLICY "registrations_admin_insert" ON public.tournament_registrations FOR INSERT TO authenticated WITH CHECK (private.current_user_role() = 'admin');
DROP POLICY IF EXISTS "registrations_admin_update" ON public.tournament_registrations;
CREATE POLICY "registrations_admin_update" ON public.tournament_registrations FOR UPDATE TO authenticated USING (private.current_user_role() = 'admin') WITH CHECK (private.current_user_role() = 'admin');
DROP POLICY IF EXISTS "registrations_admin_delete" ON public.tournament_registrations;
CREATE POLICY "registrations_admin_delete" ON public.tournament_registrations FOR DELETE TO authenticated USING (private.current_user_role() = 'admin');

DROP POLICY IF EXISTS "attendance_read_authenticated" ON public.attendance;
CREATE POLICY "attendance_read_authenticated" ON public.attendance FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "attendance_staff_insert" ON public.attendance;
CREATE POLICY "attendance_staff_insert" ON public.attendance FOR INSERT TO authenticated WITH CHECK (private.current_user_role() IN ('admin', 'scorekeeper'));
DROP POLICY IF EXISTS "attendance_staff_update" ON public.attendance;
CREATE POLICY "attendance_staff_update" ON public.attendance FOR UPDATE TO authenticated USING (private.current_user_role() IN ('admin', 'scorekeeper')) WITH CHECK (private.current_user_role() IN ('admin', 'scorekeeper'));
DROP POLICY IF EXISTS "attendance_admin_delete" ON public.attendance;
CREATE POLICY "attendance_admin_delete" ON public.attendance FOR DELETE TO authenticated USING (private.current_user_role() = 'admin');

DROP POLICY IF EXISTS "player_stats_read_all" ON public.player_statistics;
CREATE POLICY "player_stats_read_all" ON public.player_statistics FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "player_stats_staff_insert" ON public.player_statistics;
CREATE POLICY "player_stats_staff_insert" ON public.player_statistics FOR INSERT TO authenticated WITH CHECK (private.current_user_role() IN ('admin', 'scorekeeper'));
DROP POLICY IF EXISTS "player_stats_staff_update" ON public.player_statistics;
CREATE POLICY "player_stats_staff_update" ON public.player_statistics FOR UPDATE TO authenticated USING (private.current_user_role() IN ('admin', 'scorekeeper')) WITH CHECK (private.current_user_role() IN ('admin', 'scorekeeper'));
DROP POLICY IF EXISTS "player_stats_admin_delete" ON public.player_statistics;
CREATE POLICY "player_stats_admin_delete" ON public.player_statistics FOR DELETE TO authenticated USING (private.current_user_role() = 'admin');

DROP POLICY IF EXISTS "activity_logs_read_authenticated" ON public.activity_logs;
CREATE POLICY "activity_logs_read_authenticated" ON public.activity_logs FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "activity_logs_insert_authenticated" ON public.activity_logs;
CREATE POLICY "activity_logs_insert_authenticated" ON public.activity_logs FOR INSERT TO authenticated WITH CHECK (private.current_user_role() IN ('admin', 'scorekeeper', 'athlete'));
