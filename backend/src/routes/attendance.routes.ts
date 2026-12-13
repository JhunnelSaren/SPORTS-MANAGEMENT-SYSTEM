import { Router } from 'express';
import { requireAuth, requireRoles } from '../middleware/auth.js';
import { asyncHandler } from '../middleware/errorHandler.js';
import { writeAuditLog } from '../services/auditService.js';
import { attendanceBatchSchema } from '../validators/schemas.js';

export const attendanceRouter = Router();

attendanceRouter.get(
  '/summary',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator', 'coach'),
  asyncHandler(async (req, res) => {
    const db = req.db!;
    const [{ data: trAtt }, { data: mAtt }, { data: athletes }] = await Promise.all([
      db.from('attendance').select('*').order('recorded_at', { ascending: false }),
      db.from('match_attendance').select('*').order('recorded_at', { ascending: false }),
      db.from('athletes').select('id,full_name,student_id_number').eq('is_archived', false),
    ]);

    const combined = [
      ...(trAtt || []).map((a) => ({
        id: a.id,
        kind: a.training_session_id ? 'training' : 'match',
        session_id: a.training_session_id || a.game_id,
        athlete_id: a.player_id,
        team_id: a.team_id,
        status: String(a.status || '').toLowerCase(),
        notes: a.notes,
        recorded_at: a.recorded_at,
      })),
      ...(mAtt || []).map((a) => ({
        id: a.id,
        kind: 'match',
        session_id: a.match_id,
        athlete_id: a.athlete_id,
        team_id: a.team_id,
        status: String(a.status || '').toLowerCase(),
        notes: a.remarks,
        recorded_at: a.recorded_at,
      })),
    ];

    const byAthlete = new Map<string, { present: number; absent: number; late: number; excused: number; total: number }>();
    for (const row of combined) {
      const s = byAthlete.get(row.athlete_id) || { present: 0, absent: 0, late: 0, excused: 0, total: 0 };
      if (row.status === 'present') s.present += 1;
      else if (row.status === 'absent') s.absent += 1;
      else if (row.status === 'late') s.late += 1;
      else if (row.status === 'excused') s.excused += 1;
      s.total += 1;
      byAthlete.set(row.athlete_id, s);
    }

    const athleteSummaries = (athletes || []).map((ath) => {
      const counts = byAthlete.get(ath.id) || { present: 0, absent: 0, late: 0, excused: 0, total: 0 };
      const rate = counts.total > 0 ? Math.round(((counts.present + counts.late) / counts.total) * 100) : 0;
      return { athlete_id: ath.id, full_name: ath.full_name, student_id_number: ath.student_id_number, ...counts, attendance_rate: rate };
    });

    res.json({ records: combined, athleteSummaries });
  })
);

attendanceRouter.put(
  '/training/:sessionId',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator', 'coach'),
  asyncHandler(async (req, res) => {
    const parsed = attendanceBatchSchema.parse(req.body);
    const db = req.db!;
    const sessionId = req.params.sessionId;
    const saved: unknown[] = [];

    for (const entry of parsed.entries) {
      const upperStatus = entry.status.toUpperCase();
      const { data: existing } = await db
        .from('attendance')
        .select('id')
        .eq('training_session_id', sessionId)
        .eq('player_id', entry.athlete_id)
        .maybeSingle();

      if (existing) {
        const { data, error } = await db
          .from('attendance')
          .update({
            status: upperStatus,
            team_id: entry.team_id || null,
            notes: entry.notes || null,
            recorded_by: req.user!.id,
            recorded_at: new Date().toISOString(),
          })
          .eq('id', existing.id)
          .select()
          .single();
        if (error) throw error;
        saved.push(data);
      } else {
        const { data, error } = await db
          .from('attendance')
          .insert({
            training_session_id: sessionId,
            player_id: entry.athlete_id,
            team_id: entry.team_id || null,
            status: upperStatus,
            notes: entry.notes || null,
            recorded_by: req.user!.id,
          })
          .select()
          .single();
        if (error) throw error;
        saved.push(data);
      }
    }

    await writeAuditLog({
      db,
      user: req.user,
      moduleName: 'attendance',
      actionType: 'SAVE_TRAINING_ATTENDANCE',
      entityTable: 'attendance',
      entityId: sessionId,
      summary: `Saved attendance for ${saved.length} athlete(s) in training session`,
    });
    res.json({ saved_count: saved.length, records: saved });
  })
);

attendanceRouter.put(
  '/match/:matchId',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator', 'coach', 'referee'),
  asyncHandler(async (req, res) => {
    const parsed = attendanceBatchSchema.parse(req.body);
    const db = req.db!;
    const matchId = req.params.matchId;

    const payload = parsed.entries.map((entry) => ({
      match_id: matchId,
      athlete_id: entry.athlete_id,
      team_id: entry.team_id || null,
      status: entry.status.toLowerCase(),
      remarks: entry.notes || null,
      recorded_by: req.user!.id,
      recorded_at: new Date().toISOString(),
    }));

    const { data, error } = await db
      .from('match_attendance')
      .upsert(payload, { onConflict: 'match_id,athlete_id' })
      .select();
    if (error) throw error;

    await writeAuditLog({
      db,
      user: req.user,
      moduleName: 'attendance',
      actionType: 'SAVE_MATCH_ATTENDANCE',
      entityTable: 'match_attendance',
      entityId: matchId,
      summary: `Saved competition attendance for ${(data || []).length} athlete(s)`,
    });
    res.json({ saved_count: (data || []).length, records: data || [] });
  })
);
