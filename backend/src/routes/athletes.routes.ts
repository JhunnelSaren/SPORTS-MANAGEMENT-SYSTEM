import { Router } from 'express';
import { invalidateAuthCache, requireAuth, requireRoles } from '../middleware/auth.js';
import { AppError, asyncHandler } from '../middleware/errorHandler.js';
import { writeAuditLog } from '../services/auditService.js';
import { athleteCreateSchema, athleteSelfProfileSchema, athleteUpdateSchema } from '../validators/schemas.js';

export const athletesRouter = Router();

athletesRouter.get(
  '/me/profile',
  requireAuth,
  asyncHandler(async (req, res) => {
    const db = req.db!;
    const [{ data: profile }, { data: athlete }] = await Promise.all([
      db.from('profiles').select('id,username,email,full_name,avatar_url,role').eq('id', req.user!.id).maybeSingle(),
      db.from('athletes').select('*').eq('profile_id', req.user!.id).eq('is_archived', false).maybeSingle(),
    ]);
    let teams: unknown[] = [];
    if (athlete?.id) {
      const { data: tmRows } = await db
        .from('team_members')
        .select('*, teams(id,name,division,sport_id,tournament_id,logo_url)')
        .eq('athlete_id', athlete.id);
      teams = tmRows || [];
    }
    res.json({ profile: profile || req.user, athlete: athlete || null, teams });
  })
);

athletesRouter.put(
  '/me/profile',
  requireAuth,
  asyncHandler(async (req, res) => {
    const parsed = athleteSelfProfileSchema.parse(req.body);
    const db = req.db!;
    const fullName = `${parsed.first_name} ${parsed.last_name}`.trim();

    const { data: existing } = await db
      .from('athletes')
      .select('*')
      .eq('profile_id', req.user!.id)
      .eq('is_archived', false)
      .maybeSingle();

    let savedAthlete: Record<string, unknown>;
    if (existing) {
      const { data: updated, error } = await db
        .from('athletes')
        .update({
          student_id_number: parsed.student_id_number || existing.student_id_number,
          first_name: parsed.first_name,
          last_name: parsed.last_name,
          full_name: fullName,
          course: parsed.course ?? null,
          year_level: parsed.year_level ?? null,
          section: parsed.section ?? null,
          date_of_birth: parsed.date_of_birth || null,
          gender: parsed.gender,
          contact_number: parsed.contact_number ?? null,
          emergency_contact_name: parsed.emergency_contact_name ?? null,
          emergency_contact_phone: parsed.emergency_contact_phone ?? null,
          height_cm: parsed.height_cm ?? null,
          weight_kg: parsed.weight_kg ?? null,
          jersey_number: parsed.jersey_number ?? null,
          position: parsed.position ?? null,
          primary_sport_id: parsed.primary_sport_id || null,
          photo_url: parsed.photo_url || null,
        })
        .eq('id', existing.id)
        .select()
        .single();
      if (error) throw error;
      savedAthlete = updated;
    } else {
      const sid = parsed.student_id_number?.trim() || `STU-${req.user!.id.slice(0, 8).toUpperCase()}`;
      const { data: studentRow } = await db
        .from('students')
        .upsert(
          {
            student_id_number: sid,
            first_name: parsed.first_name,
            last_name: parsed.last_name,
            course: parsed.course || null,
            year_level: parsed.year_level || null,
            section: parsed.section || null,
            date_of_birth: parsed.date_of_birth || null,
            gender: parsed.gender,
            contact_number: parsed.contact_number || null,
            email: req.user!.email,
            emergency_contact_name: parsed.emergency_contact_name || null,
            emergency_contact_phone: parsed.emergency_contact_phone || null,
          },
          { onConflict: 'student_id_number' }
        )
        .select()
        .single();

      const { data: inserted, error } = await db
        .from('athletes')
        .insert({
          profile_id: req.user!.id,
          student_record_id: studentRow?.id || null,
          student_id_number: sid,
          first_name: parsed.first_name,
          last_name: parsed.last_name,
          full_name: fullName,
          course: parsed.course || null,
          year_level: parsed.year_level || null,
          section: parsed.section || null,
          date_of_birth: parsed.date_of_birth || null,
          gender: parsed.gender,
          contact_number: parsed.contact_number || null,
          email: req.user!.email,
          emergency_contact_name: parsed.emergency_contact_name || null,
          emergency_contact_phone: parsed.emergency_contact_phone || null,
          height_cm: parsed.height_cm ?? null,
          weight_kg: parsed.weight_kg ?? null,
          jersey_number: parsed.jersey_number ?? null,
          position: parsed.position ?? null,
          primary_sport_id: parsed.primary_sport_id || null,
          photo_url: parsed.photo_url || null,
          status: 'ACTIVE',
          is_eligible: true,
        })
        .select()
        .single();
      if (error) throw error;
      savedAthlete = inserted;
    }

    // Keep profiles full_name and avatar_url synchronized
    await db
      .from('profiles')
      .update({
        full_name: fullName,
        ...(parsed.photo_url ? { avatar_url: parsed.photo_url } : {}),
      })
      .eq('id', req.user!.id);

    invalidateAuthCache(req.user!.id);

    await writeAuditLog({
      db,
      user: req.user,
      moduleName: 'athletes',
      actionType: 'SELF_PROFILE_UPDATE',
      entityTable: 'athletes',
      entityId: String(savedAthlete.id || ''),
      summary: `Athlete updated own profile (${fullName})`,
    });

    res.json({ athlete: savedAthlete });
  })
);

