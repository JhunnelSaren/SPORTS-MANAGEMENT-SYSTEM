-- ============================================================================
-- SC-SMS Migration 03: Events, Tournaments, Officials, Match Verification,
-- Scheduling, Training Attendance & Flexible Performance Statistics
-- ============================================================================

-- 1. Top-level School Sports Events
CREATE TABLE IF NOT EXISTS public.events (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    academic_year_id uuid REFERENCES public.academic_years(id) ON DELETE SET NULL,
    name text UNIQUE NOT NULL,
    theme text,
    event_type text NOT NULL DEFAULT 'Intramurals',
    venue_summary text,
    start_date date NOT NULL,
    end_date date NOT NULL,
    status text NOT NULL DEFAULT 'upcoming' CHECK (status IN ('upcoming', 'active', 'completed', 'cancelled', 'archived')),
    description text,
    created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    is_archived boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK (end_date >= start_date)
);

-- Extend tournaments for SC-SMS formats & linking to events
ALTER TABLE public.tournaments DROP CONSTRAINT IF EXISTS tournaments_format_check;
ALTER TABLE public.tournaments
    ADD CONSTRAINT tournaments_format_check CHECK (
        format IN ('ROUND_ROBIN', 'KNOCKOUT', 'SINGLE_ELIMINATION', 'DOUBLE_ELIMINATION', 'HEAT_RACE', 'MIXED')
    );

ALTER TABLE public.tournaments
    ADD COLUMN IF NOT EXISTS event_id uuid REFERENCES public.events(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS is_archived boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS public.tournament_teams (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tournament_id uuid NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
    team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
    sport_id uuid REFERENCES public.sports(id) ON DELETE SET NULL,
    division text NOT NULL DEFAULT 'Open',
    seed_number integer CHECK (seed_number IS NULL OR seed_number >= 1),
    registration_status text NOT NULL DEFAULT 'approved' CHECK (registration_status IN ('pending', 'approved', 'rejected', 'withdrawn')),
    registered_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tournament_id, team_id)
);

CREATE INDEX IF NOT EXISTS idx_tournament_teams_tourn ON public.tournament_teams(tournament_id);
CREATE INDEX IF NOT EXISTS idx_tournament_teams_team ON public.tournament_teams(team_id);

-- Backfill tournament_teams from existing active teams idempotently
INSERT INTO public.tournament_teams (tournament_id, team_id, sport_id, division, registration_status)
SELECT t.tournament_id, t.id, t.sport_id, coalesce(t.division, 'Open'),
       CASE WHEN t.status = 'active' THEN 'approved' WHEN t.status = 'pending' THEN 'pending' ELSE 'withdrawn' END
FROM public.teams t
ON CONFLICT (tournament_id, team_id) DO NOTHING;

-- 2. Officials & Match Officials
CREATE TABLE IF NOT EXISTS public.officials (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    profile_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    full_name text NOT NULL,
    email text,
    phone text,
    license_number text UNIQUE,
    specialization_sport_id uuid REFERENCES public.sports(id) ON DELETE SET NULL,
    certification_level text DEFAULT 'Regional',
    status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
    is_archived boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_officials_profile ON public.officials(profile_id);

ALTER TABLE public.matches DROP CONSTRAINT IF EXISTS matches_match_format_check;
ALTER TABLE public.matches
    ADD CONSTRAINT matches_match_format_check CHECK (
        match_format IN ('round_robin', 'single_elimination', 'double_elimination', 'heat_race', 'head_to_head')
    );

ALTER TABLE public.matches
    ADD COLUMN IF NOT EXISTS verification_status text NOT NULL DEFAULT 'unverified' CHECK (verification_status IN ('unverified', 'pending_verification', 'verified', 'disputed')),
    ADD COLUMN IF NOT EXISTS verified_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS verified_at timestamptz,
    ADD COLUMN IF NOT EXISTS is_archived boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS public.match_results (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    match_id uuid UNIQUE NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
    team_a_score numeric NOT NULL DEFAULT 0,
    team_b_score numeric NOT NULL DEFAULT 0,
    winner_team_id uuid REFERENCES public.teams(id) ON DELETE SET NULL,
    is_draw boolean NOT NULL DEFAULT false,
    period_breakdown jsonb NOT NULL DEFAULT '{}'::jsonb,
    verification_status text NOT NULL DEFAULT 'pending' CHECK (verification_status IN ('pending', 'verified', 'disputed')),
    submitted_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    submitted_at timestamptz NOT NULL DEFAULT now(),
    verified_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    verified_at timestamptz,
    remarks text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.match_officials (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    match_id uuid NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
    official_id uuid NOT NULL REFERENCES public.officials(id) ON DELETE CASCADE,
    role_title text NOT NULL DEFAULT 'Referee',
    assigned_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (match_id, official_id)
);

CREATE INDEX IF NOT EXISTS idx_match_officials_official ON public.match_officials(official_id);

-- 3. Scheduling: Training Sessions, Game Schedules & Dual Attendance
CREATE TABLE IF NOT EXISTS public.training_sessions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
    coach_id uuid REFERENCES public.coaches(id) ON DELETE SET NULL,
    venue_id uuid REFERENCES public.venues(id) ON DELETE SET NULL,
    title text NOT NULL,
    session_date date NOT NULL,
    start_time timestamptz NOT NULL,
    end_time timestamptz NOT NULL,
    focus_area text,
    status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'completed', 'cancelled')),
    notes text,
    created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    is_archived boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK (end_time > start_time)
);

