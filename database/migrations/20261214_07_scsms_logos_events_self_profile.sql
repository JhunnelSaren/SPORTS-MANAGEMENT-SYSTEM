-- ============================================================================
-- SC-SMS Migration 07: Team Logos, Self-Profile Edits & Scoped Storage Policies
-- ============================================================================

-- 1. Storage policies for sports-media bucket (Team Logos + Athlete Self Avatar + School Logos)
DROP POLICY IF EXISTS "sports_media_staff_upload" ON storage.objects;
CREATE POLICY "sports_media_staff_upload" ON storage.objects
    FOR INSERT TO authenticated
    WITH CHECK (
        bucket_id = 'sports-media'
        AND (
            (SELECT private.has_any_role(ARRAY['super_admin', 'sports_coordinator', 'coach']))
            OR (name LIKE ('athletes/' || (SELECT auth.uid())::text || '/%'))
        )
    );

DROP POLICY IF EXISTS "sports_media_staff_update" ON storage.objects;
CREATE POLICY "sports_media_staff_update" ON storage.objects
    FOR UPDATE TO authenticated
    USING (
        bucket_id = 'sports-media'
        AND (
            (SELECT private.has_any_role(ARRAY['super_admin', 'sports_coordinator', 'coach']))
            OR (name LIKE ('athletes/' || (SELECT auth.uid())::text || '/%'))
            OR owner = (SELECT auth.uid())
        )
    )
    WITH CHECK (
        bucket_id = 'sports-media'
        AND (
            (SELECT private.has_any_role(ARRAY['super_admin', 'sports_coordinator', 'coach']))
            OR (name LIKE ('athletes/' || (SELECT auth.uid())::text || '/%'))
            OR owner = (SELECT auth.uid())
        )
    );

DROP POLICY IF EXISTS "sports_media_admin_delete" ON storage.objects;
CREATE POLICY "sports_media_admin_delete" ON storage.objects
    FOR DELETE TO authenticated
    USING (
        bucket_id = 'sports-media'
        AND (
            (SELECT private.has_any_role(ARRAY['super_admin', 'sports_coordinator']))
            OR owner = (SELECT auth.uid())
        )
    );

-- 2. Allow student-athletes to insert & update strictly their own linked athletes row
DROP POLICY IF EXISTS "athletes_self_insert" ON public.athletes;
CREATE POLICY "athletes_self_insert" ON public.athletes
    FOR INSERT TO authenticated
    WITH CHECK (
        (SELECT private.has_any_role(ARRAY['super_admin', 'sports_coordinator']))
        OR (
            (SELECT private.has_any_role(ARRAY['student_athlete']))
            AND profile_id = (SELECT auth.uid())
        )
    );

DROP POLICY IF EXISTS "athletes_admin_insert" ON public.athletes;

DROP POLICY IF EXISTS "athletes_self_or_staff_update" ON public.athletes;
DROP POLICY IF EXISTS "athletes_admin_update" ON public.athletes;
CREATE POLICY "athletes_self_or_staff_update" ON public.athletes
    FOR UPDATE TO authenticated
    USING (
        (SELECT private.has_any_role(ARRAY['super_admin', 'sports_coordinator', 'medical_staff']))
        OR (
            (SELECT private.has_any_role(ARRAY['student_athlete']))
            AND profile_id = (SELECT auth.uid())
        )
    )
    WITH CHECK (
        (SELECT private.has_any_role(ARRAY['super_admin', 'sports_coordinator', 'medical_staff']))
        OR (
            (SELECT private.has_any_role(ARRAY['student_athlete']))
            AND profile_id = (SELECT auth.uid())
        )
    );

-- 3. Allow athletes to manage their own students record when updating self profile
DROP POLICY IF EXISTS "students_insert_coord" ON public.students;
CREATE POLICY "students_insert_coord" ON public.students
    FOR INSERT TO authenticated
    WITH CHECK (
        (SELECT private.has_any_role(ARRAY['super_admin', 'sports_coordinator', 'student_athlete']))
    );

DROP POLICY IF EXISTS "students_update_coord" ON public.students;
CREATE POLICY "students_update_coord" ON public.students
    FOR UPDATE TO authenticated
    USING (
        (SELECT private.has_any_role(ARRAY['super_admin', 'sports_coordinator']))
        OR EXISTS (
            SELECT 1 FROM public.athletes a
            WHERE a.student_record_id = students.id
              AND a.profile_id = (SELECT auth.uid())
        )
    )
    WITH CHECK (
        (SELECT private.has_any_role(ARRAY['super_admin', 'sports_coordinator']))
        OR EXISTS (
            SELECT 1 FROM public.athletes a
            WHERE a.student_record_id = students.id
              AND a.profile_id = (SELECT auth.uid())
        )
    );

-- 4. Optional per-event sport bracket format override in event_sports
ALTER TABLE public.event_sports
    ADD COLUMN IF NOT EXISTS bracket_format text DEFAULT 'SINGLE_ELIMINATION';