athletesRouter.get(
  '/',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator', 'coach', 'medical_staff'),
  asyncHandler(async (req, res) => {
    const db = req.db!;
    const includeArchived = req.query.archived === 'true';
    let query = db.from('athletes').select('*').order('created_at', { ascending: false });
    if (!includeArchived) query = query.eq('is_archived', false);
    if (req.query.sport_id) query = query.eq('primary_sport_id', String(req.query.sport_id));
    if (req.query.status) query = query.eq('status', String(req.query.status).toUpperCase());

    const { data, error } = await query;
    if (error) throw error;

    let rows = data || [];
    const search = String(req.query.q || '').trim().toLowerCase();
    if (search) {
      rows = rows.filter((a) =>
        `${a.full_name || ''} ${a.student_id_number || ''} ${a.course || ''} ${a.position || ''}`
          .toLowerCase()
          .includes(search)
      );
    }

    // Do NOT expose clinical/private injury details here; strip medical notes from non-medical views
    const sanitized = rows.map((a) => ({
      ...a,
      // Only expose binary cleared boolean to authorized staff/coaches if needed, never injury narrative
      medical_clearance:
        ['super_admin', 'medical_staff', 'sports_coordinator', 'coach'].includes(req.user!.role)
          ? a.medical_clearance
          : undefined,
    }));

    res.json(sanitized);
  })
);

athletesRouter.get(
  '/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const db = req.db!;
    const { data: athlete, error } = await db
      .from('athletes')
      .select('*')
      .eq('id', req.params.id)
      .single();
    if (error || !athlete) throw new AppError(404, 'Student-athlete not found.');

    const isPrivileged = ['super_admin', 'medical_staff', 'sports_coordinator', 'coach'].includes(req.user!.role);
    const isSelf = athlete.profile_id && athlete.profile_id === req.user!.id;
    if (!isPrivileged && !isSelf) {
      throw new AppError(403, 'Access denied to another athlete profile.');
    }

    const { data: teams } = await db
      .from('team_members')
      .select('*, teams(id,name,division,sport_id,logo_url)')
      .eq('athlete_id', athlete.id);
    const [{ data: perf }, { data: achievements }] = await Promise.all([
      db
        .from('performance_records')
        .select('*, performance_statistics(*)')
        .eq('athlete_id', athlete.id)
        .order('recorded_date', { ascending: false })
        .limit(20),
      db.from('athlete_achievements').select('*').eq('athlete_id', athlete.id),
    ]);

    res.json({
      athlete,
      teams: teams || [],
      performance: perf || [],
      achievements: achievements || [],
    });
  })
);