CREATE INDEX IF NOT EXISTS idx_training_sessions_team ON public.training_sessions(team_id, start_time);
CREATE INDEX IF NOT EXISTS idx_training_sessions_venue ON public.training_sessions(venue_id, start_time, end_time);

-- Extend existing attendance for training sessions + LATE status while preserving existing game_id records
ALTER TABLE public.attendance ALTER COLUMN game_id DROP NOT NULL;
ALTER TABLE public.attendance
    ADD COLUMN IF NOT EXISTS training_session_id uuid REFERENCES public.training_sessions(id) ON DELETE CASCADE;

ALTER TABLE public.attendance DROP CONSTRAINT IF EXISTS attendance_status_check;
ALTER TABLE public.attendance
    ADD CONSTRAINT attendance_status_check CHECK (
        upper(status) IN ('PRESENT', 'ABSENT', 'LATE', 'EXCUSED')
    );

CREATE UNIQUE INDEX IF NOT EXISTS idx_attendance_unique_training_player
    ON public.attendance (training_session_id, player_id)
    WHERE training_session_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_attendance_training_session ON public.attendance(training_session_id);

CREATE TABLE IF NOT EXISTS public.match_attendance (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    match_id uuid NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
    athlete_id uuid NOT NULL REFERENCES public.athletes(id) ON DELETE CASCADE,
    team_id uuid REFERENCES public.teams(id) ON DELETE SET NULL,
    status text NOT NULL DEFAULT 'present' CHECK (lower(status) IN ('present', 'absent', 'late', 'excused')),
    remarks text,
    recorded_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    recorded_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (match_id, athlete_id)
);

CREATE INDEX IF NOT EXISTS idx_match_attendance_match ON public.match_attendance(match_id);
CREATE INDEX IF NOT EXISTS idx_match_attendance_athlete ON public.match_attendance(athlete_id);

CREATE TABLE IF NOT EXISTS public.game_schedules (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    match_id uuid UNIQUE NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
    venue_id uuid REFERENCES public.venues(id) ON DELETE SET NULL,
    scheduled_start timestamptz NOT NULL,
    scheduled_end timestamptz NOT NULL,
    status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'rescheduled', 'live', 'completed', 'cancelled')),
    notes text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK (scheduled_end > scheduled_start)
);

CREATE INDEX IF NOT EXISTS idx_game_schedules_venue ON public.game_schedules(venue_id, scheduled_start, scheduled_end);

