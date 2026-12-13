import { Router } from 'express';
import { requireAuth, requireRoles } from '../middleware/auth.js';
import { AppError, asyncHandler } from '../middleware/errorHandler.js';
import { writeAuditLog } from '../services/auditService.js';
import { sportCreateSchema, teamCreateSchema, teamMemberAddSchema } from '../validators/schemas.js';

export const sportsTeamsRouter = Router();

function slugify(input: string): string {
  return (
    input
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'sport'
  );
}

/* ==================== SPORTS ==================== */
sportsTeamsRouter.get(
  '/sports',
  requireAuth,
  asyncHandler(async (req, res) => {
    const db = req.db!;
    const { data, error } = await db
      .from('sports')
      .select('*')
      .eq('is_archived', false)
      .order('category')
      .order('name');
    if (error) throw error;
    res.json(data || []);
  })
);

sportsTeamsRouter.post(
  '/sports',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator'),
  asyncHandler(async (req, res) => {
    const parsed = sportCreateSchema.parse(req.body);
    if (parsed.max_players < parsed.min_players) {
      throw new AppError(400, 'max_players cannot be less than min_players.');
    }
    const db = req.db!;
    const slug = slugify(parsed.name);
    const { data, error } = await db
      .from('sports')
      .insert({
        name: parsed.name,
        slug,
        sport_code: parsed.sport_code?.toUpperCase() || slug.replace(/-/g, '').slice(0, 6).toUpperCase(),
        category: parsed.category,
        participant_type: parsed.participant_type,
        scoring_type: parsed.scoring_type,
        min_players: parsed.min_players,
        max_players: parsed.max_players,
        divisions: parsed.divisions,
        stat_schema: parsed.stat_schema,
        description: parsed.description || null,
        created_by: req.user!.id,
      })
      .select()
      .single();
    if (error) throw error;

    await writeAuditLog({
      db,
      user: req.user,
      moduleName: 'sports',
      actionType: 'CREATE',
      entityTable: 'sports',
      entityId: data.id,
      summary: `Created sport category ${data.name}`,
      afterData: data,
    });
    res.status(201).json(data);
  })
);

sportsTeamsRouter.patch(
  '/sports/:id',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator'),
  asyncHandler(async (req, res) => {
    const parsed = sportCreateSchema.partial().parse(req.body);
    const db = req.db!;
    const { data: current } = await db.from('sports').select('*').eq('id', req.params.id).single();
    if (!current) throw new AppError(404, 'Sport not found.');
    const minP = parsed.min_players ?? current.min_players;
    const maxP = parsed.max_players ?? current.max_players;
    if (maxP < minP) throw new AppError(400, 'max_players cannot be less than min_players.');

    const updates: Record<string, unknown> = { ...parsed };
    if (parsed.name) updates.slug = slugify(parsed.name);
    const { data, error } = await db.from('sports').update(updates).eq('id', req.params.id).select().single();
    if (error) throw error;

    await writeAuditLog({
      db,
      user: req.user,
      moduleName: 'sports',
      actionType: 'UPDATE',
      entityTable: 'sports',
      entityId: data.id,
      summary: `Updated sport ${data.name}`,
      beforeData: current,
      afterData: data,
    });
    res.json(data);
  })
);

sportsTeamsRouter.delete(
  '/sports/:id',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator'),
  asyncHandler(async (req, res) => {
    const db = req.db!;
    const { data: current } = await db.from('sports').select('*').eq('id', req.params.id).single();
    if (!current) throw new AppError(404, 'Sport not found.');
    const permanent = req.query.permanent === 'true';
    if (permanent) {
      const { error } = await db.from('sports').delete().eq('id', req.params.id);
      if (error) throw error;
    } else {
      const { error } = await db.from('sports').update({ is_archived: true, is_active: false }).eq('id', req.params.id);
      if (error) throw error;
    }
    await writeAuditLog({
      db,
      user: req.user,
      moduleName: 'sports',
      actionType: permanent ? 'DELETE' : 'ARCHIVE',
      entityTable: 'sports',
      entityId: current.id,
      summary: `${permanent ? 'Deleted' : 'Archived'} sport ${current.name}`,
    });
    res.status(204).send();
  })
);

