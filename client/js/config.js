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

export const PALARO_TIER_META = {
  major: {
    label: 'Major Event',
    badgeClass: 'badge-danger',
    champion: 100,
    first: 75,
    second: 50,
    third: 25,
    hint: 'Champion 100 · 1st 75 · 2nd 50 · 3rd 25',
  },
  minor: {
    label: 'Minor Event',
    badgeClass: 'badge-brand',
    champion: 50,
    first: 35,
    second: 25,
    third: 15,
    hint: 'Champion 50 · 1st 35 · 2nd 25 · 3rd 15',
  },
  swimming: {
    label: 'Swimming',
    badgeClass: 'badge-accent',
    champion: 30,
    first: 20,
    second: 10,
    third: 5,
    hint: 'Champion 30 · 1st 20 · 2nd 10 · 3rd 5',
  },
};

export const PLACEMENT_LABELS = {
  champion: 'Champion (1st)',
  first: '1st Runner-Up (2nd)',
  second: '2nd Runner-Up (3rd)',
  third: '3rd Runner-Up (4th)',
  custom: 'Custom / Combined Pts',
};

export const SPORT_CATEGORY_LABELS = {
  team_ball_net: 'Team & Ball Sports',
  individual_dual_combat: 'Racket & Combat Sports',
  timed_measured_race: 'Track, Swimming & Races',
  mind_judged_esports: 'Mind Games, Dance & Esports',
};

export const SCORING_TYPE_LABELS = {
  points: 'Total Points (e.g. Basketball, Football)',
  sets: 'Best of Sets (e.g. Volleyball, Badminton)',
  rounds: 'Rounds Score (e.g. Boxing, Taekwondo)',
  time_asc: 'Race Time — Fastest Wins (e.g. Swimming, 100m)',
  distance_desc: 'Distance / Height — Farthest Wins',
  match_points: 'Win/Draw Points or Series (Chess, Esports)',
  judged_score: 'Judges Score (Dance, Pageant, Parade)',
};

export const ROLE_META = {
  admin: {
    label: 'Organizer (Admin)',
    badgeClass: 'badge-danger',
    summary: 'Full access: manage events, teams, players, schedules, scores, overall points, and announcements.',
  },
  coach: {
    label: 'Coach',
    badgeClass: 'badge-brand',
    summary: 'Add players to teams, check medical clearances, and borrow equipment.',
  },
  scorekeeper: {
    label: 'Scorekeeper',
    badgeClass: 'badge-accent',
    summary: 'Enter game scores, race times, and Palaro event placements & points.',
  },
  athlete: {
    label: 'Athlete / Viewer',
    badgeClass: 'badge-success',
    summary: 'Check upcoming schedules, live scores, team standings, and announcements.',
  },
};
