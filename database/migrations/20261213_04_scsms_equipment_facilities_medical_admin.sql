-- ============================================================================
-- SC-SMS Migration 04: Equipment Ledger, Facilities, Strictly Restricted
-- Medical & Injury Records, Notifications, Audit Logs & System Settings
-- ============================================================================

-- 1. Equipment Categories & Transactions
CREATE TABLE IF NOT EXISTS public.equipment_categories (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text UNIQUE NOT NULL,
    description text,
    created_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.equipment_categories (name, description) VALUES
    ('Balls', 'Game & practice balls across court and field sports'),
    ('Nets & Goals', 'Court nets, goals, posts, and boundary gear'),
    ('Apparel & Uniforms', 'Jerseys, bibs, pinnies, and footwear'),
    ('Protective Gear', 'Guards, helmets, mats, and pads'),
    ('Timing & Officiating', 'Stopwatches, whistles, scoreboards, and flags'),
    ('Medical & First Aid', 'First aid kits, ice packs, and recovery gear')
ON CONFLICT (name) DO NOTHING;

ALTER TABLE public.equipment
    ADD COLUMN IF NOT EXISTS category_id uuid REFERENCES public.equipment_categories(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS damaged_quantity integer NOT NULL DEFAULT 0 CHECK (damaged_quantity >= 0),
    ADD COLUMN IF NOT EXISTS missing_quantity integer NOT NULL DEFAULT 0 CHECK (missing_quantity >= 0),
    ADD COLUMN IF NOT EXISTS serial_prefix text,
    ADD COLUMN IF NOT EXISTS is_archived boolean NOT NULL DEFAULT false;

ALTER TABLE public.equipment DROP CONSTRAINT IF EXISTS equipment_status_check;
ALTER TABLE public.equipment
    ADD CONSTRAINT equipment_status_check CHECK (
        status IN ('available', 'checked_out', 'maintenance', 'damaged', 'low_stock')
    );

CREATE TABLE IF NOT EXISTS public.equipment_transactions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    equipment_id uuid NOT NULL REFERENCES public.equipment(id) ON DELETE CASCADE,
    transaction_type text NOT NULL CHECK (transaction_type IN ('borrow', 'return', 'damage', 'missing', 'restock', 'repair')),
    quantity integer NOT NULL CHECK (quantity > 0),
    borrower_profile_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    team_id uuid REFERENCES public.teams(id) ON DELETE SET NULL,
    coach_id uuid REFERENCES public.coaches(id) ON DELETE SET NULL,
    borrower_name text,
    expected_return_date date,
    returned_at timestamptz,
    condition_notes text,
    recorded_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_eq_tx_equipment ON public.equipment_transactions(equipment_id, created_at DESC);

-- 2. Facilities: Venues, Reservations & Maintenance
ALTER TABLE public.venues
    ADD COLUMN IF NOT EXISTS surface_type text DEFAULT 'Hardwood',
    ADD COLUMN IF NOT EXISTS facilities_notes text,
    ADD COLUMN IF NOT EXISTS is_archived boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS public.facility_reservations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    venue_id uuid NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
    title text NOT NULL,
    purpose text DEFAULT 'Practice',
    reserved_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    team_id uuid REFERENCES public.teams(id) ON DELETE SET NULL,
    match_id uuid REFERENCES public.matches(id) ON DELETE SET NULL,
    training_session_id uuid REFERENCES public.training_sessions(id) ON DELETE SET NULL,
    start_time timestamptz NOT NULL,
    end_time timestamptz NOT NULL,
    status text NOT NULL DEFAULT 'confirmed' CHECK (status IN ('pending', 'confirmed', 'cancelled', 'completed')),
    notes text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK (end_time > start_time)
);

CREATE INDEX IF NOT EXISTS idx_fac_res_venue_time ON public.facility_reservations(venue_id, start_time, end_time);

CREATE TABLE IF NOT EXISTS public.facility_maintenance (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    venue_id uuid NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
    title text NOT NULL,
    description text,
    scheduled_start timestamptz NOT NULL,
    scheduled_end timestamptz NOT NULL,
    status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'in_progress', 'completed', 'cancelled')),
    reported_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK (scheduled_end > scheduled_start)
);

CREATE INDEX IF NOT EXISTS idx_fac_maint_venue ON public.facility_maintenance(venue_id, status);

