/**
 * Module 3: Matches & Per-Sport Bracketing Hub (Schedule, Live Scoring, Per-Sport Bracket Tree).
 * Role distribution:
 *   - Admin: Schedule (create/edit/delete/cancel + auto-generate + announce), Live Scoring, Bracket Tree (generate/clear/score)
 *   - Scorekeeper: Schedule (view), Live Scoring (score/finalize/correct), Bracket Tree (view & score)
 *   - Athlete: Schedule (view), Bracket Tree (view)
 */

import { BRACKET_TYPE_LABELS, SCORING_TYPE_LABELS, SCORING_TYPE_SHORT, BRACKET_TYPE_SHORT, formatSportDropdownLabel, getSportBracketType } from '../config.js';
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
  bindSearchInput,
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
import { openAnnouncementModal } from './notices-modal.js';
import { openDynamicScoreModal } from './scoring-modal.js';

export const matchesActions = {
  'open-score-modal': (el) => openDynamicScoreModal(el.dataset.matchId),
  'open-schedule-match': () => openScheduleMatchModal(),
  'open-edit-match': (el) => openEditMatchModal(el.dataset.matchId),
  'open-generate-modal': (el) => openAutoGenerateModal(el.dataset.sportId || '', el.dataset.mode || 'auto'),
  'quick-announce-schedule': () => openAnnouncementModal(null, 'schedule'),
  'announce-match': (el) => {
    const m = state.matches.find((x) => x.id === el.dataset.matchId);
    if (!m) return;
    const sp = getSport(m.sport_id);
    const vn = getVenue(m.venue_id);
    const tA = getTeam(m.team_a_id);
    const tB = getTeam(m.team_b_id);
    const matchup = m.match_format === 'heat_race'
      ? `${sp?.name || 'Heat'} (${m.bracket_slot || 'Multi-Lane'})`
      : `${tA?.name || 'TBD'} vs ${tB?.name || 'TBD'}`;
    openAnnouncementModal(null, 'schedule', {
      category: 'schedule',
      tournament_id: m.tournament_id,
      sport_id: m.sport_id,
      venue_name: vn?.name || '',
      event_datetime: m.scheduled_start,
      target_role: 'all',
      priority: 'important',
      title: `${sp?.name || 'Match'} Schedule: ${matchup}`,
      body: `Division: ${m.division || 'Open'}\nSlot: ${m.bracket_slot || `R${m.round_number}-M${m.match_number}`}\nTeams/Players report at least 15 minutes before start.`,
    });
  },
  'clear-sport-bracket': async (el) => {
    const activeEv = getActiveEvent();
    const spId = el.dataset.sportId;
    const fmt = el.dataset.format || 'single_elimination';
    const sp = getSport(spId);
    if (!activeEv || !spId) return;
    if (!window.confirm(`Clear all ${fmt.replace('_', ' ')} bracket matches for ${sp?.name || 'this sport'}?`)) return;
    try {
      const res = await state.api.clearSportBracket(activeEv.id, spId, fmt);
      toast(`Cleared ${res.deleted_count} match(es).`, 'info');
      await loadAllData();
      await refreshCurrentView();
    } catch (err) {
      toast(err.message, 'error');
    }
  },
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
  'delete-match': async (el) => {
    if (!window.confirm('Permanently delete this match?')) return;
    try {
      await state.api.deleteMatch(el.dataset.matchId);
      toast('Match deleted.', 'info');
      await loadAllData();
      await refreshCurrentView();
    } catch (err) {
      toast(err.message, 'error');
    }
  },
};

