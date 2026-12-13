-- ============================================================================
-- SC-SMS Migration 02: Athletes Extended Fields, Sports Stat Schemas,
-- Coaches, Team Coaches & Normalized Team Members (Additive, Non-Destructive)
-- ============================================================================

ALTER TABLE public.athletes
    ADD COLUMN IF NOT EXISTS student_record_id uuid REFERENCES public.students(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS first_name text,
    ADD COLUMN IF NOT EXISTS last_name text,
    ADD COLUMN IF NOT EXISTS student_id_number text,
    ADD COLUMN IF NOT EXISTS course text,
    ADD COLUMN IF NOT EXISTS year_level text,
    ADD COLUMN IF NOT EXISTS section text,
    ADD COLUMN IF NOT EXISTS contact_number text,
    ADD COLUMN IF NOT EXISTS emergency_contact_name text,
    ADD COLUMN IF NOT EXISTS emergency_contact_phone text,
    ADD COLUMN IF NOT EXISTS height_cm numeric(5,2),
    ADD COLUMN IF NOT EXISTS weight_kg numeric(5,2),
    ADD COLUMN IF NOT EXISTS is_archived boolean NOT NULL DEFAULT false;

CREATE UNIQUE INDEX IF NOT EXISTS idx_athletes_unique_student_id
    ON public.athletes (lower(student_id_number))
    WHERE student_id_number IS NOT NULL AND length(trim(student_id_number)) > 0 AND is_archived = false;

CREATE INDEX IF NOT EXISTS idx_athletes_student_record ON public.athletes(student_record_id);

ALTER TABLE public.athletes DROP CONSTRAINT IF EXISTS athletes_status_check;
ALTER TABLE public.athletes
    ADD CONSTRAINT athletes_status_check CHECK (
        upper(status) IN ('ACTIVE', 'INACTIVE', 'INJURED', 'GRADUATED', 'TRANSFERRED')
    );

ALTER TABLE public.sports
    ADD COLUMN IF NOT EXISTS icon_name text,
    ADD COLUMN IF NOT EXISTS stat_schema jsonb NOT NULL DEFAULT '[{"key":"points","label":"Points","unit":"pts"}]'::jsonb,
    ADD COLUMN IF NOT EXISTS is_archived boolean NOT NULL DEFAULT false;

ALTER TABLE public.teams
    ADD COLUMN IF NOT EXISTS achievement_summary text,
    ADD COLUMN IF NOT EXISTS is_archived boolean NOT NULL DEFAULT false;

-- Coaches & M:N Team-Coach Assignments
CREATE TABLE IF NOT EXISTS public.coaches (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    profile_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    full_name text NOT NULL,
    email text,
    phone text,
    specialization text,
    years_experience integer NOT NULL DEFAULT 0 CHECK (years_experience >= 0),
    certification text,
    bio text,
    status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'on_leave')),
    is_archived boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_coaches_profile ON public.coaches(profile_id);
CREATE INDEX IF NOT EXISTS idx_coaches_spec ON public.coaches(specialization);

CREATE TABLE IF NOT EXISTS public.team_coaches (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
    coach_id uuid NOT NULL REFERENCES public.coaches(id) ON DELETE CASCADE,
    role_type text NOT NULL DEFAULT 'head_coach' CHECK (role_type IN ('head_coach', 'assistant_coach', 'trainer')),
    assigned_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (team_id, coach_id)
);

CREATE INDEX IF NOT EXISTS idx_team_coaches_team ON public.team_coaches(team_id);
CREATE INDEX IF NOT EXISTS idx_team_coaches_coach ON public.team_coaches(coach_id);

