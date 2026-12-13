-- ============================================================================
-- SC-SMS Optional Demonstration Seed Data
-- Run cleanly after migrations if you want sample students, athletes, facilities,
-- training sessions, equipment, announcements & notifications.
-- ============================================================================

INSERT INTO public.academic_years (name, semester, start_date, end_date, is_current)
VALUES ('2026-2027', '1st Semester', '2026-08-01', '2027-01-31', true)
ON CONFLICT (name, semester) DO NOTHING;

-- Update sport stat schemas for flexible performance monitoring
UPDATE public.sports
SET stat_schema = '[{"key":"points","label":"Points","unit":"pts"},{"key":"rebounds","label":"Rebounds","unit":"reb"},{"key":"assists","label":"Assists","unit":"ast"},{"key":"steals","label":"Steals","unit":"stl"},{"key":"blocks","label":"Blocks","unit":"blk"}]'::jsonb
WHERE lower(name) LIKE '%basketball%';

UPDATE public.sports
SET stat_schema = '[{"key":"kills","label":"Kills","unit":""},{"key":"blocks","label":"Blocks","unit":""},{"key":"aces","label":"Aces","unit":""},{"key":"digs","label":"Digs","unit":""},{"key":"assists","label":"Assists","unit":""}]'::jsonb
WHERE lower(name) LIKE '%volleyball%';

UPDATE public.sports
SET stat_schema = '[{"key":"goals","label":"Goals","unit":""},{"key":"assists","label":"Assists","unit":""},{"key":"shots","label":"Shots","unit":""},{"key":"saves","label":"Saves","unit":""}]'::jsonb
WHERE lower(name) LIKE '%football%' OR lower(name) LIKE '%futsal%';

-- Sample Facilities
INSERT INTO public.venues (name, venue_type, surface_type, location, capacity, status) VALUES
    ('Main Campus Gymnasium', 'Indoor Court', 'Maple Hardwood', 'Athletics Complex Bldg A', 1800, 'available'),
    ('Outdoor Track & Football Field', 'Field', 'Natural Turf / Tartan Track', 'West Quadrangle', 2500, 'available'),
    ('Covered Multi-Purpose Court B', 'Indoor Court', 'Synthetic Resin', 'Student Center Annex', 600, 'available')
ON CONFLICT (name) DO NOTHING;

-- Sample Equipment Items linked to categories
INSERT INTO public.equipment (name, category, category_id, total_quantity, available_quantity, condition, status, serial_prefix, notes)
SELECT v.name, v.cat_name, c.id, v.qty, v.qty, 'new', 'available', v.prefix, v.notes
FROM (VALUES
    ('Official Size 7 Game Basketballs', 'Balls', 18, 'BKB-26', 'Stored in Cage A'),
    ('Competition Volleyballs & Net Sets', 'Nets & Goals', 12, 'VBL-26', 'Stored in Cage B'),
    ('Digital Dual-Display Timers', 'Timing & Officiating', 8, 'TMR-26', 'Scorer table kit'),
    ('Portable Team First Aid Trauma Kits', 'Medical & First Aid', 6, 'MED-26', 'Stocked by Medical Staff')
) AS v(name, cat_name, qty, prefix, notes)
JOIN public.equipment_categories c ON c.name = v.cat_name
WHERE NOT EXISTS (SELECT 1 FROM public.equipment e WHERE e.name = v.name);
