/**
 * Module 4: Rosters Hub (Teams & Squads, Players Registry, Attendance & Box Score Stats).
 * Medical Readiness completely removed.
 * 3-Role RBAC only (Admin, Scorekeeper, Athlete — Coach user removed).
 */

import {
  can,
  getActiveEvent,
  getAthlete,
  getEventSports,
  getSport,
  getTeam,
  loadAllData,
  refreshCurrentView,
  state,
} from '../state.js';
import { formatSportDropdownLabel, formatSportMetaShort } from '../config.js';
import { bindSearchInput, closeModal, esc, fmtDateTime, getViewContainer, openModal, sortableTh, statusBadgeHtml, toast } from '../ui.js';

export const rostersActions = {
  'open-create-team': () => openTeamModal(null),
  'open-edit-team': (el) => openTeamModal(getTeam(el.dataset.teamId)),
  'delete-team': async (el) => {
    const tm = getTeam(el.dataset.teamId);
    if (!tm || !window.confirm(`Delete team "${tm.name}" (${tm.division})?`)) return;
    try {
      await state.api.deleteTeam(tm.id);
      toast(`Deleted team "${tm.name}".`, 'info');
      await loadAllData();
      await refreshCurrentView();
    } catch (err) {
      toast(err.message, 'error');
    }
  },
  'open-roster-modal': (el) => openRosterModal(el.dataset.teamId),
  'open-add-athlete': () => openAthleteModal(null),
  'open-edit-athlete': (el) => openAthleteModal(getAthlete(el.dataset.athleteId)),
  'open-athlete-history': (el) => openAthleteHistoryModal(el.dataset.athleteId),
  'toggle-eligible': async (el) => {
    const ath = getAthlete(el.dataset.athleteId);
    if (!ath) return;
    try {
      await state.api.updateAthlete(ath.id, { is_eligible: !ath.is_eligible });
      toast(`${ath.full_name} marked ${!ath.is_eligible ? 'Eligible' : 'Ineligible'}.`, 'success');
      await loadAllData();
      await refreshCurrentView();
    } catch (err) {
      toast(err.message, 'error');
    }
  },
  'delete-athlete': async (el) => {
    const ath = getAthlete(el.dataset.athleteId);
    if (!ath || !window.confirm(`Delete player "${ath.full_name}"?`)) return;
    try {
      await state.api.deleteAthlete(ath.id);
      toast('Player removed.', 'info');
      await loadAllData();
      await refreshCurrentView();
    } catch (err) {
      toast(err.message, 'error');
    }
  },
  'delete-attendance': async (el) => {
    if (!window.confirm('Delete this attendance entry?')) return;
    try {
      await state.api.deleteAttendance(el.dataset.entryId);
      toast('Attendance entry deleted.', 'info');
      await loadAllData();
      await refreshCurrentView();
    } catch (err) {
      toast(err.message, 'error');
    }
  },
  'delete-stat': async (el) => {
    if (!window.confirm('Delete this box-score entry?')) return;
    try {
      await state.api.deleteStatistic(el.dataset.entryId);
      toast('Box-score entry deleted.', 'info');
      await loadAllData();
      await refreshCurrentView();
    } catch (err) {
      toast(err.message, 'error');
    }
  },
};

export function renderRostersModule() {
  const hash = (window.location.hash || '').replace('#', '');
  if (['teams', 'athletes', 'attendance'].includes(hash)) {
    state.filters.rostersSub = hash;
  }
  const sub = state.filters.rostersSub || 'teams';
  const container = getViewContainer();
  const activeEv = getActiveEvent();
  const evSports = getEventSports(activeEv);

  const subnavHtml = `
    <div class="subnav-pills" role="tablist" aria-label="Rosters Sub-Modules">
      <button type="button" class="subnav-btn" role="tab" aria-selected="${sub === 'teams'}" data-rosters-sub="teams">Teams (${state.teams.filter((t) => !activeEv || t.tournament_id === activeEv.id).length})</button>
      <button type="button" class="subnav-btn" role="tab" aria-selected="${sub === 'athletes'}" data-rosters-sub="athletes">Players (${state.athletes.length})</button>
      <button type="button" class="subnav-btn" role="tab" aria-selected="${sub === 'attendance'}" data-rosters-sub="attendance">Attendance &amp; Box Scores</button>
    </div>
  `;

  if (sub === 'athletes') {
    renderAthletesSubView(container, subnavHtml);
  } else if (sub === 'attendance') {
    renderAttendanceStatsSubView(container, subnavHtml, activeEv);
  } else {
    renderTeamsSubView(container, subnavHtml, activeEv, evSports);
  }

  document.querySelectorAll('[data-rosters-sub]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.filters.rostersSub = btn.dataset.rostersSub;
      window.location.hash = state.filters.rostersSub;
      renderRostersModule();
    });
  });
}