export function renderMatchesModule() {
  const canScore = can('admin', 'scorekeeper');
  const allowedSubs = canScore ? ['schedule', 'scoring', 'brackets'] : ['schedule', 'brackets'];
  const hash = (window.location.hash || '').replace('#', '');
  if (allowedSubs.includes(hash)) {
    state.filters.matchesSub = hash;
  }
  if (!allowedSubs.includes(state.filters.matchesSub)) {
    state.filters.matchesSub = 'schedule';
  }
  const sub = state.filters.matchesSub || 'schedule';
  const container = getViewContainer();
  const activeEv = getActiveEvent();
  const evSports = getEventSports(activeEv);

  const allEvMatches = state.matches.filter((m) => !activeEv || m.tournament_id === activeEv.id);
  const q = (state.filters.matchSearch || '').trim().toLowerCase();
  const evMatches = allEvMatches.filter((m) => {
    if (state.filters.matchSportId && m.sport_id !== state.filters.matchSportId) return false;
    if (sub === 'schedule' && state.filters.matchStatus && m.status !== state.filters.matchStatus) return false;
    if (q && sub !== 'brackets') {
      const sp = getSport(m.sport_id);
      const vn = getVenue(m.venue_id);
      const tA = getTeam(m.team_a_id);
      const tB = getTeam(m.team_b_id);
      const hay = `${sp?.name || ''} ${m.division || ''} ${m.bracket_slot || ''} ${vn?.name || ''} ${tA?.name || ''} ${tB?.name || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const playableCount = evMatches.filter((m) => !m.score_details?.bye).length;

  const subnavHtml = `
    <div class="subnav-pills" role="tablist" aria-label="Matches Sub-Modules">
      <button type="button" class="subnav-btn" role="tab" aria-selected="${sub === 'schedule'}" data-matches-sub="schedule">Schedule (${playableCount})</button>
      ${canScore ? `<button type="button" class="subnav-btn" role="tab" aria-selected="${sub === 'scoring'}" data-matches-sub="scoring">Live Scoring</button>` : ''}
      <button type="button" class="subnav-btn" role="tab" aria-selected="${sub === 'brackets'}" data-matches-sub="brackets">Bracket Tree</button>
    </div>
  `;

  const eventOpts = state.tournaments.length
    ? state.tournaments.map((t) => `<option value="${esc(t.id)}" ${t.id === activeEv?.id ? 'selected' : ''}>${esc(t.name)} (${esc(t.season)})</option>`).join('')
    : '<option value="">No Events Created</option>';

  const sportOpts = `
    <option value="">All Included Sports</option>
    ${evSports.map((s) => `<option value="${esc(s.id)}" ${state.filters.matchSportId === s.id ? 'selected' : ''}>${esc(formatSportDropdownLabel(s))}</option>`).join('')}
  `;

  let bodyHtml = '';
  if (sub === 'scoring') {
    bodyHtml = renderScoringSubView(evMatches.filter((m) => !m.score_details?.bye));
  } else if (sub === 'brackets') {
    bodyHtml = renderBracketSubView(allEvMatches, evSports, activeEv);
  } else {
    bodyHtml = renderScheduleSubView(evMatches.filter((m) => !m.score_details?.bye), activeEv);
  }

  container.innerHTML = `
    <div class="view-header">
      <div>
        <h1>${sub === 'brackets' ? 'Per-Sport Bracket Tree' : sub === 'scoring' ? 'Live Match Scoring' : 'Matches &amp; Schedule'}</h1>
        <p class="muted">${activeEv ? `Managing fixtures &amp; brackets for ${esc(activeEv.name)}` : 'Create an Event in Events first to organize fixtures and brackets.'}</p>
      </div>
      ${can('admin') && activeEv ? `
        <div class="toolbar">
          <button type="button" class="btn btn-secondary btn-sm" data-action="quick-announce-schedule">+ Announce Schedule</button>
          <button type="button" class="btn btn-secondary btn-sm" data-action="open-schedule-match">+ Schedule Match</button>
          <button type="button" class="btn btn-cerulean btn-sm" data-action="open-generate-modal" data-sport-id="${esc(sub === 'brackets' ? (state.filters.bracketSportId || '') : (state.filters.matchSportId || ''))}" data-mode="auto">+ Generate Bracket</button>
        </div>
      ` : ''}
    </div>

    ${subnavHtml}

    <div class="toolbar">
      <select id="matches-event-select" aria-label="Filter by Event" style="max-inline-size:240px;">${eventOpts}</select>
      ${sub !== 'brackets' ? `<input type="search" id="matches-search" placeholder="Search team, venue, slot, or sport..." value="${esc(state.filters.matchSearch || '')}" style="max-inline-size:260px;">` : ''}
      ${sub !== 'brackets' ? `<select id="matches-sport-select" aria-label="Filter by Sport" style="max-inline-size:330px;">${sportOpts}</select>` : ''}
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
    state.filters.bracketSportId = '';
    try { localStorage.setItem('sp_active_event_id', state.activeEventId); } catch {}
    renderMatchesModule();
  });
  bindSearchInput('matches-search', (val) => { state.filters.matchSearch = val; }, renderMatchesModule);
  document.getElementById('matches-sport-select')?.addEventListener('change', (e) => {
    state.filters.matchSportId = e.target.value;
    renderMatchesModule();
  });
  document.getElementById('matches-status-select')?.addEventListener('change', (e) => {
    state.filters.matchStatus = e.target.value;
    renderMatchesModule();
  });
  document.querySelectorAll('[data-bracket-sport]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.filters.bracketSportId = btn.dataset.bracketSport;
      renderMatchesModule();
    });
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
                      ${(m.match_format === 'heat_race' || (m.team_a_id && m.team_b_id)) ? `<button type="button" class="btn btn-secondary btn-sm" data-action="open-score-modal" data-match-id="${esc(m.id)}">Score</button>` : ''}
                      ${can('admin') ? `<button type="button" class="btn btn-secondary btn-sm" data-action="announce-match" data-match-id="${esc(m.id)}">Announce</button>` : ''}
                      ${can('admin') ? `<button type="button" class="btn btn-secondary btn-sm" data-action="open-edit-match" data-match-id="${esc(m.id)}">Edit</button>` : ''}
                      ${can('admin') && m.status !== 'completed' && m.status !== 'cancelled' ? `<button type="button" class="btn btn-secondary btn-sm" data-action="cancel-match" data-match-id="${esc(m.id)}">Cancel</button>` : ''}
                      ${can('admin') ? `<button type="button" class="btn btn-danger btn-sm" data-action="delete-match" data-match-id="${esc(m.id)}">Del</button>` : ''}
                    </div>
                  </td>
                ` : ''}
              </tr>
            `;
          }).join('') : `<tr><td colspan="${can('admin', 'scorekeeper') ? 8 : 7}" class="muted">No fixtures scheduled yet for this event. Use <strong>+ Schedule Match</strong> or <strong>+ Generate Bracket</strong>.</td></tr>`}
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
        const readyToScore = m.match_format === 'heat_race' || (m.team_a_id && m.team_b_id);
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
              <span class="badge badge-neutral" style="max-inline-size:60%; overflow:hidden; text-overflow:ellipsis;">${esc(SCORING_TYPE_LABELS[sp?.scoring_type] || sp?.scoring_type || '')}</span>
              ${can('admin', 'scorekeeper') && readyToScore
                ? `<button type="button" class="btn btn-cerulean btn-sm" data-action="open-score-modal" data-match-id="${esc(m.id)}">${m.status === 'completed' ? 'Correct Score' : 'Enter Score'}</button>`
                : '<span class="hint">Waiting for matchup</span>'}
            </div>
          </article>
        `;
      }).join('')}
    </div>
  ` : '<div class="card muted">No matches scheduled yet to score.</div>';
}

