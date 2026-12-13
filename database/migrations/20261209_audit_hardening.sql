-- ============================================================================
-- Migration: Audit Hardening — Duplicate Jersey Prevention, Self-Signup RBAC
-- Hardening, and Least-Privilege Profiles Read Policy.
-- Safe to run multiple times (idempotent).
-- ============================================================================

-- 1. Enforce unique active jersey numbers within a team (when assigned)
CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_active_team_jersey
    ON public.team_rosters (team_id, jersey_number)
    WHERE is_active = true AND jersey_number IS NOT NULL;

-- 2. Harden public self-signup trigger so public registrations cannot
-- escalate privileges via user-editable raw_user_meta_data.
-- Admins still create/promote Scorekeeper or Admin accounts via
-- public.admin_create_user() / public.admin_update_user().
CREATE OR REPLACE FUNCTION private.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    assigned_role text := 'athlete';
    display_name text;
    base_username text;
    final_username text;
    suffix int := 1;
BEGIN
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
    VALUES (new.id, coalesce(new.email, ''), final_username, display_name, assigned_role, true)
    ON CONFLICT (id) DO UPDATE
        SET email = EXCLUDED.email,
            full_name = EXCLUDED.full_name,
            updated_at = now();

    RETURN new;
END;
$$;

-- 3. Restrict direct profile enumeration to own profile or Admins
DROP POLICY IF EXISTS "profiles_read_authenticated" ON public.profiles;
CREATE POLICY "profiles_read_authenticated" ON public.profiles
    FOR SELECT TO authenticated
    USING (id = (SELECT auth.uid()) OR private.current_user_role() = 'admin');

-- 4. Align register_description default with Athlete-only public signup
ALTER TABLE public.site_settings
    ALTER COLUMN register_description SET DEFAULT 'Register with a username and email to join as an Athlete / Viewer.';

UPDATE public.site_settings
SET register_description = 'Register with a username and email to join as an Athlete / Viewer.'
WHERE id = 'login_page'
  AND register_description = 'Register with a username and email to join as an Athlete, Scorekeeper, or Organizer.';