-- 4. Flexible Performance Monitoring
CREATE TABLE IF NOT EXISTS public.performance_records (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    athlete_id uuid NOT NULL REFERENCES public.athletes(id) ON DELETE CASCADE,
    team_id uuid REFERENCES public.teams(id) ON DELETE SET NULL,
    sport_id uuid REFERENCES public.sports(id) ON DELETE SET NULL,
    match_id uuid REFERENCES public.matches(id) ON DELETE SET NULL,
    training_session_id uuid REFERENCES public.training_sessions(id) ON DELETE SET NULL,
    recorded_date date NOT NULL DEFAULT CURRENT_DATE,
    overall_rating numeric(4,2) CHECK (overall_rating IS NULL OR (overall_rating >= 0 AND overall_rating <= 10)),
    notes text,
    recorded_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_perf_records_athlete ON public.performance_records(athlete_id, recorded_date DESC);
CREATE INDEX IF NOT EXISTS idx_perf_records_sport ON public.performance_records(sport_id);

CREATE TABLE IF NOT EXISTS public.performance_statistics (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    record_id uuid NOT NULL REFERENCES public.performance_records(id) ON DELETE CASCADE,
    stat_key text NOT NULL,
    stat_label text NOT NULL,
    stat_value numeric NOT NULL DEFAULT 0,
    unit text DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (record_id, stat_key)
);

CREATE INDEX IF NOT EXISTS idx_perf_stats_record ON public.performance_statistics(record_id);

CREATE TABLE IF NOT EXISTS public.athlete_achievements (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    athlete_id uuid NOT NULL REFERENCES public.athletes(id) ON DELETE CASCADE,
    tournament_id uuid REFERENCES public.tournaments(id) ON DELETE SET NULL,
    title text NOT NULL,
    category text DEFAULT 'Award',
    award_date date DEFAULT CURRENT_DATE,
    description text,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_achievements_athlete ON public.athlete_achievements(athlete_id);

-- Triggers
DROP TRIGGER IF EXISTS trg_events_updated ON public.events;
CREATE TRIGGER trg_events_updated BEFORE UPDATE ON public.events FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS trg_officials_updated ON public.officials;
CREATE TRIGGER trg_officials_updated BEFORE UPDATE ON public.officials FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS trg_match_results_updated ON public.match_results;
CREATE TRIGGER trg_match_results_updated BEFORE UPDATE ON public.match_results FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS trg_training_sessions_updated ON public.training_sessions;
CREATE TRIGGER trg_training_sessions_updated BEFORE UPDATE ON public.training_sessions FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS trg_game_schedules_updated ON public.game_schedules;
CREATE TRIGGER trg_game_schedules_updated BEFORE UPDATE ON public.game_schedules FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS trg_performance_records_updated ON public.performance_records;
CREATE TRIGGER trg_performance_records_updated BEFORE UPDATE ON public.performance_records FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Enable RLS
ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tournament_teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.officials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.match_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.match_officials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.training_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.match_attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.game_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.performance_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.performance_statistics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.athlete_achievements ENABLE ROW LEVEL SECURITY;

-- Policies (strict separation of SELECT vs write; Coordinator & Admin manage competitions; Coach handles training/attendance/performance; Referee submits unverified scores)
DROP POLICY IF EXISTS "events_read_all" ON public.events;
CREATE POLICY "events_read_all" ON public.events FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "events_insert_coord" ON public.events;
CREATE POLICY "events_insert_coord" ON public.events FOR INSERT TO authenticated WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator'])));
DROP POLICY IF EXISTS "events_update_coord" ON public.events;
CREATE POLICY "events_update_coord" ON public.events FOR UPDATE TO authenticated USING ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator']))) WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator'])));
DROP POLICY IF EXISTS "events_delete_coord" ON public.events;
CREATE POLICY "events_delete_coord" ON public.events FOR DELETE TO authenticated USING ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator'])));

DROP POLICY IF EXISTS "tournament_teams_read_all" ON public.tournament_teams;
CREATE POLICY "tournament_teams_read_all" ON public.tournament_teams FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "tournament_teams_insert_coord" ON public.tournament_teams;
CREATE POLICY "tournament_teams_insert_coord" ON public.tournament_teams FOR INSERT TO authenticated WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator'])));
DROP POLICY IF EXISTS "tournament_teams_update_coord" ON public.tournament_teams;
CREATE POLICY "tournament_teams_update_coord" ON public.tournament_teams FOR UPDATE TO authenticated USING ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator']))) WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator'])));
DROP POLICY IF EXISTS "tournament_teams_delete_coord" ON public.tournament_teams;
CREATE POLICY "tournament_teams_delete_coord" ON public.tournament_teams FOR DELETE TO authenticated USING ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator'])));

DROP POLICY IF EXISTS "officials_read_all" ON public.officials;
CREATE POLICY "officials_read_all" ON public.officials FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "officials_insert_coord" ON public.officials;
CREATE POLICY "officials_insert_coord" ON public.officials FOR INSERT TO authenticated WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator'])));
DROP POLICY IF EXISTS "officials_update_coord" ON public.officials;
CREATE POLICY "officials_update_coord" ON public.officials FOR UPDATE TO authenticated USING ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator']))) WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator'])));
DROP POLICY IF EXISTS "officials_delete_coord" ON public.officials;
CREATE POLICY "officials_delete_coord" ON public.officials FOR DELETE TO authenticated USING ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator'])));

