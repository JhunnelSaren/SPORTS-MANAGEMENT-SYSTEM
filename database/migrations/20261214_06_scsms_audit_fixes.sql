-- ============================================================================
-- SC-SMS Migration 06: Senior Audit Fixes (RLS Policy Alignment + Missing Index)
-- ============================================================================

-- 1. Fix missing covering index flagged by Supabase Performance Advisor
CREATE INDEX IF NOT EXISTS idx_training_sessions_created_by
    ON public.training_sessions(created_by);

-- 2. Align legacy admin-only RLS policies to canonical 7-role RBAC helpers
--    (Fixes 42501 RLS rejections when sports_coordinator or super_admin manages teams/tournaments/rosters)

DROP POLICY IF EXISTS "event_sports_admin_insert" ON public.event_sports;
CREATE POLICY "event_sports_admin_insert" ON public.event_sports
    FOR INSERT TO authenticated
    WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin', 'sports_coordinator'])));

DROP POLICY IF EXISTS "event_sports_admin_delete" ON public.event_sports;
CREATE POLICY "event_sports_admin_delete" ON public.event_sports
    FOR DELETE TO authenticated
    USING ((SELECT private.has_any_role(ARRAY['super_admin', 'sports_coordinator'])));

DROP POLICY IF EXISTS "rosters_admin_insert" ON public.team_rosters;
CREATE POLICY "rosters_admin_insert" ON public.team_rosters
    FOR INSERT TO authenticated
    WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin', 'sports_coordinator'])));

DROP POLICY IF EXISTS "rosters_admin_update" ON public.team_rosters;
CREATE POLICY "rosters_admin_update" ON public.team_rosters
    FOR UPDATE TO authenticated
    USING ((SELECT private.has_any_role(ARRAY['super_admin', 'sports_coordinator'])))
    WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin', 'sports_coordinator'])));

DROP POLICY IF EXISTS "rosters_admin_delete" ON public.team_rosters;
CREATE POLICY "rosters_admin_delete" ON public.team_rosters
    FOR DELETE TO authenticated
    USING ((SELECT private.has_any_role(ARRAY['super_admin', 'sports_coordinator'])));

DROP POLICY IF EXISTS "registrations_admin_insert" ON public.tournament_registrations;
CREATE POLICY "registrations_admin_insert" ON public.tournament_registrations
    FOR INSERT TO authenticated
    WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin', 'sports_coordinator'])));

DROP POLICY IF EXISTS "registrations_admin_update" ON public.tournament_registrations;
CREATE POLICY "registrations_admin_update" ON public.tournament_registrations
    FOR UPDATE TO authenticated
    USING ((SELECT private.has_any_role(ARRAY['super_admin', 'sports_coordinator'])))
    WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin', 'sports_coordinator'])));

DROP POLICY IF EXISTS "registrations_admin_delete" ON public.tournament_registrations;
CREATE POLICY "registrations_admin_delete" ON public.tournament_registrations
    FOR DELETE TO authenticated
    USING ((SELECT private.has_any_role(ARRAY['super_admin', 'sports_coordinator'])));

DROP POLICY IF EXISTS "match_participants_admin_insert" ON public.match_participants;
CREATE POLICY "match_participants_admin_insert" ON public.match_participants
    FOR INSERT TO authenticated
    WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin', 'sports_coordinator', 'referee'])));

DROP POLICY IF EXISTS "match_participants_admin_scorekeeper_update" ON public.match_participants;
CREATE POLICY "match_participants_admin_scorekeeper_update" ON public.match_participants
    FOR UPDATE TO authenticated
    USING ((SELECT private.has_any_role(ARRAY['super_admin', 'sports_coordinator', 'referee'])))
    WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin', 'sports_coordinator', 'referee'])));

DROP POLICY IF EXISTS "match_participants_admin_delete" ON public.match_participants;
CREATE POLICY "match_participants_admin_delete" ON public.match_participants
    FOR DELETE TO authenticated
    USING ((SELECT private.has_any_role(ARRAY['super_admin', 'sports_coordinator'])));

DROP POLICY IF EXISTS "player_stats_staff_insert" ON public.player_statistics;
CREATE POLICY "player_stats_staff_insert" ON public.player_statistics
    FOR INSERT TO authenticated
    WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin', 'sports_coordinator', 'coach', 'referee'])));

DROP POLICY IF EXISTS "player_stats_staff_update" ON public.player_statistics;
CREATE POLICY "player_stats_staff_update" ON public.player_statistics
    FOR UPDATE TO authenticated
    USING ((SELECT private.has_any_role(ARRAY['super_admin', 'sports_coordinator', 'coach', 'referee'])))
    WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin', 'sports_coordinator', 'coach', 'referee'])));

DROP POLICY IF EXISTS "player_stats_admin_delete" ON public.player_statistics;
CREATE POLICY "player_stats_admin_delete" ON public.player_statistics
    FOR DELETE TO authenticated
    USING ((SELECT private.has_any_role(ARRAY['super_admin', 'sports_coordinator'])));

DROP POLICY IF EXISTS "equipment_logs_staff_insert" ON public.equipment_logs;
CREATE POLICY "equipment_logs_staff_insert" ON public.equipment_logs
    FOR INSERT TO authenticated
    WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin', 'equipment_manager', 'sports_coordinator'])));

DROP POLICY IF EXISTS "activity_logs_read_admin" ON public.activity_logs;
CREATE POLICY "activity_logs_read_admin" ON public.activity_logs
    FOR SELECT TO authenticated
    USING ((SELECT private.has_any_role(ARRAY['super_admin'])));

DROP POLICY IF EXISTS "activity_logs_insert_authenticated" ON public.activity_logs;
CREATE POLICY "activity_logs_insert_authenticated" ON public.activity_logs
    FOR INSERT TO authenticated
    WITH CHECK ((SELECT auth.uid()) IS NOT NULL);

DROP POLICY IF EXISTS "site_settings_admin_insert" ON public.site_settings;
CREATE POLICY "site_settings_admin_insert" ON public.site_settings
    FOR INSERT TO authenticated
    WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin'])));

DROP POLICY IF EXISTS "site_settings_admin_update" ON public.site_settings;
CREATE POLICY "site_settings_admin_update" ON public.site_settings
    FOR UPDATE TO authenticated
    USING ((SELECT private.has_any_role(ARRAY['super_admin'])))
    WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin'])));

DROP POLICY IF EXISTS "site_settings_admin_delete" ON public.site_settings;
CREATE POLICY "site_settings_admin_delete" ON public.site_settings
    FOR DELETE TO authenticated
    USING ((SELECT private.has_any_role(ARRAY['super_admin'])));

DROP POLICY IF EXISTS "athletes_read_authenticated" ON public.athletes;
CREATE POLICY "athletes_read_authenticated" ON public.athletes
    FOR SELECT TO authenticated
    USING (
        (SELECT private.has_any_role(ARRAY['super_admin', 'sports_coordinator', 'coach', 'medical_staff', 'student_athlete', 'referee', 'equipment_manager']))
    );