-- 3. Strictly Restricted Medical & Injury Records
CREATE TABLE IF NOT EXISTS public.injury_records (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    athlete_id uuid NOT NULL REFERENCES public.athletes(id) ON DELETE CASCADE,
    reported_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    injury_date date NOT NULL DEFAULT CURRENT_DATE,
    injury_type text NOT NULL,
    body_part text,
    severity text NOT NULL DEFAULT 'moderate' CHECK (severity IN ('minor', 'moderate', 'severe', 'critical')),
    description text NOT NULL,
    treatment_notes text,
    status text NOT NULL DEFAULT 'active_injury' CHECK (status IN ('active_injury', 'rehabilitating', 'recovered')),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_injury_records_athlete ON public.injury_records(athlete_id, injury_date DESC);

CREATE TABLE IF NOT EXISTS public.medical_clearances (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    athlete_id uuid NOT NULL REFERENCES public.athletes(id) ON DELETE CASCADE,
    injury_record_id uuid REFERENCES public.injury_records(id) ON DELETE SET NULL,
    assessed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    assessment_date date NOT NULL DEFAULT CURRENT_DATE,
    return_to_play_status text NOT NULL DEFAULT 'pending_review'
        CHECK (return_to_play_status IN ('cleared', 'restricted', 'not_cleared', 'pending_review')),
    valid_until date,
    physician_notes text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_med_clearances_athlete ON public.medical_clearances(athlete_id, assessment_date DESC);

-- 4. Announcements & Realtime Per-User Notifications
ALTER TABLE public.announcements DROP CONSTRAINT IF EXISTS announcements_target_role_check;
ALTER TABLE public.announcements
    ADD CONSTRAINT announcements_target_role_check CHECK (
        target_role IN (
            'all',
            'super_admin', 'sports_coordinator', 'coach', 'student_athlete', 'referee', 'equipment_manager', 'medical_staff',
            'admin', 'scorekeeper', 'athlete'
        )
    );

ALTER TABLE public.announcements
    ADD COLUMN IF NOT EXISTS event_id uuid REFERENCES public.events(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS publish_status text NOT NULL DEFAULT 'published' CHECK (publish_status IN ('draft', 'published', 'archived')),
    ADD COLUMN IF NOT EXISTS expires_at timestamptz,
    ADD COLUMN IF NOT EXISTS is_archived boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS public.notifications (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    recipient_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    announcement_id uuid REFERENCES public.announcements(id) ON DELETE CASCADE,
    title text NOT NULL,
    message text NOT NULL,
    type text NOT NULL DEFAULT 'info' CHECK (type IN ('info', 'schedule', 'alert', 'medical', 'equipment', 'result')),
    link_path text,
    is_read boolean NOT NULL DEFAULT false,
    read_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_notifications_recipient ON public.notifications(recipient_id, is_read, created_at DESC);

-- 5. Audit Logs & System Settings
CREATE TABLE IF NOT EXISTS public.audit_logs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    actor_name text,
    actor_role text,
    module_name text NOT NULL,
    action_type text NOT NULL,
    entity_table text,
    entity_id text,
    summary text NOT NULL,
    before_data jsonb,
    after_data jsonb,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON public.audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_module ON public.audit_logs(module_name, action_type);

CREATE TABLE IF NOT EXISTS public.system_settings (
    id text PRIMARY KEY DEFAULT 'default',
    school_name text NOT NULL DEFAULT 'School / College Sports Department',
    system_name text NOT NULL DEFAULT 'SC-SMS Sports Management System',
    school_logo_url text,
    current_academic_year_id uuid REFERENCES public.academic_years(id) ON DELETE SET NULL,
    semester text NOT NULL DEFAULT '1st Semester',
    primary_color text NOT NULL DEFAULT '#142B4A',
    secondary_color text NOT NULL DEFAULT '#2563EB',
    accent_color text NOT NULL DEFAULT '#F59E0B',
    allow_multi_sport_athletes boolean NOT NULL DEFAULT false,
    require_score_verification boolean NOT NULL DEFAULT true,
    updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.system_settings (id) VALUES ('default') ON CONFLICT (id) DO NOTHING;

-- Triggers
DROP TRIGGER IF EXISTS trg_fac_res_updated ON public.facility_reservations;
CREATE TRIGGER trg_fac_res_updated BEFORE UPDATE ON public.facility_reservations FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS trg_fac_maint_updated ON public.facility_maintenance;
CREATE TRIGGER trg_fac_maint_updated BEFORE UPDATE ON public.facility_maintenance FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS trg_injury_records_updated ON public.injury_records;
CREATE TRIGGER trg_injury_records_updated BEFORE UPDATE ON public.injury_records FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS trg_med_clearances_updated ON public.medical_clearances;
CREATE TRIGGER trg_med_clearances_updated BEFORE UPDATE ON public.medical_clearances FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS trg_system_settings_updated ON public.system_settings;
CREATE TRIGGER trg_system_settings_updated BEFORE UPDATE ON public.system_settings FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Enable RLS
ALTER TABLE public.equipment_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.equipment_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facility_reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facility_maintenance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.injury_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.medical_clearances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.system_settings ENABLE ROW LEVEL SECURITY;

-- Policies (Equipment Manager / Coordinator / Admin)
DROP POLICY IF EXISTS "eq_categories_read_all" ON public.equipment_categories;
CREATE POLICY "eq_categories_read_all" ON public.equipment_categories FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "eq_categories_write_mgr" ON public.equipment_categories;
CREATE POLICY "eq_categories_write_mgr" ON public.equipment_categories FOR INSERT TO authenticated WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin','equipment_manager','sports_coordinator'])));
DROP POLICY IF EXISTS "eq_categories_upd_mgr" ON public.equipment_categories;
CREATE POLICY "eq_categories_upd_mgr" ON public.equipment_categories FOR UPDATE TO authenticated USING ((SELECT private.has_any_role(ARRAY['super_admin','equipment_manager','sports_coordinator']))) WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin','equipment_manager','sports_coordinator'])));
DROP POLICY IF EXISTS "eq_categories_del_mgr" ON public.equipment_categories;
CREATE POLICY "eq_categories_del_mgr" ON public.equipment_categories FOR DELETE TO authenticated USING ((SELECT private.has_any_role(ARRAY['super_admin','equipment_manager'])));

DROP POLICY IF EXISTS "eq_tx_read_all" ON public.equipment_transactions;
CREATE POLICY "eq_tx_read_all" ON public.equipment_transactions FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "eq_tx_insert_mgr" ON public.equipment_transactions;
CREATE POLICY "eq_tx_insert_mgr" ON public.equipment_transactions FOR INSERT TO authenticated WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin','equipment_manager','sports_coordinator'])));
DROP POLICY IF EXISTS "eq_tx_update_mgr" ON public.equipment_transactions;
CREATE POLICY "eq_tx_update_mgr" ON public.equipment_transactions FOR UPDATE TO authenticated USING ((SELECT private.has_any_role(ARRAY['super_admin','equipment_manager']))) WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin','equipment_manager'])));

-- Expand existing equipment & venues policies cleanly
DROP POLICY IF EXISTS "equipment_admin_insert_delete" ON public.equipment;
CREATE POLICY "equipment_admin_insert_delete" ON public.equipment FOR INSERT TO authenticated WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin','equipment_manager','sports_coordinator'])));
DROP POLICY IF EXISTS "equipment_staff_update" ON public.equipment;
CREATE POLICY "equipment_staff_update" ON public.equipment FOR UPDATE TO authenticated USING ((SELECT private.has_any_role(ARRAY['super_admin','equipment_manager','sports_coordinator']))) WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin','equipment_manager','sports_coordinator'])));
DROP POLICY IF EXISTS "equipment_admin_delete" ON public.equipment;
CREATE POLICY "equipment_admin_delete" ON public.equipment FOR DELETE TO authenticated USING ((SELECT private.has_any_role(ARRAY['super_admin','equipment_manager'])));

DROP POLICY IF EXISTS "venues_admin_insert" ON public.venues;
CREATE POLICY "venues_admin_insert" ON public.venues FOR INSERT TO authenticated WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator'])));
DROP POLICY IF EXISTS "venues_admin_update" ON public.venues;
CREATE POLICY "venues_admin_update" ON public.venues FOR UPDATE TO authenticated USING ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator']))) WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator'])));
DROP POLICY IF EXISTS "venues_admin_delete" ON public.venues;
CREATE POLICY "venues_admin_delete" ON public.venues FOR DELETE TO authenticated USING ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator'])));

DROP POLICY IF EXISTS "fac_res_read_all" ON public.facility_reservations;
CREATE POLICY "fac_res_read_all" ON public.facility_reservations FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "fac_res_insert_staff" ON public.facility_reservations;
CREATE POLICY "fac_res_insert_staff" ON public.facility_reservations FOR INSERT TO authenticated WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator','coach'])));
DROP POLICY IF EXISTS "fac_res_update_staff" ON public.facility_reservations;
CREATE POLICY "fac_res_update_staff" ON public.facility_reservations FOR UPDATE TO authenticated USING ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator'])) OR reserved_by = (SELECT auth.uid())) WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator'])) OR reserved_by = (SELECT auth.uid()));
DROP POLICY IF EXISTS "fac_res_delete_staff" ON public.facility_reservations;
CREATE POLICY "fac_res_delete_staff" ON public.facility_reservations FOR DELETE TO authenticated USING ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator'])));

