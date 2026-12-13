-- SC-SMS Migration 08: Enforce single System Administrator & add Team/Sport Points Ledger
-- Keeps jhunnelsaren10 (jhunnelsaren10@gmail.com) as sole Admin, removes duplicate admin@sportsportal.com,
-- adds partial unique index + RPC guards for 1 Admin, creates public.team_points with RLS & indexes,
-- and enables Scorekeeper quick-match insert on public.matches.

-- 1. Ensure jhunnelsaren10 has proper super_admin role_id link & remove duplicate seeded admin account
DO $$
DECLARE
  v_admin_role_id uuid;
BEGIN
  SELECT id INTO v_admin_role_id FROM public.roles WHERE code = 'super_admin' LIMIT 1;

  UPDATE public.profiles
  SET role_id = COALESCE(role_id, v_admin_role_id),
      is_active = true
  WHERE id = 'a9ab93db-5de5-4ea4-9e50-25274fe3371c';

  -- Remove duplicate admin@sportsportal.com cleanly
  DELETE FROM auth.users WHERE id = '4f4c9912-e4db-4141-b96e-de0a45028e24';
  DELETE FROM public.profiles WHERE id = '4f4c9912-e4db-4141-b96e-de0a45028e24';
END $$;

-- 2. Database-level single-admin guarantee: at most 1 row in public.profiles with role 'admin' or 'super_admin'
CREATE UNIQUE INDEX IF NOT EXISTS uq_single_system_admin
  ON public.profiles ((1))
  WHERE lower(role) IN ('admin', 'super_admin');

-- 3. Update admin_create_user & admin_update_user RPCs to reject creating or promoting a 2nd admin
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
SET search_path TO ''
AS $function$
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

    IF v_role IN ('admin', 'super_admin') AND EXISTS (
        SELECT 1 FROM public.profiles WHERE lower(role) IN ('admin', 'super_admin')
    ) THEN
        RAISE EXCEPTION 'Only one System Administrator account is allowed.' USING ERRCODE = '23505';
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
$function$;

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
SET search_path TO ''
AS $function$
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
    IF v_role IN ('admin', 'super_admin') AND EXISTS (
        SELECT 1 FROM public.profiles WHERE lower(role) IN ('admin', 'super_admin') AND id <> p_user_id
    ) THEN
        RAISE EXCEPTION 'Only one System Administrator account is allowed.' USING ERRCODE = '23505';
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
$function$;

-- 4. Direct Team & Sport Points Ledger
CREATE OR REPLACE FUNCTION public.scsms_touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$function$;

CREATE TABLE IF NOT EXISTS public.team_points (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id uuid NOT NULL REFERENCES public.tournaments(id) ON DELETE CASCADE,
  sport_id uuid NOT NULL REFERENCES public.sports(id) ON DELETE CASCADE,
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  points integer NOT NULL,
  category text NOT NULL DEFAULT 'Game Points',
  notes text,
  verification_status text NOT NULL DEFAULT 'live'
    CHECK (verification_status IN ('live', 'pending', 'verified', 'disputed')),
  awarded_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  verified_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_team_points_tournament ON public.team_points(tournament_id);
CREATE INDEX IF NOT EXISTS idx_team_points_sport ON public.team_points(sport_id);
CREATE INDEX IF NOT EXISTS idx_team_points_team ON public.team_points(team_id);
CREATE INDEX IF NOT EXISTS idx_team_points_awarded_by ON public.team_points(awarded_by);
CREATE INDEX IF NOT EXISTS idx_team_points_verified_by ON public.team_points(verified_by);

DROP TRIGGER IF EXISTS trg_team_points_updated_at ON public.team_points;
CREATE TRIGGER trg_team_points_updated_at
  BEFORE UPDATE ON public.team_points
  FOR EACH ROW
  EXECUTE FUNCTION public.scsms_touch_updated_at();

ALTER TABLE public.team_points ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS team_points_read_all ON public.team_points;
CREATE POLICY team_points_read_all ON public.team_points
  FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS team_points_insert_scorer ON public.team_points;
CREATE POLICY team_points_insert_scorer ON public.team_points
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin', 'sports_coordinator', 'referee'])));

DROP POLICY IF EXISTS team_points_update_scorer ON public.team_points;
CREATE POLICY team_points_update_scorer ON public.team_points
  FOR UPDATE TO authenticated
  USING ((SELECT private.has_any_role(ARRAY['super_admin', 'sports_coordinator', 'referee'])))
  WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin', 'sports_coordinator', 'referee'])));

DROP POLICY IF EXISTS team_points_delete_admin ON public.team_points;
CREATE POLICY team_points_delete_admin ON public.team_points
  FOR DELETE TO authenticated
  USING ((SELECT private.has_any_role(ARRAY['super_admin', 'sports_coordinator'])));

-- 5. Allow Scorekeeper (referee) to record quick match entries cleanly in matches
DROP POLICY IF EXISTS matches_admin_insert ON public.matches;
CREATE POLICY matches_admin_insert ON public.matches
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin', 'sports_coordinator', 'referee'])));
