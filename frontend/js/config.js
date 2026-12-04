/**
 * Frontend runtime configuration for Supabase and the Python FastAPI backend.
 * Update SUPABASE_URL and SUPABASE_ANON_KEY with your project credentials,
 * or configure them at runtime from the Connection Settings dialog on index.html.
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
  team_ball_net: 'Team & Ball / Net',
  individual_dual_combat: 'Individual & Dual Racket / Combat',
  timed_measured_race: 'Timed, Measured & Race',
  mind_judged_esports: 'Mind, Judged & Esports',
};

export const SCORING_TYPE_LABELS = {
  points: 'Points / Period Totals',
  sets: 'Sets / Games',
  rounds: 'Combat Rounds & Decision',
  time_asc: 'Race Time (Lowest Wins)',
  distance_desc: 'Distance / Height (Highest Wins)',
  match_points: 'Match Points / Series',
  judged_score: 'Judged Criteria Score',
};

export const ROLE_META = {
  admin: {
    label: 'Admin',
    badgeClass: 'badge-danger',
    summary: 'Full system control: configure sports, venues, schedules, brackets, athletes, users, equipment & announcements.',
  },
  coach: {
    label: 'Coach',
    badgeClass: 'badge-brand',
    summary: 'Manage team rosters, register athletes, toggle readiness, and check out team equipment.',
  },
  scorekeeper: {
    label: 'Scorekeeper',
    badgeClass: 'badge-accent',
    summary: 'Enter live sport-specific scores, race times, judged criteria, finalize matches, and log equipment use.',
  },
  athlete: {
    label: 'Athlete',
    badgeClass: 'badge-success',
    summary: 'View schedules, brackets, heat lanes, live scores, standings, medal tallies, and team announcements.',
  },
};
