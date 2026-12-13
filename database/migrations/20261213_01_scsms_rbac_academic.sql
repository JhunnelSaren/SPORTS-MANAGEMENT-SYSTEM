-- ============================================================================
-- SC-SMS Migration 01: 7-Role RBAC, Permissions, Academic Years & Students
-- Additive & non-destructive (preserves existing profiles, tournaments, teams).
-- ============================================================================

-- 1. Normalized Role & Permission Tables
CREATE TABLE IF NOT EXISTS public.roles (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    code text UNIQUE NOT NULL,
    name text NOT NULL,
    description text,
    is_system boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.permissions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    code text UNIQUE NOT NULL,
    module text NOT NULL,
    action text NOT NULL,
    description text,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.role_permissions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    role_id uuid NOT NULL REFERENCES public.roles(id) ON DELETE CASCADE,
    permission_id uuid NOT NULL REFERENCES public.permissions(id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (role_id, permission_id)
);

CREATE INDEX IF NOT EXISTS idx_role_permissions_role ON public.role_permissions(role_id);
CREATE INDEX IF NOT EXISTS idx_role_permissions_perm ON public.role_permissions(permission_id);

-- 2. Seed 7 Canonical SC-SMS Roles
INSERT INTO public.roles (code, name, description, is_system) VALUES
    ('super_admin', 'Super Administrator', 'Full system access, user & permission management, system settings, and audit logs.', true),
    ('sports_coordinator', 'Sports Coordinator', 'Manages student-athletes, sports, teams, coaches, tournaments, schedules, result verification, and reports.', true),
    ('coach', 'Coach', 'Views assigned teams and athletes, manages training sessions, attendance, and performance statistics.', true),
    ('student_athlete', 'Student-Athlete', 'Views personal profile, team assignments, schedules, attendance, performance stats, and notices.', true),
    ('referee', 'Referee / Sports Official', 'Views assigned matches, submits draft match scores/results, and reviews match history.', true),
    ('equipment_manager', 'Equipment Manager', 'Manages equipment categories, stock levels, borrow/return/damage/missing transactions, and inventory reports.', true),
    ('medical_staff', 'Medical Staff', 'Manages confidential injury records, medical assessments, clearances, and return-to-play status.', true)
ON CONFLICT (code) DO UPDATE
    SET name = EXCLUDED.name,
        description = EXCLUDED.description;

-- 3. Seed Granular Permissions
INSERT INTO public.permissions (code, module, action, description) VALUES
    ('dashboard:view', 'dashboard', 'view', 'View system analytics dashboard'),
    ('athletes:read', 'athletes', 'read', 'View student-athlete directory and profiles'),
    ('athletes:write', 'athletes', 'write', 'Create, update, and archive student-athlete profiles'),
    ('sports:read', 'sports', 'read', 'View sports categories and team rosters'),
    ('sports:write', 'sports', 'write', 'Manage sports categories, teams, and rosters'),
    ('coaches:read', 'coaches', 'read', 'View coach directory and assignments'),
    ('coaches:write', 'coaches', 'write', 'Create, update, and assign coaches'),
    ('tournaments:read', 'tournaments', 'read', 'View events, tournaments, and brackets'),
    ('tournaments:write', 'tournaments', 'write', 'Manage events, tournaments, and brackets'),
    ('schedules:read', 'schedules', 'read', 'View game and training schedules'),
    ('schedules:write', 'schedules', 'write', 'Create, reschedule, and cancel game schedules'),
    ('training:write', 'schedules', 'training_write', 'Create and manage team training sessions'),
    ('results:submit', 'results', 'submit', 'Submit preliminary match scores and results'),
    ('results:verify', 'results', 'verify', 'Verify and publish official match results and standings'),
    ('performance:read', 'performance', 'read', 'View athlete performance statistics'),
    ('performance:write', 'performance', 'write', 'Record athlete performance statistics and achievements'),
    ('attendance:read', 'attendance', 'read', 'View training and competition attendance'),
    ('attendance:write', 'attendance', 'write', 'Record training and competition attendance'),
    ('equipment:read', 'equipment', 'read', 'View equipment inventory and availability'),
    ('equipment:write', 'equipment', 'write', 'Manage equipment inventory and stock transactions'),
    ('facilities:read', 'facilities', 'read', 'View sports facilities and reservations'),
    ('facilities:write', 'facilities', 'write', 'Manage facilities, reservations, and maintenance'),
    ('medical:read', 'medical', 'read', 'View confidential athlete injury records and clearances'),
    ('medical:write', 'medical', 'write', 'Record injuries, assessments, and return-to-play clearances'),
    ('announcements:read', 'announcements', 'read', 'View announcements and notifications'),
    ('announcements:write', 'announcements', 'write', 'Create and broadcast announcements'),
    ('reports:read', 'reports', 'read', 'View and export system reports (PDF / Excel / Print)'),
    ('reports:team', 'reports', 'team', 'View assigned team reports'),
    ('users:manage', 'users', 'manage', 'Manage user accounts, roles, and permissions'),
    ('audit:read', 'audit', 'read', 'View system audit logs'),
    ('settings:manage', 'settings', 'manage', 'Manage school & system settings')
ON CONFLICT (code) DO UPDATE
    SET module = EXCLUDED.module,
        action = EXCLUDED.action,
        description = EXCLUDED.description;

-- Assign default role permissions idempotently
WITH mapping(role_code, perm_code) AS (
    -- Super Admin gets everything
    SELECT 'super_admin', code FROM public.permissions
    UNION ALL
    -- Sports Coordinator
    SELECT 'sports_coordinator', p FROM unnest(ARRAY[
        'dashboard:view','athletes:read','athletes:write','sports:read','sports:write',
        'coaches:read','coaches:write','tournaments:read','tournaments:write',
        'schedules:read','schedules:write','training:write','results:submit','results:verify',
        'performance:read','performance:write','attendance:read','attendance:write',
        'equipment:read','facilities:read','facilities:write','announcements:read',
        'announcements:write','reports:read','reports:team'
    ]) AS p
    UNION ALL
    -- Coach
    SELECT 'coach', p FROM unnest(ARRAY[
        'dashboard:view','athletes:read','sports:read','coaches:read','tournaments:read',
        'schedules:read','training:write','performance:read','performance:write',
        'attendance:read','attendance:write','equipment:read','facilities:read',
        'announcements:read','reports:team'
    ]) AS p
    UNION ALL
    -- Student-Athlete
    SELECT 'student_athlete', p FROM unnest(ARRAY[
        'dashboard:view','athletes:read','sports:read','tournaments:read',
        'schedules:read','performance:read','attendance:read','facilities:read','announcements:read'
    ]) AS p
    UNION ALL
    -- Referee / Sports Official
    SELECT 'referee', p FROM unnest(ARRAY[
        'dashboard:view','sports:read','tournaments:read','schedules:read',
        'results:submit','facilities:read','announcements:read'
    ]) AS p
    UNION ALL
    -- Equipment Manager
    SELECT 'equipment_manager', p FROM unnest(ARRAY[
        'dashboard:view','sports:read','equipment:read','equipment:write',
        'facilities:read','announcements:read','reports:read'
    ]) AS p
    UNION ALL
    -- Medical Staff
    SELECT 'medical_staff', p FROM unnest(ARRAY[
        'dashboard:view','athletes:read','sports:read','schedules:read',
        'medical:read','medical:write','announcements:read'
    ]) AS p
)
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, perm.id
FROM mapping m
JOIN public.roles r ON r.code = m.role_code
JOIN public.permissions perm ON perm.code = m.perm_code
ON CONFLICT (role_id, permission_id) DO NOTHING;

-- 4. Expand public.profiles Role Constraint Non-Destructively
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_role_check;
ALTER TABLE public.profiles
    ADD CONSTRAINT profiles_role_check CHECK (
        role IN (
            'super_admin',
            'sports_coordinator',
            'coach',
            'student_athlete',
            'referee',
            'equipment_manager',
            'medical_staff',
            'admin',
            'scorekeeper',
            'athlete'
        )
    );

ALTER TABLE public.profiles
    ADD COLUMN IF NOT EXISTS role_id uuid REFERENCES public.roles(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_profiles_role_id ON public.profiles(role_id);

UPDATE public.profiles p
SET role_id = r.id
FROM public.roles r
WHERE p.role_id IS NULL
  AND r.code = CASE p.role
      WHEN 'admin' THEN 'super_admin'
      WHEN 'scorekeeper' THEN 'referee'
      WHEN 'athlete' THEN 'student_athlete'
      ELSE p.role
  END;

-- 5. Security Helper Functions in private schema
CREATE OR REPLACE FUNCTION private.normalized_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT CASE
        WHEN (SELECT auth.uid()) IS NULL THEN 'anon'
        ELSE COALESCE(
            (
                SELECT CASE
                    WHEN is_active = false THEN 'disabled'
                    WHEN role = 'admin' THEN 'super_admin'
                    WHEN role = 'athlete' THEN 'student_athlete'
                    WHEN role = 'scorekeeper' THEN 'referee'
                    ELSE role
                END
                FROM public.profiles
                WHERE id = (SELECT auth.uid())
            ),
            'student_athlete'
        )
    END;
$$;

CREATE OR REPLACE FUNCTION private.current_user_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT CASE
        WHEN (SELECT auth.uid()) IS NULL THEN 'anon'
        ELSE COALESCE(
            (
                SELECT CASE
                    WHEN is_active = false THEN 'disabled'
                    ELSE role
                END
                FROM public.profiles
                WHERE id = (SELECT auth.uid())
            ),
            'athlete'
        )
    END;
$$;

CREATE OR REPLACE FUNCTION private.has_any_role(p_roles text[])
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT (SELECT private.normalized_role()) = ANY(p_roles);
$$;

REVOKE ALL ON FUNCTION private.normalized_role() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.normalized_role() TO authenticated;
REVOKE ALL ON FUNCTION private.has_any_role(text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.has_any_role(text[]) TO authenticated;

CREATE OR REPLACE FUNCTION private.guard_profile_role_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF NEW.role IS DISTINCT FROM OLD.role THEN
        IF current_user NOT IN ('postgres', 'supabase_admin', 'service_role')
           AND current_setting('role', true) <> 'service_role'
           AND (SELECT private.normalized_role()) <> 'super_admin' THEN
            RAISE EXCEPTION 'Only administrators can change user roles.';
        END IF;
    END IF;
    SELECT id INTO NEW.role_id
    FROM public.roles
    WHERE code = CASE NEW.role
        WHEN 'admin' THEN 'super_admin'
        WHEN 'scorekeeper' THEN 'referee'
        WHEN 'athlete' THEN 'student_athlete'
        ELSE NEW.role
    END;
    NEW.updated_at := now();
    RETURN NEW;
END;
$$;

-- Update admin_create_user & admin_update_user & admin_delete_user to support both 7 SC-SMS roles & legacy 3 roles
CREATE OR REPLACE FUNCTION public.admin_create_user(
    p_username text,
    p_email text,
    p_password text,
    p_full_name text,
    p_role text DEFAULT 'student_athlete'::text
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
    v_role text := lower(trim(coalesce(p_role, 'student_athlete')));
    v_role_id uuid;
    v_uid uuid := gen_random_uuid();
    v_hash text;
    v_now timestamptz := now();
    v_profile jsonb;
BEGIN
    SELECT private.normalized_role() INTO caller_role;
    IF caller_role <> 'super_admin' THEN
        RAISE EXCEPTION 'Administrator privileges required.' USING ERRCODE = '42501';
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
    IF v_role NOT IN (
        'super_admin','sports_coordinator','coach','student_athlete','referee','equipment_manager','medical_staff',
        'admin','scorekeeper','athlete'
    ) THEN
        RAISE EXCEPTION 'Unsupported user role: %', v_role;
    END IF;

    SELECT id INTO v_role_id
    FROM public.roles
    WHERE code = CASE v_role
        WHEN 'admin' THEN 'super_admin'
        WHEN 'scorekeeper' THEN 'referee'
        WHEN 'athlete' THEN 'student_athlete'
        ELSE v_role
    END;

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
        jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', v_role),
        jsonb_build_object('username', v_username, 'full_name', v_name),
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

    INSERT INTO public.profiles (id, email, username, full_name, role, role_id, is_active, created_at, updated_at)
    VALUES (v_uid, v_email, v_username, v_name, v_role, v_role_id, true, v_now, v_now)
    ON CONFLICT (id) DO UPDATE
        SET username = EXCLUDED.username,
            full_name = EXCLUDED.full_name,
            role = EXCLUDED.role,
            role_id = EXCLUDED.role_id,
            is_active = true,
            updated_at = v_now;

    SELECT jsonb_build_object(
        'id', id,
        'username', username,
        'email', email,
        'full_name', full_name,
        'role', role,
        'role_id', role_id,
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

CREATE OR REPLACE FUNCTION public.admin_update_user(
    p_user_id uuid,
    p_username text DEFAULT NULL::text,
    p_full_name text DEFAULT NULL::text,
    p_role text DEFAULT NULL::text,
    p_is_active boolean DEFAULT NULL::boolean,
    p_new_password text DEFAULT NULL::text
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
    v_role_id uuid;
    v_profile jsonb;
BEGIN
    SELECT private.normalized_role() INTO caller_role;
    IF caller_role <> 'super_admin' THEN
        RAISE EXCEPTION 'Administrator privileges required.' USING ERRCODE = '42501';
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
    IF v_role NOT IN (
        'super_admin','sports_coordinator','coach','student_athlete','referee','equipment_manager','medical_staff',
        'admin','scorekeeper','athlete'
    ) THEN
        RAISE EXCEPTION 'Unsupported user role: %', v_role;
    END IF;
    IF p_user_id = caller_id AND (v_role NOT IN ('super_admin','admin') OR NOT v_active) THEN
        RAISE EXCEPTION 'You cannot demote or deactivate your own admin account.';
    END IF;
    IF EXISTS (SELECT 1 FROM public.profiles WHERE lower(username) = v_username AND id <> p_user_id) THEN
        RAISE EXCEPTION 'Username "%" is already taken.', v_username USING ERRCODE = '23505';
    END IF;
    IF p_new_password IS NOT NULL AND length(trim(p_new_password)) > 0 AND length(p_new_password) < 6 THEN
        RAISE EXCEPTION 'New password must be at least 6 characters.';
    END IF;

    SELECT id INTO v_role_id
    FROM public.roles
    WHERE code = CASE v_role
        WHEN 'admin' THEN 'super_admin'
        WHEN 'scorekeeper' THEN 'referee'
        WHEN 'athlete' THEN 'student_athlete'
        ELSE v_role
    END;

    UPDATE public.profiles
    SET username = v_username,
        full_name = v_name,
        role = v_role,
        role_id = v_role_id,
        is_active = v_active,
        updated_at = now()
    WHERE id = p_user_id;

    UPDATE auth.users
    SET raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || jsonb_build_object('role', v_role),
        raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb) || jsonb_build_object('username', v_username, 'full_name', v_name),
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
        'role_id', role_id,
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
    SELECT private.normalized_role() INTO caller_role;
    IF caller_role <> 'super_admin' THEN
        RAISE EXCEPTION 'Administrator privileges required.' USING ERRCODE = '42501';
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

-- 6. Academic Tables
CREATE TABLE IF NOT EXISTS public.academic_years (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL,
    semester text NOT NULL DEFAULT '1st Semester',
    start_date date NOT NULL,
    end_date date NOT NULL,
    is_current boolean NOT NULL DEFAULT false,
    is_archived boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK (end_date >= start_date),
    UNIQUE (name, semester)
);

CREATE TABLE IF NOT EXISTS public.students (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id_number text UNIQUE NOT NULL,
    first_name text NOT NULL,
    last_name text NOT NULL,
    course text,
    year_level text,
    section text,
    date_of_birth date,
    gender text DEFAULT 'Open',
    contact_number text,
    email text,
    emergency_contact_name text,
    emergency_contact_phone text,
    is_archived boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_students_name ON public.students(last_name, first_name);
CREATE INDEX IF NOT EXISTS idx_students_course ON public.students(course, year_level);

-- Update Profiles policies cleanly for Super Admin + Self
DROP POLICY IF EXISTS "profiles_read_authenticated" ON public.profiles;
CREATE POLICY "profiles_read_authenticated" ON public.profiles
    FOR SELECT TO authenticated
    USING (
        id = (SELECT auth.uid())
        OR (SELECT private.has_any_role(ARRAY['super_admin', 'sports_coordinator']))
    );

DROP POLICY IF EXISTS "profiles_update_self_or_admin" ON public.profiles;
CREATE POLICY "profiles_update_self_or_admin" ON public.profiles
    FOR UPDATE TO authenticated
    USING (
        id = (SELECT auth.uid())
        OR (SELECT private.has_any_role(ARRAY['super_admin']))
    )
    WITH CHECK (
        id = (SELECT auth.uid())
        OR (SELECT private.has_any_role(ARRAY['super_admin']))
    );

-- RLS for roles, permissions, role_permissions, academic_years, students
ALTER TABLE public.roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academic_years ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.students ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "roles_read_authenticated" ON public.roles;
CREATE POLICY "roles_read_authenticated" ON public.roles
    FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "permissions_read_authenticated" ON public.permissions;
CREATE POLICY "permissions_read_authenticated" ON public.permissions
    FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "role_permissions_read_authenticated" ON public.role_permissions;
CREATE POLICY "role_permissions_read_authenticated" ON public.role_permissions
    FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "role_permissions_admin_insert" ON public.role_permissions;
CREATE POLICY "role_permissions_admin_insert" ON public.role_permissions
    FOR INSERT TO authenticated
    WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin'])));

DROP POLICY IF EXISTS "role_permissions_admin_update" ON public.role_permissions;
CREATE POLICY "role_permissions_admin_update" ON public.role_permissions
    FOR UPDATE TO authenticated
    USING ((SELECT private.has_any_role(ARRAY['super_admin'])))
    WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin'])));

DROP POLICY IF EXISTS "role_permissions_admin_delete" ON public.role_permissions;
CREATE POLICY "role_permissions_admin_delete" ON public.role_permissions
    FOR DELETE TO authenticated
    USING ((SELECT private.has_any_role(ARRAY['super_admin'])));

DROP POLICY IF EXISTS "academic_years_read_authenticated" ON public.academic_years;
CREATE POLICY "academic_years_read_authenticated" ON public.academic_years
    FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "academic_years_admin_insert" ON public.academic_years;
CREATE POLICY "academic_years_admin_insert" ON public.academic_years
    FOR INSERT TO authenticated
    WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator'])));

DROP POLICY IF EXISTS "academic_years_admin_update" ON public.academic_years;
CREATE POLICY "academic_years_admin_update" ON public.academic_years
    FOR UPDATE TO authenticated
    USING ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator'])))
    WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator'])));

DROP POLICY IF EXISTS "academic_years_admin_delete" ON public.academic_years;
CREATE POLICY "academic_years_admin_delete" ON public.academic_years
    FOR DELETE TO authenticated
    USING ((SELECT private.has_any_role(ARRAY['super_admin'])));

DROP POLICY IF EXISTS "students_read_staff" ON public.students;
CREATE POLICY "students_read_staff" ON public.students
    FOR SELECT TO authenticated
    USING ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator','coach','medical_staff'])));

DROP POLICY IF EXISTS "students_insert_coord" ON public.students;
CREATE POLICY "students_insert_coord" ON public.students
    FOR INSERT TO authenticated
    WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator'])));

DROP POLICY IF EXISTS "students_update_coord" ON public.students;
CREATE POLICY "students_update_coord" ON public.students
    FOR UPDATE TO authenticated
    USING ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator'])))
    WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator'])));

DROP POLICY IF EXISTS "students_delete_coord" ON public.students;
CREATE POLICY "students_delete_coord" ON public.students
    FOR DELETE TO authenticated
    USING ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator'])));

DROP TRIGGER IF EXISTS trg_academic_years_updated ON public.academic_years;
CREATE TRIGGER trg_academic_years_updated
    BEFORE UPDATE ON public.academic_years
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_students_updated ON public.students;
CREATE TRIGGER trg_students_updated
    BEFORE UPDATE ON public.students
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

GRANT SELECT ON public.roles, public.permissions, public.role_permissions, public.academic_years, public.students TO authenticated;
GRANT INSERT, UPDATE, DELETE ON public.role_permissions, public.academic_years, public.students TO authenticated;