DROP POLICY IF EXISTS "fac_maint_read_all" ON public.facility_maintenance;
CREATE POLICY "fac_maint_read_all" ON public.facility_maintenance FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "fac_maint_insert_staff" ON public.facility_maintenance;
CREATE POLICY "fac_maint_insert_staff" ON public.facility_maintenance FOR INSERT TO authenticated WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator','equipment_manager'])));
DROP POLICY IF EXISTS "fac_maint_update_staff" ON public.facility_maintenance;
CREATE POLICY "fac_maint_update_staff" ON public.facility_maintenance FOR UPDATE TO authenticated USING ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator','equipment_manager']))) WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator','equipment_manager'])));
DROP POLICY IF EXISTS "fac_maint_delete_staff" ON public.facility_maintenance;
CREATE POLICY "fac_maint_delete_staff" ON public.facility_maintenance FOR DELETE TO authenticated USING ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator'])));

-- STRICT MEDICAL RLS: ONLY medical_staff and super_admin can inspect or modify clinical injury/clearance records
DROP POLICY IF EXISTS "injury_records_medical_select" ON public.injury_records;
CREATE POLICY "injury_records_medical_select" ON public.injury_records FOR SELECT TO authenticated USING ((SELECT private.has_any_role(ARRAY['super_admin','medical_staff'])));
DROP POLICY IF EXISTS "injury_records_medical_insert" ON public.injury_records;
CREATE POLICY "injury_records_medical_insert" ON public.injury_records FOR INSERT TO authenticated WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin','medical_staff'])));
DROP POLICY IF EXISTS "injury_records_medical_update" ON public.injury_records;
CREATE POLICY "injury_records_medical_update" ON public.injury_records FOR UPDATE TO authenticated USING ((SELECT private.has_any_role(ARRAY['super_admin','medical_staff']))) WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin','medical_staff'])));
DROP POLICY IF EXISTS "injury_records_medical_delete" ON public.injury_records;
CREATE POLICY "injury_records_medical_delete" ON public.injury_records FOR DELETE TO authenticated USING ((SELECT private.has_any_role(ARRAY['super_admin','medical_staff'])));