function renderBracketTeamRow(team, isWinner, isByeLoser, scoreVal = '') {
  if (!team) {
    return `
      <div class="bracket-team muted">
        <span>${isByeLoser ? 'BYE' : 'TBD'}</span>
        <span></span>
      </div>
    `;
  }
  return `
    <div class="bracket-team ${isWinner ? 'winner' : ''}">
      <span style="display:flex; align-items:center; gap:0.45rem; min-inline-size:0;">
        <span class="team-dot" style="background:${esc(team.color_hex || '#113b67')};"></span>
        <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${esc(team.name)}</span>
      </span>
      <strong class="tabular-nums">${scoreVal !== '' ? esc(scoreVal) : esc(team.short_code || '')}</strong>
    </div>
  `;
}

function extractSideScores(match, sport) {
  const sd = match.score_details || {};
  if (sd.bye) return { a: 'ADV', b: 'BYE' };
  if (!sport) return { a: '', b: '' };
  if (sport.scoring_type === 'points' && sd.team_a_total !== undefined) return { a: sd.team_a_total, b: sd.team_b_total };
  if (sport.scoring_type === 'sets' && sd.sets_won_a !== undefined) return { a: sd.sets_won_a, b: sd.sets_won_b };
  if (sport.scoring_type === 'rounds' && sd.total_a !== undefined) return { a: sd.total_a, b: sd.total_b };
  if (sport.scoring_type === 'match_points') {
    if (sd.a_maps_won !== undefined) return { a: sd.a_maps_won, b: sd.b_maps_won };
    if (sd.a_points !== undefined) return { a: sd.a_points, b: sd.b_points };
  }
  return { a: '', b: '' };
}

