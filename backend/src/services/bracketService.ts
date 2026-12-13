export interface TeamSeed {
  id: string;
  name: string;
}

export interface GeneratedMatchSlot {
  round_number: number;
  match_number: number;
  bracket_slot: string;
  match_format: 'round_robin' | 'single_elimination' | 'double_elimination';
  team_a_id: string | null;
  team_b_id: string | null;
  winner_team_id: string | null;
  status: 'scheduled' | 'completed';
  score_details: Record<string, unknown>;
  scheduled_start: string;
  scheduled_end: string;
  next_round_slot?: { round: number; match: number; side: 'team_a' | 'team_b' };
}

function nextPowerOf2(n: number): number {
  let p = 1;
  while (p < n) p *= 2;
  return p;
}

export function generateRoundRobinSlots(
  teams: TeamSeed[],
  startTimeIso: string,
  durationMinutes = 60,
  bufferMinutes = 15
): GeneratedMatchSlot[] {
  const list: Array<TeamSeed | null> = [...teams];
  if (list.length % 2 === 1) list.push(null);
  const n = list.length;
  const totalRounds = n - 1;
  const slots: GeneratedMatchSlot[] = [];
  let cursor = new Date(startTimeIso).getTime();

  const rotating = [...list];
  for (let round = 1; round <= totalRounds; round++) {
    let matchNum = 1;
    for (let i = 0; i < n / 2; i++) {
      const a = rotating[i];
      const b = rotating[n - 1 - i];
      if (a && b) {
        const s = new Date(cursor).toISOString();
        const e = new Date(cursor + durationMinutes * 60_000).toISOString();
        slots.push({
          round_number: round,
          match_number: matchNum++,
          bracket_slot: `RR-R${round}-M${matchNum - 1}`,
          match_format: 'round_robin',
          team_a_id: a.id,
          team_b_id: b.id,
          winner_team_id: null,
          status: 'scheduled',
          score_details: {},
          scheduled_start: s,
          scheduled_end: e,
        });
        cursor += (durationMinutes + bufferMinutes) * 60_000;
      }
    }
    const fixed = rotating[0];
    const last = rotating.pop()!;
    rotating.splice(1, 0, last);
    rotating[0] = fixed;
  }
  return slots;
}

export function generateSingleEliminationSlots(
  teams: TeamSeed[],
  startTimeIso: string,
  durationMinutes = 60,
  bufferMinutes = 15
): GeneratedMatchSlot[] {
  const size = nextPowerOf2(teams.length);
  const totalRounds = Math.round(Math.log2(size));
  const padded: Array<TeamSeed | null> = [...teams];
  while (padded.length < size) padded.push(null);

  const slots: GeneratedMatchSlot[] = [];
  let cursor = new Date(startTimeIso).getTime();

  const roundLabel = (r: number) => {
    if (r === totalRounds) return 'FINAL';
    if (r === totalRounds - 1) return 'SF';
    if (r === totalRounds - 2) return 'QF';
    return `R${r}`;
  };

  for (let round = 1; round <= totalRounds; round++) {
    const matchCount = size / Math.pow(2, round);
    for (let m = 1; m <= matchCount; m++) {
      const start = new Date(cursor).toISOString();
      const end = new Date(cursor + durationMinutes * 60_000).toISOString();
      const labelPrefix = roundLabel(round);
      const slotName = round === totalRounds ? 'FINAL' : `${labelPrefix}-${m}`;

      let teamAId: string | null = null;
      let teamBId: string | null = null;
      let winnerId: string | null = null;
      let status: 'scheduled' | 'completed' = 'scheduled';
      let scoreDetails: Record<string, unknown> = {};

      if (round === 1) {
        const pairA = padded[(m - 1) * 2];
        const pairB = padded[(m - 1) * 2 + 1];
        teamAId = pairA?.id || null;
        teamBId = pairB?.id || null;
        if (teamAId && !teamBId) {
          winnerId = teamAId;
          status = 'completed';
          scoreDetails = { bye: true, winner: 'team_a' };
        } else if (!teamAId && teamBId) {
          winnerId = teamBId;
          status = 'completed';
          scoreDetails = { bye: true, winner: 'team_b' };
        } else if (!teamAId && !teamBId) {
          status = 'completed';
          scoreDetails = { bye: true };
        }
      }

      slots.push({
        round_number: round,
        match_number: m,
        bracket_slot: slotName,
        match_format: 'single_elimination',
        team_a_id: teamAId,
        team_b_id: teamBId,
        winner_team_id: winnerId,
        status,
        score_details: scoreDetails,
        scheduled_start: start,
        scheduled_end: end,
        next_round_slot:
          round < totalRounds
            ? {
                round: round + 1,
                match: Math.ceil(m / 2),
                side: m % 2 === 1 ? 'team_a' : 'team_b',
              }
            : undefined,
      });

      if (!scoreDetails.bye) {
        cursor += (durationMinutes + bufferMinutes) * 60_000;
      }
    }
  }

  // Propagate round 1 auto-BYEs into round 2
  const r2Map = new Map(slots.filter((s) => s.round_number === 2).map((s) => [s.match_number, s]));
  for (const s of slots.filter((x) => x.round_number === 1 && x.winner_team_id && x.next_round_slot)) {
    const nextMatch = r2Map.get(s.next_round_slot!.match);
    if (nextMatch) {
      if (s.next_round_slot!.side === 'team_a') nextMatch.team_a_id = s.winner_team_id;
      else nextMatch.team_b_id = s.winner_team_id;
    }
  }

  return slots;
}