-- Normalized Team Members table (mirrors/extends team_rosters for SC-SMS)
CREATE TABLE IF NOT EXISTS public.team_members (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
    athlete_id uuid NOT NULL REFERENCES public.athletes(id) ON DELETE CASCADE,
    jersey_number integer CHECK (jersey_number IS NULL OR (jersey_number >= 0 AND jersey_number <= 999)),
    position text,
    is_captain boolean NOT NULL DEFAULT false,
    status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'injured')),
    joined_at timestamptz NOT NULL DEFAULT now(),
    left_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (team_id, athlete_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_team_member_jersey
    ON public.team_members (team_id, jersey_number)
    WHERE status = 'active' AND jersey_number IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_team_members_team ON public.team_members(team_id);
CREATE INDEX IF NOT EXISTS idx_team_members_athlete ON public.team_members(athlete_id);

-- Updated-at triggers
DROP TRIGGER IF EXISTS trg_coaches_updated ON public.coaches;
CREATE TRIGGER trg_coaches_updated
    BEFORE UPDATE ON public.coaches
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_team_members_updated ON public.team_members;
CREATE TRIGGER trg_team_members_updated
    BEFORE UPDATE ON public.team_members
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Backfill team_members from existing team_rosters idempotently
INSERT INTO public.team_members (team_id, athlete_id, jersey_number, position, status, joined_at)
SELECT tr.team_id, tr.athlete_id, tr.jersey_number, tr.role_in_team,
       CASE WHEN tr.is_active THEN 'active' ELSE 'inactive' END,
       tr.joined_at
FROM public.team_rosters tr
ON CONFLICT (team_id, athlete_id) DO NOTHING;

-- RLS Policies (Separate SELECT vs INSERT/UPDATE/DELETE to satisfy strict policies + coordinator access)
ALTER TABLE public.coaches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_coaches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_members ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "coaches_read_authenticated" ON public.coaches;
CREATE POLICY "coaches_read_authenticated" ON public.coaches
    FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "coaches_insert_staff" ON public.coaches;
CREATE POLICY "coaches_insert_staff" ON public.coaches
    FOR INSERT TO authenticated
    WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator'])));

DROP POLICY IF EXISTS "coaches_update_staff" ON public.coaches;
CREATE POLICY "coaches_update_staff" ON public.coaches
    FOR UPDATE TO authenticated
    USING ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator'])) OR profile_id = (SELECT auth.uid()))
    WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator'])) OR profile_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "coaches_delete_staff" ON public.coaches;
CREATE POLICY "coaches_delete_staff" ON public.coaches
    FOR DELETE TO authenticated
    USING ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator'])));

DROP POLICY IF EXISTS "team_coaches_read_authenticated" ON public.team_coaches;
CREATE POLICY "team_coaches_read_authenticated" ON public.team_coaches
    FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "team_coaches_insert_staff" ON public.team_coaches;
CREATE POLICY "team_coaches_insert_staff" ON public.team_coaches
    FOR INSERT TO authenticated
    WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator'])));

DROP POLICY IF EXISTS "team_coaches_update_staff" ON public.team_coaches;
CREATE POLICY "team_coaches_update_staff" ON public.team_coaches
    FOR UPDATE TO authenticated
    USING ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator'])))
    WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator'])));

DROP POLICY IF EXISTS "team_coaches_delete_staff" ON public.team_coaches;
CREATE POLICY "team_coaches_delete_staff" ON public.team_coaches
    FOR DELETE TO authenticated
    USING ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator'])));

DROP POLICY IF EXISTS "team_members_read_authenticated" ON public.team_members;
CREATE POLICY "team_members_read_authenticated" ON public.team_members
    FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "team_members_insert_staff" ON public.team_members;
CREATE POLICY "team_members_insert_staff" ON public.team_members
    FOR INSERT TO authenticated
    WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator'])));

DROP POLICY IF EXISTS "team_members_update_staff" ON public.team_members;
CREATE POLICY "team_members_update_staff" ON public.team_members
    FOR UPDATE TO authenticated
    USING ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator'])))
    WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator'])));

DROP POLICY IF EXISTS "team_members_delete_staff" ON public.team_members;
CREATE POLICY "team_members_delete_staff" ON public.team_members
    FOR DELETE TO authenticated
    USING ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator'])));

-- Expand existing sports, teams, athletes, rosters policies so sports_coordinator can write too
DROP POLICY IF EXISTS "athletes_admin_insert" ON public.athletes;
CREATE POLICY "athletes_admin_insert" ON public.athletes
    FOR INSERT TO authenticated
    WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator'])));

DROP POLICY IF EXISTS "athletes_admin_update" ON public.athletes;
CREATE POLICY "athletes_admin_update" ON public.athletes
    FOR UPDATE TO authenticated
    USING ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator','medical_staff'])))
    WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator','medical_staff'])));

DROP POLICY IF EXISTS "athletes_admin_delete" ON public.athletes;
CREATE POLICY "athletes_admin_delete" ON public.athletes
    FOR DELETE TO authenticated
    USING ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator'])));

DROP POLICY IF EXISTS "sports_admin_insert" ON public.sports;
CREATE POLICY "sports_admin_insert" ON public.sports
    FOR INSERT TO authenticated
    WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator'])));

DROP POLICY IF EXISTS "sports_admin_update" ON public.sports;
CREATE POLICY "sports_admin_update" ON public.sports
    FOR UPDATE TO authenticated
    USING ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator'])))
    WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator'])));

DROP POLICY IF EXISTS "sports_admin_delete" ON public.sports;
CREATE POLICY "sports_admin_delete" ON public.sports
    FOR DELETE TO authenticated
    USING ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator'])));

DROP POLICY IF EXISTS "teams_admin_insert" ON public.teams;
CREATE POLICY "teams_admin_insert" ON public.teams
    FOR INSERT TO authenticated
    WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator'])));

DROP POLICY IF EXISTS "teams_admin_update" ON public.teams;
CREATE POLICY "teams_admin_update" ON public.teams
    FOR UPDATE TO authenticated
    USING ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator'])))
    WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator'])));

DROP POLICY IF EXISTS "teams_admin_delete" ON public.teams;
CREATE POLICY "teams_admin_delete" ON public.teams
    FOR DELETE TO authenticated
    USING ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator'])));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.coaches, public.team_coaches, public.team_members TO authenticated;
