/**
 * Module 3: Matches & Scoring Hub (Schedule, Live Scoring, Bracket Tree).
 */

import { SCORING_TYPE_LABELS } from '../config.js';
import {
  can,
  getActiveEvent,
  getEventSports,
  getSport,
  getTeam,
  getVenue,
  loadAllData,
  refreshCurrentView,
  state,
} from '../state.js';
import {
  closeModal,
  esc,
  fmtDateTime,
  formatScoreSummary,
  getViewContainer,
  openModal,
  sortableTh,
  statusBadgeHtml,
  toast,
  toLocalInputValue,
} from '../ui.js';
import { openDynamicScoreModal } from './scoring-modal.js';

export const matchesActions = {
  'open-score-modal': (el) => openDynamicScoreModal(el.dataset.matchId),
  'open-schedule-match': () => openScheduleMatchModal(),
  'open-generate-modal': () => openAutoGenerateModal(),
  'pop-draft-stack': () => {
    if (!state.draftScheduleStack.length) return;
    state.draftScheduleStack.pop();
    toast('Removed last staged match (LIFO Stack Undo).', 'info');
    renderMatchesModule();
  },
  'commit-draft-queue': async () => {
    if (!state.draftScheduleStack.length) return;
    try {
      const res = await state.api.createMatchBatch(state.draftScheduleStack);
      toast(`Committed ${res.created_count} queued match(es)!`, 'success');
      state.draftScheduleStack = [];
      await loadAllData();
      await refreshCurrentView();
    } catch (err) {
      toast(err.message, 'error');
    }
  },
  'cancel-match': async (el) => {
    if (!window.confirm('Cancel this scheduled match?')) return;
    try {
      await state.api.updateMatch(el.dataset.matchId, { status: 'cancelled' });
      toast('Match cancelled.', 'info');
      await loadAllData();
      await refreshCurrentView();
    } catch (err) {
      toast(err.message, 'error');
    }
  },
};

