import { Router } from 'express';
import { requireAuth, requireRoles } from '../middleware/auth.js';
import { AppError, asyncHandler } from '../middleware/errorHandler.js';
import { writeAuditLog } from '../services/auditService.js';
import { clearanceCreateSchema, injuryCreateSchema } from '../validators/schemas.js';

export const medicalRouter = Router();

// All medical routes strictly restricted to Medical Staff and Super Administrator
medicalRouter.use(requireAuth, requireRoles('super_admin', 'medical_staff'));

medicalRouter.get(
  '/injuries',
  asyncHandler(async (req, res) => {
    const { data, error } = await req.db!
      .from('injury_records')
      .select('*, athletes(id,full_name,student_id_number,status)')
      .order('injury_date', { ascending: false });
    if (error) throw error;
    res.json(data || []);
  })
);

medicalRouter.post(
  '/injuries',
  asyncHandler(async (req, res) => {
    const parsed = injuryCreateSchema.parse(req.body);
    const db = req.db!;
    const { data, error } = await db
      .from('injury_records')
      .insert({
        ...parsed,
        reported_by: req.user!.id,
      })
      .select('*, athletes(id,full_name)')
      .single();
    if (error) throw error;

    if (parsed.status !== 'recovered') {
      await db.from('athletes').update({ status: 'INJURED', medical_clearance: false, is_eligible: false }).eq('id', parsed.athlete_id);
    }

    await writeAuditLog({
      db,
      user: req.user,
      moduleName: 'medical',
      actionType: 'CREATE_INJURY',
      entityTable: 'injury_records',
      entityId: data.id,
      summary: `Logged confidential medical injury (${parsed.severity}) for athlete ${parsed.athlete_id}`,
    });
    res.status(201).json(data);
  })
);

medicalRouter.patch(
  '/injuries/:id',
  asyncHandler(async (req, res) => {
    const parsed = injuryCreateSchema.partial().parse(req.body);
    const db = req.db!;
    const { data, error } = await db.from('injury_records').update(parsed).eq('id', req.params.id).select().single();
    if (error) throw error;
    res.json(data);
  })
);

medicalRouter.get(
  '/clearances',
  asyncHandler(async (req, res) => {
    const { data, error } = await req.db!
      .from('medical_clearances')
      .select('*, athletes(id,full_name,student_id_number,medical_clearance)')
      .order('assessment_date', { ascending: false });
    if (error) throw error;
    res.json(data || []);
  })
);

medicalRouter.post(
  '/clearances',
  asyncHandler(async (req, res) => {
    const parsed = clearanceCreateSchema.parse(req.body);
    const db = req.db!;
    const { data, error } = await db
      .from('medical_clearances')
      .insert({
        ...parsed,
        assessed_by: req.user!.id,
      })
      .select('*, athletes(id,full_name)')
      .single();
    if (error) throw error;

    // Reflect return-to-play status cleanly onto athlete eligibility flag
    const isCleared = parsed.return_to_play_status === 'cleared';
    const nextAthleteStatus = parsed.return_to_play_status === 'not_cleared' ? 'INJURED' : 'ACTIVE';
    await db
      .from('athletes')
      .update({ medical_clearance: isCleared, is_eligible: isCleared, status: nextAthleteStatus })
      .eq('id', parsed.athlete_id);

    if (parsed.injury_record_id && isCleared) {
      await db.from('injury_records').update({ status: 'recovered' }).eq('id', parsed.injury_record_id);
    }

    await writeAuditLog({
      db,
      user: req.user,
      moduleName: 'medical',
      actionType: 'MEDICAL_CLEARANCE',
      entityTable: 'medical_clearances',
      entityId: data.id,
      summary: `Updated return-to-play status (${parsed.return_to_play_status})`,
    });
    res.status(201).json(data);
  })
);

medicalRouter.patch(
  '/clearances/:id',
  asyncHandler(async (req, res) => {
    const parsed = clearanceCreateSchema.partial().parse(req.body);
    const db = req.db!;
    const { data: current } = await db.from('medical_clearances').select('*').eq('id', req.params.id).single();
    if (!current) throw new AppError(404, 'Clearance record not found.');

    const { data, error } = await db
      .from('medical_clearances')
      .update(parsed)
      .eq('id', req.params.id)
      .select('*, athletes(id,full_name,student_id_number,medical_clearance)')
      .single();
    if (error) throw error;

    const rtp = parsed.return_to_play_status || current.return_to_play_status;
    const isCleared = rtp === 'cleared';
    const nextAthleteStatus = rtp === 'not_cleared' ? 'INJURED' : 'ACTIVE';
    await db
      .from('athletes')
      .update({ medical_clearance: isCleared, is_eligible: isCleared, status: nextAthleteStatus })
      .eq('id', data.athlete_id);

    res.json(data);
  })
);

medicalRouter.delete(
  '/clearances/:id',
  asyncHandler(async (req, res) => {
    const { data: cur } = await req.db!.from('medical_clearances').select('id').eq('id', req.params.id).maybeSingle();
    if (!cur) throw new AppError(404, 'Clearance record not found.');
    const { error } = await req.db!.from('medical_clearances').delete().eq('id', req.params.id);
    if (error) throw error;
    res.status(204).send();
  })
);

medicalRouter.delete(
  '/injuries/:id',
  asyncHandler(async (req, res) => {
    const { data: cur } = await req.db!.from('injury_records').select('id').eq('id', req.params.id).maybeSingle();
    if (!cur) throw new AppError(404, 'Injury record not found.');
    const { error } = await req.db!.from('injury_records').delete().eq('id', req.params.id);
    if (error) throw error;
    res.status(204).send();
  })
);
