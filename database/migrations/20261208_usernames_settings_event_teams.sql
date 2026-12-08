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

-- 7. Remove ALL existing domain data so organizer starts completely fresh
DELETE FROM public.activity_logs;
DELETE FROM public.announcements;
DELETE FROM public.equipment_logs;
DELETE FROM public.equipment;
DELETE FROM public.player_statistics;
DELETE FROM public.attendance;
DELETE FROM public.match_participants;
DELETE FROM public.matches;
DELETE FROM public.tournament_registrations;
DELETE FROM public.team_rosters;
DELETE FROM public.teams;
DELETE FROM public.event_sports;
DELETE FROM public.tournaments;
DELETE FROM public.athletes;
DELETE FROM public.venues;
DELETE FROM public.sports;