export function generateDoubleEliminationSlots(
  teams: TeamSeed[],
  startTimeIso: string,
  durationMinutes = 60,
  bufferMinutes = 15
): GeneratedMatchSlot[] {
  const winners = generateSingleEliminationSlots(teams, startTimeIso, durationMinutes, bufferMinutes).map(
    (s) => ({
      ...s,
      bracket_slot: s.bracket_slot === 'FINAL' ? 'WB-FINAL' : `WB-${s.bracket_slot}`,
      match_format: 'double_elimination' as const,
      next_round_slot: undefined,
    })
  );

  const lastWinnerTime = winners.length
    ? new Date(winners[winners.length - 1].scheduled_end).getTime()
    : new Date(startTimeIso).getTime();

  let cursor = lastWinnerTime + bufferMinutes * 60_000;
  const maxRound = Math.max(...winners.map((w) => w.round_number), 1);
  const losersRounds = Math.max(1, maxRound);
  const extra: GeneratedMatchSlot[] = [];

  for (let r = 1; r <= losersRounds; r++) {
    const count = Math.max(1, Math.ceil(teams.length / Math.pow(2, r + 1)));
    for (let m = 1; m <= count; m++) {
      extra.push({
        round_number: maxRound + r,
        match_number: m,
        bracket_slot: `LB-R${r}-M${m}`,
        match_format: 'double_elimination',
        team_a_id: null,
        team_b_id: null,
        winner_team_id: null,
        status: 'scheduled',
        score_details: { bracket: 'losers' },
        scheduled_start: new Date(cursor).toISOString(),
        scheduled_end: new Date(cursor + durationMinutes * 60_000).toISOString(),
      });
      cursor += (durationMinutes + bufferMinutes) * 60_000;
    }
  }

  extra.push({
    round_number: maxRound + losersRounds + 1,
    match_number: 1,
    bracket_slot: 'GRAND-FINAL',
    match_format: 'double_elimination',
    team_a_id: null,
    team_b_id: null,
    winner_team_id: null,
    status: 'scheduled',
    score_details: { bracket: 'grand_final' },
    scheduled_start: new Date(cursor).toISOString(),
    scheduled_end: new Date(cursor + durationMinutes * 60_000).toISOString(),
  });

  return [...winners, ...extra];
}