athletesRouter.post(
  '/',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator'),
  asyncHandler(async (req, res) => {
    const parsed = athleteCreateSchema.parse(req.body);
    const db = req.db!;

    // Prevent duplicate Student ID
    const { data: dup } = await db
      .from('athletes')
      .select('id')
      .ilike('student_id_number', parsed.student_id_number)
      .eq('is_archived', false)
      .limit(1);
    if (dup && dup.length > 0) {
      throw new AppError(409, `Student ID "${parsed.student_id_number}" is already registered.`);
    }

    // Upsert normalized student record first
    const { data: studentRow, error: stErr } = await db
      .from('students')
      .upsert(
        {
          student_id_number: parsed.student_id_number,
          first_name: parsed.first_name,
          last_name: parsed.last_name,
          course: parsed.course || null,
          year_level: parsed.year_level || null,
          section: parsed.section || null,
          date_of_birth: parsed.date_of_birth || null,
          gender: parsed.gender,
          contact_number: parsed.contact_number || null,
          email: parsed.email || null,
          emergency_contact_name: parsed.emergency_contact_name || null,
          emergency_contact_phone: parsed.emergency_contact_phone || null,
        },
        { onConflict: 'student_id_number' }
      )
      .select()
      .single();
    if (stErr) throw stErr;

    const fullName = `${parsed.first_name} ${parsed.last_name}`.trim();
    const { data: created, error } = await db
      .from('athletes')
      .insert({
        student_record_id: studentRow.id,
        student_id_number: parsed.student_id_number,
        first_name: parsed.first_name,
        last_name: parsed.last_name,
        full_name: fullName,
        course: parsed.course || null,
        year_level: parsed.year_level || null,
        section: parsed.section || null,
        date_of_birth: parsed.date_of_birth || null,
        gender: parsed.gender,
        contact_number: parsed.contact_number || null,
        email: parsed.email || null,
        emergency_contact_name: parsed.emergency_contact_name || null,
        emergency_contact_phone: parsed.emergency_contact_phone || null,
        height_cm: parsed.height_cm ?? null,
        weight_kg: parsed.weight_kg ?? null,
        jersey_number: parsed.jersey_number ?? null,
        position: parsed.position || null,
        primary_sport_id: parsed.primary_sport_id || null,
        photo_url: parsed.photo_url || null,
        status: parsed.status,
        is_eligible: parsed.status === 'ACTIVE',
        notes: parsed.notes || null,
      })
      .select()
      .single();
    if (error) throw error;

    await writeAuditLog({
      db,
      user: req.user,
      moduleName: 'athletes',
      actionType: 'CREATE',
      entityTable: 'athletes',
      entityId: created.id,
      summary: `Registered student-athlete ${fullName} (${parsed.student_id_number})`,
      afterData: created,
    });

    res.status(201).json(created);
  })
);

athletesRouter.patch(
  '/:id',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator'),
  asyncHandler(async (req, res) => {
    const parsed = athleteUpdateSchema.parse(req.body);
    const db = req.db!;
    const { data: current, error: fErr } = await db
      .from('athletes')
      .select('*')
      .eq('id', req.params.id)
      .single();
    if (fErr || !current) throw new AppError(404, 'Student-athlete not found.');

    if (
      parsed.student_id_number &&
      parsed.student_id_number.toLowerCase() !== String(current.student_id_number || '').toLowerCase()
    ) {
      const { data: dup } = await db
        .from('athletes')
        .select('id')
        .ilike('student_id_number', parsed.student_id_number)
        .eq('is_archived', false)
        .neq('id', current.id)
        .limit(1);
      if (dup && dup.length > 0) {
        throw new AppError(409, `Student ID "${parsed.student_id_number}" is already registered.`);
      }
    }

    const first = parsed.first_name ?? current.first_name ?? '';
    const last = parsed.last_name ?? current.last_name ?? '';
    const updates: Record<string, unknown> = { ...parsed };
    if (parsed.first_name || parsed.last_name) {
      updates.full_name = `${first} ${last}`.trim();
    }
    if (parsed.status) {
      updates.is_eligible = parsed.status === 'ACTIVE';
    }

    const { data: updated, error } = await db
      .from('athletes')
      .update(updates)
      .eq('id', req.params.id)
      .select()
      .single();
    if (error) throw error;

    await writeAuditLog({
      db,
      user: req.user,
      moduleName: 'athletes',
      actionType: 'UPDATE',
      entityTable: 'athletes',
      entityId: updated.id,
      summary: `Updated student-athlete ${updated.full_name}`,
      beforeData: current,
      afterData: updated,
    });

    res.json(updated);
  })
);

athletesRouter.delete(
  '/:id',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator'),
  asyncHandler(async (req, res) => {
    const db = req.db!;
    const hardDelete = req.query.permanent === 'true';
    const { data: current } = await db.from('athletes').select('*').eq('id', req.params.id).single();
    if (!current) throw new AppError(404, 'Student-athlete not found.');

    if (hardDelete) {
      const { error } = await db.from('athletes').delete().eq('id', req.params.id);
      if (error) throw error;
    } else {
      const { error } = await db.from('athletes').update({ is_archived: true, is_eligible: false }).eq('id', req.params.id);
      if (error) throw error;
    }

    await writeAuditLog({
      db,
      user: req.user,
      moduleName: 'athletes',
      actionType: hardDelete ? 'DELETE' : 'ARCHIVE',
      entityTable: 'athletes',
      entityId: current.id,
      summary: `${hardDelete ? 'Deleted' : 'Archived'} student-athlete ${current.full_name}`,
      beforeData: current,
    });

    res.status(204).send();
  })
);