export function renderMatchesModule() {
  const hash = (window.location.hash || '').replace('#', '');
  if (['schedule', 'scoring', 'brackets'].includes(hash)) {
    state.filters.matchesSub = hash;
  }
  const sub = state.filters.matchesSub || 'schedule';
  const container = getViewContainer();
  const activeEv = getActiveEvent();
  const evSports = getEventSports(activeEv);

  const evMatches = state.matches.filter((m) => {
    if (activeEv && m.tournament_id !== activeEv.id) return false;
    if (state.filters.matchSportId && m.sport_id !== state.filters.matchSportId) return false;
    if (state.filters.matchStatus && m.status !== state.filters.matchStatus) return false;
    return true;
  });

  const subnavHtml = `
    <div class="subnav-pills" role="tablist" aria-label="Matches Sub-Modules">
      <button type="button" class="subnav-btn" role="tab" aria-selected="${sub === 'schedule'}" data-matches-sub="schedule">Schedule (${evMatches.length})</button>
      <button type="button" class="subnav-btn" role="tab" aria-selected="${sub === 'scoring'}" data-matches-sub="scoring">Live Scoring</button>
      <button type="button" class="subnav-btn" role="tab" aria-selected="${sub === 'brackets'}" data-matches-sub="brackets">Bracket Tree</button>
    </div>
  `;

  const eventOpts = state.tournaments.length
    ? state.tournaments.map((t) => `<option value="${esc(t.id)}" ${t.id === activeEv?.id ? 'selected' : ''}>${esc(t.name)} (${esc(t.season)})</option>`).join('')
    : '<option value="">No Events Created</option>';

  const sportOpts = `
    <option value="">All Included Sports</option>
    ${evSports.map((s) => `<option value="${esc(s.id)}" ${state.filters.matchSportId === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
  `;

  let bodyHtml = '';
  if (sub === 'scoring') {
    bodyHtml = renderScoringSubView(evMatches);
  } else if (sub === 'brackets') {
    bodyHtml = renderBracketSubView(evMatches, evSports);
  } else {
    bodyHtml = renderScheduleSubView(evMatches, activeEv);
  }

  container.innerHTML = `
    <div class="view-header">
      <div>
        <h1>Matches &amp; Scoring</h1>
        <p class="muted">${activeEv ? `Managing fixtures for ${esc(activeEv.name)}` : 'Create an Event in Events first to organize fixtures.'}</p>
      </div>
      ${can('admin') && activeEv ? `
        <div class="toolbar">
          <button type="button" class="btn btn-secondary btn-sm" data-action="open-schedule-match">+ Schedule Match</button>
          <button type="button" class="btn btn-cerulean btn-sm" data-action="open-generate-modal">+ Auto-Generate</button>
        </div>
      ` : ''}
    </div>

    ${subnavHtml}

    <div class="toolbar">
      <select id="matches-event-select" aria-label="Filter by Event" style="max-inline-size:240px;">${eventOpts}</select>
      <select id="matches-sport-select" aria-label="Filter by Sport" style="max-inline-size:220px;">${sportOpts}</select>
      ${sub === 'schedule' ? `
        <select id="matches-status-select" aria-label="Filter by Status" style="max-inline-size:170px;">
          <option value="">All Statuses</option>
          <option value="scheduled" ${state.filters.matchStatus === 'scheduled' ? 'selected' : ''}>Scheduled</option>
          <option value="live" ${state.filters.matchStatus === 'live' ? 'selected' : ''}>Live</option>
          <option value="completed" ${state.filters.matchStatus === 'completed' ? 'selected' : ''}>Completed</option>
          <option value="cancelled" ${state.filters.matchStatus === 'cancelled' ? 'selected' : ''}>Cancelled</option>
        </select>
      ` : ''}
    </div>

    ${bodyHtml}
  `;

  document.querySelectorAll('[data-matches-sub]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.filters.matchesSub = btn.dataset.matchesSub;
      window.location.hash = state.filters.matchesSub;
      renderMatchesModule();
    });
  });

  document.getElementById('matches-event-select')?.addEventListener('change', (e) => {
    state.activeEventId = e.target.value;
    state.filters.matchSportId = '';
    try { localStorage.setItem('sp_active_event_id', state.activeEventId); } catch {}
    renderMatchesModule();
  });
  document.getElementById('matches-sport-select')?.addEventListener('change', (e) => {
    state.filters.matchSportId = e.target.value;
    renderMatchesModule();
  });
  document.getElementById('matches-status-select')?.addEventListener('change', (e) => {
    state.filters.matchStatus = e.target.value;
    renderMatchesModule();
  });
  document.getElementById('bracket-sport-select')?.addEventListener('change', (e) => {
    state.filters.bracketSportId = e.target.value;
    renderMatchesModule();
  });
}

function renderScheduleSubView(matches, activeEv) {
  if (!activeEv) {
    return '<div class="card muted">Create an Event in the <strong>Events</strong> tab before scheduling matches.</div>';
  }

  return `
    ${can('admin') && state.draftScheduleStack.length ? `
      <div class="draft-queue-bar">
        <div class="card-header-row">
          <div>
            <strong>Staged Draft Stack &amp; Queue (${state.draftScheduleStack.length} match${state.draftScheduleStack.length === 1 ? '' : 'es'})</strong>
            <div class="hint">LIFO Undo removes the last staged entry; Commit saves all drafts sequentially with full conflict validation.</div>
          </div>
          <div style="display:flex; gap:0.5rem; flex-wrap:wrap;">
            <button type="button" class="btn btn-secondary btn-sm" data-action="pop-draft-stack">Undo Last Staged</button>
            <button type="button" class="btn btn-primary btn-sm" data-action="commit-draft-queue">Commit Queued Matches</button>
          </div>
        </div>
        <div style="display:flex; gap:0.4rem; flex-wrap:wrap;">
          ${state.draftScheduleStack.map((d, idx) => {
            const sp = getSport(d.sport_id);
            const tA = getTeam(d.team_a_id);
            const tB = getTeam(d.team_b_id);
            return `<span class="badge badge-navy">#${idx + 1} ${esc(sp?.name || '')}: ${esc(tA?.short_code || 'TBD')} vs ${esc(tB?.short_code || 'TBD')} (${fmtDateTime(d.scheduled_start)})</span>`;
          }).join('')}
        </div>
      </div>
    ` : ''}

    <div class="table-wrapper">
      <table id="matches-schedule-table" class="responsive-stack" data-sortable>
        <thead>
          <tr>
            ${sortableTh('matches-schedule-table', 0, 'Slot', 'text')}
            ${sortableTh('matches-schedule-table', 1, 'Sport & Division', 'text')}
            ${sortableTh('matches-schedule-table', 2, 'Matchup / Heat', 'text')}
            ${sortableTh('matches-schedule-table', 3, 'Venue', 'text')}
            ${sortableTh('matches-schedule-table', 4, 'Start Time', 'text')}
            ${sortableTh('matches-schedule-table', 5, 'Result', 'text')}
            ${sortableTh('matches-schedule-table', 6, 'Status', 'text')}
            ${can('admin', 'scorekeeper') ? '<th scope="col">Actions</th>' : ''}
          </tr>
        </thead>
        <tbody>
          ${matches.length ? matches.map((m) => {
            const sp = getSport(m.sport_id);
            const vn = getVenue(m.venue_id);
            const tA = getTeam(m.team_a_id);
            const tB = getTeam(m.team_b_id);
            const matchup = m.match_format === 'heat_race'
              ? `Multi-Lane Heat (${m.participants?.length || m.score_details?.entries?.length || 0} lanes)`
              : `${esc(tA?.name || 'TBD')} vs ${esc(tB?.name || 'TBD')}`;
            return `
              <tr>
                <th>${esc(m.bracket_slot || `R${m.round_number || 1}-M${m.match_number || 1}`)}</th>
                <td data-label="Sport">${esc(sp?.name || '')}<div class="hint">${esc(m.division)}</div></td>
                <td data-label="Matchup">${matchup}</td>
                <td data-label="Venue">${esc(vn?.name || 'TBD')}</td>
                <td data-label="Start" class="tabular-nums" data-sort-val="${esc(m.scheduled_start)}">${fmtDateTime(m.scheduled_start)}</td>
                <td data-label="Result" class="tabular-nums">${esc(formatScoreSummary(m, sp))}</td>
                <td data-label="Status">${statusBadgeHtml(m.status)}</td>
                ${can('admin', 'scorekeeper') ? `
                  <td data-label="Actions">
                    <div style="display:flex; gap:0.35rem; flex-wrap:wrap;">
                      <button type="button" class="btn btn-secondary btn-sm" data-action="open-score-modal" data-match-id="${esc(m.id)}">Score</button>
                      ${can('admin') && m.status !== 'completed' && m.status !== 'cancelled' ? `<button type="button" class="btn btn-danger btn-sm" data-action="cancel-match" data-match-id="${esc(m.id)}">Cancel</button>` : ''}
                    </div>
                  </td>
                ` : ''}
              </tr>
            `;
          }).join('') : '<tr><td colspan="8" class="muted">No fixtures found for this event &amp; filter.</td></tr>'}
        </tbody>
      </table>
    </div>
  `;
}