function renderTeamsSubView(container, subnavHtml, activeEv, evSports) {
  const spFilter = state.filters.teamsSportId;
  const q = (state.filters.teamsSearch || '').toLowerCase();
  const teams = state.teams.filter((t) => {
    if (activeEv && t.tournament_id !== activeEv.id) return false;
    if (spFilter && t.sport_id !== spFilter) return false;
    if (q && !`${t.name} ${t.division} ${t.manager_name || ''}`.toLowerCase().includes(q)) return false;
    return true;
  });

  const eventOpts = state.tournaments.length
    ? state.tournaments.map((t) => `<option value="${esc(t.id)}" ${t.id === activeEv?.id ? 'selected' : ''}>${esc(t.name)} (${esc(t.season)})</option>`).join('')
    : '<option value="">No Events Created</option>';

  container.innerHTML = `
    <div class="view-header">
      <div>
        <h1>Teams &amp; Squad Rosters</h1>
        <p class="muted">${activeEv ? `Participating teams for ${esc(activeEv.name)}` : 'Create an Event first to organize participating squads.'}</p>
      </div>
      ${can('admin') && activeEv ? '<button type="button" class="btn btn-cerulean" data-action="open-create-team">+ Create Team</button>' : ''}
    </div>

    ${subnavHtml}

    <section class="section-card" aria-label="Teams table">
      <search class="filter-bar">
        <select id="teams-event-filter" aria-label="Filter by Event">${eventOpts}</select>
        <input type="search" id="teams-search" placeholder="Search team, division, or manager…" value="${esc(state.filters.teamsSearch || '')}" aria-label="Search teams">
        <select id="teams-sport-filter" aria-label="Filter by Sport">
          <option value="">All Included Sports</option>
          ${evSports.map((s) => `<option value="${esc(s.id)}" ${spFilter === s.id ? 'selected' : ''}>${esc(formatSportDropdownLabel(s))}</option>`).join('')}
        </select>
        <span class="filter-count">${teams.length} team${teams.length === 1 ? '' : 's'}</span>
      </search>
      <div class="table-wrapper" tabindex="0" role="region" aria-label="Teams data table">
        <table id="teams-table" class="responsive-stack" data-sortable>
          <thead>
            <tr>
              ${sortableTh('teams-table', 0, 'Team', 'text')}
              ${sortableTh('teams-table', 1, 'Sport', 'text')}
              ${sortableTh('teams-table', 2, 'Division', 'text')}
              <th scope="col">Manager / Captain</th>
              ${sortableTh('teams-table', 4, 'Roster', 'number')}
              ${sortableTh('teams-table', 5, 'Status', 'text')}
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            ${teams.length ? teams.map((t) => {
              const sp = getSport(t.sport_id);
              const cap = getAthlete(t.captain_player_id);
              const minP = sp?.min_players || 1;
              const maxP = sp?.max_players || 15;
              const cnt = Number(t.roster_count || 0);
              const pct = Math.min(100, Math.round((cnt / Math.max(1, minP)) * 100));
              const color = t.color_hex || '#113b67';
              return `
                <tr>
                  <th scope="row">
                    <div style="display:flex; align-items:center; gap:0.65rem;">
                      ${t.logo_url
                        ? `<img src="${esc(t.logo_url)}" alt="${esc(t.name)}" style="inline-size:36px; block-size:36px; border-radius:50%; object-fit:cover;">`
                        : `<span class="avatar-circle" style="background:${esc(color)}; color:#ffffff;">${esc((t.short_code || t.name.slice(0, 2)).toUpperCase().slice(0, 3))}</span>`}
                      <div><div class="cell-title">${esc(t.name)}</div><div class="hint"><span class="mono-code">${esc(t.short_code || '—')}</span></div></div>
                    </div>
                  </th>
                  <td data-label="Sport">${esc(sp?.name || 'Sport')}<div class="hint">${esc(formatSportMetaShort(sp))}</div></td>
                  <td data-label="Division">${esc(t.division)}</td>
                  <td data-label="Manager">${t.manager_name ? esc(t.manager_name) : '<span class="hint">No manager</span>'}${cap ? `<div class="hint">Captain: ${esc(cap.full_name)}</div>` : ''}</td>
                  <td data-label="Roster" data-sort-val="${cnt}" style="min-inline-size:150px;">
                    <div class="tabular-nums small"><strong>${cnt}</strong> / ${minP} min (max ${maxP})</div>
                    <div class="progress-track"><div class="progress-fill ${cnt >= minP ? 'ready' : ''}" style="inline-size:${pct}%;"></div></div>
                  </td>
                  <td data-label="Status">${statusBadgeHtml(t.status)}</td>
                  <td data-label="Actions">
                    <div class="row-actions">
                      <button type="button" class="btn btn-secondary btn-sm" data-action="open-roster-modal" data-team-id="${esc(t.id)}">${can('admin') ? 'Manage Roster' : 'View Roster'}</button>
                      ${can('admin') ? `<button type="button" class="btn btn-secondary btn-sm" data-action="open-edit-team" data-team-id="${esc(t.id)}">Edit</button>` : ''}
                      ${can('admin') ? `<button type="button" class="btn btn-danger-soft btn-sm" data-action="delete-team" data-team-id="${esc(t.id)}">Delete</button>` : ''}
                    </div>
                  </td>
                </tr>`;
            }).join('') : `
              <tr><td colspan="7" class="empty-cell">
                <strong>No teams yet.</strong>
                <div class="hint">${activeEv ? 'Add teams here, or edit your event in Events to enroll teams across all its sports at once.' : 'Create an Event first in Events and include your participating teams.'}</div>
                ${can('admin') && activeEv ? '<div style="margin-block-start:0.65rem;"><button type="button" class="btn btn-cerulean btn-sm" data-action="open-create-team">+ Create Team</button></div>' : ''}
              </td></tr>`}
          </tbody>
        </table>
      </div>
    </section>
  `;

  document.getElementById('teams-event-filter')?.addEventListener('change', (e) => {
    state.activeEventId = e.target.value;
    state.filters.teamsSportId = '';
    try { localStorage.setItem('sp_active_event_id', state.activeEventId); } catch {}
    renderRostersModule();
  });
  bindSearchInput('teams-search', (val) => { state.filters.teamsSearch = val; }, renderRostersModule);
  document.getElementById('teams-sport-filter').addEventListener('change', (e) => {
    state.filters.teamsSportId = e.target.value;
    renderRostersModule();
  });
}

