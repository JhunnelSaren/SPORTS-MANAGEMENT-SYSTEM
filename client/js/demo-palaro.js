/**
 * Pre-seeded School Palaro 2026 Tabulation Data & Helpers for Demo Sandbox Mode.
 * Mirrors the live PostgreSQL tables: delegations, palaro_events, palaro_scores.
 */

export const DEMO_PALARO_POINT_SYSTEMS = {
  major: { label: 'Major Events', champion: 100, first: 75, second: 50, third: 25 },
  minor: { label: 'Minor Events', champion: 50, first: 35, second: 25, third: 15 },
  swimming: { label: 'Swimming Events', champion: 30, first: 20, second: 10, third: 5 },
};

const RAW_PALARO_ROWS = [
  ['major', 'Basketball Men & 3x3 Mens', [125, 50, 175, 150]],
  ['major', 'Basketball Women', [50, 75, 25, 100]],
  ['major', 'Volleyball Men', [75, 100, 25, 50]],
  ['major', 'Volleyball Women', [50, 75, 25, 100]],
  ['major', 'Sepak Takraw Men', [75, 100, 50, 25]],
  ['major', 'Sepak Takraw Women', [25, 75, 50, 100]],
  ['major', 'E-Sports - DOTA 2 Men', [100, 25, 75, 50]],
  ['major', 'E-Sports - Mobile Legends Men', [25, 100, 75, 50]],
  ['major', 'E-Sports - Mobile Legends Women', [100, 0, 50, 75]],
  ['major', 'E-Sports - Mobile Legends Mixed', [100, 50, 75, 25]],
  ['major', 'E-Sports - CODM', [100, 75, 25, 50]],
  ['major', 'Mass Dance', [25, 50, 100, 75]],
  ['major', 'Dance Sport Men and Women', [75, 50, 100, 0]],
  ['major', 'MR. ACLC PALARO 2026', [0, 0, 175, 50]],
  ['major', 'MS. ACLC PALARO 2026', [0, 50, 100, 75]],
  ['major', 'HIPHOP', [100, 50, 75, 25]],
  ['major', 'Dance 3rd Kind', [0, 75, 100, 50]],
  ['minor', 'Badminton Men Single', [35, 50, 25, 15]],
  ['minor', 'Badminton Women Single', [50, 25, 35, 15]],
  ['minor', 'Badminton Men Double', [25, 50, 15, 35]],
  ['minor', 'Badminton Women Double', [50, 15, 35, 25]],
  ['minor', 'Table Tennis Men Single', [50, 25, 15, 35]],
  ['minor', 'Table Tennis Women Single', [25, 15, 50, 35]],
  ['minor', 'Table Tennis Mixed Double', [50, 15, 35, 25]],
  ['minor', 'Table Tennis Men Double', [50, 15, 25, 35]],
  ['minor', 'Table Tennis Women Double', [35, 15, 25, 50]],
  ['minor', 'Pickleball Mens', [15, 50, 25, 35]],
  ['minor', 'Pickleball Womens', [15, 50, 25, 35]],
  ['minor', 'Chess Men', [15, 25, 50, 35]],
  ['minor', 'Chess Women', [25, 15, 35, 50]],
  ['minor', 'Billiards Men Single', [25, 50, 15, 35]],
  ['minor', 'Billiards Women Single', [25, 50, 35, 15]],
  ['minor', 'Billiards Men Double', [25, 0, 50, 35]],
  ['minor', 'Billiards Women Double', [35, 50, 25, 15]],
  ['swimming', 'Swimming - Butterfly Men 50M', [10, 5, 20, 30]],
  ['swimming', 'Swimming - Butterfly Women 50M', [20, 10, 5, 30]],
  ['swimming', 'Swimming - Backstroke Men 50M', [0, 0, 0, 30]],
  ['swimming', 'Swimming - Backstroke Women 50M', [20, 10, 0, 30]],
  ['swimming', 'Swimming - Freestyle Men 50M', [5, 20, 10, 30]],
  ['swimming', 'Swimming - Freestyle Women 50M', [20, 5, 10, 30]],
  ['swimming', 'Swimming - Breaststroke Men 50M', [0, 20, 0, 30]],
  ['swimming', 'Swimming - Breaststroke Women 50M', [20, 0, 0, 30]],
  ['minor', 'Raising of Banners', [35, 25, 15, 50]],
  ['minor', 'Most Cohesive Team', [15, 35, 50, 25]],
  ['minor', 'Best in Uniform', [25, 35, 50, 15]],
  ['minor', 'Best in Banner Design', [25, 35, 50, 15]],
  ['minor', 'Best in Cosplay', [35, 50, 25, 15]],
  ['minor', 'Best in Team Parade', [10, 35, 50, 25]],
  ['minor', 'Vocal Solo', [25, 15, 35, 50]],
  ['minor', 'Vocal Duo', [35, 15, 25, 50]],
  ['minor', 'MUSE', [25, 15, 50, 35]],
  ['minor', 'LARO NG LAHI', [60, 60, 50, 30]],
];