/* ==================== TEAMS & ROSTER MEMBERS ==================== */
sportsTeamsRouter.get(
  '/teams',
  requireAuth,
  asyncHandler(async (req, res) => {
    const db = req.db!;
    let tQuery = db.from('teams').select('*').eq('is_archived', false).order('created_at', { ascending: false });
    if (req.query.tournament_id) tQuery = tQuery.eq('tournament_id', String(req.query.tournament_id));
    if (req.query.sport_id) tQuery = tQuery.eq('sport_id', String(req.query.sport_id));

    const [{ data: teams, error }, { data: members }, { data: coaches }] = await Promise.all([
      tQuery,
      db.from('team_members').select('team_id,status'),
      db.from('team_coaches').select('team_id,role_type,coaches(id,full_name)'),
    ]);
    if (error) throw error;

    const enriched = (teams || []).map((t) => ({
      ...t,
      roster_count: (members || []).filter((m) => m.team_id === t.id && m.status === 'active').length,
      coaches: (coaches || []).filter((c) => c.team_id === t.id),
    }));
    res.json(enriched);
  })
);

sportsTeamsRouter.post(
  '/teams',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator'),
  asyncHandler(async (req, res) => {
    const parsed = teamCreateSchema.parse(req.body);
    const db = req.db!;
    const { data, error } = await db
      .from('teams')
      .insert({
        tournament_id: parsed.tournament_id,
        sport_id: parsed.sport_id,
        name: parsed.name,
        short_code: parsed.short_code?.toUpperCase() || parsed.name.slice(0, 4).toUpperCase(),
        division: parsed.division,
        color_hex: parsed.color_hex,
        logo_url: parsed.logo_url || null,
        captain_player_id: parsed.captain_player_id || null,
        achievement_summary: parsed.achievement_summary || null,
        status: parsed.status,
      })
      .select()
      .single();
    if (error) throw error;

    await db.from('tournament_teams').upsert(
      {
        tournament_id: data.tournament_id,
        team_id: data.id,
        sport_id: data.sport_id,
        division: data.division,
        registration_status: data.status === 'active' ? 'approved' : 'pending',
      },
      { onConflict: 'tournament_id,team_id' }
    );

    if (parsed.coach_id) {
      await db.from('team_coaches').upsert(
        { team_id: data.id, coach_id: parsed.coach_id, role_type: 'head_coach' },
        { onConflict: 'team_id,coach_id' }
      );
    }

    await writeAuditLog({
      db,
      user: req.user,
      moduleName: 'teams',
      actionType: 'CREATE',
      entityTable: 'teams',
      entityId: data.id,
      summary: `Created team ${data.name} (${data.division})`,
      afterData: data,
    });
    res.status(201).json(data);
  })
);

sportsTeamsRouter.patch(
  '/teams/:id',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator'),
  asyncHandler(async (req, res) => {
    const parsed = teamCreateSchema.partial().parse(req.body);
    const db = req.db!;
    const { data: current } = await db.from('teams').select('*').eq('id', req.params.id).single();
    if (!current) throw new AppError(404, 'Team not found.');
    const updates: Record<string, unknown> = { ...parsed };
    if (parsed.logo_url !== undefined) updates.logo_url = parsed.logo_url || null;
    delete updates.coach_id;
    const { data, error } = await db.from('teams').update(updates).eq('id', req.params.id).select().single();
    if (error) throw error;

    if (parsed.coach_id) {
      await db.from('team_coaches').upsert(
        { team_id: data.id, coach_id: parsed.coach_id, role_type: 'head_coach' },
        { onConflict: 'team_id,coach_id' }
      );
    }

    await writeAuditLog({
      db,
      user: req.user,
      moduleName: 'teams',
      actionType: 'UPDATE',
      entityTable: 'teams',
      entityId: data.id,
      summary: `Updated team ${data.name}`,
      beforeData: current,
      afterData: data,
    });
    res.json(data);
  })
);