function renderAthletesSubView(container, subnavHtml) {
  const spFilter = state.filters.athletesSportId;
  const q = (state.filters.athletesSearch || '').toLowerCase();
  const rows = state.athletes.filter((a) => {
    if (spFilter && a.primary_sport_id !== spFilter) return false;
    if (q && !`${a.full_name} ${a.player_number || ''} ${a.position || ''}`.toLowerCase().includes(q)) return false;
    return true;
  });

  container.innerHTML = `
    <div class="view-header">
      <div>
        <h1>Players Directory</h1>
        <p class="muted">Track unique player IDs, jersey numbers, tournament eligibility, and career game history.</p>
      </div>
      ${can('admin') ? '<button type="button" class="btn btn-cerulean" data-action="open-add-athlete">+ Add Player</button>' : ''}
    </div>

    ${subnavHtml}

    <section class="section-card" aria-label="Players table">
    <search class="filter-bar">
      <input type="search" id="athletes-search" placeholder="Search name, PLR ID, or position…" value="${esc(state.filters.athletesSearch || '')}" aria-label="Search players">
      <select id="athletes-sport-filter" aria-label="Filter by sport">
        <option value="">All Sports</option>
        ${state.sports.map((s) => `<option value="${esc(s.id)}" ${spFilter === s.id ? 'selected' : ''}>${esc(formatSportDropdownLabel(s))}</option>`).join('')}
      </select>
      <span class="filter-count">${rows.length} player${rows.length === 1 ? '' : 's'}</span>
    </search>

    <div class="table-wrapper" tabindex="0" role="region" aria-label="Players data table">
      <table id="athletes-table" class="responsive-stack" data-sortable>
        <thead>
          <tr>
            ${sortableTh('athletes-table', 0, 'Player #', 'text')}
            ${sortableTh('athletes-table', 1, 'Player', 'text')}
            ${sortableTh('athletes-table', 2, 'Jersey', 'number')}
            ${sortableTh('athletes-table', 3, 'Gender / Status', 'text')}
            ${sortableTh('athletes-table', 4, 'Sport / Position', 'text')}
            <th scope="col">Eligibility</th>
            <th scope="col">Actions</th>
          </tr>
        </thead>
        <tbody>
          ${rows.length ? rows.map((a) => {
            const sp = getSport(a.primary_sport_id);
            const initials = a.full_name.split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase();
            return `
              <tr>
                <td data-label="Player #"><span class="mono-code">${esc(a.player_number || 'PLR')}</span></td>
                <th scope="row">
                  <div style="display:flex; align-items:center; gap:0.6rem;">
                    ${a.photo_url
                      ? `<img src="${esc(a.photo_url)}" alt="${esc(a.full_name)}" style="inline-size:36px; block-size:36px; border-radius:50%; object-fit:cover;">`
                      : `<span class="avatar-circle">${esc(initials)}</span>`}
                    <div>
                      <div>${esc(a.full_name)}</div>
                      <div class="hint">${esc(a.email || '')}</div>
                    </div>
                  </div>
                </th>
                <td data-label="Jersey" class="tabular-nums" data-sort-val="${a.jersey_number ?? -1}">${a.jersey_number != null ? `#${esc(a.jersey_number)}` : '-'}</td>
                <td data-label="Status">${esc(a.gender || 'Open')} · ${statusBadgeHtml(a.status || 'ACTIVE')}</td>
                <td data-label="Sport">${esc(sp?.name || 'General')} <div class="hint">${esc(a.position || '-')}</div></td>
                <td data-label="Eligibility">
                  ${can('admin')
                    ? `<button type="button" class="btn btn-sm ${a.is_eligible ? 'btn-cerulean' : 'btn-secondary'}" data-action="toggle-eligible" data-athlete-id="${esc(a.id)}">${a.is_eligible ? 'Eligible' : 'Ineligible'}</button>`
                    : statusBadgeHtml(a.is_eligible ? 'Active' : 'Inactive')}
                </td>
                <td data-label="Actions">
                  <div style="display:flex; gap:0.35rem; flex-wrap:wrap;">
                    <button type="button" class="btn btn-secondary btn-sm" data-action="open-athlete-history" data-athlete-id="${esc(a.id)}">History</button>
                    ${can('admin') ? `<button type="button" class="btn btn-secondary btn-sm" data-action="open-edit-athlete" data-athlete-id="${esc(a.id)}">Edit</button>` : ''}
                    ${can('admin') ? `<button type="button" class="btn btn-danger-soft btn-sm" data-action="delete-athlete" data-athlete-id="${esc(a.id)}">Delete</button>` : ''}
                  </div>
                </td>
              </tr>
            `;
          }).join('') : '<tr><td colspan="7" class="empty-cell"><strong>No players added yet.</strong></td></tr>'}
        </tbody>
      </table>
    </div>
    </section>
  `;

  bindSearchInput('athletes-search', (val) => { state.filters.athletesSearch = val; }, renderRostersModule);
  document.getElementById('athletes-sport-filter').addEventListener('change', (e) => {
    state.filters.athletesSportId = e.target.value;
    renderRostersModule();
  });
}

