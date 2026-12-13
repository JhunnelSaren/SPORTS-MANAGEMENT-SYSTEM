import { z } from 'zod';

export const uuidSchema = z.string().uuid();

export const resolveLoginSchema = z.object({
  identifier: z.string().trim().min(2).max(160),
});

export const athleteCreateSchema = z.object({
  student_id_number: z.string().trim().min(2).max(40),
  first_name: z.string().trim().min(1).max(80),
  last_name: z.string().trim().min(1).max(80),
  course: z.string().trim().max(120).optional().nullable(),
  year_level: z.string().trim().max(40).optional().nullable(),
  section: z.string().trim().max(40).optional().nullable(),
  date_of_birth: z.string().optional().nullable(),
  gender: z.enum(['Male', 'Female', 'Open', 'Other']).default('Open'),
  contact_number: z.string().trim().max(40).optional().nullable(),
  email: z.string().email().optional().or(z.literal('')).nullable(),
  emergency_contact_name: z.string().trim().max(120).optional().nullable(),
  emergency_contact_phone: z.string().trim().max(40).optional().nullable(),
  height_cm: z.coerce.number().min(50).max(260).optional().nullable(),
  weight_kg: z.coerce.number().min(20).max(250).optional().nullable(),
  jersey_number: z.coerce.number().int().min(0).max(999).optional().nullable(),
  position: z.string().trim().max(80).optional().nullable(),
  primary_sport_id: uuidSchema.optional().nullable(),
  photo_url: z.string().url().optional().or(z.literal('')).nullable(),
  status: z.enum(['ACTIVE', 'INACTIVE', 'INJURED', 'GRADUATED', 'TRANSFERRED']).default('ACTIVE'),
  notes: z.string().max(1000).optional().nullable(),
});

export const athleteUpdateSchema = athleteCreateSchema.partial();

export const sportCreateSchema = z.object({
  name: z.string().trim().min(2).max(80),
  sport_code: z.string().trim().max(12).optional().nullable(),
  category: z.enum([
    'team_ball_net',
    'individual_dual_combat',
    'timed_measured_race',
    'mind_judged_esports',
  ]),
  participant_type: z.enum(['team', 'individual', 'doubles']).default('team'),
  scoring_type: z
    .enum(['points', 'sets', 'rounds', 'time_asc', 'distance_desc', 'match_points', 'judged_score'])
    .default('points'),
  min_players: z.coerce.number().int().min(1).max(100).default(1),
  max_players: z.coerce.number().int().min(1).max(200).default(15),
  divisions: z.array(z.string()).default(["Men's", "Women's", 'Open']),
  stat_schema: z
    .array(z.object({ key: z.string(), label: z.string(), unit: z.string().default('') }))
    .default([{ key: 'points', label: 'Points', unit: 'pts' }]),
  description: z.string().max(1000).optional().nullable(),
});

export const coachCreateSchema = z.object({
  profile_id: uuidSchema.optional().nullable(),
  full_name: z.string().trim().min(2).max(120),
  email: z.string().email().optional().or(z.literal('')).nullable(),
  phone: z.string().trim().max(40).optional().nullable(),
  specialization: z.string().trim().max(120).optional().nullable(),
  years_experience: z.coerce.number().int().min(0).max(80).default(0),
  certification: z.string().trim().max(160).optional().nullable(),
  bio: z.string().max(1000).optional().nullable(),
  status: z.enum(['active', 'inactive', 'on_leave']).default('active'),
});

export const athleteSelfProfileSchema = z.object({
  student_id_number: z.string().trim().max(40).optional().nullable(),
  first_name: z.string().trim().min(1).max(80),
  last_name: z.string().trim().min(1).max(80),
  course: z.string().trim().max(120).optional().nullable(),
  year_level: z.string().trim().max(40).optional().nullable(),
  section: z.string().trim().max(40).optional().nullable(),
  date_of_birth: z.string().optional().nullable(),
  gender: z.enum(['Male', 'Female', 'Open', 'Other']).default('Open'),
  contact_number: z.string().trim().max(40).optional().nullable(),
  emergency_contact_name: z.string().trim().max(120).optional().nullable(),
  emergency_contact_phone: z.string().trim().max(40).optional().nullable(),
  height_cm: z.coerce.number().min(50).max(260).optional().nullable(),
  weight_kg: z.coerce.number().min(20).max(250).optional().nullable(),
  jersey_number: z.coerce.number().int().min(0).max(999).optional().nullable(),
  position: z.string().trim().max(80).optional().nullable(),
  primary_sport_id: uuidSchema.optional().nullable(),
  photo_url: z.string().url().optional().or(z.literal('')).nullable(),
});