DROP POLICY IF EXISTS "med_clearances_medical_select" ON public.medical_clearances;
CREATE POLICY "med_clearances_medical_select" ON public.medical_clearances FOR SELECT TO authenticated USING ((SELECT private.has_any_role(ARRAY['super_admin','medical_staff'])));
DROP POLICY IF EXISTS "med_clearances_medical_insert" ON public.medical_clearances;
CREATE POLICY "med_clearances_medical_insert" ON public.medical_clearances FOR INSERT TO authenticated WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin','medical_staff'])));
DROP POLICY IF EXISTS "med_clearances_medical_update" ON public.medical_clearances;
CREATE POLICY "med_clearances_medical_update" ON public.medical_clearances FOR UPDATE TO authenticated USING ((SELECT private.has_any_role(ARRAY['super_admin','medical_staff']))) WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin','medical_staff'])));
DROP POLICY IF EXISTS "med_clearances_medical_delete" ON public.medical_clearances;
CREATE POLICY "med_clearances_medical_delete" ON public.medical_clearances FOR DELETE TO authenticated USING ((SELECT private.has_any_role(ARRAY['super_admin','medical_staff'])));

-- Notifications: personal inbox + Coordinator/Admin send
DROP POLICY IF EXISTS "notifications_select_own" ON public.notifications;
CREATE POLICY "notifications_select_own" ON public.notifications FOR SELECT TO authenticated USING (recipient_id = (SELECT auth.uid()) OR (SELECT private.has_any_role(ARRAY['super_admin'])));
DROP POLICY IF EXISTS "notifications_insert_staff" ON public.notifications;
CREATE POLICY "notifications_insert_staff" ON public.notifications FOR INSERT TO authenticated WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator','coach','medical_staff','equipment_manager'])));
DROP POLICY IF EXISTS "notifications_update_own" ON public.notifications;
CREATE POLICY "notifications_update_own" ON public.notifications FOR UPDATE TO authenticated USING (recipient_id = (SELECT auth.uid()) OR (SELECT private.has_any_role(ARRAY['super_admin']))) WITH CHECK (recipient_id = (SELECT auth.uid()) OR (SELECT private.has_any_role(ARRAY['super_admin'])));
DROP POLICY IF EXISTS "notifications_delete_own" ON public.notifications;
CREATE POLICY "notifications_delete_own" ON public.notifications FOR DELETE TO authenticated USING (recipient_id = (SELECT auth.uid()) OR (SELECT private.has_any_role(ARRAY['super_admin'])));