async function renderAttendanceStatsSubView(container, subnavHtml, activeEv) {
  const canEdit = can('admin', 'scorekeeper');
  if (!state.filters.rosterMode) {
    state.filters.rosterMode = canEdit ? 'attendance' : 'leaders';
  }
  const mode = state.filters.rosterMode;
  const evMatches = state.matches.filter((m) => (!activeEv || m.tournament_id === activeEv.id) && !m.score_details?.bye);
  if (!state.filters.attMatchId && evMatches.length) state.filters.attMatchId = evMatches[0].id;
  const selMatch = evMatches.find((m) => m.id === state.filters.attMatchId) || evMatches[0] || null;

  const matchOpts = evMatches.map((m) => {
    const sp = getSport(m.sport_id);
    const tA = getTeam(m.team_a_id);
    const tB = getTeam(m.team_b_id);
    const lbl = m.match_format === 'heat_race' ? `${sp?.name} · ${m.bracket_slot}` : `${tA?.name || 'TBD'} vs ${tB?.name || 'TBD'}`;
    return `<option value="${esc(m.id)}" ${m.id === selMatch?.id ? 'selected' : ''}>${esc(lbl)} (${esc(sp?.name || '')})</option>`;
  }).join('');

  let playersForMatch = [];
  if (selMatch && (mode === 'attendance' || mode === 'boxscore')) {
    const teamIds = [selMatch.team_a_id, selMatch.team_b_id].filter(Boolean);
    for (const tid of teamIds) {
      try {
        const res = await state.api.getTeamRoster(tid);
        const team = getTeam(tid);
        (res.members || []).forEach((mem) => {
          if (mem.athlete?.id) playersForMatch.push({ athlete: mem.athlete, team_id: tid, team_name: team?.name || '' });
        });
      } catch {}
    }
    if (!playersForMatch.length && Array.isArray(selMatch.participants) && selMatch.participants.length) {
      selMatch.participants.forEach((p) => {
        if (p.athlete_id) {
          const ath = getAthlete(p.athlete_id);
          const tm = p.team_id ? getTeam(p.team_id) : null;
          if (ath) playersForMatch.push({ athlete: ath, team_id: tm?.id || null, team_name: tm?.name || `Lane ${p.lane_or_order || '-'}` });
        }
      });
    }
    if (!playersForMatch.length) {
      playersForMatch = state.athletes.slice(0, 20).map((a) => ({ athlete: a, team_id: selMatch.team_a_id || null, team_name: 'Player Pool' }));
    }
  }

  let bodyHtml = '';
  if (mode === 'leaders') {
    const lb = state.statLeaderboard || [];
    bodyHtml = `
      <div class="table-wrapper">
        <table id="leaders-table" class="responsive-stack" data-sortable>
          <thead>
            <tr>
              ${sortableTh('leaders-table', 0, 'Rank', 'number')}
              ${sortableTh('leaders-table', 1, 'Player', 'text')}
              ${sortableTh('leaders-table', 2, 'Team', 'text')}
              ${sortableTh('leaders-table', 3, 'GP', 'number')}
              ${sortableTh('leaders-table', 4, 'Points', 'number')}
              ${sortableTh('leaders-table', 5, 'Assists', 'number')}
              ${sortableTh('leaders-table', 6, 'Fouls', 'number')}
              ${sortableTh('leaders-table', 7, 'PPG', 'number')}
            </tr>
          </thead>
          <tbody>
            ${lb.length ? lb.map((r) => `
              <tr>
                <td data-label="Rank" class="tabular-nums"><strong>#${r.rank}</strong></td>
                <th scope="row">${esc(r.player_name)} <span class="hint">${esc(r.player_number || '')}</span></th>
                <td data-label="Team">${esc(r.team_name || '-')}</td>
                <td data-label="GP" class="tabular-nums">${r.games_played}</td>
                <td data-label="Points" class="tabular-nums"><strong>${r.total_points}</strong></td>
                <td data-label="Assists" class="tabular-nums">${r.total_assists}</td>
                <td data-label="Fouls" class="tabular-nums">${r.total_fouls}</td>
                <td data-label="PPG"><span class="badge badge-mint tabular-nums">${r.ppg}</span></td>
              </tr>
            `).join('') : '<tr><td colspan="8" class="muted">No player box scores recorded yet.</td></tr>'}
          </tbody>
        </table>
      </div>
    `;
  } else if (mode === 'boxscore') {
    const curStats = Object.fromEntries((state.playerStats || []).filter((s) => s.game_id === selMatch?.id).map((s) => [s.player_id || s.athlete_id, s]));
    bodyHtml = selMatch ? (playersForMatch.length ? `
      <form id="boxscore-form" class="card">
        <div class="table-wrapper">
          <table id="box-entry-table" class="responsive-stack">
            <thead><tr><th>Player</th><th>Team</th><th>Points</th><th>Assists</th><th>Fouls</th><th>Minutes</th></tr></thead>
            <tbody>
              ${playersForMatch.map(({ athlete, team_id, team_name }) => {
                const prev = curStats[athlete.id] || {};
                return `
                  <tr data-pid="${esc(athlete.id)}" data-tid="${esc(team_id || '')}">
                    <th scope="row">${esc(athlete.full_name)}</th>
                    <td data-label="Team">${esc(team_name)}</td>
                    ${canEdit ? `
                      <td data-label="Points"><input type="number" class="st-pts" min="0" value="${prev.points ?? 0}"></td>
                      <td data-label="Assists"><input type="number" class="st-ast" min="0" value="${prev.assists ?? 0}"></td>
                      <td data-label="Fouls"><input type="number" class="st-fls" min="0" value="${prev.fouls ?? 0}"></td>
                      <td data-label="Minutes"><input type="number" class="st-min" min="0" value="${prev.minutes_played ?? 0}"></td>
                    ` : `
                      <td data-label="Points" class="tabular-nums"><strong>${prev.points ?? 0}</strong></td>
                      <td data-label="Assists" class="tabular-nums">${prev.assists ?? 0}</td>
                      <td data-label="Fouls" class="tabular-nums">${prev.fouls ?? 0}</td>
                      <td data-label="Minutes" class="tabular-nums">${prev.minutes_played ?? 0}</td>
                    `}
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
        ${canEdit ? '<div style="display:flex; justify-content:flex-end;"><button type="submit" class="btn btn-primary btn-sm">Save Box Score</button></div>' : '<div class="hint">View-only: Admins &amp; Scorekeepers record box scores.</div>'}
      </form>
    ` : '<div class="card muted">Add players in the <strong>Players</strong> tab and assign them to teams to enter box scores.</div>')
      : '<div class="card muted">Schedule a match first to record player box scores.</div>';
  } else {
    const curAtt = Object.fromEntries((state.attendance || []).filter((a) => a.game_id === selMatch?.id).map((a) => [a.player_id || a.athlete_id, a]));
    bodyHtml = selMatch ? (playersForMatch.length ? `
      <form id="att-form" class="card">
        <div class="table-wrapper">
          <table id="att-entry-table" class="responsive-stack">
            <thead><tr><th>Player</th><th>Team</th><th>Attendance Status</th><th>Notes</th></tr></thead>
            <tbody>
              ${playersForMatch.map(({ athlete, team_id, team_name }) => {
                const prev = curAtt[athlete.id] || {};
                const st = (prev.status || 'PRESENT').toUpperCase();
                return `
                  <tr data-pid="${esc(athlete.id)}" data-tid="${esc(team_id || '')}">
                    <th scope="row">${esc(athlete.full_name)} <span class="hint">${esc(athlete.player_number || '')}</span></th>
                    <td data-label="Team">${esc(team_name)}</td>
                    <td data-label="Status">
                      ${canEdit ? `
                        <select class="att-st">
                          <option value="PRESENT" ${st === 'PRESENT' ? 'selected' : ''}>PRESENT</option>
                          <option value="ABSENT" ${st === 'ABSENT' ? 'selected' : ''}>ABSENT</option>
                          <option value="EXCUSED" ${st === 'EXCUSED' ? 'selected' : ''}>EXCUSED</option>
                        </select>
                      ` : statusBadgeHtml(st)}
                    </td>
                    <td data-label="Notes">
                      ${canEdit
                        ? `<input type="text" class="att-note" value="${esc(prev.notes || '')}" placeholder="Optional note...">`
                        : `<span class="muted">${esc(prev.notes || '-')}</span>`}
                    </td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
        ${canEdit ? '<div style="display:flex; justify-content:flex-end;"><button type="submit" class="btn btn-primary btn-sm">Save Match Attendance</button></div>' : '<div class="hint">View-only: Admins &amp; Scorekeepers record roll calls.</div>'}
      </form>
    ` : '<div class="card muted">Add players in the <strong>Players</strong> tab first to take game attendance.</div>')
      : '<div class="card muted">Schedule a match first to record game attendance.</div>';
  }

  let recordedHtml = '';
  if (can('admin') && selMatch && mode !== 'leaders') {
    const isBox = mode === 'boxscore';
    const recRows = (isBox ? (state.playerStats || []) : (state.attendance || [])).filter((r) => r.game_id === selMatch.id);
    recordedHtml = `
      <section class="section-card" aria-label="Recorded entries">
        <div class="filter-bar"><strong>Recorded ${isBox ? 'Box-Score' : 'Attendance'} Entries</strong><span class="filter-count">${recRows.length} saved</span></div>
        <div class="table-wrapper" tabindex="0" role="region" aria-label="Recorded entries">
          <table class="responsive-stack">
            <thead><tr><th scope="col">Player</th>${isBox ? '<th scope="col">Points</th><th scope="col">Assists</th><th scope="col">Fouls</th><th scope="col">Minutes</th>' : '<th scope="col">Status</th><th scope="col">Notes</th>'}<th scope="col">Actions</th></tr></thead>
            <tbody>
              ${recRows.length ? recRows.map((r) => {
                const ath = getAthlete(r.player_id || r.athlete_id);
                return `<tr>
                  <th scope="row">${esc(ath?.full_name || 'Unknown player')}</th>
                  ${isBox
                    ? `<td data-label="Points" class="tabular-nums">${r.points ?? 0}</td><td data-label="Assists" class="tabular-nums">${r.assists ?? 0}</td><td data-label="Fouls" class="tabular-nums">${r.fouls ?? 0}</td><td data-label="Minutes" class="tabular-nums">${r.minutes_played ?? 0}</td>`
                    : `<td data-label="Status">${statusBadgeHtml(String(r.status || '').toUpperCase())}</td><td data-label="Notes">${esc(r.notes || '—')}</td>`}
                  <td data-label="Actions"><button type="button" class="btn btn-danger-soft btn-sm" data-action="${isBox ? 'delete-stat' : 'delete-attendance'}" data-entry-id="${esc(r.id)}">Delete</button></td>
                </tr>`;
              }).join('') : `<tr><td colspan="${isBox ? 6 : 4}" class="empty-cell"><strong>Nothing saved for this match yet.</strong><div class="hint">Use the form above and press Save.</div></td></tr>`}
            </tbody>
          </table>
        </div>
      </section>`;
  }

  container.innerHTML = `
    <div class="view-header">
      <div>
        <h1>Game Attendance &amp; Box Scores</h1>
        <p class="muted">Track match check-in (Present/Absent/Excused), box scores, and seasonal player leaders.</p>
      </div>
      <div class="pill-tabs-sm">
        <button type="button" class="pill-tab-sm" data-rmode="attendance" aria-pressed="${mode === 'attendance'}">Roll Call</button>
        <button type="button" class="pill-tab-sm" data-rmode="boxscore" aria-pressed="${mode === 'boxscore'}">${canEdit ? 'Enter Box Score' : 'Box Scores'}</button>
        <button type="button" class="pill-tab-sm" data-rmode="leaders" aria-pressed="${mode === 'leaders'}">Season Leaders</button>
      </div>
    </div>

    ${subnavHtml}

    ${mode !== 'leaders' ? `
      <div class="toolbar">
        <select id="att-match-select" style="max-inline-size:360px;">${matchOpts || '<option value="">No matches available</option>'}</select>
      </div>
    ` : ''}

    ${bodyHtml}
    ${recordedHtml}
  `;

  document.querySelectorAll('[data-rmode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.filters.rosterMode = btn.dataset.rmode;
      renderRostersModule();
    });
  });
  document.getElementById('att-match-select')?.addEventListener('change', (e) => {
    state.filters.attMatchId = e.target.value;
    renderRostersModule();
  });
  document.getElementById('att-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const entries = [...document.querySelectorAll('#att-entry-table tbody tr[data-pid]')].map((tr) => ({
      player_id: tr.dataset.pid,
      team_id: tr.dataset.tid || null,
      status: tr.querySelector('.att-st').value,
      notes: tr.querySelector('.att-note').value.trim() || null,
    }));
    if (!entries.length) return;
    try {
      await state.api.saveGameAttendance(selMatch.id, entries);
      toast('Match attendance saved!', 'success');
      await loadAllData();
      await renderRostersModule();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
  document.getElementById('boxscore-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const entries = [...document.querySelectorAll('#box-entry-table tbody tr[data-pid]')].map((tr) => ({
      player_id: tr.dataset.pid,
      team_id: tr.dataset.tid || null,
      points: Number(tr.querySelector('.st-pts').value || 0),
      assists: Number(tr.querySelector('.st-ast').value || 0),
      fouls: Number(tr.querySelector('.st-fls').value || 0),
      minutes_played: Number(tr.querySelector('.st-min').value || 0),
    }));
    if (!entries.length) return;
    try {
      await state.api.saveGameStatistics(selMatch.id, entries);
      toast('Box score saved!', 'success');
      await loadAllData();
      state.filters.rosterMode = 'leaders';
      await renderRostersModule();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

function openTeamModal(existing = null) {
  const isEdit = Boolean(existing);
  const activeEv = getActiveEvent();
  if (!isEdit && !activeEv) return toast('Create an Event first.', 'warning');
  const evSports = getEventSports(activeEv);
  if (!isEdit && !evSports.length) return toast('Add at least one sport to this event first.', 'warning');

  openModal(isEdit ? `Edit Team · ${existing.name}` : `Create Team · ${activeEv.name}`, `
    <form id="create-team-form">
      <div class="form-grid-2">
        ${!isEdit ? `
          <div class="field">
            <label for="tm-sport">Included Sport *</label>
            <select id="tm-sport" required>
              ${evSports.map((s) => `<option value="${esc(s.id)}">${esc(formatSportDropdownLabel(s))} (${s.min_players}–${s.max_players} players)</option>`).join('')}
            </select>
          </div>
          <div class="field"><label for="tm-div">Division *</label><select id="tm-div" required></select></div>
        ` : `
          <div class="field"><label for="tm-div-txt">Division *</label><input id="tm-div-txt" required value="${esc(existing.division || 'Open')}"></div>
          <div class="field">
            <label for="tm-status">Status</label>
            <select id="tm-status">
              <option value="active" ${existing.status === 'active' ? 'selected' : ''}>Active</option>
              <option value="pending" ${existing.status === 'pending' ? 'selected' : ''}>Pending</option>
              <option value="disqualified" ${existing.status === 'disqualified' ? 'selected' : ''}>Disqualified</option>
              <option value="withdrawn" ${existing.status === 'withdrawn' ? 'selected' : ''}>Withdrawn</option>
            </select>
          </div>
        `}
        <div class="field"><label for="tm-name">Team Name *</label><input id="tm-name" required value="${esc(existing?.name || '')}" placeholder="e.g. White Eagles Society"></div>
        <div class="field"><label for="tm-code">Short Code</label><input id="tm-code" maxlength="8" value="${esc(existing?.short_code || '')}" placeholder="WES"></div>
        <div class="field"><label for="tm-color">Team Color</label><input type="color" id="tm-color" value="${esc(existing?.color_hex || '#113b67')}" style="block-size:40px; padding:0.15rem; cursor:pointer;"></div>
        <div class="field"><label for="tm-mgr">Manager / Coordinator</label><input id="tm-mgr" value="${esc(existing?.manager_name || '')}" placeholder="Optional coordinator name"></div>
      </div>
      <div class="field">
        <label for="tm-cap">Team Captain</label>
        <select id="tm-cap">
          <option value="">None selected</option>
          ${state.athletes.filter((a) => a.is_eligible).map((a) => `<option value="${esc(a.id)}" ${existing?.captain_player_id === a.id ? 'selected' : ''}>${esc(a.full_name)}</option>`).join('')}
        </select>
      </div>
      ${!isEdit && state.athletes.length ? `
        <div class="field">
          <label for="tm-athletes">Select Initial Roster (Ctrl/Cmd for multiple)</label>
          <select id="tm-athletes" multiple size="5">
            ${state.athletes.filter((a) => a.is_eligible).map((a) => `<option value="${esc(a.id)}">${esc(a.full_name)} ${a.jersey_number != null ? `(#${esc(a.jersey_number)})` : ''}</option>`).join('')}
          </select>
        </div>
      ` : ''}
      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" data-action="close-modal">Cancel</button>
        <button type="submit" class="btn btn-primary">${isEdit ? 'Save Changes' : 'Create Team'}</button>
      </div>
    </form>
  `);

  if (!isEdit) {
    const spSel = document.getElementById('tm-sport');
    const divSel = document.getElementById('tm-div');
    const syncDivs = () => {
      const sp = getSport(spSel.value);
      const divs = sp?.divisions?.length ? sp.divisions : ['Open'];
      divSel.innerHTML = divs.map((d) => `<option value="${esc(d)}">${esc(d)}</option>`).join('');
    };
    spSel.addEventListener('change', syncDivs);
    syncDivs();
  }

  document.getElementById('create-team-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      if (isEdit) {
        await state.api.updateTeam(existing.id, {
          name: document.getElementById('tm-name').value.trim(),
          short_code: document.getElementById('tm-code').value.trim() || null,
          division: document.getElementById('tm-div-txt').value.trim(),
          color_hex: document.getElementById('tm-color').value,
          manager_name: document.getElementById('tm-mgr').value.trim() || null,
          captain_player_id: document.getElementById('tm-cap').value || null,
          status: document.getElementById('tm-status').value,
        });
        toast('Team updated!', 'success');
      } else {
        const athSel = document.getElementById('tm-athletes');
        const athIds = athSel ? [...athSel.selectedOptions].map((o) => o.value) : [];
        await state.api.createTeam({
          tournament_id: activeEv.id,
          sport_id: document.getElementById('tm-sport').value,
          name: document.getElementById('tm-name').value.trim(),
          short_code: document.getElementById('tm-code').value.trim() || null,
          division: document.getElementById('tm-div').value,
          color_hex: document.getElementById('tm-color').value,
          manager_name: document.getElementById('tm-mgr').value.trim() || null,
          captain_player_id: document.getElementById('tm-cap').value || null,
          athlete_ids: athIds,
        });
        toast('Team created cleanly!', 'success');
      }
      closeModal();
      await loadAllData();
      await refreshCurrentView();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

async function openRosterModal(teamId) {
  try {
    const data = await state.api.getTeamRoster(teamId);
    const { team, sport, min_players, max_players, roster_count, roster_ready, members } = data;
    const memberIds = new Set(members.map((m) => m.athlete_id));
    const available = state.athletes.filter((a) => a.is_eligible && !memberIds.has(a.id));
    const usedJerseys = members
      .map((m) => m.jersey_number)
      .filter((n) => n !== null && n !== undefined)
      .sort((a, b) => a - b);

    openModal(`Roster · ${team.name}`, `
      <div class="status-banner ${roster_ready ? 'success' : 'warning'}">
        <strong>${esc(sport.name)} (${esc(team.division)})</strong> ·
        Players: <strong>${roster_count}</strong> / Min ${min_players} · Max ${max_players}
        ${usedJerseys.length ? `<div class="hint" style="margin-block-start:0.2rem;">Taken jerseys: ${usedJerseys.map((n) => `#${esc(n)}`).join(', ')}</div>` : ''}
      </div>

      ${can('admin') ? `
        <form id="add-roster-form" style="display:flex; gap:0.5rem; margin-block-end:1rem; flex-wrap:wrap; align-items:center;">
          <select id="rm-ath-id" style="flex:1; min-inline-size:190px;" required>
            <option value="">${available.length ? 'Select eligible player to add...' : 'No eligible players left — add players in the Players tab'}</option>
            ${available.map((a) => `<option value="${esc(a.id)}" data-jersey="${a.jersey_number ?? ''}">${esc(a.full_name)} (${esc(a.player_number || 'PLR')})${a.jersey_number != null ? ` #${esc(a.jersey_number)}` : ''}</option>`).join('')}
          </select>
          <input type="number" id="rm-jersey" min="0" max="999" placeholder="Jersey #" style="inline-size:100px;" ${!available.length ? 'disabled' : ''}>
          <input type="text" id="rm-role" maxlength="60" value="Player" placeholder="Role" style="inline-size:120px;" ${!available.length ? 'disabled' : ''}>
          <button type="submit" class="btn btn-primary btn-sm" ${!available.length ? 'disabled' : ''}>+ Add Player</button>
        </form>
      ` : ''}

      <div class="table-wrapper">
        <table>
          <thead><tr><th>Player</th><th>Jersey</th><th>Role</th><th>Status</th>${can('admin') ? '<th>Actions</th>' : ''}</tr></thead>
          <tbody>
            ${members.length ? members.map((m) => `
              <tr>
                <th>${esc(m.athlete?.full_name || 'Player')} <span class="hint">${esc(m.athlete?.player_number || '')}</span></th>
                <td class="tabular-nums">${m.jersey_number != null ? `#${esc(m.jersey_number)}` : '-'}</td>
                <td>${esc(m.role_in_team || 'Player')}</td>
                <td>${statusBadgeHtml(m.athlete?.is_eligible !== false ? 'Active' : 'Inactive')}</td>
                ${can('admin') ? `
                  <td>
                    <div style="display:flex; gap:0.35rem; flex-wrap:wrap;">
                      <button type="button" class="btn btn-secondary btn-sm rm-edit-btn" data-aid="${esc(m.athlete_id)}" data-name="${esc(m.athlete?.full_name || 'Player')}" data-jersey="${m.jersey_number ?? ''}" data-role="${esc(m.role_in_team || 'Player')}">Edit</button>
                      <button type="button" class="btn btn-danger btn-sm rm-member-btn" data-aid="${esc(m.athlete_id)}" data-name="${esc(m.athlete?.full_name || 'Player')}">Remove</button>
                    </div>
                  </td>
                ` : ''}
              </tr>
            `).join('') : `<tr><td colspan="${can('admin') ? 5 : 4}" class="muted">No players assigned to this roster yet.</td></tr>`}
          </tbody>
        </table>
      </div>
    `, true);

    const rmAthSel = document.getElementById('rm-ath-id');
    const rmJerseyEl = document.getElementById('rm-jersey');
    rmAthSel?.addEventListener('change', () => {
      const opt = rmAthSel.selectedOptions?.[0];
      if (rmJerseyEl) rmJerseyEl.value = opt?.dataset?.jersey ?? '';
    });

    document.getElementById('add-roster-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const jerseyRaw = document.getElementById('rm-jersey')?.value;
      const roleVal = document.getElementById('rm-role')?.value.trim() || 'Player';
      try {
        await state.api.addRosterMember(teamId, {
          athlete_id: document.getElementById('rm-ath-id').value,
          jersey_number: jerseyRaw !== '' && jerseyRaw != null ? Number(jerseyRaw) : null,
          role_in_team: roleVal,
        });
        toast('Player added to roster.', 'success');
        await loadAllData();
        await openRosterModal(teamId);
        await refreshCurrentView();
      } catch (err) {
        toast(err.message, 'error');
      }
    });

    document.querySelectorAll('.rm-edit-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const nextJerseyStr = window.prompt(
          `Update jersey # for ${btn.dataset.name} (0-999, leave blank to clear):`,
          btn.dataset.jersey || ''
        );
        if (nextJerseyStr === null) return;
        const trimmed = nextJerseyStr.trim();
        let nextJersey = null;
        if (trimmed !== '') {
          const parsed = Number(trimmed);
          if (!Number.isInteger(parsed) || parsed < 0 || parsed > 999) {
            toast('Jersey number must be a whole number between 0 and 999.', 'warning');
            return;
          }
          nextJersey = parsed;
        }
        const nextRole = window.prompt(`Team role for ${btn.dataset.name}:`, btn.dataset.role || 'Player');
        if (nextRole === null) return;
        try {
          await state.api.updateRosterMember(teamId, btn.dataset.aid, {
            jersey_number: nextJersey,
            role_in_team: nextRole.trim() || 'Player',
          });
          toast('Roster entry updated.', 'success');
          await loadAllData();
          await openRosterModal(teamId);
          await refreshCurrentView();
        } catch (err) {
          toast(err.message, 'error');
        }
      });
    });

    document.querySelectorAll('.rm-member-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!window.confirm(`Remove "${btn.dataset.name || 'this player'}" from ${team.name}?`)) return;
        try {
          await state.api.removeRosterMember(teamId, btn.dataset.aid);
          toast('Removed from roster.', 'info');
          await loadAllData();
          await openRosterModal(teamId);
          await refreshCurrentView();
        } catch (err) {
          toast(err.message, 'error');
        }
      });
    });
  } catch (err) {
    toast(err.message, 'error');
  }
}