function renderScoringSubView(matches) {
  const rank = { live: 0, scheduled: 1, completed: 2, postponed: 3, cancelled: 4 };
  const sorted = [...matches].sort((a, b) => (rank[a.status] ?? 9) - (rank[b.status] ?? 9));

  return sorted.length ? `
    <div class="card-grid">
      ${sorted.map((m) => {
        const sp = getSport(m.sport_id);
        const vn = getVenue(m.venue_id);
        const tA = getTeam(m.team_a_id);
        const tB = getTeam(m.team_b_id);
        return `
          <article class="card">
            <div class="card-header-row">
              <div>
                <h2 style="margin:0; font-size:1rem;">${esc(sp?.name || '')} · ${esc(m.division)}</h2>
                <span class="hint">${esc(m.bracket_slot || '')} · ${esc(vn?.name || 'TBD')}</span>
              </div>
              ${statusBadgeHtml(m.status)}
            </div>
            <div style="font-weight:700; font-size:1rem;">
              ${m.match_format === 'heat_race' ? 'Multi-Participant Heat / Field' : `${esc(tA?.name || 'TBD')} vs ${esc(tB?.name || 'TBD')}`}
            </div>
            <div class="small tabular-nums" style="padding:0.5rem 0.75rem; background:var(--frame-bg); border-radius:10px; border:1px solid var(--border);">
              ${esc(formatScoreSummary(m, sp))}
            </div>
            <div class="card-header-row" style="margin-block-start:auto;">
              <span class="badge badge-neutral" style="max-inline-size:65%; overflow:hidden; text-overflow:ellipsis;">${esc(SCORING_TYPE_LABELS[sp?.scoring_type] || sp?.scoring_type || '')}</span>
              ${can('admin', 'scorekeeper')
                ? `<button type="button" class="btn btn-cerulean btn-sm" data-action="open-score-modal" data-match-id="${esc(m.id)}">Enter Score</button>`
                : ''}
            </div>
          </article>
        `;
      }).join('')}
    </div>
  ` : '<div class="card muted">No matches scheduled yet to score.</div>';
}