DROP POLICY IF EXISTS "match_officials_read_all" ON public.match_officials;
CREATE POLICY "match_officials_read_all" ON public.match_officials FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "match_officials_insert_coord" ON public.match_officials;
CREATE POLICY "match_officials_insert_coord" ON public.match_officials FOR INSERT TO authenticated WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator'])));
DROP POLICY IF EXISTS "match_officials_update_coord" ON public.match_officials;
CREATE POLICY "match_officials_update_coord" ON public.match_officials FOR UPDATE TO authenticated USING ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator']))) WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator'])));
DROP POLICY IF EXISTS "match_officials_delete_coord" ON public.match_officials;
CREATE POLICY "match_officials_delete_coord" ON public.match_officials FOR DELETE TO authenticated USING ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator'])));

DROP POLICY IF EXISTS "match_results_read_all" ON public.match_results;
CREATE POLICY "match_results_read_all" ON public.match_results FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "match_results_insert_ref_coord" ON public.match_results;
CREATE POLICY "match_results_insert_ref_coord" ON public.match_results FOR INSERT TO authenticated
    WITH CHECK (
        (SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator']))
        OR ((SELECT private.has_any_role(ARRAY['referee'])) AND verification_status = 'pending')
    );
DROP POLICY IF EXISTS "match_results_update_ref_coord" ON public.match_results;
CREATE POLICY "match_results_update_ref_coord" ON public.match_results FOR UPDATE TO authenticated
    USING ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator','referee'])))
    WITH CHECK (
        (SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator']))
        OR ((SELECT private.has_any_role(ARRAY['referee'])) AND verification_status = 'pending')
    );
DROP POLICY IF EXISTS "match_results_delete_coord" ON public.match_results;
CREATE POLICY "match_results_delete_coord" ON public.match_results FOR DELETE TO authenticated USING ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator'])));

DROP POLICY IF EXISTS "training_sessions_read_all" ON public.training_sessions;
CREATE POLICY "training_sessions_read_all" ON public.training_sessions FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "training_sessions_insert_staff" ON public.training_sessions;
CREATE POLICY "training_sessions_insert_staff" ON public.training_sessions FOR INSERT TO authenticated WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator','coach'])));
DROP POLICY IF EXISTS "training_sessions_update_staff" ON public.training_sessions;
CREATE POLICY "training_sessions_update_staff" ON public.training_sessions FOR UPDATE TO authenticated USING ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator','coach']))) WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator','coach'])));
DROP POLICY IF EXISTS "training_sessions_delete_staff" ON public.training_sessions;
CREATE POLICY "training_sessions_delete_staff" ON public.training_sessions FOR DELETE TO authenticated USING ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator','coach'])));

DROP POLICY IF EXISTS "match_attendance_read_all" ON public.match_attendance;
CREATE POLICY "match_attendance_read_all" ON public.match_attendance FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "match_attendance_insert_staff" ON public.match_attendance;
CREATE POLICY "match_attendance_insert_staff" ON public.match_attendance FOR INSERT TO authenticated WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator','coach','referee'])));
DROP POLICY IF EXISTS "match_attendance_update_staff" ON public.match_attendance;
CREATE POLICY "match_attendance_update_staff" ON public.match_attendance FOR UPDATE TO authenticated USING ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator','coach','referee']))) WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator','coach','referee'])));
DROP POLICY IF EXISTS "match_attendance_delete_staff" ON public.match_attendance;
CREATE POLICY "match_attendance_delete_staff" ON public.match_attendance FOR DELETE TO authenticated USING ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator'])));

DROP POLICY IF EXISTS "game_schedules_read_all" ON public.game_schedules;
CREATE POLICY "game_schedules_read_all" ON public.game_schedules FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "game_schedules_insert_coord" ON public.game_schedules;
CREATE POLICY "game_schedules_insert_coord" ON public.game_schedules FOR INSERT TO authenticated WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator'])));
DROP POLICY IF EXISTS "game_schedules_update_coord" ON public.game_schedules;
CREATE POLICY "game_schedules_update_coord" ON public.game_schedules FOR UPDATE TO authenticated USING ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator']))) WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator'])));
DROP POLICY IF EXISTS "game_schedules_delete_coord" ON public.game_schedules;
CREATE POLICY "game_schedules_delete_coord" ON public.game_schedules FOR DELETE TO authenticated USING ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator'])));

