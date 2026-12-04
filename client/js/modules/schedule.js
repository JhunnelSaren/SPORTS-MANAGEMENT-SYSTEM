/**
 * Module 6: Schedule, Brackets, Multi-Lane Heats & Conflict-Checked Generator
 */

import { can, getAthlete, getSport, getTeam, getVenue, loadAllData, refreshCurrentView, state } from '../state.js';
import {
  closeModal,
  esc,
  fmtDateTime,
  formatScoreSummary,
  getViewContainer,
  openModal,
  statusBadgeHtml,
  toast,
  toLocalInputValue,
} from '../ui.js';

function renderScheduleTable(matches) {
  return `
    <div tabindex="0" role="region" aria-labelledby="sched-cap" class="table-wrapper">
      <table class="responsive-stack">
        <caption id="sched-cap">Tournament Fixtures (${matches.length})</caption>
        <thead>
          <tr>
            <th>Slot</th>
            <th>Sport &amp; Division</th>
            <th>Matchup / Heat</th>
            <th>Venue</th>
            <th>Start Time</th>
            <th>Result / Summary</th>
            <th>Status</th>
            ${can('admin', 'scorekeeper') ? '<th>Actions</th>' : ''}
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
                <th>${esc(m.bracket_slot || `R${m.round_number}-M${m.match_number}`)}</th>
                <td data-label="Sport">${esc(sp?.name || '')}<br><span class="hint">${esc(m.division)}</span></td>
                <td data-label="Matchup">${matchup}</td>
                <td data-label="Venue">${esc(vn?.name || 'Unassigned')}</td>
                <td data-label="Start" class="tabular-nums">${fmtDateTime(m.scheduled_start)}</td>
                <td data-label="Score" class="tabular-nums">${esc(formatScoreSummary(m, sp))}</td>
                <td data-label="Status">${statusBadgeHtml(m.status)}</td>
                ${can('admin', 'scorekeeper') ? `
                  <td data-label="Actions">
                    <button type="button" class="btn btn-secondary btn-sm" data-action="open-score-modal" data-match-id="${esc(m.id)}">Score</button>
                  </td>
                ` : ''}
              </tr>
            `;
          }).join('') : '<tr><td colspan="8" class="muted">No fixtures match these filters.</td></tr>'}
        </tbody>
      </table>
    </div>
  `;
}

function renderBracketTree(matches) {
  const elimMatches = matches.filter((m) => m.match_format === 'single_elimination');
  if (!elimMatches.length) {
    return '<div class="card"><p class="muted">No Single-Elimination bracket matches found for the selected filter. Use "Auto-Generate Fixtures" to build a bracket tree.</p></div>';
  }

  const byRound = new Map();
  elimMatches.forEach((m) => {
    const r = Number(m.round_number || 1);
    if (!byRound.has(r)) byRound.set(r, []);
    byRound.get(r).push(m);
  });
  const sortedRounds = Array.from(byRound.keys()).sort((a, b) => a - b);

  return `
    <div class="card">
      <div class="bracket-scroll">
        <div class="bracket-grid">
          ${sortedRounds.map((rNum) => {
            const list = byRound.get(rNum).sort((a, b) => a.match_number - b.match_number);
            return `
              <section class="bracket-round" aria-label="Round ${rNum}">
                <div class="bracket-round-title">Round ${rNum}</div>
                <div class="bracket-matches">
                  ${list.map((m) => {
                    const sp = getSport(m.sport_id);
                    const tA = getTeam(m.team_a_id);
                    const tB = getTeam(m.team_b_id);
                    const winA = m.winner_team_id && m.winner_team_id === m.team_a_id;
                    const winB = m.winner_team_id && m.winner_team_id === m.team_b_id;
                    return `
                      <article class="bracket-card">
                        <div class="bracket-slot-header">
                          <span>${esc(sp?.name || '')} · ${esc(m.bracket_slot || `R${rNum}`)}</span>
                          ${statusBadgeHtml(m.status)}
                        </div>
                        <div class="bracket-team ${winA ? 'winner' : ''}">
                          <span>${esc(tA?.name || 'BYE / TBD')}</span>
                          <span class="tabular-nums">${esc(m.score_details?.team_a_total ?? m.score_details?.sets_won_a ?? m.score_details?.a_maps_won ?? '')}</span>
                        </div>
                        <div class="bracket-team ${winB ? 'winner' : ''}">
                          <span>${esc(tB?.name || 'BYE / TBD')}</span>
                          <span class="tabular-nums">${esc(m.score_details?.team_b_total ?? m.score_details?.sets_won_b ?? m.score_details?.b_maps_won ?? '')}</span>
                        </div>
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
  `;
}

function renderHeatSheets(matches) {
  const heats = matches.filter((m) => m.match_format === 'heat_race' || (m.score_details?.entries?.length > 0));
  if (!heats.length) {
    return '<div class="card"><p class="muted">No multi-lane heats found. Use "Auto-Generate Fixtures -> Multi-Lane Heats" for Track, Swimming, or Cycling.</p></div>';
  }

  return `
    <div class="card-grid">
      ${heats.map((m) => {
        const sp = getSport(m.sport_id);
        const vn = getVenue(m.venue_id);
        const entries = (m.score_details?.entries?.length ? m.score_details.entries : m.participants || [])
          .map((e) => {
            const ath = e.athlete_id ? getAthlete(e.athlete_id) : null;
            const tm = e.team_id ? getTeam(e.team_id) : null;
            return {
              ...e,
              displayName: e.name || ath?.full_name || tm?.name || 'Competitor',
              lane: e.lane || e.lane_or_order || '-',
            };
          });

        return `
          <article class="card">
            <div class="card-header-row">
              <div>
                <h2 style="margin:0; font-size:1.05rem;">${esc(sp?.name || '')} · ${esc(m.division)}</h2>
                <span class="hint">${esc(m.bracket_slot || 'Heat')} · ${esc(vn?.name || '')} · ${fmtDateTime(m.scheduled_start)}</span>
              </div>
              ${statusBadgeHtml(m.status)}
            </div>
            <div tabindex="0" role="region" aria-label="Heat lanes" class="table-wrapper" style="max-block-size:280px;">
              <table>
                <thead><tr><th>Lane</th><th>Competitor</th><th>Mark</th><th>Rank</th></tr></thead>
                <tbody>
                  ${entries.map((e) => `
                    <tr>
                      <td class="tabular-nums">${esc(e.lane)}</td>
                      <th>${esc(e.displayName)}</th>
                      <td class="tabular-nums">${esc(e.result_display || e.status || '-')}</td>
                      <td class="tabular-nums">${e.placement ? `#${e.placement}` : '-'}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
            ${can('admin', 'scorekeeper') ? `
              <div class="card-actions">
                <button type="button" class="btn btn-primary btn-sm" data-action="open-score-modal" data-match-id="${esc(m.id)}">Record Heat Results</button>
              </div>
            ` : ''}
          </article>
        `;
      }).join('')}
    </div>
  `;
}

export function renderScheduleView() {
  const viewContainer = getViewContainer();
  const spFilter = state.filters.scheduleSportId;
  const stFilter = state.filters.scheduleStatus;
  const display = state.filters.scheduleDisplay;

  const filtered = state.matches.filter((m) => {
    const okSp = !spFilter || m.sport_id === spFilter;
    const okSt = !stFilter || m.status === stFilter;
    return okSp && okSt;
  });

  let contentHtml = '';
  if (display === 'bracket') {
    contentHtml = renderBracketTree(filtered);
  } else if (display === 'heats') {
    contentHtml = renderHeatSheets(filtered);
  } else {
    contentHtml = renderScheduleTable(filtered);
  }

  viewContainer.innerHTML = `
    <div class="view-header">
      <div>
        <h1>Schedule, Brackets &amp; Heats</h1>
        <p class="muted">Manual scheduling with venue/team conflict detection plus automated Round-Robin, Elimination &amp; Heat generators.</p>
      </div>
      ${can('admin') ? `
        <div class="toolbar">
          <button type="button" class="btn btn-secondary" data-action="open-schedule-match">+ Schedule Match</button>
          <button type="button" class="btn btn-primary" data-action="open-generate-modal">Auto-Generate Fixtures</button>
        </div>
      ` : ''}
    </div>

    <div class="toolbar">
      <div class="theme-switcher" role="group" aria-label="Schedule display mode">
        <button type="button" data-sched-mode="list" aria-pressed="${display === 'list'}">Schedule Table</button>
        <button type="button" data-sched-mode="bracket" aria-pressed="${display === 'bracket'}">Bracket Tree</button>
        <button type="button" data-sched-mode="heats" aria-pressed="${display === 'heats'}">Heat Sheets</button>
      </div>

      <select id="sched-sport-filter" aria-label="Filter matches by sport" style="max-inline-size:240px;">
        <option value="">All Sports</option>
        ${state.sports.map((s) => `<option value="${esc(s.id)}" ${spFilter === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
      </select>

      <select id="sched-status-filter" aria-label="Filter matches by status" style="max-inline-size:180px;">
        <option value="">All Statuses</option>
        <option value="scheduled" ${stFilter === 'scheduled' ? 'selected' : ''}>Scheduled</option>
        <option value="live" ${stFilter === 'live' ? 'selected' : ''}>Live</option>
        <option value="completed" ${stFilter === 'completed' ? 'selected' : ''}>Completed</option>
      </select>
    </div>

    ${contentHtml}
  `;

  document.querySelectorAll('[data-sched-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.filters.scheduleDisplay = btn.dataset.schedMode;
      renderScheduleView();
    });
  });

  document.getElementById('sched-sport-filter').addEventListener('change', (e) => {
    state.filters.scheduleSportId = e.target.value;
    renderScheduleView();
  });
  document.getElementById('sched-status-filter').addEventListener('change', (e) => {
    state.filters.scheduleStatus = e.target.value;
    renderScheduleView();
  });
}

export function openScheduleMatchModal() {
  const defaultStart = new Date(Date.now() + 3600000);
  const defaultEnd = new Date(Date.now() + 7200000);

  openModal('Schedule Match / Event (Conflict-Checked)', `
    <form id="schedule-match-form">
      <div class="form-grid-2">
        <div class="field">
          <label for="sm-sport">Sport *</label>
          <select id="sm-sport" name="sport_id" required>
            ${state.sports.map((s) => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label for="sm-div">Division *</label>
          <select id="sm-div" name="division" required></select>
        </div>
        <div class="field">
          <label for="sm-venue">Venue *</label>
          <select id="sm-venue" name="venue_id" required>
            ${state.venues.filter((v) => v.status !== 'maintenance').map((v) => `<option value="${esc(v.id)}">${esc(v.name)} (${esc(v.venue_type)})</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label for="sm-format">Match Format *</label>
          <select id="sm-format" name="match_format" required>
            <option value="head_to_head">Head-to-Head</option>
            <option value="round_robin">Round-Robin</option>
            <option value="single_elimination">Single Elimination</option>
            <option value="heat_race">Heat / Multi-Lane</option>
          </select>
        </div>
        <div class="field">
          <label for="sm-start">Start Date &amp; Time *</label>
          <input type="datetime-local" id="sm-start" name="scheduled_start" value="${toLocalInputValue(defaultStart)}" required>
        </div>
        <div class="field">
          <label for="sm-end">End Date &amp; Time *</label>
          <input type="datetime-local" id="sm-end" name="scheduled_end" value="${toLocalInputValue(defaultEnd)}" required>
        </div>
      </div>

      <div id="sm-h2h-fields" class="form-grid-2">
        <div class="field">
          <label for="sm-team-a">Team / Competitor A</label>
          <select id="sm-team-a" name="team_a_id"></select>
        </div>
        <div class="field">
          <label for="sm-team-b">Team / Competitor B</label>
          <select id="sm-team-b" name="team_b_id"></select>
        </div>
      </div>

      <div id="sm-heat-fields" class="field" hidden>
        <label for="sm-heat-athletes">Heat Athletes (Ctrl/Cmd to select multiple lanes)</label>
        <select id="sm-heat-athletes" multiple size="5">
          ${state.athletes.filter((a) => a.is_eligible).map((a) => `<option value="${esc(a.id)}">${esc(a.full_name)}</option>`).join('')}
        </select>
      </div>

      <div id="sm-conflict-box" class="status-banner" hidden></div>

      <div class="modal-footer">
        <button type="button" id="sm-check-btn" class="btn btn-secondary">Check Conflicts</button>
        <button type="submit" class="btn btn-primary">Schedule Match</button>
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
    const sportTeams = state.teams.filter((t) => t.sport_id === spSel.value);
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
    const f = document.getElementById('schedule-match-form');
    const isHeat = !heatBox.hidden;
    const athletes = isHeat
      ? Array.from(document.getElementById('sm-heat-athletes').selectedOptions).map((o, idx) => ({
          athlete_id: o.value,
          lane_or_order: idx + 1,
        }))
      : [];
    return {
      tournament_id: state.tournaments[0]?.id,
      sport_id: f.sport_id.value,
      venue_id: f.venue_id.value,
      division: f.division.value,
      match_format: f.match_format.value,
      team_a_id: isHeat ? null : (f.team_a_id.value || null),
      team_b_id: isHeat ? null : (f.team_b_id.value || null),
      participants: athletes,
      scheduled_start: new Date(f.scheduled_start.value).toISOString(),
      scheduled_end: new Date(f.scheduled_end.value).toISOString(),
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
      if (res.has_conflicts) {
        conflictBox.className = 'status-banner error';
        conflictBox.textContent = `Conflict detected (${res.conflicts.map((c) => c.reasons.join(', ')).join('; ')}). Choose another time or venue.`;
      } else {
        conflictBox.className = 'status-banner success';
        conflictBox.textContent = 'No conflicts found. Slot is open for booking!';
      }
    } catch (err) {
      toast(err.message, 'error');
    }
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

export function openAutoGenerateModal() {
  const startDefault = new Date(Date.now() + 86400000);
  openModal('Auto-Generate Fixtures, Brackets or Heats', `
    <form id="autogen-form">
      <div class="form-grid-2">
        <div class="field">
          <label for="ag-mode">Generator Mode *</label>
          <select id="ag-mode" name="mode" required>
            <option value="round_robin">Round-Robin Schedule</option>
            <option value="single_elimination">Single-Elimination Bracket</option>
            <option value="heats">Multi-Lane Race / Heat Sheets</option>
          </select>
        </div>
        <div class="field">
          <label for="ag-sport">Sport *</label>
          <select id="ag-sport" name="sport_id" required>
            ${state.sports.map((s) => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label for="ag-div">Division *</label>
          <select id="ag-div" name="division" required></select>
        </div>
        <div class="field">
          <label for="ag-venue">Primary Venue *</label>
          <select id="ag-venue" name="venue_id" required>
            ${state.venues.filter((v) => v.status !== 'maintenance').map((v) => `<option value="${esc(v.id)}">${esc(v.name)}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label for="ag-start">First Match Start *</label>
          <input type="datetime-local" id="ag-start" name="start_time" value="${toLocalInputValue(startDefault)}" required>
        </div>
        <div class="field">
          <label for="ag-dur">Duration / Buffer (minutes)</label>
          <div style="display:flex; gap:0.5rem;">
            <input type="number" id="ag-dur" name="duration" value="60" min="5" max="360" aria-label="Match duration minutes">
            <input type="number" id="ag-buf" name="buffer" value="15" min="0" max="120" aria-label="Buffer minutes">
          </div>
        </div>
      </div>

      <div id="ag-lanes-wrap" class="field" hidden>
        <label for="ag-lanes">Lanes per Heat</label>
        <input type="number" id="ag-lanes" name="lanes_per_heat" value="8" min="2" max="24">
      </div>

      <div class="field">
        <label id="ag-comp-label" for="ag-competitors">Select Competitors (Teams or Athletes) *</label>
        <select id="ag-competitors" multiple size="6" required></select>
        <span class="hint">Hold Ctrl / Cmd to select at least 2 competitors.</span>
      </div>

      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" data-action="close-modal">Cancel</button>
        <button type="submit" class="btn btn-primary">Generate Schedule</button>
      </div>
    </form>
  `);

  const modeSel = document.getElementById('ag-mode');
  const spSel = document.getElementById('ag-sport');
  const divSel = document.getElementById('ag-div');
  const compSel = document.getElementById('ag-competitors');
  const lanesWrap = document.getElementById('ag-lanes-wrap');

  const syncGenOptions = () => {
    const sp = getSport(spSel.value);
    const divs = sp?.divisions?.length ? sp.divisions : ['Open'];
    divSel.innerHTML = divs.map((d) => `<option value="${esc(d)}">${esc(d)}</option>`).join('');
    const isHeat = modeSel.value === 'heats';
    lanesWrap.hidden = !isHeat;
    if (isHeat) {
      const aths = state.athletes.filter((a) => a.is_eligible);
      compSel.innerHTML = aths.map((a) => `<option value="${esc(a.id)}" selected>${esc(a.full_name)}</option>`).join('');
    } else {
      const tms = state.teams.filter((t) => t.sport_id === spSel.value);
      compSel.innerHTML = tms.map((t) => `<option value="${esc(t.id)}" selected>${esc(t.name)} (${esc(t.division)})</option>`).join('');
    }
  };
  modeSel.addEventListener('change', syncGenOptions);
  spSel.addEventListener('change', syncGenOptions);
  syncGenOptions();

  document.getElementById('autogen-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    const ids = Array.from(compSel.selectedOptions).map((o) => o.value);
    if (ids.length < 2) {
      toast('Select at least 2 competitors.', 'error');
      return;
    }
    const base = {
      tournament_id: state.tournaments[0]?.id,
      sport_id: f.sport_id.value,
      division: f.division.value,
      start_time: new Date(f.start_time.value).toISOString(),
    };
    try {
      if (modeSel.value === 'round_robin') {
        await state.api.generateRoundRobin({
          ...base,
          team_ids: ids,
          venue_ids: [f.venue_id.value],
          match_duration_minutes: Number(f.duration.value || 60),
          buffer_minutes: Number(f.buffer.value || 15),
        });
      } else if (modeSel.value === 'single_elimination') {
        await state.api.generateElimination({
          ...base,
          team_ids: ids,
          venue_ids: [f.venue_id.value],
          match_duration_minutes: Number(f.duration.value || 60),
          buffer_minutes: Number(f.buffer.value || 15),
        });
      } else {
        await state.api.generateHeats({
          ...base,
          venue_id: f.venue_id.value,
          heat_duration_minutes: Number(f.duration.value || 30),
          buffer_minutes: Number(f.buffer.value || 10),
          lanes_per_heat: Number(f.lanes_per_heat.value || 8),
          athlete_ids: ids,
        });
      }
      toast('Fixtures generated with conflict checks!', 'success');
      closeModal();
      await loadAllData();
      state.filters.scheduleDisplay =
        modeSel.value === 'single_elimination' ? 'bracket' : modeSel.value === 'heats' ? 'heats' : 'list';
      if (state.currentView === 'schedule') {
        renderScheduleView();
      } else {
        await refreshCurrentView();
      }
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}