function renderBracketSubView(matches, evSports) {
  const elim = matches.filter((m) => m.match_format === 'single_elimination');
  const sportIds = [...new Set(elim.map((m) => m.sport_id))];
  if (!state.filters.bracketSportId || (!sportIds.includes(state.filters.bracketSportId) && sportIds.length)) {
    state.filters.bracketSportId = sportIds[0] || evSports[0]?.id || '';
  }
  const chosenSport = state.filters.bracketSportId;
  const scoped = elim
    .filter((m) => !chosenSport || m.sport_id === chosenSport)
    .sort((a, b) => (a.round_number - b.round_number) || (a.match_number - b.match_number));

  const rounds = new Map();
  scoped.forEach((m) => {
    const r = Number(m.round_number || 1);
    if (!rounds.has(r)) rounds.set(r, []);
    rounds.get(r).push(m);
  });
  const roundEntries = [...rounds.entries()].sort((a, b) => a[0] - b[0]);

  return roundEntries.length ? `
    <div class="card">
      <div class="card-header-row">
        <strong>${esc(getSport(chosenSport)?.name || 'Tournament')} Knockout Bracket</strong>
        <select id="bracket-sport-select" style="max-inline-size:220px;">
          ${evSports.map((s) => `<option value="${esc(s.id)}" ${s.id === chosenSport ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
        </select>
      </div>
      <div class="bracket-scroll">
        <div class="bracket-grid">
          ${roundEntries.map(([rNum, list], idx) => {
            const label = idx === roundEntries.length - 1 ? 'Championship Final'
              : idx === roundEntries.length - 2 ? 'Semifinals'
              : `Round ${rNum}`;
            return `
              <section class="bracket-round">
                <div class="bracket-round-title">${esc(label)}</div>
                <div class="bracket-matches">
                  ${list.map((m) => {
                    const sp = getSport(m.sport_id);
                    const tA = getTeam(m.team_a_id);
                    const tB = getTeam(m.team_b_id);
                    return `
                      <article class="bracket-card">
                        <div class="bracket-slot-header">
                          <span>${esc(m.bracket_slot || `R${rNum}-M${m.match_number}`)}</span>
                          ${statusBadgeHtml(m.status)}
                        </div>
                        <div class="bracket-team ${m.winner_team_id && m.winner_team_id === m.team_a_id ? 'winner' : ''}">
                          <span>${esc(tA?.name || 'TBD')}</span>
                          <span>${esc(tA?.short_code || '')}</span>
                        </div>
                        <div class="bracket-team ${m.winner_team_id && m.winner_team_id === m.team_b_id ? 'winner' : ''}">
                          <span>${esc(tB?.name || 'TBD')}</span>
                          <span>${esc(tB?.short_code || '')}</span>
                        </div>
                        <div class="hint" style="margin-block-start:0.35rem;">${esc(formatScoreSummary(m, sp))} · ${fmtDateTime(m.scheduled_start)}</div>
                        ${can('admin', 'scorekeeper') && m.team_a_id && m.team_b_id ? `
                          <div style="margin-block-start:0.4rem;"><button type="button" class="btn btn-secondary btn-sm" data-action="open-score-modal" data-match-id="${esc(m.id)}">Score</button></div>
                        ` : ''}
                      </article>
                    `;
                  }).join('')}
                </div>
              </section>
            `;
          }).join('')}
        </div>
      </div>
    </div>
  ` : '<div class="card muted">No single-elimination bracket matches yet for this event. Use <strong>+ Auto-Generate</strong> on Schedule to build a bracket tree.</div>';
}

function openScheduleMatchModal() {
  const activeEv = getActiveEvent();
  if (!activeEv) return toast('Create an Event first.', 'warning');
  const evSports = getEventSports(activeEv);
  const defaultStart = new Date(Date.now() + 3600000);
  const defaultEnd = new Date(Date.now() + 7200000);

  openModal(`Schedule Match · ${activeEv.name}`, `
    <form id="schedule-match-form">
      <div class="form-grid-2">
        <div class="field">
          <label for="sm-sport">Sport *</label>
          <select id="sm-sport" required>
            ${evSports.map((s) => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('')}
          </select>
        </div>
        <div class="field"><label for="sm-div">Division *</label><select id="sm-div" required></select></div>
        <div class="field">
          <label for="sm-venue">Venue *</label>
          <select id="sm-venue" required>
            ${state.venues.filter((v) => v.status !== 'maintenance').map((v) => `<option value="${esc(v.id)}">${esc(v.name)} (${esc(v.venue_type)})</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label for="sm-format">Match Format *</label>
          <select id="sm-format" required>
            <option value="head_to_head">Head-to-Head</option>
            <option value="round_robin">Round-Robin</option>
            <option value="single_elimination">Single Elimination</option>
            <option value="heat_race">Heat / Multi-Lane</option>
          </select>
        </div>
        <div class="field"><label for="sm-start">Start *</label><input type="datetime-local" id="sm-start" value="${toLocalInputValue(defaultStart)}" required></div>
        <div class="field"><label for="sm-end">End *</label><input type="datetime-local" id="sm-end" value="${toLocalInputValue(defaultEnd)}" required></div>
      </div>

      <div id="sm-h2h-fields" class="form-grid-2">
        <div class="field"><label for="sm-team-a">Team A</label><select id="sm-team-a"></select></div>
        <div class="field"><label for="sm-team-b">Team B</label><select id="sm-team-b"></select></div>
      </div>

      <div id="sm-heat-fields" class="field" hidden>
        <label for="sm-heat-athletes">Heat Athletes (Ctrl/Cmd for multiple lanes)</label>
        <select id="sm-heat-athletes" multiple size="5">
          ${state.athletes.filter((a) => a.is_eligible).map((a) => `<option value="${esc(a.id)}">${esc(a.full_name)}</option>`).join('')}
        </select>
      </div>

      <div id="sm-conflict-box" class="status-banner" hidden></div>

      <div class="modal-footer">
        <button type="button" id="sm-check-btn" class="btn btn-secondary btn-sm">Check Conflicts</button>
        <button type="button" id="sm-stage-btn" class="btn btn-secondary btn-sm">+ Stage in Draft Stack</button>
        <button type="submit" class="btn btn-primary btn-sm">Schedule Match</button>
      </div>
    </form>
  `);

  const spSel = document.getElementById('sm-sport');
  const divSel = document.getElementById('sm-div');
  const fmtSel = document.getElementById('sm-format');
  const tASel = document.getElementById('sm-team-a');
  const tBSel = document.getElementById('sm-team-b');
  const h2hBox = document.getElementById('sm-h2h-fields');
  const heatBox = document.getElementById('sm-heat-fields');
  const conflictBox = document.getElementById('sm-conflict-box');

  const syncForm = () => {
    const sp = getSport(spSel.value);
    const divs = sp?.divisions?.length ? sp.divisions : ['Open'];
    divSel.innerHTML = divs.map((d) => `<option value="${esc(d)}">${esc(d)}</option>`).join('');
    const sportTeams = state.teams.filter((t) => t.tournament_id === activeEv.id && t.sport_id === spSel.value);
    const opts = sportTeams.map((t) => `<option value="${esc(t.id)}">${esc(t.name)} (${esc(t.division)})</option>`).join('');
    tASel.innerHTML = `<option value="">Select Team A...</option>${opts}`;
    tBSel.innerHTML = `<option value="">Select Team B...</option>${opts}`;
    const isHeat = fmtSel.value === 'heat_race' || ['time_asc', 'distance_desc'].includes(sp?.scoring_type);
    h2hBox.hidden = isHeat;
    heatBox.hidden = !isHeat;
  };
  spSel.addEventListener('change', syncForm);
  fmtSel.addEventListener('change', syncForm);
  syncForm();

  const buildPayload = () => {
    const isHeat = !heatBox.hidden;
    const parts = isHeat
      ? [...document.getElementById('sm-heat-athletes').selectedOptions].map((o, idx) => ({ athlete_id: o.value, lane_or_order: idx + 1 }))
      : [];
    return {
      tournament_id: activeEv.id,
      sport_id: spSel.value,
      venue_id: document.getElementById('sm-venue').value,
      division: divSel.value,
      match_format: fmtSel.value,
      round_number: 1,
      match_number: state.matches.length + state.draftScheduleStack.length + 1,
      team_a_id: isHeat ? null : (tASel.value || null),
      team_b_id: isHeat ? null : (tBSel.value || null),
      participants: parts,
      scheduled_start: new Date(document.getElementById('sm-start').value).toISOString(),
      scheduled_end: new Date(document.getElementById('sm-end').value).toISOString(),
    };
  };

  document.getElementById('sm-check-btn').addEventListener('click', async () => {
    try {
      const p = buildPayload();
      const res = await state.api.checkConflicts({
        venue_id: p.venue_id,
        scheduled_start: p.scheduled_start,
        scheduled_end: p.scheduled_end,
        team_ids: [p.team_a_id, p.team_b_id].filter(Boolean),
        athlete_ids: p.participants.map((x) => x.athlete_id).filter(Boolean),
      });
      conflictBox.hidden = false;
      conflictBox.className = res.has_conflicts ? 'status-banner error' : 'status-banner success';
      conflictBox.textContent = res.has_conflicts
        ? `Conflict detected (${res.conflicts.map((c) => c.reasons.join(', ')).join('; ')}).`
        : 'No conflicts found. Slot is open!';
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  document.getElementById('sm-stage-btn').addEventListener('click', () => {
    state.draftScheduleStack.push(buildPayload());
    toast(`Staged draft match #${state.draftScheduleStack.length}.`, 'info');
    closeModal();
    renderMatchesModule();
  });

  document.getElementById('schedule-match-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await state.api.createMatch(buildPayload());
      toast('Match scheduled!', 'success');
      closeModal();
      await loadAllData();
      await refreshCurrentView();
    } catch (err) {
      conflictBox.hidden = false;
      conflictBox.className = 'status-banner error';
      conflictBox.textContent = err.message;
      toast(err.message, 'error');
    }
  });
}

function openAutoGenerateModal() {
  const activeEv = getActiveEvent();
  if (!activeEv) return toast('Create an Event first.', 'warning');
  const evSports = getEventSports(activeEv);
  const startDefault = new Date(Date.now() + 86400000);

  openModal(`Auto-Generate Fixtures · ${activeEv.name}`, `
    <form id="autogen-form">
      <div class="form-grid-2">
        <div class="field">
          <label for="ag-mode">Generator Mode *</label>
          <select id="ag-mode" required>
            <option value="round_robin">Round-Robin Schedule</option>
            <option value="single_elimination">Single-Elimination Bracket</option>
            <option value="heats">Multi-Lane Heat Sheets</option>
          </select>
        </div>
        <div class="field">
          <label for="ag-sport">Sport *</label>
          <select id="ag-sport" required>
            ${evSports.map((s) => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('')}
          </select>
        </div>
        <div class="field"><label for="ag-div">Division *</label><select id="ag-div" required></select></div>
        <div class="field"><label for="ag-start">First Game Start *</label><input type="datetime-local" id="ag-start" value="${toLocalInputValue(startDefault)}" required></div>
        <div class="field"><label for="ag-dur">Duration (min)</label><input type="number" id="ag-dur" min="5" value="60" required></div>
        <div class="field"><label for="ag-buf">Buffer (min)</label><input type="number" id="ag-buf" min="0" value="15" required></div>
      </div>

      <div class="field">
        <label for="ag-venues">Venues (Ctrl/Cmd select)</label>
        <select id="ag-venues" multiple size="3" required>
          ${state.venues.filter((v) => v.status !== 'maintenance').map((v, i) => `<option value="${esc(v.id)}" ${i === 0 ? 'selected' : ''}>${esc(v.name)}</option>`).join('')}
        </select>
      </div>

      <div id="ag-teams-wrap" class="field">
        <label for="ag-teams">Teams for Selected Event &amp; Sport</label>
        <select id="ag-teams" multiple size="5"></select>
      </div>

      <div id="ag-athletes-wrap" class="field" hidden>
        <label for="ag-athletes">Athletes for Heats</label>
        <select id="ag-athletes" multiple size="5">
          ${state.athletes.filter((a) => a.is_eligible).map((a) => `<option value="${esc(a.id)}">${esc(a.full_name)}</option>`).join('')}
        </select>
      </div>

      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" data-action="close-modal">Cancel</button>
        <button type="submit" class="btn btn-primary">Generate Fixtures</button>
      </div>
    </form>
  `);

  const modeSel = document.getElementById('ag-mode');
  const spSel = document.getElementById('ag-sport');
  const divSel = document.getElementById('ag-div');
  const teamSel = document.getElementById('ag-teams');
  const teamsWrap = document.getElementById('ag-teams-wrap');
  const athWrap = document.getElementById('ag-athletes-wrap');

  const syncGen = () => {
    const sp = getSport(spSel.value);
    const divs = sp?.divisions?.length ? sp.divisions : ['Open'];
    divSel.innerHTML = divs.map((d) => `<option value="${esc(d)}">${esc(d)}</option>`).join('');
    const sportTeams = state.teams.filter((t) => t.tournament_id === activeEv.id && t.sport_id === spSel.value);
    teamSel.innerHTML = sportTeams.map((t) => `<option value="${esc(t.id)}" selected>${esc(t.name)} (${esc(t.division)})</option>`).join('');
    const isHeat = modeSel.value === 'heats';
    teamsWrap.hidden = isHeat;
    athWrap.hidden = !isHeat;
  };
  modeSel.addEventListener('change', syncGen);
  spSel.addEventListener('change', syncGen);
  syncGen();

  document.getElementById('autogen-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const venueIds = [...document.getElementById('ag-venues').selectedOptions].map((o) => o.value);
    const base = {
      tournament_id: activeEv.id,
      sport_id: spSel.value,
      division: divSel.value,
      start_time: new Date(document.getElementById('ag-start').value).toISOString(),
      buffer_minutes: Number(document.getElementById('ag-buf').value),
    };
    try {
      if (modeSel.value === 'heats') {
        const athIds = [...document.getElementById('ag-athletes').selectedOptions].map((o) => o.value);
        const res = await state.api.generateHeats({
          ...base,
          venue_id: venueIds[0],
          heat_duration_minutes: Number(document.getElementById('ag-dur').value),
          lanes_per_heat: 8,
          athlete_ids: athIds,
          team_ids: [],
        });
        toast(`Generated ${res.created_heats} heat(s)!`, 'success');
      } else {
        const tIds = [...teamSel.selectedOptions].map((o) => o.value);
        const payload = {
          ...base,
          venue_ids: venueIds,
          team_ids: tIds,
          match_duration_minutes: Number(document.getElementById('ag-dur').value),
        };
        const res = modeSel.value === 'round_robin'
          ? await state.api.generateRoundRobin(payload)
          : await state.api.generateElimination(payload);
        toast(`Generated ${res.created_count} match(es)!`, 'success');
      }
      closeModal();
      await loadAllData();
      await refreshCurrentView();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}