DROP POLICY IF EXISTS "perf_records_read_all" ON public.performance_records;
CREATE POLICY "perf_records_read_all" ON public.performance_records FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "perf_records_insert_staff" ON public.performance_records;
CREATE POLICY "perf_records_insert_staff" ON public.performance_records FOR INSERT TO authenticated WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator','coach'])));
DROP POLICY IF EXISTS "perf_records_update_staff" ON public.performance_records;
CREATE POLICY "perf_records_update_staff" ON public.performance_records FOR UPDATE TO authenticated USING ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator','coach']))) WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator','coach'])));
DROP POLICY IF EXISTS "perf_records_delete_staff" ON public.performance_records;
CREATE POLICY "perf_records_delete_staff" ON public.performance_records FOR DELETE TO authenticated USING ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator'])));

DROP POLICY IF EXISTS "perf_stats_read_all" ON public.performance_statistics;
CREATE POLICY "perf_stats_read_all" ON public.performance_statistics FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "perf_stats_insert_staff" ON public.performance_statistics;
CREATE POLICY "perf_stats_insert_staff" ON public.performance_statistics FOR INSERT TO authenticated WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator','coach'])));
DROP POLICY IF EXISTS "perf_stats_update_staff" ON public.performance_statistics;
CREATE POLICY "perf_stats_update_staff" ON public.performance_statistics FOR UPDATE TO authenticated USING ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator','coach']))) WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator','coach'])));
DROP POLICY IF EXISTS "perf_stats_delete_staff" ON public.performance_statistics;
CREATE POLICY "perf_stats_delete_staff" ON public.performance_statistics FOR DELETE TO authenticated USING ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator','coach'])));

DROP POLICY IF EXISTS "achievements_read_all" ON public.athlete_achievements;
CREATE POLICY "achievements_read_all" ON public.athlete_achievements FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "achievements_insert_staff" ON public.athlete_achievements;
CREATE POLICY "achievements_insert_staff" ON public.athlete_achievements FOR INSERT TO authenticated WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator','coach'])));
DROP POLICY IF EXISTS "achievements_update_staff" ON public.athlete_achievements;
CREATE POLICY "achievements_update_staff" ON public.athlete_achievements FOR UPDATE TO authenticated USING ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator','coach']))) WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator','coach'])));
DROP POLICY IF EXISTS "achievements_delete_staff" ON public.athlete_achievements;
CREATE POLICY "achievements_delete_staff" ON public.athlete_achievements FOR DELETE TO authenticated USING ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator'])));

-- Expand existing tournaments, matches, attendance, event_sports, player_statistics policies for Coordinator/Coach/Referee
DROP POLICY IF EXISTS "tournaments_admin_insert" ON public.tournaments;
CREATE POLICY "tournaments_admin_insert" ON public.tournaments FOR INSERT TO authenticated WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator'])));
DROP POLICY IF EXISTS "tournaments_admin_update" ON public.tournaments;
CREATE POLICY "tournaments_admin_update" ON public.tournaments FOR UPDATE TO authenticated USING ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator']))) WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator'])));
DROP POLICY IF EXISTS "tournaments_admin_delete" ON public.tournaments;
CREATE POLICY "tournaments_admin_delete" ON public.tournaments FOR DELETE TO authenticated USING ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator'])));

DROP POLICY IF EXISTS "matches_admin_insert" ON public.matches;
CREATE POLICY "matches_admin_insert" ON public.matches FOR INSERT TO authenticated WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator'])));
DROP POLICY IF EXISTS "matches_admin_scorekeeper_update" ON public.matches;
CREATE POLICY "matches_admin_scorekeeper_update" ON public.matches FOR UPDATE TO authenticated USING ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator','referee']))) WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator','referee'])));
DROP POLICY IF EXISTS "matches_admin_delete" ON public.matches;
CREATE POLICY "matches_admin_delete" ON public.matches FOR DELETE TO authenticated USING ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator'])));

DROP POLICY IF EXISTS "attendance_staff_insert" ON public.attendance;
CREATE POLICY "attendance_staff_insert" ON public.attendance FOR INSERT TO authenticated WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator','coach','referee'])));
DROP POLICY IF EXISTS "attendance_staff_update" ON public.attendance;
CREATE POLICY "attendance_staff_update" ON public.attendance FOR UPDATE TO authenticated USING ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator','coach','referee']))) WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator','coach','referee'])));
DROP POLICY IF EXISTS "attendance_admin_delete" ON public.attendance;
CREATE POLICY "attendance_admin_delete" ON public.attendance FOR DELETE TO authenticated USING ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator'])));

GRANT SELECT, INSERT, UPDATE, DELETE ON
    public.events, public.tournament_teams, public.officials, public.match_results,
    public.match_officials, public.training_sessions, public.match_attendance,
    public.game_schedules, public.performance_records, public.performance_statistics,
    public.athlete_achievements
TO authenticated;