sportsTeamsRouter.delete(
  '/teams/:id',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator'),
  asyncHandler(async (req, res) => {
    const db = req.db!;
    const { data: current } = await db.from('teams').select('*').eq('id', req.params.id).single();
    if (!current) throw new AppError(404, 'Team not found.');
    const permanent = req.query.permanent === 'true';
    if (permanent) {
      const { error } = await db.from('teams').delete().eq('id', req.params.id);
      if (error) throw error;
    } else {
      const { error } = await db.from('teams').update({ is_archived: true, status: 'withdrawn' }).eq('id', req.params.id);
      if (error) throw error;
    }
    await writeAuditLog({
      db,
      user: req.user,
      moduleName: 'teams',
      actionType: permanent ? 'DELETE' : 'ARCHIVE',
      entityTable: 'teams',
      entityId: current.id,
      summary: `${permanent ? 'Deleted' : 'Archived'} team ${current.name}`,
    });
    res.status(204).send();
  })
);

sportsTeamsRouter.get(
  '/teams/:id/members',
  requireAuth,
  asyncHandler(async (req, res) => {
    const db = req.db!;
    const { data, error } = await db
      .from('team_members')
      .select('*, athletes(id,full_name,student_id_number,jersey_number,position,status,course,year_level)')
      .eq('team_id', req.params.id)
      .order('joined_at');
    if (error) throw error;
    res.json(data || []);
  })
);

sportsTeamsRouter.post(
  '/teams/:id/members',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator'),
  asyncHandler(async (req, res) => {
    const parsed = teamMemberAddSchema.parse(req.body);
    const db = req.db!;
    const { data: team } = await db.from('teams').select('*').eq('id', req.params.id).single();
    if (!team) throw new AppError(404, 'Team not found.');

    const { data: settings } = await db.from('system_settings').select('allow_multi_sport_athletes').eq('id', 'default').maybeSingle();
    if (!settings?.allow_multi_sport_athletes) {
      // Prevent duplicate active athlete assignments across teams in same tournament unless allowed
      const { data: sameTournTeams } = await db.from('teams').select('id').eq('tournament_id', team.tournament_id).eq('is_archived', false);
      const tIds = (sameTournTeams || []).map((t) => t.id);
      if (tIds.length > 0) {
        const { data: existingAssign } = await db
          .from('team_members')
          .select('id,team_id')
          .eq('athlete_id', parsed.athlete_id)
          .eq('status', 'active')
          .in('team_id', tIds);
        if (existingAssign && existingAssign.length > 0) {
          throw new AppError(409, 'Athlete already has an active team assignment in this tournament.');
        }
      }
    }

    const { data, error } = await db
      .from('team_members')
      .insert({
        team_id: team.id,
        athlete_id: parsed.athlete_id,
        jersey_number: parsed.jersey_number ?? null,
        position: parsed.position || null,
        is_captain: parsed.is_captain,
        status: 'active',
      })
      .select()
      .single();
    if (error) throw error;

    if (parsed.is_captain) {
      await db.from('teams').update({ captain_player_id: parsed.athlete_id }).eq('id', team.id);
    }

    // Keep legacy team_rosters table synchronized seamlessly
    await db.from('team_rosters').upsert(
      {
        team_id: team.id,
        athlete_id: parsed.athlete_id,
        tournament_id: team.tournament_id,
        sport_id: team.sport_id,
        jersey_number: parsed.jersey_number ?? null,
        role_in_team: parsed.is_captain ? 'Captain' : parsed.position || 'Player',
        is_active: true,
      },
      { onConflict: 'team_id,athlete_id' }
    );

    await writeAuditLog({
      db,
      user: req.user,
      moduleName: 'teams',
      actionType: 'ROSTER_ADD',
      entityTable: 'team_members',
      entityId: data.id,
      summary: `Added athlete to team ${team.name}`,
    });
    res.status(201).json(data);
  })
);

sportsTeamsRouter.delete(
  '/teams/:id/members/:athleteId',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator'),
  asyncHandler(async (req, res) => {
    const db = req.db!;
    const { error } = await db
      .from('team_members')
      .delete()
      .eq('team_id', req.params.id)
      .eq('athlete_id', req.params.athleteId);
    if (error) throw error;
    await db
      .from('team_rosters')
      .delete()
      .eq('team_id', req.params.id)
      .eq('athlete_id', req.params.athleteId);
    res.status(204).send();
  })
);
