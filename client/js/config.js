/**
 * Frontend runtime configuration for Supabase and the Python FastAPI backend.
 */

const DEFAULT_API_HOST =
  window.location.hostname && window.location.hostname !== 'file'
    ? window.location.hostname
    : '127.0.0.1';

const DEFAULT_CONFIG = {
  SUPABASE_URL: 'https://znmttolxnbmujftedhqy.supabase.co',
  SUPABASE_ANON_KEY: 'sb_publishable_NCwB1G0gHA1fTAbt-f1kbA_PWtSiIkU',
  API_BASE_URL: `http://${DEFAULT_API_HOST}:8000`,
  STORAGE_BUCKET: 'sports-media',
};

function readRuntimeOverride() {
  try {
    const raw = localStorage.getItem('sms_runtime_config');
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function getAppConfig() {
  const override = readRuntimeOverride();
  return {
    SUPABASE_URL: (override.SUPABASE_URL || DEFAULT_CONFIG.SUPABASE_URL).trim(),
    SUPABASE_ANON_KEY: (override.SUPABASE_ANON_KEY || DEFAULT_CONFIG.SUPABASE_ANON_KEY).trim(),
    API_BASE_URL: (override.API_BASE_URL || DEFAULT_CONFIG.API_BASE_URL).trim().replace(/\/+$/, ''),
    STORAGE_BUCKET: DEFAULT_CONFIG.STORAGE_BUCKET,
  };
}

export function saveRuntimeConfig({ SUPABASE_URL, SUPABASE_ANON_KEY, API_BASE_URL }) {
  const payload = {
    SUPABASE_URL: (SUPABASE_URL || '').trim(),
    SUPABASE_ANON_KEY: (SUPABASE_ANON_KEY || '').trim(),
    API_BASE_URL: (API_BASE_URL || DEFAULT_CONFIG.API_BASE_URL).trim(),
  };
  localStorage.setItem('sms_runtime_config', JSON.stringify(payload));
  return getAppConfig();
}

export function clearRuntimeConfig() {
  localStorage.removeItem('sms_runtime_config');
}

export function isSupabaseConfigured() {
  const { SUPABASE_URL, SUPABASE_ANON_KEY } = getAppConfig();
  return (
    Boolean(SUPABASE_URL) &&
    Boolean(SUPABASE_ANON_KEY) &&
    !SUPABASE_URL.includes('your-project-ref') &&
    !SUPABASE_ANON_KEY.includes('your-supabase-anon-key')
  );
}

export const SPORT_CATEGORY_LABELS = {
  team_ball_net: 'Team & Ball Sports',
  individual_dual_combat: 'Racket & Combat Sports',
  timed_measured_race: 'Track, Swimming & Races',
  mind_judged_esports: 'Mind Games, Dance & Esports',
};

export const SCORING_TYPE_LABELS = {
  points: 'Total Points (Basketball, Football)',
  sets: 'Best of Sets (Volleyball, Badminton)',
  rounds: 'Rounds Score (Boxing, Taekwondo)',
  time_asc: 'Race Time — Fastest Wins',
  distance_desc: 'Distance / Height — Farthest Wins',
  match_points: 'Win/Draw Points or Series (Chess, Esports)',
  judged_score: 'Judges Score (Dance, Cheerleading)',
};

export const ROLE_META = {
  admin: {
    label: 'Organizer (Admin)',
    shortTitle: 'Tournament Organizer',
    badgeClass: 'badge-navy',
    summary: 'Full system access: create events, pick sports, manage teams, players, schedules, scores, venues, gear & logs.',
  },
  scorekeeper: {
    label: 'Scorekeeper',
    shortTitle: 'Official Scorekeeper',
    badgeClass: 'badge-cerulean',
    summary: 'Score matches dynamically, log audit correction reasons, take game attendance, record player stats & manage gear.',
  },
  athlete: {
    label: 'Athlete / Viewer',
    shortTitle: 'Athlete Portal',
    badgeClass: 'badge-mint',
    summary: 'Explore events, match schedules, bracket trees, standings, attendance & individual player statistics.',
  },
};
