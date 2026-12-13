export type CanonicalRole =
  | 'super_admin'
  | 'sports_coordinator'
  | 'coach'
  | 'student_athlete'
  | 'referee'
  | 'equipment_manager'
  | 'medical_staff';

export const CANONICAL_ROLES: readonly CanonicalRole[] = [
  'super_admin',
  'sports_coordinator',
  'coach',
  'student_athlete',
  'referee',
  'equipment_manager',
  'medical_staff',
] as const;

export const ROLE_LABELS: Record<CanonicalRole, string> = {
  super_admin: 'Super Administrator',
  sports_coordinator: 'Sports Coordinator',
  coach: 'Coach',
  student_athlete: 'Student-Athlete',
  referee: 'Referee / Official',
  equipment_manager: 'Equipment Manager',
  medical_staff: 'Medical Staff',
};

export interface AuthUser {
  id: string;
  email: string;
  username: string;
  fullName: string;
  avatarUrl?: string | null;
  role: CanonicalRole;
  rawRole: string;
  isActive: boolean;
  permissions: string[];
}

export interface SystemSettings {
  id: string;
  school_name: string;
  system_name: string;
  school_logo_url: string | null;
  login_logo_url?: string | null;
  login_heading?: string | null;
  login_description?: string | null;
  dashboard_header_label?: string | null;
  current_academic_year_id?: string | null;
  academic_year?: string | null;
  semester: string | null;
  primary_color: string;
  secondary_color: string;
  accent_color: string;
  allow_multi_sport_athletes: boolean;
  require_score_verification?: boolean;
}

export interface Sport {
  id: string;
  name: string;
  sport_code: string | null;
  category: string;
  participant_type: string;
  scoring_type: string;
  min_players: number;
  max_players: number;
  divisions: string[];
  stat_schema: Array<{ key: string; label: string; unit: string }>;
  description: string | null;
  is_archived?: boolean;
}

export interface Athlete {
  id: string;
  student_id_number: string | null;
  first_name: string | null;
  last_name: string | null;
  full_name: string;
  course: string | null;
  year_level: string | null;
  section: string | null;
  date_of_birth: string | null;
  gender: 'Male' | 'Female' | 'Open' | 'Other';
  contact_number: string | null;
  email: string | null;
  emergency_contact_name: string | null;
  emergency_contact_phone: string | null;
  height_cm: number | null;
  weight_kg: number | null;
  jersey_number: number | null;
  position: string | null;
  primary_sport_id: string | null;
  photo_url: string | null;
  status: 'ACTIVE' | 'INACTIVE' | 'INJURED' | 'GRADUATED' | 'TRANSFERRED';
  is_eligible: boolean;
  medical_clearance: boolean;
  notes: string | null;
  sports?: { id: string; name: string } | null;
}

export interface Coach {
  id: string;
  profile_id: string | null;
  full_name: string;
  email: string | null;
  phone: string | null;
  specialization: string | null;
  years_experience: number;
  certification: string | null;
  bio: string | null;
  status: 'active' | 'inactive' | 'on_leave';
  team_coaches?: Array<{
    id: string;
    role_type: string;
    teams?: { id: string; name: string; division: string; sport_id: string } | null;
  }>;
}

export interface Team {
  id: string;
  tournament_id: string;
  sport_id: string;
  name: string;
  short_code: string | null;
  division: string;
  color_hex: string;
  logo_url?: string | null;
  captain_player_id: string | null;
  coach_id: string | null;
  achievement_summary: string | null;
  status: 'pending' | 'active' | 'disqualified' | 'withdrawn';
  sports?: { id: string; name: string } | null;
  tournaments?: { id: string; name: string } | null;
  coaches?: { id: string; full_name: string } | null;
}
