import type { SupabaseClient } from '@supabase/supabase-js';

export interface ConflictInput {
  db: SupabaseClient;
  venueId?: string | null;
  teamIds?: string[];
  officialIds?: string[];
  startIso: string;
  endIso: string;
  excludeMatchId?: string | null;
  excludeReservationId?: string | null;
  excludeTrainingId?: string | null;
}

export interface ConflictDetail {
  type: 'venue' | 'maintenance' | 'team' | 'official' | 'reservation';
  reason: string;
  conflictingId?: string;
}

export function overlaps(aStart: string, aEnd: string, bStart: string, bEnd: string): boolean {
  const s1 = new Date(aStart).getTime();
  const e1 = new Date(aEnd).getTime();
  const s2 = new Date(bStart).getTime();
  const e2 = new Date(bEnd).getTime();
  return s1 < e2 && s2 < e1;
}

export async function checkScheduleConflicts(input: ConflictInput): Promise<ConflictDetail[]> {
  const conflicts: ConflictDetail[] = [];
  const { db, venueId, teamIds = [], officialIds = [], startIso, endIso } = input;

  // 1. Check active matches overlap for venue / teams / officials
  const { data: matches } = await db
    .from('matches')
    .select('id,venue_id,team_a_id,team_b_id,scheduled_start,scheduled_end,status,bracket_slot')
    .neq('status', 'cancelled')
    .eq('is_archived', false);

  const overlappingMatches = (matches || []).filter(
    (m) =>
      m.id !== input.excludeMatchId &&
      overlaps(startIso, endIso, m.scheduled_start, m.scheduled_end)
  );

  for (const m of overlappingMatches) {
    if (venueId && m.venue_id === venueId) {
      conflicts.push({
        type: 'venue',
        conflictingId: m.id,
        reason: `Venue is already booked by match ${m.bracket_slot || m.id.slice(0, 8)} (${m.scheduled_start}).`,
      });
    }
    for (const tid of teamIds.filter(Boolean)) {
      if (m.team_a_id === tid || m.team_b_id === tid) {
        conflicts.push({
          type: 'team',
          conflictingId: m.id,
          reason: `Team already has an overlapping match (${m.bracket_slot || m.id.slice(0, 8)}).`,
        });
      }
    }
  }

  // 2. Check official double-booking
  if (officialIds.length > 0 && overlappingMatches.length > 0) {
    const matchIds = overlappingMatches.map((m) => m.id);
    const { data: moRows } = await db
      .from('match_officials')
      .select('match_id,official_id')
      .in('match_id', matchIds)
      .in('official_id', officialIds);

    for (const row of moRows || []) {
      conflicts.push({
        type: 'official',
        conflictingId: row.match_id,
        reason: `Assigned official is already scheduled on another match at this time.`,
      });
    }
  }

  // 3. Check facility_reservations & facility_maintenance & training_sessions on the venue
  if (venueId) {
    const [{ data: reservations }, { data: maintenance }, { data: trainings }] = await Promise.all([
      db
        .from('facility_reservations')
        .select('id,title,start_time,end_time,status')
        .eq('venue_id', venueId)
        .neq('status', 'cancelled'),
      db
        .from('facility_maintenance')
        .select('id,title,scheduled_start,scheduled_end,status')
        .eq('venue_id', venueId)
        .in('status', ['scheduled', 'in_progress']),
      db
        .from('training_sessions')
        .select('id,title,start_time,end_time,status')
        .eq('venue_id', venueId)
        .neq('status', 'cancelled')
        .eq('is_archived', false),
    ]);

    for (const resv of reservations || []) {
      if (resv.id === input.excludeReservationId) continue;
      if (overlaps(startIso, endIso, resv.start_time, resv.end_time)) {
        conflicts.push({
          type: 'reservation',
          conflictingId: resv.id,
          reason: `Facility reservation "${resv.title}" overlaps this time window.`,
        });
      }
    }

    for (const maint of maintenance || []) {
      if (overlaps(startIso, endIso, maint.scheduled_start, maint.scheduled_end)) {
        conflicts.push({
          type: 'maintenance',
          conflictingId: maint.id,
          reason: `Facility is closed for maintenance ("${maint.title}") during this window.`,
        });
      }
    }

    for (const tr of trainings || []) {
      if (tr.id === input.excludeTrainingId) continue;
      if (overlaps(startIso, endIso, tr.start_time, tr.end_time)) {
        conflicts.push({
          type: 'venue',
          conflictingId: tr.id,
          reason: `Facility is booked for training session "${tr.title}" during this window.`,
        });
      }
    }
  }

  return conflicts;
}