function inferPlacement(tier, pts) {
  if (!pts) return null;
  const preset = DEMO_PALARO_POINT_SYSTEMS[tier] || DEMO_PALARO_POINT_SYSTEMS.minor;
  if (pts === preset.champion) return 'champion';
  if (pts === preset.first) return 'first';
  if (pts === preset.second) return 'second';
  if (pts === preset.third) return 'third';
  return 'custom';
}

export function createDemoPalaroSeed(tournamentId) {
  const delegations = [
    { id: 'd1000000-0000-4000-8000-000000000001', tournament_id: tournamentId, name: 'Red Phoenix', short_code: 'RPX', color_hex: '#dc2626', display_order: 1 },
    { id: 'd1000000-0000-4000-8000-000000000002', tournament_id: tournamentId, name: 'White Eagles', short_code: 'WEG', color_hex: '#64748b', display_order: 2 },
    { id: 'd1000000-0000-4000-8000-000000000003', tournament_id: tournamentId, name: 'Blackbulls', short_code: 'BBL', color_hex: '#18181b', display_order: 3 },
    { id: 'd1000000-0000-4000-8000-000000000004', tournament_id: tournamentId, name: 'Golden Dragons', short_code: 'GDR', color_hex: '#d97706', display_order: 4 },
  ];

  const palaro_events = RAW_PALARO_ROWS.map(([tier, name, ptsArr], idx) => {
    const scale = DEMO_PALARO_POINT_SYSTEMS[tier];
    const scores = {};
    delegations.forEach((del, dIdx) => {
      const pts = ptsArr[dIdx] || 0;
      scores[del.id] = {
        placement: inferPlacement(tier, pts),
        points: pts,
        notes: null,
      };
    });
    return {
      id: `f1000000-0000-4000-8000-${String(idx + 1).padStart(12, '0')}`,
      tournament_id: tournamentId,
      name,
      event_tier: tier,
      point_scale: {
        champion: scale.champion,
        first: scale.first,
        second: scale.second,
        third: scale.third,
      },
      event_order: idx + 1,
      status: 'completed',
      scores,
    };
  });

  return { delegations, palaro_events };
}

export function computeDemoTabulation(store, tierFilter = '') {
  const delegations = store.delegations || [];
  const allEvents = store.palaro_events || [];

  const board = new Map();
  for (const d of delegations) {
    board.set(d.id, {
      delegation_id: d.id,
      name: d.name,
      short_code: d.short_code,
      color_hex: d.color_hex,
      display_order: d.display_order || 1,
      major_points: 0,
      minor_points: 0,
      swimming_points: 0,
      total_points: 0,
      champions: 0,
      events_scored: 0,
    });
  }

  for (const ev of allEvents) {
    for (const [did, stats] of board.entries()) {
      const cell = ev.scores?.[did];
      const pts = Number(cell?.points || 0);
      if (pts > 0) {
        stats.total_points += pts;
        stats.events_scored += 1;
        if (ev.event_tier === 'major') stats.major_points += pts;
        else if (ev.event_tier === 'swimming') stats.swimming_points += pts;
        else stats.minor_points += pts;
        if (cell?.placement === 'champion') stats.champions += 1;
      }
    }
  }

  const leaderboard = Array.from(board.values()).sort(
    (a, b) => b.total_points - a.total_points || b.champions - a.champions || a.display_order - b.display_order
  );
  let prev = null;
  let rank = 0;
  leaderboard.forEach((row, idx) => {
    if (prev === null || row.total_points !== prev) {
      rank = idx + 1;
      prev = row.total_points;
    }
    row.rank = rank;
  });

  const events = tierFilter ? allEvents.filter((e) => e.event_tier === tierFilter) : allEvents;
  return {
    tournament: store.tournaments?.[0] || { name: 'ACLC Palaro 2026 Sports Festival' },
    point_systems: DEMO_PALARO_POINT_SYSTEMS,
    delegations,
    events,
    total_events_count: allEvents.length,
    leaderboard,
  };
}
