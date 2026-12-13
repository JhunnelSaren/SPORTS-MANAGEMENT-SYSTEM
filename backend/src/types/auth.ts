import type { SupabaseClient } from '@supabase/supabase-js';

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
  referee: 'Referee / Sports Official',
  equipment_manager: 'Equipment Manager',
  medical_staff: 'Medical Staff',
};

export function normalizeRole(rawRole?: string | null): CanonicalRole {
  const r = String(rawRole || '').trim().toLowerCase();
  if (r === 'admin' || r === 'super_admin') return 'super_admin';
  if (r === 'sports_coordinator') return 'sports_coordinator';
  if (r === 'coach') return 'coach';
  if (r === 'scorekeeper' || r === 'referee') return 'referee';
  if (r === 'equipment_manager') return 'equipment_manager';
  if (r === 'medical_staff') return 'medical_staff';
  return 'student_athlete';
}

export interface AuthUserContext {
  id: string;
  email: string;
  username: string;
  fullName: string;
  avatarUrl?: string | null;
  role: CanonicalRole;
  rawRole: string;
  isActive: boolean;
  permissions: string[];
  accessToken: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUserContext;
      db?: SupabaseClient;
    }
  }
}