-- Announcements read updated to honor normalized 7-role matching cleanly + Coordinator write
DROP POLICY IF EXISTS "announcements_read_role_filtered" ON public.announcements;
CREATE POLICY "announcements_read_role_filtered" ON public.announcements FOR SELECT TO authenticated
    USING (
        target_role = 'all'
        OR target_role = (SELECT private.normalized_role())
        OR target_role = (SELECT private.current_user_role())
        OR (SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator']))
    );
DROP POLICY IF EXISTS "announcements_admin_insert" ON public.announcements;
CREATE POLICY "announcements_admin_insert" ON public.announcements FOR INSERT TO authenticated WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator'])));
DROP POLICY IF EXISTS "announcements_admin_update" ON public.announcements;
CREATE POLICY "announcements_admin_update" ON public.announcements FOR UPDATE TO authenticated USING ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator']))) WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator'])));
DROP POLICY IF EXISTS "announcements_admin_delete" ON public.announcements;
CREATE POLICY "announcements_admin_delete" ON public.announcements FOR DELETE TO authenticated USING ((SELECT private.has_any_role(ARRAY['super_admin','sports_coordinator'])));

-- Audit logs: append-only for authenticated own actor_id, read strictly super_admin
DROP POLICY IF EXISTS "audit_logs_read_admin" ON public.audit_logs;
CREATE POLICY "audit_logs_read_admin" ON public.audit_logs FOR SELECT TO authenticated USING ((SELECT private.has_any_role(ARRAY['super_admin'])));
DROP POLICY IF EXISTS "audit_logs_insert_auth" ON public.audit_logs;
CREATE POLICY "audit_logs_insert_auth" ON public.audit_logs FOR INSERT TO authenticated WITH CHECK (actor_id IS NULL OR actor_id = (SELECT auth.uid()) OR (SELECT private.has_any_role(ARRAY['super_admin'])));

-- System settings: read authenticated, write super_admin
DROP POLICY IF EXISTS "system_settings_read_all" ON public.system_settings;
CREATE POLICY "system_settings_read_all" ON public.system_settings FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "system_settings_write_admin" ON public.system_settings;
CREATE POLICY "system_settings_write_admin" ON public.system_settings FOR UPDATE TO authenticated USING ((SELECT private.has_any_role(ARRAY['super_admin']))) WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin'])));
DROP POLICY IF EXISTS "system_settings_insert_admin" ON public.system_settings;
CREATE POLICY "system_settings_insert_admin" ON public.system_settings FOR INSERT TO authenticated WITH CHECK ((SELECT private.has_any_role(ARRAY['super_admin'])));

GRANT SELECT, INSERT, UPDATE, DELETE ON
    public.equipment_categories, public.equipment_transactions,
    public.facility_reservations, public.facility_maintenance,
    public.injury_records, public.medical_clearances,
    public.notifications, public.system_settings
TO authenticated;
GRANT SELECT, INSERT ON public.audit_logs TO authenticated;

-- Add notifications & announcements to Supabase Realtime publication safely
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
        IF NOT EXISTS (
            SELECT 1 FROM pg_publication_tables
            WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'notifications'
        ) THEN
            ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
        END IF;
        IF NOT EXISTS (
            SELECT 1 FROM pg_publication_tables
            WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'announcements'
        ) THEN
            ALTER PUBLICATION supabase_realtime ADD TABLE public.announcements;
        END IF;
    END IF;
END $$;