export const teamCreateSchema = z.object({
  tournament_id: uuidSchema,
  sport_id: uuidSchema,
  name: z.string().trim().min(2).max(100),
  short_code: z.string().trim().max(8).optional().nullable(),
  division: z.string().trim().min(1).max(60).default('Open'),
  color_hex: z.string().regex(/^#[0-9a-fA-F]{3,8}$/).default('#142B4A'),
  logo_url: z.string().url().optional().or(z.literal('')).nullable(),
  captain_player_id: uuidSchema.optional().nullable(),
  coach_id: uuidSchema.optional().nullable(),
  achievement_summary: z.string().max(500).optional().nullable(),
  status: z.enum(['pending', 'active', 'disqualified', 'withdrawn']).default('active'),
});

export const teamMemberAddSchema = z.object({
  athlete_id: uuidSchema,
  jersey_number: z.coerce.number().int().min(0).max(999).optional().nullable(),
  position: z.string().trim().max(80).optional().nullable(),
  is_captain: z.boolean().default(false),
});

export const eventCreateSchema = z.object({
  academic_year_id: uuidSchema.optional().nullable(),
  name: z.string().trim().min(2).max(140),
  theme: z.string().trim().max(200).optional().nullable(),
  event_type: z.string().trim().max(80).default('Intramurals'),
  venue_summary: z.string().trim().max(200).optional().nullable(),
  start_date: z.string().min(10),
  end_date: z.string().min(10),
  status: z.enum(['upcoming', 'active', 'completed', 'cancelled', 'archived']).default('upcoming'),
  description: z.string().max(1500).optional().nullable(),
});

export const tournamentCreateSchema = z.object({
  event_id: uuidSchema.optional().nullable(),
  name: z.string().trim().min(2).max(140),
  season: z.string().trim().min(2).max(40).default('2026-2027'),
  category_name: z.string().trim().max(80).default('Collegiate'),
  format: z
    .enum(['SINGLE_ELIMINATION', 'DOUBLE_ELIMINATION', 'ROUND_ROBIN', 'KNOCKOUT', 'HEAT_RACE', 'MIXED'])
    .default('SINGLE_ELIMINATION'),
  start_date: z.string().min(10),
  end_date: z.string().min(10),
  status: z.enum(['upcoming', 'active', 'completed', 'archived']).default('active'),
  included_sport_ids: z.array(uuidSchema).default([]),
  description: z.string().max(1500).optional().nullable(),
});

export const scheduleCreateSchema = z.object({
  tournament_id: uuidSchema,
  sport_id: uuidSchema,
  venue_id: uuidSchema.optional().nullable(),
  division: z.string().trim().default('Open'),
  match_format: z
    .enum(['round_robin', 'single_elimination', 'double_elimination', 'heat_race', 'head_to_head'])
    .default('head_to_head'),
  round_number: z.coerce.number().int().min(1).default(1),
  match_number: z.coerce.number().int().min(1).default(1),
  bracket_slot: z.string().max(40).optional().nullable(),
  team_a_id: uuidSchema.optional().nullable(),
  team_b_id: uuidSchema.optional().nullable(),
  official_ids: z.array(uuidSchema).default([]),
  scheduled_start: z.string().min(10),
  scheduled_end: z.string().min(10),
  notes: z.string().max(500).optional().nullable(),
});

export const trainingCreateSchema = z.object({
  team_id: uuidSchema,
  coach_id: uuidSchema.optional().nullable(),
  venue_id: uuidSchema.optional().nullable(),
  title: z.string().trim().min(2).max(160),
  session_date: z.string().min(10),
  start_time: z.string().min(10),
  end_time: z.string().min(10),
  focus_area: z.string().max(200).optional().nullable(),
  notes: z.string().max(1000).optional().nullable(),
});

export const matchResultSubmitSchema = z.object({
  team_a_score: z.coerce.number().min(0),
  team_b_score: z.coerce.number().min(0),
  winner_team_id: uuidSchema.optional().nullable(),
  is_draw: z.boolean().default(false),
  period_breakdown: z.record(z.unknown()).default({}),
  remarks: z.string().max(500).optional().nullable(),
});

export const quickMatchScoreSchema = z.object({
  tournament_id: uuidSchema,
  sport_id: uuidSchema,
  team_a_id: uuidSchema,
  team_b_id: uuidSchema,
  team_a_score: z.coerce.number().min(0),
  team_b_score: z.coerce.number().min(0),
  is_draw: z.boolean().default(false),
  bracket_slot: z.string().trim().max(40).optional().nullable(),
  remarks: z.string().max(500).optional().nullable(),
});

export const teamPointCreateSchema = z.object({
  tournament_id: uuidSchema,
  sport_id: uuidSchema,
  team_id: uuidSchema,
  points: z.coerce.number().int().min(-1000).max(10000),
  category: z.string().trim().min(1).max(80).default('Game Points'),
  notes: z.string().max(500).optional().nullable(),
});

export const teamPointUpdateSchema = z.object({
  points: z.coerce.number().int().min(-1000).max(10000).optional(),
  category: z.string().trim().min(1).max(80).optional(),
  notes: z.string().max(500).optional().nullable(),
  verification_status: z.enum(['live', 'pending', 'verified', 'disputed']).optional(),
});

export const performanceCreateSchema = z.object({
  athlete_id: uuidSchema,
  team_id: uuidSchema.optional().nullable(),
  sport_id: uuidSchema.optional().nullable(),
  match_id: uuidSchema.optional().nullable(),
  training_session_id: uuidSchema.optional().nullable(),
  recorded_date: z.string().min(10),
  overall_rating: z.coerce.number().min(0).max(10).optional().nullable(),
  notes: z.string().max(1000).optional().nullable(),
  stats: z.array(
    z.object({
      stat_key: z.string().trim().min(1).max(60),
      stat_label: z.string().trim().min(1).max(80),
      stat_value: z.coerce.number(),
      unit: z.string().max(20).default(''),
    })
  ),
});

export const attendanceBatchSchema = z.object({
  entries: z.array(
    z.object({
      athlete_id: uuidSchema,
      team_id: uuidSchema.optional().nullable(),
      status: z.enum(['present', 'absent', 'late', 'excused']),
      notes: z.string().max(300).optional().nullable(),
    })
  ),
});

export const equipmentCreateSchema = z.object({
  name: z.string().trim().min(2).max(120),
  category: z.string().trim().min(2).max(80),
  category_id: uuidSchema.optional().nullable(),
  sport_id: uuidSchema.optional().nullable(),
  total_quantity: z.coerce.number().int().min(0),
  condition: z.enum(['new', 'good', 'fair', 'damaged', 'retired']).default('good'),
  serial_prefix: z.string().max(30).optional().nullable(),
  notes: z.string().max(500).optional().nullable(),
});

export const equipmentTxSchema = z.object({
  transaction_type: z.enum(['borrow', 'return', 'damage', 'missing', 'restock', 'repair']),
  quantity: z.coerce.number().int().min(1),
  borrower_name: z.string().trim().max(120).optional().nullable(),
  team_id: uuidSchema.optional().nullable(),
  coach_id: uuidSchema.optional().nullable(),
  expected_return_date: z.string().optional().nullable(),
  condition_notes: z.string().max(500).optional().nullable(),
});

export const venueCreateSchema = z.object({
  name: z.string().trim().min(2).max(120),
  venue_type: z.string().trim().min(2).max(80),
  surface_type: z.string().trim().max(80).default('Hardwood'),
  location: z.string().trim().min(2).max(160),
  capacity: z.coerce.number().int().min(0).default(200),
  status: z.enum(['available', 'maintenance', 'reserved']).default('available'),
  facilities_notes: z.string().max(500).optional().nullable(),
});

export const reservationCreateSchema = z.object({
  venue_id: uuidSchema,
  title: z.string().trim().min(2).max(160),
  purpose: z.string().trim().max(80).default('Practice'),
  team_id: uuidSchema.optional().nullable(),
  start_time: z.string().min(10),
  end_time: z.string().min(10),
  notes: z.string().max(500).optional().nullable(),
});

export const maintenanceCreateSchema = z.object({
  venue_id: uuidSchema,
  title: z.string().trim().min(2).max(160),
  description: z.string().max(1000).optional().nullable(),
  scheduled_start: z.string().min(10),
  scheduled_end: z.string().min(10),
  status: z.enum(['scheduled', 'in_progress', 'completed', 'cancelled']).default('scheduled'),
});

export const injuryCreateSchema = z.object({
  athlete_id: uuidSchema,
  injury_date: z.string().min(10),
  injury_type: z.string().trim().min(2).max(120),
  body_part: z.string().trim().max(80).optional().nullable(),
  severity: z.enum(['minor', 'moderate', 'severe', 'critical']).default('moderate'),
  description: z.string().trim().min(3).max(2000),
  treatment_notes: z.string().max(2000).optional().nullable(),
  status: z.enum(['active_injury', 'rehabilitating', 'recovered']).default('active_injury'),
});

export const clearanceCreateSchema = z.object({
  athlete_id: uuidSchema,
  injury_record_id: uuidSchema.optional().nullable(),
  assessment_date: z.string().min(10),
  return_to_play_status: z.enum(['cleared', 'restricted', 'not_cleared', 'pending_review']),
  valid_until: z.string().optional().nullable(),
  physician_notes: z.string().max(2000).optional().nullable(),
});

export const announcementCreateSchema = z.object({
  title: z.string().trim().min(2).max(180),
  body: z.string().trim().min(2).max(4000),
  category: z.enum(['general', 'schedule', 'alert']).default('general'),
  priority: z.enum(['normal', 'important', 'urgent']).default('normal'),
  target_role: z
    .enum([
      'all',
      'super_admin',
      'sports_coordinator',
      'coach',
      'student_athlete',
      'referee',
      'equipment_manager',
      'medical_staff',
    ])
    .default('all'),
  event_id: uuidSchema.optional().nullable(),
  tournament_id: uuidSchema.optional().nullable(),
  sport_id: uuidSchema.optional().nullable(),
  venue_name: z.string().max(120).optional().nullable(),
  event_datetime: z.string().optional().nullable(),
  is_pinned: z.boolean().default(false),
});

export const userCreateSchema = z.object({
  username: z.string().trim().toLowerCase().regex(/^[a-z0-9_.-]{2,32}$/),
  email: z.string().email().optional().nullable(),
  full_name: z.string().trim().min(2).max(120),
  role: z.enum([
    'super_admin',
    'sports_coordinator',
    'coach',
    'student_athlete',
    'referee',
    'equipment_manager',
    'medical_staff',
  ]),
  password: z.string().min(6).max(128),
});

export const userUpdateSchema = z.object({
  username: z.string().trim().toLowerCase().regex(/^[a-z0-9_.-]{2,32}$/).optional(),
  full_name: z.string().trim().min(2).max(120).optional(),
  role: z
    .enum([
      'super_admin',
      'sports_coordinator',
      'coach',
      'student_athlete',
      'referee',
      'equipment_manager',
      'medical_staff',
    ])
    .optional(),
  is_active: z.boolean().optional(),
  new_password: z.string().min(6).max(128).optional().or(z.literal('')),
});

export const systemSettingsUpdateSchema = z.object({
  school_name: z.string().trim().min(2).max(160).optional(),
  system_name: z.string().trim().min(2).max(160).optional(),
  school_logo_url: z.string().url().optional().or(z.literal('')).nullable(),
  login_logo_url: z.string().url().optional().or(z.literal('')).nullable(),
  login_heading: z.string().trim().min(1).max(120).optional(),
  login_description: z.string().trim().max(500).optional().nullable(),
  dashboard_header_label: z.string().trim().min(1).max(60).optional(),
  current_academic_year_id: uuidSchema.optional().nullable(),
  semester: z.string().trim().max(60).optional(),
  primary_color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  secondary_color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  accent_color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  allow_multi_sport_athletes: z.boolean().optional(),
  require_score_verification: z.boolean().optional(),
});

export const userProfileSelfSchema = z.object({
  full_name: z.string().trim().min(2).max(120),
  avatar_url: z.string().url().optional().or(z.literal('')).nullable(),
});