function renderBracketSubView(allEvMatches, evSports, activeEv) {
  if (!activeEv) {
    return '<div class="card muted">Create an Event first to build brackets for each sport.</div>';
  }
  if (!evSports.length) {
    return '<div class="card muted">This event has no included sports yet. Edit the event in <strong>Events</strong> to add sports.</div>';
  }

  if (!state.filters.bracketSportId || !evSports.some((s) => s.id === state.filters.bracketSportId)) {
    state.filters.bracketSportId = evSports[0].id;
  }
  const chosenSport = state.filters.bracketSportId;
  const sportObj = getSport(chosenSport);
  const sportTeams = state.teams.filter((t) => t.tournament_id === activeEv.id && t.sport_id === chosenSport);

  // Sport selector pill strip for EVERY included sport
  const sportPillsHtml = `
    <div class="sport-bracket-strip" role="tablist" aria-label="Select Sport Bracket">
      ${evSports.map((sp) => {
        const hasElim = allEvMatches.some((m) => m.sport_id === sp.id && m.match_format === 'single_elimination');
        const hasRR = allEvMatches.some((m) => m.sport_id === sp.id && m.match_format === 'round_robin');
        const tCnt = state.teams.filter((t) => t.tournament_id === activeEv.id && t.sport_id === sp.id).length;
        const active = sp.id === chosenSport;
        const tag = hasElim ? 'KO' : hasRR ? 'RR' : `${tCnt}T`;
        return `
          <button type="button" class="pill-tab-sm" data-bracket-sport="${esc(sp.id)}" aria-pressed="${active}">
            <span>${esc(sp.name)}</span>
            <span class="hint" style="margin-inline-start:0.25rem; ${active ? 'color:#cbefff;' : ''}">(${esc(tag)})</span>
          </button>
        `;
      }).join('')}
    </div>
  `;

  const elim = allEvMatches
    .filter((m) => m.sport_id === chosenSport && m.match_format === 'single_elimination')
    .sort((a, b) => (a.round_number - b.round_number) || (a.match_number - b.match_number));

  const rr = allEvMatches
    .filter((m) => m.sport_id === chosenSport && m.match_format === 'round_robin')
    .sort((a, b) => (a.round_number - b.round_number) || (a.match_number - b.match_number));

  const heats = allEvMatches
    .filter((m) => m.sport_id === chosenSport && m.match_format === 'heat_race')
    .sort((a, b) => (a.round_number - b.round_number) || (a.match_number - b.match_number));

  let bracketBody = '';

  if (elim.length) {
    const rounds = new Map();
    elim.forEach((m) => {
      const r = Number(m.round_number || 1);
      if (!rounds.has(r)) rounds.set(r, []);
      rounds.get(r).push(m);
    });
    const roundEntries = [...rounds.entries()].sort((a, b) => a[0] - b[0]);
    const finalMatch = roundEntries[roundEntries.length - 1]?.[1]?.[0];
    const champion = finalMatch?.status === 'completed' && finalMatch?.winner_team_id
      ? getTeam(finalMatch.winner_team_id)
      : null;

    bracketBody += `
      <div class="card">
        <div class="card-header-row">
          <div>
            <strong style="font-size:1.05rem;">${esc(sportObj?.name || 'Sport')} · Single-Elimination Bracket</strong>
            <div class="hint">${sportTeams.length} enrolled team(s) · Winners automatically advance to the next round upon finalization.</div>
          </div>
          ${can('admin') ? `
            <div class="toolbar">
              <button type="button" class="btn btn-secondary btn-sm" data-action="open-generate-modal" data-sport-id="${esc(chosenSport)}" data-mode="auto">Regenerate</button>
              <button type="button" class="btn btn-danger btn-sm" data-action="clear-sport-bracket" data-sport-id="${esc(chosenSport)}" data-format="single_elimination">Clear Bracket</button>
            </div>
          ` : ''}
        </div>

        ${champion ? `
          <div class="champion-banner">
            <span style="font-size:1.4rem;" aria-hidden="true">&#127942;</span>
            <div>
              <div class="small" style="opacity:0.86;">${esc(sportObj?.name || '')} Champion</div>
              <strong style="font-size:1.15rem;">${esc(champion.name)}</strong>
            </div>
          </div>
        ` : ''}

        <div class="bracket-scroll">
          <div class="bracket-grid">
            ${roundEntries.map(([rNum, list], idx) => {
              const remaining = roundEntries.length - 1 - idx;
              const label = remaining === 0 ? 'Championship Final'
                : remaining === 1 ? 'Semifinals'
                : remaining === 2 ? 'Quarterfinals'
                : `Round ${rNum}`;
              return `
                <section class="bracket-round">
                  <div class="bracket-round-title">${esc(label)}</div>
                  <div class="bracket-matches">
                    ${list.map((m) => {
                      const tA = getTeam(m.team_a_id);
                      const tB = getTeam(m.team_b_id);
                      const isBye = Boolean(m.score_details?.bye);
                      const sideScores = extractSideScores(m, sportObj);
                      const vn = getVenue(m.venue_id);
                      return `
                        <article class="bracket-card ${isBye ? 'is-bye' : ''} ${idx < roundEntries.length - 1 ? 'has-next' : ''}">
                          <div class="bracket-slot-header">
                            <span>${esc(m.bracket_slot || `R${rNum}-M${m.match_number}`)}</span>
                            ${isBye ? '<span class="badge badge-neutral">BYE</span>' : statusBadgeHtml(m.status)}
                          </div>
                          ${renderBracketTeamRow(tA, m.winner_team_id && m.winner_team_id === m.team_a_id, isBye && !tA, isBye && !tA ? '' : sideScores.a)}
                          ${renderBracketTeamRow(tB, m.winner_team_id && m.winner_team_id === m.team_b_id, isBye && !tB, isBye && !tB ? '' : sideScores.b)}
                          <div class="hint" style="margin-block-start:0.35rem;">
                            ${isBye ? 'Auto-advanced to next round' : `${esc(vn?.name || 'Venue TBD')} · ${fmtDateTime(m.scheduled_start)}`}
                          </div>
                          ${!isBye && (can('admin') || (can('admin', 'scorekeeper') && m.team_a_id && m.team_b_id)) ? `
                            <div style="margin-block-start:0.45rem; display:flex; gap:0.35rem; flex-wrap:wrap;">
                              ${can('admin', 'scorekeeper') && m.team_a_id && m.team_b_id ? `<button type="button" class="btn btn-cerulean btn-sm" data-action="open-score-modal" data-match-id="${esc(m.id)}">${m.status === 'completed' ? 'Edit Score' : 'Score Match'}</button>` : ''}
                              ${can('admin') ? `<button type="button" class="btn btn-secondary btn-sm" data-action="open-edit-match" data-match-id="${esc(m.id)}">Time/Venue</button>` : ''}
                            </div>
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
    `;
  }

  if (rr.length) {
    const rrRounds = new Map();
    rr.forEach((m) => {
      const r = Number(m.round_number || 1);
      if (!rrRounds.has(r)) rrRounds.set(r, []);
      rrRounds.get(r).push(m);
    });
    const entries = [...rrRounds.entries()].sort((a, b) => a[0] - b[0]);
    bracketBody += `
      <div class="card">
        <div class="card-header-row">
          <div>
            <strong style="font-size:1.05rem;">${esc(sportObj?.name || 'Sport')} · Round-Robin Pool Rounds</strong>
            <div class="hint">${rr.length} match(es) across ${entries.length} round(s)</div>
          </div>
          ${can('admin') ? `
            <div class="toolbar">
              <button type="button" class="btn btn-secondary btn-sm" data-action="open-generate-modal" data-sport-id="${esc(chosenSport)}" data-mode="single_elimination">+ Add Knockout Bracket</button>
              <button type="button" class="btn btn-danger btn-sm" data-action="clear-sport-bracket" data-sport-id="${esc(chosenSport)}" data-format="round_robin">Clear Round-Robin</button>
            </div>
          ` : ''}
        </div>
        <div class="bracket-scroll">
          <div class="bracket-grid">
            ${entries.map(([rNum, list]) => `
              <section class="bracket-round">
                <div class="bracket-round-title">Round ${rNum}</div>
                <div class="bracket-matches">
                  ${list.map((m) => {
                    const tA = getTeam(m.team_a_id);
                    const tB = getTeam(m.team_b_id);
                    const sc = extractSideScores(m, sportObj);
                    return `
                      <article class="bracket-card">
                        <div class="bracket-slot-header">
                          <span>${esc(m.bracket_slot || `R${rNum}-M${m.match_number}`)}</span>
                          ${statusBadgeHtml(m.status)}
                        </div>
                        ${renderBracketTeamRow(tA, m.winner_team_id && m.winner_team_id === m.team_a_id, false, sc.a)}
                        ${renderBracketTeamRow(tB, m.winner_team_id && m.winner_team_id === m.team_b_id, false, sc.b)}
                        <div class="hint" style="margin-block-start:0.35rem;">${esc(getVenue(m.venue_id)?.name || 'Venue TBD')} · ${fmtDateTime(m.scheduled_start)}</div>
                        ${can('admin') || (can('admin', 'scorekeeper') && m.team_a_id && m.team_b_id) ? `
                          <div style="margin-block-start:0.4rem; display:flex; gap:0.35rem; flex-wrap:wrap;">
                            ${can('admin', 'scorekeeper') && m.team_a_id && m.team_b_id ? `<button type="button" class="btn btn-secondary btn-sm" data-action="open-score-modal" data-match-id="${esc(m.id)}">Score</button>` : ''}
                            ${can('admin') ? `<button type="button" class="btn btn-secondary btn-sm" data-action="open-edit-match" data-match-id="${esc(m.id)}">Time/Venue</button>` : ''}
                          </div>
                        ` : ''}
                      </article>
                    `;
                  }).join('')}
                </div>
              </section>
            `).join('')}
          </div>
        </div>
      </div>
    `;
  }

  if (heats.length) {
    bracketBody += `
      <div class="card">
        <div class="card-header-row">
          <div>
            <strong style="font-size:1.05rem;">${esc(sportObj?.name || 'Sport')} · Multi-Lane Heat Sheets</strong>
            <div class="hint">${heats.length} heat(s) generated</div>
          </div>
          ${can('admin') ? `
            <div class="toolbar">
              <button type="button" class="btn btn-danger btn-sm" data-action="clear-sport-bracket" data-sport-id="${esc(chosenSport)}" data-format="heat_race">Clear Heats</button>
            </div>
          ` : ''}
        </div>
        <div class="card-grid">
          ${heats.map((m) => `
            <article class="bracket-card">
              <div class="bracket-slot-header">
                <span>${esc(m.bracket_slot || `Heat ${m.match_number}`)}</span>
                ${statusBadgeHtml(m.status)}
              </div>
              <div class="small" style="font-weight:600;">${esc(formatScoreSummary(m, sportObj))}</div>
              <div class="hint">${esc(getVenue(m.venue_id)?.name || 'Venue TBD')} · ${fmtDateTime(m.scheduled_start)}</div>
              ${can('admin', 'scorekeeper') ? `
                <div style="margin-block-start:0.45rem; display:flex; gap:0.35rem; flex-wrap:wrap;">
                  <button type="button" class="btn btn-cerulean btn-sm" data-action="open-score-modal" data-match-id="${esc(m.id)}">Score Heat</button>
                  ${can('admin') ? `<button type="button" class="btn btn-secondary btn-sm" data-action="open-edit-match" data-match-id="${esc(m.id)}">Time/Venue</button>` : ''}
                </div>
              ` : ''}
            </article>
          `).join('')}
        </div>
      </div>
    `;
  }

  if (!elim.length && !rr.length && !heats.length) {
    bracketBody = `
      <div class="card" style="text-align:center; padding:2.25rem 1.5rem;">
        <h2 style="margin-block-end:0.35rem;">No Bracket Yet for ${esc(sportObj?.name || 'This Sport')}</h2>
        <p class="muted" style="max-inline-size:520px; margin-inline:auto;">
          ${sportTeams.length >= 2
            ? `${sportTeams.length} team(s) are enrolled (${sportTeams.map((t) => esc(t.name)).join(', ')}). Generate a seeded knockout bracket (automatic BYEs for odd team counts!) or round-robin schedule now.`
            : `Currently ${sportTeams.length} team(s) enrolled for ${esc(sportObj?.name || 'this sport')}. Add at least 2 participating teams in <strong>Events &rarr; Edit</strong> or <strong>Rosters &rarr; Teams</strong> to generate a bracket.`}
        </p>
        ${can('admin') && sportTeams.length >= 2 ? `
          <div style="display:flex; gap:0.55rem; justify-content:center; flex-wrap:wrap; margin-block-start:0.75rem;">
            <button type="button" class="btn btn-cerulean" data-action="open-generate-modal" data-sport-id="${esc(chosenSport)}" data-mode="single_elimination">Generate Single-Elimination Bracket</button>
            <button type="button" class="btn btn-secondary" data-action="open-generate-modal" data-sport-id="${esc(chosenSport)}" data-mode="round_robin">Generate Round-Robin Pool</button>
          </div>
        ` : ''}
      </div>
    `;
  }

  return `${sportPillsHtml}${bracketBody}`;
}

function openScheduleMatchModal() {
  const activeEv = getActiveEvent();
  if (!activeEv) return toast('Create an Event first.', 'warning');
  const evSports = getEventSports(activeEv);
  if (!evSports.length) return toast('Add at least one sport to this event first.', 'warning');
  const defaultStart = new Date(Date.now() + 3600000);
  const defaultEnd = new Date(Date.now() + 7200000);
  const availVenues = state.venues.filter((v) => v.status !== 'maintenance');

  openModal(`Schedule Match · ${activeEv.name}`, `
    <form id="schedule-match-form">
      <div class="form-grid-2">
        <div class="field">
          <label for="sm-sport">Sport *</label>
          <select id="sm-sport" required>
            ${evSports.map((s) => `<option value="${esc(s.id)}" ${state.filters.matchSportId === s.id ? 'selected' : ''}>${esc(formatSportDropdownLabel(s))}</option>`).join('')}
          </select>
        </div>
        <div class="field"><label for="sm-div">Division *</label><select id="sm-div" required></select></div>
        <div class="field">
          <label for="sm-venue">Venue (Optional)</label>
          <select id="sm-venue">
            <option value="">TBD — Assign later</option>
            ${availVenues.map((v) => `<option value="${esc(v.id)}">${esc(v.name)} (${esc(v.venue_type)})</option>`).join('')}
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

      <label class="checkbox-row" style="margin-block:0.35rem;">
        <input type="checkbox" id="sm-strict-roster">
        <span>Strictly enforce minimum active player roster count</span>
      </label>

      <div id="sm-conflict-box" class="status-banner" hidden></div>

      <div class="modal-footer">
        <button type="button" id="sm-check-btn" class="btn btn-secondary btn-sm">Check Conflicts</button>
        <button type="button" id="sm-stage-btn" class="btn btn-secondary btn-sm">+ Stage Draft</button>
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
  const FORMAT_FOR_BRACKET = { heats: 'heat_race', round_robin: 'round_robin', single_elimination: 'single_elimination' };
  spSel.addEventListener('change', () => {
    fmtSel.value = FORMAT_FOR_BRACKET[getSportBracketType(getSport(spSel.value))] || 'head_to_head';
    syncForm();
  });
  fmtSel.addEventListener('change', syncForm);
  fmtSel.value = FORMAT_FOR_BRACKET[getSportBracketType(getSport(spSel.value))] || 'head_to_head';
  syncForm();

  const buildPayload = () => {
    const isHeat = !heatBox.hidden;
    const parts = isHeat
      ? [...document.getElementById('sm-heat-athletes').selectedOptions].map((o, idx) => ({ athlete_id: o.value, lane_or_order: idx + 1 }))
      : [];
    return {
      tournament_id: activeEv.id,
      sport_id: spSel.value,
      venue_id: document.getElementById('sm-venue').value || null,
      division: divSel.value,
      match_format: fmtSel.value,
      round_number: 1,
      match_number: state.matches.length + state.draftScheduleStack.length + 1,
      team_a_id: isHeat ? null : (tASel.value || null),
      team_b_id: isHeat ? null : (tBSel.value || null),
      participants: parts,
      scheduled_start: new Date(document.getElementById('sm-start').value).toISOString(),
      scheduled_end: new Date(document.getElementById('sm-end').value).toISOString(),
      skip_roster_check: !document.getElementById('sm-strict-roster').checked,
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

function openEditMatchModal(matchId) {
  const m = state.matches.find((x) => x.id === matchId);
  if (!m) return;
  const sp = getSport(m.sport_id);
  const availVenues = state.venues.filter((v) => v.status !== 'maintenance' || v.id === m.venue_id);
  const isHeat = m.match_format === 'heat_race';
  const sportTeams = state.teams.filter(
    (t) => t.tournament_id === m.tournament_id && t.sport_id === m.sport_id && (t.status === 'active' || t.id === m.team_a_id || t.id === m.team_b_id)
  );

  openModal(`Edit Schedule · ${m.bracket_slot || sp?.name || 'Match'}`, `
    <form id="edit-match-form">
      ${!isHeat ? `
        <div class="form-grid-2">
          <div class="field">
            <label for="em-team-a">Team A</label>
            <select id="em-team-a" ${m.status === 'completed' ? 'disabled' : ''}>
              <option value="">TBD</option>
              ${sportTeams.map((t) => `<option value="${esc(t.id)}" ${t.id === m.team_a_id ? 'selected' : ''}>${esc(t.name)} (${esc(t.division)})</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="em-team-b">Team B</label>
            <select id="em-team-b" ${m.status === 'completed' ? 'disabled' : ''}>
              <option value="">TBD</option>
              ${sportTeams.map((t) => `<option value="${esc(t.id)}" ${t.id === m.team_b_id ? 'selected' : ''}>${esc(t.name)} (${esc(t.division)})</option>`).join('')}
            </select>
          </div>
        </div>
      ` : ''}
      <div class="form-grid-2">
        <div class="field">
          <label for="em-venue">Venue</label>
          <select id="em-venue">
            <option value="">TBD — Unassigned</option>
            ${availVenues.map((v) => `<option value="${esc(v.id)}" ${v.id === m.venue_id ? 'selected' : ''}>${esc(v.name)}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label for="em-status">Status</label>
          <select id="em-status">
            <option value="scheduled" ${m.status === 'scheduled' ? 'selected' : ''}>Scheduled</option>
            <option value="live" ${m.status === 'live' ? 'selected' : ''}>Live</option>
            <option value="postponed" ${m.status === 'postponed' ? 'selected' : ''}>Postponed</option>
            <option value="cancelled" ${m.status === 'cancelled' ? 'selected' : ''}>Cancelled</option>
            ${m.status === 'completed' ? '<option value="completed" selected>Completed</option>' : ''}
          </select>
        </div>
        <div class="field"><label for="em-start">Start *</label><input type="datetime-local" id="em-start" value="${toLocalInputValue(new Date(m.scheduled_start))}" required></div>
        <div class="field"><label for="em-end">End *</label><input type="datetime-local" id="em-end" value="${toLocalInputValue(new Date(m.scheduled_end))}" required></div>
      </div>
      <div class="form-grid-2">
        <div class="field">
          <label for="em-format">Match Format</label>
          <select id="em-format">
            ${[['head_to_head', 'Head-to-Head'], ['round_robin', 'Round-Robin'], ['single_elimination', 'Single Elimination'], ['heat_race', 'Heat / Multi-Lane']].map(([v, l]) => `<option value="${v}" ${m.match_format === v ? 'selected' : ''}>${l}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label for="em-div">Division</label>
          <select id="em-div">
            ${(sp?.divisions?.length ? sp.divisions : ['Open']).concat(m.division && !(sp?.divisions || []).includes(m.division) ? [m.division] : []).map((d) => `<option value="${esc(d)}" ${d === m.division ? 'selected' : ''}>${esc(d)}</option>`).join('')}
          </select>
        </div>
        <div class="field"><label for="em-round">Round #</label><input type="number" id="em-round" min="1" value="${esc(m.round_number ?? 1)}"></div>
        <div class="field"><label for="em-matchno">Match #</label><input type="number" id="em-matchno" min="1" value="${esc(m.match_number ?? 1)}"></div>
      </div>
      <div class="field"><label for="em-slot">Bracket / Slot Label</label><input id="em-slot" value="${esc(m.bracket_slot || '')}"></div>
      <div class="field"><label for="em-notes">Notes</label><textarea id="em-notes">${esc(m.notes || '')}</textarea></div>
      <label class="checkbox-row" style="margin-block:0.3rem;">
        <input type="checkbox" id="em-strict-roster">
        <span>Enforce minimum active player roster count</span>
      </label>
      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" data-action="close-modal">Cancel</button>
        <button type="submit" class="btn btn-primary">Save Schedule</button>
      </div>
    </form>
  `);

  document.getElementById('edit-match-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const payload = {
        venue_id: document.getElementById('em-venue').value || null,
        status: document.getElementById('em-status').value,
        scheduled_start: new Date(document.getElementById('em-start').value).toISOString(),
        scheduled_end: new Date(document.getElementById('em-end').value).toISOString(),
        bracket_slot: document.getElementById('em-slot').value.trim() || null,
        notes: document.getElementById('em-notes').value.trim() || null,
        match_format: document.getElementById('em-format').value,
        division: document.getElementById('em-div').value,
        round_number: Number(document.getElementById('em-round').value) || 1,
        match_number: Number(document.getElementById('em-matchno').value) || 1,
        skip_roster_check: !document.getElementById('em-strict-roster').checked,
      };
      if (!isHeat && m.status !== 'completed') {
        payload.team_a_id = document.getElementById('em-team-a').value || null;
        payload.team_b_id = document.getElementById('em-team-b').value || null;
      }
      await state.api.updateMatch(m.id, payload);
      toast('Match schedule updated!', 'success');
      closeModal();
      await loadAllData();
      await refreshCurrentView();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

function openAutoGenerateModal(preselectSportId = '', preselectMode = 'auto') {
  const activeEv = getActiveEvent();
  if (!activeEv) return toast('Create an Event first.', 'warning');
  const evSports = getEventSports(activeEv);
  if (!evSports.length) return toast('Add at least one sport to this event first.', 'warning');
  const startDefault = new Date(Date.now() + 86400000);
  const availVenues = state.venues.filter((v) => v.status !== 'maintenance');

  openModal(`Generate Bracket / Schedule · ${activeEv.name}`, `
    <form id="autogen-form">
      <div class="form-grid-2">
        <div class="field">
          <label for="ag-mode">Format *</label>
          <select id="ag-mode" required>
            <option value="single_elimination">Single-Elimination Bracket (with auto-BYEs)</option>
            <option value="round_robin">Round-Robin Pool Schedule</option>
            <option value="heats">Multi-Lane Heat Sheets</option>
          </select>
        </div>
        <div class="field">
          <label for="ag-sport">Sport *</label>
          <select id="ag-sport" required>
            ${evSports.map((s) => `<option value="${esc(s.id)}" ${s.id === preselectSportId ? 'selected' : ''}>${esc(formatSportDropdownLabel(s))}</option>`).join('')}
          </select>
        </div>
        <div id="ag-sport-info" class="status-banner" style="grid-column:1/-1; margin:0;"></div>
      <div class="field"><label for="ag-div">Division *</label><select id="ag-div" required></select></div>
        <div class="field"><label for="ag-start">First Game Start *</label><input type="datetime-local" id="ag-start" value="${toLocalInputValue(startDefault)}" required></div>
        <div class="field"><label for="ag-dur">Duration (min)</label><input type="number" id="ag-dur" min="5" value="60" required></div>
        <div class="field"><label for="ag-buf">Buffer (min)</label><input type="number" id="ag-buf" min="0" value="15" required></div>
      </div>

      <div class="field">
        <label for="ag-venues">Venues <span class="hint">(optional — leave unselected for Venue TBD)</span></label>
        ${availVenues.length ? `
          <select id="ag-venues" multiple size="3">
            ${availVenues.map((v, i) => `<option value="${esc(v.id)}" ${i === 0 ? 'selected' : ''}>${esc(v.name)}</option>`).join('')}
          </select>
        ` : '<div class="hint" style="padding:0.45rem 0.65rem; background:var(--frame-bg); border-radius:8px; border:1px solid var(--border);">No venues added yet — generated matches will be marked <strong>Venue TBD</strong> and can be assigned later.</div>'}
      </div>

      <div id="ag-teams-wrap" class="field">
        <div style="display:flex; justify-content:space-between; align-items:center;">
          <label for="ag-teams">Participating Teams (auto-selected)</label>
          <button type="button" id="ag-shuffle-btn" class="btn btn-ghost btn-sm">&#128256; Shuffle Seeds</button>
        </div>
        <select id="ag-teams" multiple size="6"></select>
        <div id="ag-teams-hint" class="hint" style="margin-block-start:0.25rem;"></div>
      </div>

      <div id="ag-athletes-wrap" class="field" hidden>
        <label for="ag-athletes">Athletes for Heats</label>
        <select id="ag-athletes" multiple size="5">
          ${state.athletes.filter((a) => a.is_eligible).map((a) => `<option value="${esc(a.id)}">${esc(a.full_name)}</option>`).join('')}
        </select>
      </div>

      <div class="form-grid-2" style="margin-block:0.3rem;">
        <label class="checkbox-row">
          <input type="checkbox" id="ag-replace" checked>
          <span>Replace existing bracket for this sport/division</span>
        </label>
        <label class="checkbox-row">
          <input type="checkbox" id="ag-strict-roster">
          <span>Enforce minimum player roster count</span>
        </label>
      </div>

      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" data-action="close-modal">Cancel</button>
        <button type="submit" class="btn btn-primary">Generate Bracket</button>
      </div>
    </form>
  `, true);

  const modeSel = document.getElementById('ag-mode');
  const spSel = document.getElementById('ag-sport');
  const divSel = document.getElementById('ag-div');
  const teamSel = document.getElementById('ag-teams');
  const teamHint = document.getElementById('ag-teams-hint');
  const teamsWrap = document.getElementById('ag-teams-wrap');
  const athWrap = document.getElementById('ag-athletes-wrap');
  let orderedSportTeams = [];

  const renderTeamOptions = () => {
    teamSel.innerHTML = orderedSportTeams
      .map((t, idx) => `<option value="${esc(t.id)}" selected>#${idx + 1} ${esc(t.name)} (${esc(t.division)})</option>`)
      .join('');
    teamHint.textContent = orderedSportTeams.length >= 2
      ? `${orderedSportTeams.length} team(s) ready — odd counts automatically receive top-seed BYEs in Single Elimination.`
      : 'Add at least 2 teams for this sport (via Events → Edit or Rosters → Teams).';
  };

  const syncGen = () => {
    const sp = getSport(spSel.value);
    const divs = sp?.divisions?.length ? sp.divisions : ['Open'];
    divSel.innerHTML = divs.map((d) => `<option value="${esc(d)}">${esc(d)}</option>`).join('');
    orderedSportTeams = state.teams.filter((t) => t.tournament_id === activeEv.id && t.sport_id === spSel.value);
    renderTeamOptions();
    const isHeat = modeSel.value === 'heats';
    teamsWrap.hidden = isHeat;
    athWrap.hidden = !isHeat;
    const infoEl = document.getElementById('ag-sport-info');
    if (infoEl) {
      const own = getSportBracketType(sp);
      infoEl.innerHTML = `<strong>${esc(sp?.name || '')}</strong> · Scoring: <strong>${esc(SCORING_TYPE_SHORT[sp?.scoring_type] || sp?.scoring_type || '')}</strong> · Default bracketing: <strong>${esc(BRACKET_TYPE_SHORT[own] || '')}</strong>${modeSel.value !== own ? ' <span class="hint">(overridden)</span>' : ''}`;
    }
  };
  const applySportBracket = () => {
    modeSel.value = getSportBracketType(getSport(spSel.value));
    syncGen();
  };
  modeSel.addEventListener('change', syncGen);
  spSel.addEventListener('change', applySportBracket);
  document.getElementById('ag-shuffle-btn').addEventListener('click', () => {
    for (let i = orderedSportTeams.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [orderedSportTeams[i], orderedSportTeams[j]] = [orderedSportTeams[j], orderedSportTeams[i]];
    }
    renderTeamOptions();
    toast('Team seed order shuffled!', 'info');
  });
  if (preselectMode && preselectMode !== 'auto') {
    modeSel.value = preselectMode;
    syncGen();
  } else {
    applySportBracket();
  }

  document.getElementById('autogen-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const venueEl = document.getElementById('ag-venues');
    const venueIds = venueEl ? [...venueEl.selectedOptions].map((o) => o.value) : [];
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
        if (athIds.length < 2) return toast('Select at least 2 athletes for heat generation.', 'warning');
        const res = await state.api.generateHeats({
          ...base,
          venue_id: venueIds[0] || null,
          heat_duration_minutes: Number(document.getElementById('ag-dur').value),
          lanes_per_heat: 8,
          athlete_ids: athIds,
          team_ids: [],
        });
        toast(`Generated ${res.created_heats} heat(s)!`, 'success');
      } else {
        const tIds = [...teamSel.selectedOptions].map((o) => o.value);
        if (tIds.length < 2) return toast('Select at least 2 teams to generate a bracket.', 'warning');
        const payload = {
          ...base,
          venue_ids: venueIds,
          team_ids: tIds,
          match_duration_minutes: Number(document.getElementById('ag-dur').value),
          skip_roster_check: !document.getElementById('ag-strict-roster').checked,
          clear_existing: document.getElementById('ag-replace').checked,
        };
        const res = modeSel.value === 'round_robin'
          ? await state.api.generateRoundRobin(payload)
          : await state.api.generateElimination(payload);
        state.filters.bracketSportId = spSel.value;
        state.filters.matchesSub = 'brackets';
        window.location.hash = 'brackets';
        toast(`Generated ${res.created_count} bracket slot(s) for ${getSport(spSel.value)?.name}!`, 'success');
      }
      closeModal();
      await loadAllData();
      await refreshCurrentView();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}