export interface StandingRow {
  rank: number;
  team_id: string;
  team_name: string;
  short_code: string | null;
  logo_url: string | null;
  color_hex: string | null;
  played: number;
  wins: number;
  draws: number;
  losses: number;
  points_for: number;
  points_against: number;
  diff: number;
  awarded_points: number;
  standings_points: number;
}

export function calculateVerifiedStandings(
  teams: Array<{ id: string; name: string; short_code?: string | null; logo_url?: string | null; color_hex?: string | null }>,
  matches: Array<{
    id: string;
    team_a_id: string | null;
    team_b_id: string | null;
    status: string;
    verification_status?: string;
    score_details?: Record<string, unknown>;
  }>,
  resultsByMatchId: Map<
    string,
    {
      team_a_score: number;
      team_b_score: number;
      winner_team_id: string | null;
      is_draw: boolean;
      verification_status: string;
    }
  >,
  options?: {
    includePending?: boolean;
    teamPoints?: Array<{ team_id: string; points: number; verification_status?: string | null }>;
  }
): StandingRow[] {
  const includePending = Boolean(options?.includePending);
  const table = new Map<string, Omit<StandingRow, 'rank'>>();
  for (const t of teams) {
    table.set(t.id, {
      team_id: t.id,
      team_name: t.name,
      short_code: t.short_code || null,
      logo_url: t.logo_url || null,
      color_hex: t.color_hex || null,
      played: 0,
      wins: 0,
      draws: 0,
      losses: 0,
      points_for: 0,
      points_against: 0,
      diff: 0,
      awarded_points: 0,
      standings_points: 0,
    });
  }

  for (const m of matches) {
    if (!m.team_a_id || !m.team_b_id) continue;
    const sd = m.score_details || {};
    if (sd.bye) continue;

    const mr = resultsByMatchId.get(m.id);
    const verStatus = mr?.verification_status || m.verification_status;
    const isCounted = includePending
      ? Boolean(mr ? verStatus !== 'disputed' : m.status === 'completed' || m.status === 'live')
      : mr
        ? mr.verification_status === 'verified'
        : m.verification_status === 'verified' || (m.status === 'completed' && !m.verification_status);
    if (!isCounted) continue;

    const rowA = table.get(m.team_a_id);
    const rowB = table.get(m.team_b_id);
    if (!rowA || !rowB) continue;

    const scoreA = Number(mr?.team_a_score ?? sd.team_a_total ?? 0);
    const scoreB = Number(mr?.team_b_score ?? sd.team_b_total ?? 0);
    const isDraw = Boolean(mr?.is_draw);

    rowA.played += 1;
    rowB.played += 1;
    rowA.points_for += scoreA;
    rowA.points_against += scoreB;
    rowB.points_for += scoreB;
    rowB.points_against += scoreA;

    if (isDraw || (!mr?.winner_team_id && scoreA === scoreB)) {
      rowA.draws += 1;
      rowB.draws += 1;
      rowA.standings_points += 1;
      rowB.standings_points += 1;
    } else if (mr?.winner_team_id === m.team_a_id || (!mr?.winner_team_id && scoreA > scoreB)) {
      rowA.wins += 1;
      rowB.losses += 1;
      rowA.standings_points += 2;
      rowB.standings_points += 1;
    } else {
      rowB.wins += 1;
      rowA.losses += 1;
      rowB.standings_points += 2;
      rowA.standings_points += 1;
    }
  }

  for (const tp of options?.teamPoints || []) {
    if (tp.verification_status === 'disputed') continue;
    const row = table.get(tp.team_id);
    if (!row) continue;
    const pts = Number(tp.points || 0);
    row.awarded_points += pts;
    row.standings_points += pts;
  }

  const sorted = [...table.values()]
    .map((r) => ({ ...r, diff: r.points_for - r.points_against }))
    .sort(
      (a, b) =>
        b.standings_points - a.standings_points ||
        b.wins - a.wins ||
        b.diff - a.diff ||
        b.awarded_points - a.awarded_points
    );

  return sorted.map((r, i) => ({ rank: i + 1, ...r }));
}