function openAthleteModal(existing = null) {
  const isEdit = Boolean(existing);
  openModal(isEdit ? `Edit Player: ${existing.full_name}` : 'Add New Player', `
    <form id="athlete-form">
      <div class="form-grid-2">
        <div class="field"><label for="ath-name">Full Name *</label><input id="ath-name" required value="${esc(existing?.full_name || '')}"></div>
        <div class="field"><label for="ath-pnum">Player ID # (Auto if blank)</label><input id="ath-pnum" value="${esc(existing?.player_number || '')}" placeholder="e.g. PLR-0001"></div>
        <div class="field"><label for="ath-email">Email</label><input type="email" id="ath-email" value="${esc(existing?.email || '')}"></div>
        <div class="field">
          <label for="ath-gender">Gender</label>
          <select id="ath-gender">
            <option value="Open" ${(existing?.gender || 'Open') === 'Open' ? 'selected' : ''}>Open</option>
            <option value="Male" ${existing?.gender === 'Male' ? 'selected' : ''}>Male</option>
            <option value="Female" ${existing?.gender === 'Female' ? 'selected' : ''}>Female</option>
            <option value="Other" ${existing?.gender === 'Other' ? 'selected' : ''}>Other</option>
          </select>
        </div>
        <div class="field"><label for="ath-jersey">Jersey #</label><input type="number" id="ath-jersey" min="0" max="999" value="${existing?.jersey_number ?? ''}"></div>
        <div class="field"><label for="ath-pos">Position / Event</label><input id="ath-pos" value="${esc(existing?.position || '')}"></div>
        <div class="field">
          <label for="ath-sport">Primary Sport</label>
          <select id="ath-sport">
            <option value="">General</option>
            ${state.sports.map((s) => `<option value="${esc(s.id)}" ${existing?.primary_sport_id === s.id ? 'selected' : ''}>${esc(formatSportDropdownLabel(s))}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label for="ath-status">Status</label>
          <select id="ath-status">
            <option value="ACTIVE" ${(existing?.status || 'ACTIVE') === 'ACTIVE' ? 'selected' : ''}>ACTIVE</option>
            <option value="INACTIVE" ${existing?.status === 'INACTIVE' ? 'selected' : ''}>INACTIVE</option>
          </select>
        </div>
      </div>
      <label class="checkbox-row">
        <input type="checkbox" id="ath-elig" ${existing?.is_eligible ?? true ? 'checked' : ''}>
        <span>Tournament Eligible</span>
      </label>
      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" data-action="close-modal">Cancel</button>
        <button type="submit" class="btn btn-primary">${isEdit ? 'Save Changes' : 'Add Player'}</button>
      </div>
    </form>
  `);

  document.getElementById('athlete-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = {
      full_name: document.getElementById('ath-name').value.trim(),
      player_number: document.getElementById('ath-pnum').value.trim() || null,
      email: document.getElementById('ath-email').value.trim() || null,
      gender: document.getElementById('ath-gender').value,
      jersey_number: document.getElementById('ath-jersey').value !== '' ? Number(document.getElementById('ath-jersey').value) : null,
      position: document.getElementById('ath-pos').value.trim() || null,
      primary_sport_id: document.getElementById('ath-sport').value || null,
      status: document.getElementById('ath-status').value,
      is_eligible: document.getElementById('ath-elig').checked,
    };
    try {
      if (isEdit) {
        const updatedAth = await state.api.updateAthlete(existing.id, payload);
        const idx = state.athletes.findIndex((x) => x.id === existing.id);
        if (idx >= 0 && updatedAth) state.athletes[idx] = updatedAth;
        toast('Player updated.', 'success');
      } else {
        const createdAth = await state.api.createAthlete(payload);
        if (createdAth) state.athletes.unshift(createdAth);
        toast('Player added!', 'success');
      }
      closeModal();
      await refreshCurrentView();
      await loadAllData();
      await refreshCurrentView();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

async function openAthleteHistoryModal(athleteId) {
  try {
    const h = await state.api.getAthleteHistory(athleteId);
    const a = h.athlete || {};
    const s = h.statistics_summary || {};
    const at = h.attendance_summary || {};
    openModal(`Player History · ${a.full_name}`, `
      <div class="panel-grid-2">
        <div class="card"><div class="hint">Player ID</div><div class="hero-metric" style="font-size:1.35rem;">${esc(a.player_number || 'PLR')}</div></div>
        <div class="card"><div class="hint">Box Score Career</div><div class="hero-metric" style="font-size:1.35rem;">${s.games_played ?? 0}G · ${s.total_points ?? 0} PTS</div></div>
        <div class="card"><div class="hint">Assists / Fouls</div><div class="hero-metric" style="font-size:1.35rem;">${s.total_assists ?? 0} AST / ${s.total_fouls ?? 0} FLS</div></div>
        <div class="card"><div class="hint">Attendance</div><div class="hero-metric" style="font-size:1.35rem;">${at.PRESENT ?? 0}P / ${at.ABSENT ?? 0}A / ${at.EXCUSED ?? 0}E</div></div>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-primary btn-sm" data-action="close-modal">Done</button>
      </div>
    `, true);
  } catch (err) {
    toast(err.message, 'error');
  }
}
