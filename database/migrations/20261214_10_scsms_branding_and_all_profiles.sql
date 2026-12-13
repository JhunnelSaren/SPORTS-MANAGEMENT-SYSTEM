-- SC-SMS Migration 10: Admin-editable Login & Dashboard branding + Profile photos for ALL users + Admin login alias
-- 1. Extend system_settings with login_logo_url, login_heading, login_description, dashboard_header_label
ALTER TABLE public.system_settings
  ADD COLUMN IF NOT EXISTS login_logo_url text,
  ADD COLUMN IF NOT EXISTS login_heading text NOT NULL DEFAULT 'PLEASE LOG IN',
  ADD COLUMN IF NOT EXISTS login_description text NOT NULL DEFAULT 'School & College Sports Portal — Sign in with your institutional credentials.',
  ADD COLUMN IF NOT EXISTS dashboard_header_label text NOT NULL DEFAULT 'SC-SMS';

UPDATE public.system_settings
SET login_heading = COALESCE(NULLIF(trim(login_heading), ''), 'PLEASE LOG IN'),
    login_description = COALESCE(NULLIF(trim(login_description), ''), 'School & College Sports Portal — Sign in with your institutional credentials.'),
    dashboard_header_label = COALESCE(NULLIF(trim(dashboard_header_label), ''), 'SC-SMS')
WHERE id = 'default';

-- 2. Public read-only branding RPC for Login Page (non-sensitive identity fields only)
CREATE OR REPLACE FUNCTION public.get_public_branding()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT COALESCE(
    (
      SELECT jsonb_build_object(
        'school_name', school_name,
        'system_name', system_name,
        'school_logo_url', school_logo_url,
        'login_logo_url', login_logo_url,
        'login_heading', login_heading,
        'login_description', login_description,
        'dashboard_header_label', dashboard_header_label,
        'primary_color', primary_color,
        'secondary_color', secondary_color,
        'accent_color', accent_color
      )
      FROM public.system_settings
      WHERE id = 'default'
      LIMIT 1
    ),
    jsonb_build_object(
      'school_name', 'School / College Sports Department',
      'system_name', 'SC-SMS Sports Management System',
      'school_logo_url', null,
      'login_logo_url', null,
      'login_heading', 'PLEASE LOG IN',
      'login_description', 'School & College Sports Portal — Sign in with your institutional credentials.',
      'dashboard_header_label', 'SC-SMS',
      'primary_color', '#142B4A',
      'secondary_color', '#2563EB',
      'accent_color', '#F59E0B'
    )
  );
$function$;

REVOKE ALL ON FUNCTION public.get_public_branding() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_branding() TO anon, authenticated;

-- 3. Update resolve_login_email so 'admin' seamlessly resolves to the sole active Administrator account
CREATE OR REPLACE FUNCTION public.resolve_login_email(p_identifier text)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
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

    IF NOT FOUND AND cleaned = 'admin' THEN
        SELECT email, is_active INTO rec
        FROM public.profiles
        WHERE lower(role) IN ('admin', 'super_admin')
        LIMIT 1;
    END IF;

    IF NOT FOUND THEN
        RETURN NULL;
    END IF;

    IF NOT coalesce(rec.is_active, true) THEN
        RAISE EXCEPTION 'ACCOUNT_DISABLED: This account has been deactivated by an administrator.';
    END IF;

    RETURN rec.email;
END;
$function$;

-- 4. Allow ALL authenticated users (Admin, Scorekeeper, Coordinator, Coach, Athlete, Equipment, Medical)
--    to upload and update their own profile photo under avatars/<auth.uid()>/... or athletes/<auth.uid()>/...
DROP POLICY IF EXISTS sports_media_staff_upload ON storage.objects;
CREATE POLICY sports_media_staff_upload ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'sports-media'
    AND (
      (SELECT private.has_any_role(ARRAY['super_admin', 'sports_coordinator', 'coach']))
      OR name LIKE ('avatars/' || (SELECT auth.uid())::text || '/%')
      OR name LIKE ('athletes/' || (SELECT auth.uid())::text || '/%')
    )
  );

DROP POLICY IF EXISTS sports_media_staff_update ON storage.objects;
CREATE POLICY sports_media_staff_update ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'sports-media'
    AND (
      (SELECT private.has_any_role(ARRAY['super_admin', 'sports_coordinator', 'coach']))
      OR name LIKE ('avatars/' || (SELECT auth.uid())::text || '/%')
      OR name LIKE ('athletes/' || (SELECT auth.uid())::text || '/%')
      OR owner = (SELECT auth.uid())
    )
  )
  WITH CHECK (
    bucket_id = 'sports-media'
    AND (
      (SELECT private.has_any_role(ARRAY['super_admin', 'sports_coordinator', 'coach']))
      OR name LIKE ('avatars/' || (SELECT auth.uid())::text || '/%')
      OR name LIKE ('athletes/' || (SELECT auth.uid())::text || '/%')
      OR owner = (SELECT auth.uid())
    )
  );
