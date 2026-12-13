/**
 * Module 2: Events, Sports Catalog (with Scoring & Bracketing) & Team Registrations.
 * Admin has full Create / Edit / Delete on every sub-module.
 */

import {
  BRACKET_TYPE_LABELS,
  BRACKET_TYPE_SHORT,
  SCORING_TYPE_LABELS,
  SCORING_TYPE_SHORT,
  SPORT_CATEGORY_LABELS,
  MASTER_SPORT_PRESETS,
  formatSportDropdownLabel,
  getMasterSportGroups,
  getMasterSportPreset,
  getSportBracketType,
} from '../config.js';
import { can, getSport, loadAllData, refreshCurrentView, state } from '../state.js';
import { bindSearchInput, closeModal, esc, fmtDateTime, getViewContainer, openModal, sortableTh, statusBadgeHtml, toast } from '../ui.js';

const TEAM_COLOR_PALETTE = [
  '#475569', // White Eagles Society
  '#d97706', // Golden Dragon
  '#18181b', // Black Bulls
  '#dc2626', // Red Phoenix
  '#64748b', // Gray Wolves
  '#113b67',
  '#0d9488',
  '#2563eb',
  '#7c3aed',
];

/** Default rules + category per scoring type (used for custom sports). */
const SCORING_DEFAULTS = {
  points: { category: 'team_ball_net', participant_type: 'team', min_players: 1, max_players: 15, rules_config: { periods: 4, period_label: 'Quarter', allow_draw: false, win_points: 2, loss_points: 1 } },
  sets: { category: 'team_ball_net', participant_type: 'team', min_players: 1, max_players: 14, rules_config: { best_of_sets: 3, points_per_set: 25, win_by: 2, win_points: 2, loss_points: 0 } },
  rounds: { category: 'individual_dual_combat', participant_type: 'individual', min_players: 1, max_players: 2, rules_config: { rounds: 3, win_points: 2, loss_points: 0 } },
  time_asc: { category: 'timed_measured_race', participant_type: 'individual', min_players: 1, max_players: 4, rules_config: { unit: 'seconds' } },
  distance_desc: { category: 'timed_measured_race', participant_type: 'individual', min_players: 1, max_players: 4, rules_config: { unit: 'meters', attempts: 3 } },
  match_points: { category: 'mind_judged_esports', participant_type: 'team', min_players: 1, max_players: 6, rules_config: { format: 'chess', allow_draw: true, win_points: 1, draw_points: 0.5, loss_points: 0 } },
  judged_score: { category: 'mind_judged_esports', participant_type: 'team', min_players: 1, max_players: 25, rules_config: { criteria: ['Performance', 'Execution', 'Presentation'], max_score: 10 } },
};

function defaultBracketFor(scoringType) {
  if (['time_asc', 'distance_desc', 'judged_score'].includes(scoringType)) return 'heats';
  return 'single_elimination';
}

function deriveTeamCode(name, explicit = '') {
  if (explicit && explicit.trim()) {
    return explicit.trim().replace(/[^a-zA-Z0-9]/g, '').slice(0, 6).toUpperCase() || 'TM';
  }
  const words = name.trim().split(/[^a-zA-Z0-9]+/).filter(Boolean);
  if (words.length >= 2) {
    return words.slice(0, 4).map((w) => w[0]).join('').toUpperCase();
  }
  return (name.replace(/[^a-zA-Z0-9]/g, '').slice(0, 4) || 'TM').toUpperCase();
}

function scoringLabel(type) {
  return SCORING_TYPE_SHORT[type] || type || 'Total Points';
}

function bracketLabel(sport) {
  return BRACKET_TYPE_SHORT[getSportBracketType(sport)] || 'Single-Elimination';
}

function optionsHtml(map, selected) {
  return Object.entries(map)
    .map(([k, v]) => `<option value="${esc(k)}" ${k === selected ? 'selected' : ''}>${esc(v)}</option>`)
    .join('');
}

/** Builds the Sport <select> options: master presets grouped by category + custom entry. */
function masterPresetOptionsHtml({ includeBlank, blankLabel, selectedKey = '' }) {
  const groups = getMasterSportGroups()
    .map(([group, presets]) => `
      <optgroup label="${esc(group)}">
        ${presets.map((p) => `<option value="${esc(p.key)}" ${p.key === selectedKey ? 'selected' : ''}>${esc(p.name)} — ${esc(scoringLabel(p.scoring_type))} · ${esc(BRACKET_TYPE_SHORT[p.bracket_type] || '')}</option>`).join('')}
      </optgroup>`)
    .join('');
  return `${includeBlank ? `<option value="">${esc(blankLabel)}</option>` : ''}${groups}<option value="__custom">+ Custom Sport (enter manually)…</option>`;
}

export const eventsActions = {
  'open-create-event': () => openEventModal(null),
  'open-edit-event': (el) => openEventModal(el.dataset.eventId),
  'select-active-event': (el) => {
    state.activeEventId = el.dataset.eventId;
    try { localStorage.setItem('sp_active_event_id', state.activeEventId); } catch {}
    toast('Active event switched.', 'success');
    renderEventsModule();
  },
  'open-event-brackets': (el) => {
    state.activeEventId = el.dataset.eventId;
    try { localStorage.setItem('sp_active_event_id', state.activeEventId); } catch {}
    window.location.href = './matches.html#brackets';
  },
  'delete-event': async (el) => {
    const ev = state.tournaments.find((t) => t.id === el.dataset.eventId);
    if (!ev || !window.confirm(`Delete event "${ev.name}" and all its teams and matches? This cannot be undone.`)) return;
    try {
      await state.api.deleteTournament(ev.id);
      toast('Event removed.', 'info');
      await loadAllData();
      await refreshCurrentView();
    } catch (err) {
      toast(err.message, 'error');
    }
  },
  'open-add-sport': () => openSportModal(null),
  'open-edit-sport': (el) => openSportModal(getSport(el.dataset.sportId)),
  'delete-sport': async (el) => {
    const sp = getSport(el.dataset.sportId);
    if (!sp || !window.confirm(`Delete sport "${sp.name}" from the catalog? Teams, matches and rosters linked to it are removed too.`)) return;
    try {
      await state.api.deleteSport(sp.id);
      toast(`Deleted sport "${sp.name}".`, 'info');
      await loadAllData();
      await refreshCurrentView();
    } catch (err) {
      toast(err.message, 'error');
    }
  },
  'open-register-team': () => openRegistrationModal(),
  'edit-registration': (el) => {
    const reg = state.registrations.find((r) => r.id === el.dataset.regId);
    if (reg) openEditRegistrationModal(reg);
  },
  'approve-registration': (el) => reviewRegistrationStatus(el.dataset.regId, 'APPROVED'),
  'reject-registration': (el) => reviewRegistrationStatus(el.dataset.regId, 'REJECTED'),
  'delete-registration': async (el) => {
    if (!window.confirm('Remove this registration?')) return;
    try {
      await state.api.deleteRegistration(el.dataset.regId);
      toast('Registration removed.', 'info');
      await loadAllData();
      await refreshCurrentView();
    } catch (err) {
      toast(err.message, 'error');
    }
  },
};

async function reviewRegistrationStatus(regId, nextStatus) {
  const note = window.prompt(`Review remark for ${nextStatus}:`, nextStatus === 'APPROVED' ? 'Verified eligible squad' : 'Incomplete entry');
  if (note === null) return;
  try {
    await state.api.reviewRegistration(regId, { status: nextStatus, notes: note.trim() || null });
    toast(`Registration marked ${nextStatus}.`, nextStatus === 'APPROVED' ? 'success' : 'warning');
    await loadAllData();
    await refreshCurrentView();
  } catch (err) {
    toast(err.message, 'error');
  }
}

function renderSubnav(sub) {
  const showRegs = can('admin');
  const tab = (id, label, count) => `
    <button type="button" class="subnav-btn" role="tab" aria-selected="${sub === id}" data-events-sub="${id}">
      ${label} <span class="subnav-count">${count}</span>
    </button>`;
  return `
    <div class="subnav-pills" role="tablist" aria-label="Events Sub-Modules">
      ${tab('events', 'All Events', state.tournaments.length)}
      ${tab('sports', 'Sports Catalog', state.sports.length)}
      ${showRegs ? tab('registrations', 'Team Registrations', state.registrations.length) : ''}
    </div>
  `;
}

export function renderEventsModule() {
  const allowed = can('admin') ? ['events', 'sports', 'registrations'] : ['events', 'sports'];
  const hash = (window.location.hash || '').replace('#', '');
  if (allowed.includes(hash)) {
    state.filters.eventsSub = hash;
  }
  if (!allowed.includes(state.filters.eventsSub)) {
    state.filters.eventsSub = 'events';
  }
  const sub = state.filters.eventsSub || 'events';
  const container = getViewContainer();

  if (sub === 'sports') {
    renderSportsSubView(container, sub);
  } else if (sub === 'registrations') {
    renderRegistrationsSubView(container, sub);
  } else {
    renderMyEventsSubView(container, sub);
  }

  document.querySelectorAll('[data-events-sub]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.filters.eventsSub = btn.dataset.eventsSub;
      window.location.hash = state.filters.eventsSub;
      renderEventsModule();
    });
  });
}

function getDistinctEventTeams(ev) {
  const byKey = new Map();
  (ev.event_teams || []).forEach((t) => {
    const key = String(t.name || '').trim().toLowerCase();
    if (key) byKey.set(key, t);
  });
  state.teams
    .filter((t) => t.tournament_id === ev.id)
    .forEach((t) => {
      const key = String(t.name || '').trim().toLowerCase();
      if (key && !byKey.has(key)) {
        byKey.set(key, {
          name: t.name,
          short_code: t.short_code || deriveTeamCode(t.name),
          color_hex: t.color_hex || '#113b67',
          manager_name: t.manager_name || '',
        });
      }
    });
  return [...byKey.values()];
}

function moduleHeader(title, subtitle, actionsHtml = '') {
  return `
    <div class="view-header">
      <div>
        <h1>${title}</h1>
        <p class="muted">${subtitle}</p>
      </div>
      <div class="toolbar">${actionsHtml}</div>
    </div>`;
}

function renderMyEventsSubView(container, sub) {
  const q = (state.filters.eventsSearch || '').toLowerCase();
  const statusFilter = state.filters.eventsStatus || '';
  const rows = state.tournaments.filter((t) => {
    if (statusFilter && t.status !== statusFilter) return false;
    if (!q) return true;
    const sportNames = (t.included_sports || []).map((s) => s.name).join(' ');
    const teamNames = getDistinctEventTeams(t).map((tm) => tm.name).join(' ');
    return `${t.name} ${t.season} ${t.category_name || ''} ${sportNames} ${teamNames}`.toLowerCase().includes(q);
  });
  const isAdmin = can('admin');

  container.innerHTML = `
    ${moduleHeader('Events', 'Create events, choose the sports included, and enroll participating teams.', isAdmin ? '<button type="button" class="btn btn-cerulean" data-action="open-create-event">+ Create Event</button>' : '')}
    ${renderSubnav(sub)}

    <section class="section-card" aria-label="Events table">
      <search class="filter-bar">
        <input type="search" id="events-search" placeholder="Search event, season, sport or team…" value="${esc(state.filters.eventsSearch || '')}" aria-label="Search events">
        <select id="events-status-filter" aria-label="Filter by status">
          <option value="">All Statuses</option>
          ${['active', 'upcoming', 'completed'].map((s) => `<option value="${s}" ${statusFilter === s ? 'selected' : ''}>${s[0].toUpperCase()}${s.slice(1)}</option>`).join('')}
        </select>
        <span class="filter-count">${rows.length} of ${state.tournaments.length} event${state.tournaments.length === 1 ? '' : 's'}</span>
      </search>
      <div class="table-wrapper" tabindex="0" role="region" aria-label="Events data table">
        <table id="events-table" class="responsive-stack" data-sortable>
          <thead>
            <tr>
              ${sortableTh('events-table', 0, 'Event', 'text')}
              ${sortableTh('events-table', 1, 'Dates', 'text')}
              <th scope="col">Sports (Scoring · Bracketing)</th>
              <th scope="col">Teams</th>
              ${sortableTh('events-table', 4, 'Matches', 'number')}
              ${sortableTh('events-table', 5, 'Status', 'text')}
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            ${rows.length ? rows.map((ev) => {
              const isCurrent = ev.id === state.activeEventId;
              const evSports = (ev.included_sports || []).map((s) => ({ ...s, ...(getSport(s.id) || {}) }));
              const teams = getDistinctEventTeams(ev);
              const matchesCount = state.matches.filter((m) => m.tournament_id === ev.id && !m.score_details?.bye).length;
              return `
                <tr class="${isCurrent ? 'row-active' : ''}">
                  <th scope="row">
                    <div class="cell-title">${esc(ev.name)} ${isCurrent ? '<span class="badge badge-cerulean">Active</span>' : ''}</div>
                    <div class="hint">${esc(ev.season)} · ${esc(ev.category_name || 'Open')}</div>
                  </th>
                  <td data-label="Dates" class="tabular-nums">${esc(ev.start_date)} → ${esc(ev.end_date)}</td>
                  <td data-label="Sports">
                    <div class="chip-stack">
                      ${evSports.length ? evSports.map((s) => `<span class="badge badge-mint" title="${esc(scoringLabel(s.scoring_type))} · ${esc(bracketLabel(s))}">${esc(s.name)}<span class="badge-sub">${esc(bracketLabel(s))}</span></span>`).join('') : '<span class="hint">No sports</span>'}
                    </div>
                  </td>
                  <td data-label="Teams">
                    <div class="chip-stack">
                      ${teams.length ? teams.map((tm) => `<span class="team-chip-pill"><span class="team-dot" style="background:${esc(tm.color_hex || '#113b67')};"></span>${esc(tm.name)}</span>`).join('') : '<span class="hint">No teams</span>'}
                    </div>
                  </td>
                  <td data-label="Matches" class="tabular-nums">${matchesCount}</td>
                  <td data-label="Status">${statusBadgeHtml(ev.status)}</td>
                  <td data-label="Actions">
                    <div class="row-actions">
                      <button type="button" class="btn btn-sm ${isCurrent ? 'btn-primary' : 'btn-secondary'}" data-action="select-active-event" data-event-id="${esc(ev.id)}">${isCurrent ? 'Active' : 'Set Active'}</button>
                      <button type="button" class="btn btn-secondary btn-sm" data-action="open-event-brackets" data-event-id="${esc(ev.id)}">Brackets</button>
                      ${isAdmin ? `<button type="button" class="btn btn-secondary btn-sm" data-action="open-edit-event" data-event-id="${esc(ev.id)}">Edit</button>` : ''}
                      ${isAdmin ? `<button type="button" class="btn btn-danger-soft btn-sm" data-action="delete-event" data-event-id="${esc(ev.id)}">Delete</button>` : ''}
                    </div>
                  </td>
                </tr>`;
            }).join('') : `
              <tr><td colspan="7" class="empty-cell">
                <strong>${state.tournaments.length ? 'No events match your filters.' : 'No events created yet.'}</strong>
                <div class="hint">${isAdmin && !state.tournaments.length ? 'Click “+ Create Event”, add sports from the dropdown, then enroll teams such as White Eagles Society, Golden Dragon, Black Bulls, Red Phoenix, Gray Wolves.' : ''}</div>
              </td></tr>`}
          </tbody>
        </table>
      </div>
    </section>
  `;

  bindSearchInput('events-search', (val) => { state.filters.eventsSearch = val; }, renderEventsModule);
  document.getElementById('events-status-filter')?.addEventListener('change', (e) => {
    state.filters.eventsStatus = e.target.value;
    renderEventsModule();
  });
}

function renderSportsSubView(container, sub) {
  const cat = state.filters.sportCategory || 'all';
  const q = (state.filters.sportsSearch || '').toLowerCase();
  const filtered = state.sports.filter((s) => {
    const okCat = cat === 'all' || s.category === cat;
    const okTxt = !q || s.name.toLowerCase().includes(q) || (s.sport_code || '').toLowerCase().includes(q);
    return okCat && okTxt;
  });
  const isAdmin = can('admin');

  container.innerHTML = `
    ${moduleHeader('Sports Catalog', 'Pick sports from the dropdown with their scoring type and bracketing format — fully editable.', isAdmin ? '<button type="button" class="btn btn-cerulean" data-action="open-add-sport">+ Add Sport</button>' : '')}
    ${renderSubnav(sub)}

    <section class="section-card" aria-label="Sports table">
      <search class="filter-bar">
        <input type="search" id="sports-search" placeholder="Search sport name or code…" value="${esc(state.filters.sportsSearch || '')}" aria-label="Search sports">
        <select id="sports-cat-filter" aria-label="Filter by category">
          <option value="all">All Categories (${state.sports.length})</option>
          ${Object.entries(SPORT_CATEGORY_LABELS).map(([k, lbl]) => `<option value="${esc(k)}" ${cat === k ? 'selected' : ''}>${esc(lbl)}</option>`).join('')}
        </select>
        <span class="filter-count">${filtered.length} sport${filtered.length === 1 ? '' : 's'}</span>
      </search>
      <div class="table-wrapper" tabindex="0" role="region" aria-label="Sports data table">
        <table id="sports-table" class="responsive-stack" data-sortable>
          <thead>
            <tr>
              ${sortableTh('sports-table', 0, 'Code', 'text')}
              ${sortableTh('sports-table', 1, 'Sport', 'text')}
              ${sortableTh('sports-table', 2, 'Scoring Type', 'text')}
              ${sortableTh('sports-table', 3, 'Bracketing', 'text')}
              <th scope="col">Players</th>
              <th scope="col">Divisions</th>
              ${isAdmin ? '<th scope="col">Actions</th>' : ''}
            </tr>
          </thead>
          <tbody>
            ${filtered.length ? filtered.map((s) => `
              <tr>
                <td data-label="Code"><span class="mono-code">${esc(s.sport_code || '—')}</span></td>
                <th scope="row">
                  <div class="cell-title">${esc(s.name)}</div>
                  <div class="hint">${esc(SPORT_CATEGORY_LABELS[s.category] || s.category)} · ${esc(s.participant_type)}</div>
                </th>
                <td data-label="Scoring"><span class="badge badge-neutral">${esc(scoringLabel(s.scoring_type))}</span></td>
                <td data-label="Bracketing"><span class="badge badge-navy">${esc(bracketLabel(s))}</span></td>
                <td data-label="Players" class="tabular-nums">${s.min_players}–${s.max_players}</td>
                <td data-label="Divisions"><div class="chip-stack">${(s.divisions || []).map((d) => `<span class="badge badge-neutral">${esc(d)}</span>`).join('') || '<span class="hint">—</span>'}</div></td>
                ${isAdmin ? `
                <td data-label="Actions">
                  <div class="row-actions">
                    <button type="button" class="btn btn-secondary btn-sm" data-action="open-edit-sport" data-sport-id="${esc(s.id)}">Edit</button>
                    <button type="button" class="btn btn-danger-soft btn-sm" data-action="delete-sport" data-sport-id="${esc(s.id)}">Delete</button>
                  </div>
                </td>` : ''}
              </tr>`).join('') : `
              <tr><td colspan="${isAdmin ? 7 : 6}" class="empty-cell">
                <strong>${state.sports.length ? 'No sports match your filters.' : 'No sports added yet.'}</strong>
                <div class="hint">${isAdmin && !state.sports.length ? 'Click “+ Add Sport” and pick from the dropdown (Basketball, Volleyball, Chess, Track, Dance…) or add sports while creating an event.' : ''}</div>
              </td></tr>`}
          </tbody>
        </table>
      </div>
    </section>
  `;

  bindSearchInput('sports-search', (val) => { state.filters.sportsSearch = val; }, renderEventsModule);
  document.getElementById('sports-cat-filter')?.addEventListener('change', (e) => {
    state.filters.sportCategory = e.target.value;
    renderEventsModule();
  });
}

function renderRegistrationsSubView(container, sub) {
  const statusFilter = state.filters.regStatus || '';
  const rows = state.registrations.filter((r) => !statusFilter || String(r.status || '').toUpperCase() === statusFilter);

  container.innerHTML = `
    ${moduleHeader('Team Registrations', 'Approve, edit or remove teams entering events.', '<button type="button" class="btn btn-cerulean" data-action="open-register-team">+ Register Team</button>')}
    ${renderSubnav(sub)}

    <section class="section-card" aria-label="Registrations table">
      <search class="filter-bar">
        <select id="reg-status-filter" aria-label="Filter by status">
          <option value="">All Statuses</option>
          <option value="PENDING" ${statusFilter === 'PENDING' ? 'selected' : ''}>Pending</option>
          <option value="APPROVED" ${statusFilter === 'APPROVED' ? 'selected' : ''}>Approved</option>
          <option value="REJECTED" ${statusFilter === 'REJECTED' ? 'selected' : ''}>Rejected</option>
        </select>
        <span class="filter-count">${rows.length} registration${rows.length === 1 ? '' : 's'}</span>
      </search>
      <div class="table-wrapper" tabindex="0" role="region" aria-label="Registrations data table">
        <table id="regs-table" class="responsive-stack" data-sortable>
          <thead>
            <tr>
              ${sortableTh('regs-table', 0, 'Team', 'text')}
              ${sortableTh('regs-table', 1, 'Event', 'text')}
              ${sortableTh('regs-table', 2, 'Sport / Division', 'text')}
              ${sortableTh('regs-table', 3, 'Submitted', 'text')}
              ${sortableTh('regs-table', 4, 'Status', 'text')}
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            ${rows.length ? rows.map((r) => `
              <tr>
                <th scope="row"><div class="cell-title">${esc(r.team_name)}</div>${r.notes ? `<div class="hint">${esc(r.notes)}</div>` : ''}</th>
                <td data-label="Event">${esc(r.tournament_name)}</td>
                <td data-label="Sport">${esc(r.sport_name)} · ${esc(r.division)}</td>
                <td data-label="Submitted">${fmtDateTime(r.registration_date)}</td>
                <td data-label="Status">${statusBadgeHtml(r.status)}</td>
                <td data-label="Actions">
                  <div class="row-actions">
                    ${r.status !== 'APPROVED' ? `<button type="button" class="btn btn-primary btn-sm" data-action="approve-registration" data-reg-id="${esc(r.id)}">Approve</button>` : ''}
                    ${r.status !== 'REJECTED' ? `<button type="button" class="btn btn-secondary btn-sm" data-action="reject-registration" data-reg-id="${esc(r.id)}">Reject</button>` : ''}
                    <button type="button" class="btn btn-secondary btn-sm" data-action="edit-registration" data-reg-id="${esc(r.id)}">Edit</button>
                    <button type="button" class="btn btn-danger-soft btn-sm" data-action="delete-registration" data-reg-id="${esc(r.id)}">Delete</button>
                  </div>
                </td>
              </tr>`).join('') : '<tr><td colspan="6" class="empty-cell"><strong>No team registrations yet.</strong></td></tr>'}
          </tbody>
        </table>
      </div>
    </section>
  `;

  document.getElementById('reg-status-filter').addEventListener('change', (e) => {
    state.filters.regStatus = e.target.value;
    renderEventsModule();
  });
}

/* ============================================================================
   Event Create / Edit Modal (sports dropdown with scoring + bracketing, teams)
   ============================================================================ */
export function openEventModal(eventId = null) {
  const existing = eventId ? state.tournaments.find((t) => t.id === eventId) : null;
  const selectedIds = new Set(existing?.included_sport_ids || []);
  const stagedTeams = existing ? getDistinctEventTeams(existing).map((t) => ({ ...t })) : [];
  let editingTeamIdx = -1;

  openModal(existing ? `Edit Event: ${existing.name}` : 'Create New Event', `
    <form id="event-form">
      <div class="field">
        <label for="ev-name">Event Name * <span class="hint">(e.g. ACLC Palaro, Intramurals 2026)</span></label>
        <input id="ev-name" required value="${esc(existing?.name || '')}" placeholder="Enter event title">
      </div>
      <div class="form-grid-2">
        <div class="field">
          <label for="ev-season">Season / Year *</label>
          <input id="ev-season" required value="${esc(existing?.season || '2026')}">
        </div>
        <div class="field">
          <label for="ev-cat">Category / Scope</label>
          <input id="ev-cat" value="${esc(existing?.category_name || 'Campus Intramurals')}">
        </div>
        <div class="field">
          <label for="ev-format">Competition Format</label>
          <select id="ev-format">
            <option value="MIXED" ${(existing?.format || 'MIXED') === 'MIXED' ? 'selected' : ''}>Multi-Sport Mixed</option>
            <option value="KNOCKOUT" ${existing?.format === 'KNOCKOUT' ? 'selected' : ''}>Knockout Bracket</option>
            <option value="ROUND_ROBIN" ${existing?.format === 'ROUND_ROBIN' ? 'selected' : ''}>Round Robin</option>
            <option value="HEAT_RACE" ${existing?.format === 'HEAT_RACE' ? 'selected' : ''}>Heat / Lane Race</option>
          </select>
        </div>
        <div class="field">
          <label for="ev-status">Status</label>
          <select id="ev-status">
            <option value="active" ${(existing?.status || 'active') === 'active' ? 'selected' : ''}>Active</option>
            <option value="upcoming" ${existing?.status === 'upcoming' ? 'selected' : ''}>Upcoming</option>
            <option value="completed" ${existing?.status === 'completed' ? 'selected' : ''}>Completed</option>
          </select>
        </div>
        <div class="field">
          <label for="ev-start">Start Date *</label>
          <input type="date" id="ev-start" required value="${esc(existing?.start_date || new Date().toISOString().slice(0, 10))}">
        </div>
        <div class="field">
          <label for="ev-end">End Date *</label>
          <input type="date" id="ev-end" required value="${esc(existing?.end_date || new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10))}">
        </div>
      </div>

      <section class="modal-section" aria-label="Sports in this event">
        <div class="modal-section-head">
          <h2>1. Sports Included <span id="ev-sports-count" class="badge badge-cerulean">0</span></h2>
          <div class="row-actions">
            <button type="button" id="ev-add-all-catalog" class="btn btn-secondary btn-sm">Add all from catalog</button>
            <button type="button" id="ev-clear-all" class="btn btn-secondary btn-sm">Clear</button>
          </div>
        </div>
        <div class="inline-add-row">
          <select id="ev-sport-picker" aria-label="Choose a sport" style="flex:2; min-inline-size:230px;"></select>
          <select id="ev-sport-scoring" aria-label="Scoring type" style="flex:1.3; min-inline-size:190px;" disabled>
            ${optionsHtml(SCORING_TYPE_SHORT, 'points')}
          </select>
          <select id="ev-sport-bracket" aria-label="Bracketing format" style="flex:1.3; min-inline-size:190px;" disabled>
            ${optionsHtml(BRACKET_TYPE_SHORT, 'single_elimination')}
          </select>
        </div>
        <div id="ev-custom-sport-row" class="inline-add-row" hidden style="margin-block-start:0.45rem;">
          <input type="text" id="ev-custom-sport-name" placeholder="Custom sport name (e.g. Sepak Takraw)" style="flex:1; min-inline-size:200px;">
        </div>
        <div class="inline-add-row" style="margin-block-start:0.5rem; justify-content:space-between;">
          <span id="ev-sport-hint" class="hint">Pick a sport — its scoring type and bracketing fill in automatically.</span>
          <button type="button" id="ev-sport-add-btn" class="btn btn-primary btn-sm">+ Add Sport to Event</button>
        </div>
        <div class="table-wrapper mini-table" tabindex="0" role="region" aria-label="Selected sports" style="margin-block-start:0.6rem;">
          <table>
            <thead><tr><th scope="col">Sport</th><th scope="col">Scoring Type</th><th scope="col">Bracketing</th><th scope="col"><span class="visually-hidden">Remove</span></th></tr></thead>
            <tbody id="ev-selected-sports"></tbody>
          </table>
        </div>
      </section>

      <section class="modal-section" aria-label="Participating teams">
        <div class="modal-section-head">
          <h2>2. Participating Teams <span id="ev-teams-count" class="badge badge-cerulean">0 teams</span></h2>
        </div>
        <div class="hint" style="margin-block-end:0.5rem;">
          Add one at a time or paste comma-separated names (e.g. <em>White Eagles Society, Golden Dragon, Black Bulls, Red Phoenix, Gray Wolves</em>). Click a team to edit it. Teams auto-enroll into every selected sport.
        </div>
        <div class="inline-add-row">
          <input type="text" id="ev-team-name" placeholder="Team name(s)…" style="flex:2; min-inline-size:200px;">
          <input type="text" id="ev-team-code" maxlength="8" placeholder="Code" style="inline-size:84px;">
          <input type="color" id="ev-team-color" value="${TEAM_COLOR_PALETTE[stagedTeams.length % TEAM_COLOR_PALETTE.length]}" title="Team badge color" aria-label="Team color" style="inline-size:44px; padding:0.15rem; block-size:40px; cursor:pointer;">
          <input type="text" id="ev-team-mgr" placeholder="Manager (optional)" style="flex:1; min-inline-size:130px;">
          <button type="button" id="ev-add-team-btn" class="btn btn-primary btn-sm">+ Add Team</button>
          <button type="button" id="ev-cancel-team-edit" class="btn btn-ghost btn-sm" hidden>Cancel edit</button>
        </div>
        <div id="ev-teams-list" class="event-teams-chips" style="margin-block-start:0.65rem;"></div>
      </section>

      <div class="field">
        <label for="ev-desc">Description</label>
        <textarea id="ev-desc" placeholder="Optional event schedule overview or rules…">${esc(existing?.description || '')}</textarea>
      </div>

      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" data-action="close-modal">Cancel</button>
        <button type="submit" id="ev-submit-btn" class="btn btn-primary">${existing ? 'Save Event Changes' : 'Create Event &amp; Enroll Teams'}</button>
      </div>
    </form>
  `, true);

  /* ---------- Sports picker ---------- */
  const picker = document.getElementById('ev-sport-picker');
  const scoringSel = document.getElementById('ev-sport-scoring');
  const bracketSel = document.getElementById('ev-sport-bracket');
  const customRow = document.getElementById('ev-custom-sport-row');
  const customName = document.getElementById('ev-custom-sport-name');
  const hintEl = document.getElementById('ev-sport-hint');
  const selectedBody = document.getElementById('ev-selected-sports');
  const sportsCountEl = document.getElementById('ev-sports-count');

  const rebuildPicker = (keepValue = '') => {
    const catalogNames = new Set(state.sports.map((s) => s.name.toLowerCase()));
    const catalogOpts = state.sports.length
      ? `<optgroup label="Your catalog (${state.sports.length})">${state.sports
          .map((s) => `<option value="cat:${esc(s.id)}" ${selectedIds.has(s.id) ? 'disabled' : ''}>${esc(formatSportDropdownLabel(s))}${selectedIds.has(s.id) ? ' ✓ added' : ''}</option>`)
          .join('')}</optgroup>`
      : '';
    const groupOpts = getMasterSportGroups()
      .map(([group, presets]) => {
        const free = presets.filter((p) => !catalogNames.has(p.name.toLowerCase()));
        if (!free.length) return '';
        return `<optgroup label="${esc(group)}">${free
          .map((p) => `<option value="preset:${esc(p.key)}">${esc(p.name)} — ${esc(scoringLabel(p.scoring_type))} · ${esc(BRACKET_TYPE_SHORT[p.bracket_type] || '')}</option>`)
          .join('')}</optgroup>`;
      })
      .join('');
    picker.innerHTML = `<option value="">— Select a sport —</option>${catalogOpts}${groupOpts}<option value="custom">+ Custom sport (enter manually)…</option>`;
    picker.value = keepValue;
    if (picker.value !== keepValue) picker.value = '';
  };

  const syncPickerState = () => {
    const v = picker.value;
    customRow.hidden = v !== 'custom';
    if (v.startsWith('cat:')) {
      const sp = getSport(v.slice(4));
      scoringSel.value = sp?.scoring_type || 'points';
      bracketSel.value = getSportBracketType(sp);
      scoringSel.disabled = true;
      bracketSel.disabled = true;
      hintEl.textContent = 'From your catalog — change scoring/bracketing in Events → Sports Catalog.';
    } else if (v.startsWith('preset:')) {
      const p = getMasterSportPreset(v.slice(7));
      scoringSel.value = p.scoring_type;
      bracketSel.value = p.bracket_type;
      scoringSel.disabled = false;
      bracketSel.disabled = false;
      hintEl.textContent = 'Preset loaded. You can still adjust scoring and bracketing before adding.';
    } else if (v === 'custom') {
      scoringSel.disabled = false;
      bracketSel.disabled = false;
      hintEl.textContent = 'Enter a name, then choose its scoring type and bracketing format.';
      customName.focus();
    } else {
      scoringSel.disabled = true;
      bracketSel.disabled = true;
      hintEl.textContent = 'Pick a sport — its scoring type and bracketing fill in automatically.';
    }
  };
  picker.addEventListener('change', syncPickerState);
  scoringSel.addEventListener('change', () => {
    if (picker.value === 'custom') bracketSel.value = defaultBracketFor(scoringSel.value);
  });

  const renderSelectedSports = () => {
    const items = [...selectedIds].map((id) => getSport(id)).filter(Boolean);
    sportsCountEl.textContent = String(items.length);
    selectedBody.innerHTML = items.length
      ? items.map((s) => `
          <tr>
            <th scope="row">${esc(s.name)}</th>
            <td>${esc(scoringLabel(s.scoring_type))}</td>
            <td>${esc(bracketLabel(s))}</td>
            <td><button type="button" class="chip-remove-btn" data-rm-sport="${esc(s.id)}" aria-label="Remove ${esc(s.name)}">&times;</button></td>
          </tr>`).join('')
      : '<tr><td colspan="4" class="hint">No sports added yet — choose one above and click “+ Add Sport to Event”.</td></tr>';
    selectedBody.querySelectorAll('[data-rm-sport]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedIds.delete(btn.dataset.rmSport);
        renderSelectedSports();
        rebuildPicker(picker.value);
        syncPickerState();
      });
    });
  };

  const addSportToEvent = async () => {
    const v = picker.value;
    if (!v) return toast('Choose a sport from the dropdown first.', 'warning');
    const btn = document.getElementById('ev-sport-add-btn');
    btn.disabled = true;
    try {
      if (v.startsWith('cat:')) {
        selectedIds.add(v.slice(4));
      } else {
        let base;
        let name;
        if (v.startsWith('preset:')) {
          base = getMasterSportPreset(v.slice(7));
          name = base.name;
        } else {
          name = customName.value.trim();
          if (name.length < 2) {
            toast('Enter a sport name (at least 2 characters).', 'warning');
            return;
          }
          const d = SCORING_DEFAULTS[scoringSel.value] || SCORING_DEFAULTS.points;
          base = { ...d, sport_code: null, divisions: ['Open', "Men's", "Women's", 'Mixed'], description: null };
        }
        const dup = state.sports.find((s) => s.name.toLowerCase() === name.toLowerCase());
        if (dup) {
          selectedIds.add(dup.id);
        } else {
          const dflt = SCORING_DEFAULTS[scoringSel.value] || SCORING_DEFAULTS.points;
          const created = await state.api.createSport({
            name,
            sport_code: base.sport_code || null,
            category: base.category || dflt.category,
            participant_type: base.participant_type || dflt.participant_type,
            scoring_type: scoringSel.value,
            min_players: base.min_players ?? dflt.min_players,
            max_players: base.max_players ?? dflt.max_players,
            divisions: base.divisions || ['Open'],
            description: base.description || null,
            rules_config: { ...(base.rules_config || dflt.rules_config), bracket_type: bracketSel.value },
          });
          state.sports.push(created);
          selectedIds.add(created.id);
        }
        customName.value = '';
      }
      picker.value = '';
      rebuildPicker('');
      syncPickerState();
      renderSelectedSports();
      toast('Sport added to this event.', 'success');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      btn.disabled = false;
    }
  };
  document.getElementById('ev-sport-add-btn').addEventListener('click', addSportToEvent);
  customName.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addSportToEvent();
    }
  });
  document.getElementById('ev-add-all-catalog').addEventListener('click', () => {
    state.sports.forEach((s) => selectedIds.add(s.id));
    renderSelectedSports();
    rebuildPicker('');
    syncPickerState();
  });
  document.getElementById('ev-clear-all').addEventListener('click', () => {
    selectedIds.clear();
    renderSelectedSports();
    rebuildPicker('');
    syncPickerState();
  });
  rebuildPicker('');
  syncPickerState();
  renderSelectedSports();

  /* ---------- Teams builder (add / edit / remove) ---------- */
  const teamsListEl = document.getElementById('ev-teams-list');
  const teamsCountEl = document.getElementById('ev-teams-count');
  const teamNameInput = document.getElementById('ev-team-name');
  const teamCodeInput = document.getElementById('ev-team-code');
  const teamColorInput = document.getElementById('ev-team-color');
  const teamMgrInput = document.getElementById('ev-team-mgr');
  const addTeamBtn = document.getElementById('ev-add-team-btn');
  const cancelEditBtn = document.getElementById('ev-cancel-team-edit');

  const resetTeamForm = () => {
    editingTeamIdx = -1;
    teamNameInput.value = '';
    teamCodeInput.value = '';
    teamMgrInput.value = '';
    teamColorInput.value = TEAM_COLOR_PALETTE[stagedTeams.length % TEAM_COLOR_PALETTE.length];
    addTeamBtn.textContent = '+ Add Team';
    cancelEditBtn.hidden = true;
  };

  const renderStagedTeams = () => {
    teamsCountEl.textContent = `${stagedTeams.length} team${stagedTeams.length === 1 ? '' : 's'}`;
    if (!stagedTeams.length) {
      teamsListEl.innerHTML = '<div class="hint">No participating teams added yet (optional — you can also add teams later in Rosters).</div>';
      return;
    }
    teamsListEl.innerHTML = stagedTeams.map((tm, idx) => `
      <span class="team-chip-pill editable ${idx === editingTeamIdx ? 'is-editing' : ''}">
        <span class="team-dot" style="background:${esc(tm.color_hex || '#113b67')};"></span>
        <button type="button" class="chip-edit-btn" data-edit-team="${idx}" title="Edit ${esc(tm.name)}">
          <strong>${esc(tm.name)}</strong>
          <span class="hint">(${esc(tm.short_code)})</span>
          ${tm.manager_name ? `<span class="hint">· ${esc(tm.manager_name)}</span>` : ''}
        </button>
        <button type="button" class="chip-remove-btn" data-rm-team="${idx}" aria-label="Remove ${esc(tm.name)}">&times;</button>
      </span>
    `).join('');
    teamsListEl.querySelectorAll('[data-rm-team]').forEach((btn) => {
      btn.addEventListener('click', () => {
        stagedTeams.splice(Number(btn.dataset.rmTeam), 1);
        resetTeamForm();
        renderStagedTeams();
      });
    });
    teamsListEl.querySelectorAll('[data-edit-team]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.editTeam);
        const tm = stagedTeams[idx];
        editingTeamIdx = idx;
        teamNameInput.value = tm.name;
        teamCodeInput.value = tm.short_code || '';
        teamColorInput.value = tm.color_hex || '#113b67';
        teamMgrInput.value = tm.manager_name || '';
        addTeamBtn.textContent = 'Update Team';
        cancelEditBtn.hidden = false;
        teamNameInput.focus();
        renderStagedTeams();
      });
    });
  };
  renderStagedTeams();

  const addStagedTeam = () => {
    const raw = teamNameInput.value.trim();
    if (!raw) return;
    if (editingTeamIdx >= 0) {
      if (raw.length < 2) return toast('Enter a team name (at least 2 characters).', 'warning');
      const clash = stagedTeams.some((t, i) => i !== editingTeamIdx && t.name.toLowerCase() === raw.toLowerCase());
      if (clash) return toast('Another team already uses that name.', 'warning');
      stagedTeams[editingTeamIdx] = {
        name: raw,
        short_code: deriveTeamCode(raw, teamCodeInput.value.trim()),
        color_hex: teamColorInput.value,
        manager_name: teamMgrInput.value.trim() || null,
      };
      resetTeamForm();
      renderStagedTeams();
      return;
    }
    const parts = raw.split(',').map((s) => s.trim()).filter((s) => s.length >= 2);
    if (!parts.length) return toast('Enter a team name (at least 2 characters).', 'warning');
    const explicitCode = parts.length === 1 ? teamCodeInput.value.trim() : '';
    const mgr = teamMgrInput.value.trim();
    let added = 0;
    for (const nm of parts) {
      if (stagedTeams.some((t) => t.name.toLowerCase() === nm.toLowerCase())) continue;
      const color = parts.length === 1 ? teamColorInput.value : TEAM_COLOR_PALETTE[stagedTeams.length % TEAM_COLOR_PALETTE.length];
      stagedTeams.push({
        name: nm,
        short_code: deriveTeamCode(nm, explicitCode),
        color_hex: color,
        manager_name: mgr || null,
      });
      added++;
    }
    resetTeamForm();
    teamNameInput.focus();
    renderStagedTeams();
    if (!added) toast('That team is already in the event list.', 'info');
  };

  addTeamBtn.addEventListener('click', addStagedTeam);
  cancelEditBtn.addEventListener('click', () => {
    resetTeamForm();
    renderStagedTeams();
  });
  teamNameInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addStagedTeam();
    }
  });

  /* ---------- Submit ---------- */
  document.getElementById('event-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (teamNameInput.value.trim().length >= 2) addStagedTeam();
    const checkedSports = [...selectedIds];
    if (!checkedSports.length) {
      toast('Please add at least 1 sport to this event.', 'warning');
      return;
    }
    const payload = {
      name: document.getElementById('ev-name').value.trim(),
      season: document.getElementById('ev-season').value.trim(),
      category_name: document.getElementById('ev-cat').value.trim() || 'Open',
      format: document.getElementById('ev-format').value,
      status: document.getElementById('ev-status').value,
      start_date: document.getElementById('ev-start').value,
      end_date: document.getElementById('ev-end').value,
      included_sport_ids: checkedSports,
      event_teams: stagedTeams,
      description: document.getElementById('ev-desc').value.trim() || null,
    };
    const submitBtn = document.getElementById('ev-submit-btn');
    submitBtn.disabled = true;
    try {
      if (existing) {
        const res = await state.api.updateTournament(existing.id, payload);
        const extra = res.enrolled_team_entries_added ? ` (+${res.enrolled_team_entries_added} new sport entries)` : '';
        toast(`Updated "${payload.name}" with ${checkedSports.length} sport(s) & ${stagedTeams.length} team(s)${extra}.`, 'success');
      } else {
        const created = await state.api.createTournament(payload);
        state.activeEventId = created.id;
        try { localStorage.setItem('sp_active_event_id', created.id); } catch {}
        toast(`Created "${created.name}" with ${checkedSports.length} sport(s) and ${stagedTeams.length} team(s)!`, 'success');
      }
      closeModal();
      await loadAllData();
      await refreshCurrentView();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      submitBtn.disabled = false;
    }
  });
}

/* ============================================================================
   Sport Add / Edit Modal (master dropdown → auto-fill scoring & bracketing)
   ============================================================================ */
function openSportModal(existing = null) {
  const isEdit = Boolean(existing);
  const currentBracket = existing ? getSportBracketType(existing) : 'single_elimination';
  let pickedPreset = null;

  openModal(isEdit ? `Edit Sport: ${existing.name}` : 'Add Sport', `
    <form id="add-sport-form">
      <div class="field">
        <label for="sp-preset">Choose a sport <span class="hint">(auto-fills scoring &amp; bracketing — everything stays editable)</span></label>
        <select id="sp-preset">${masterPresetOptionsHtml({ includeBlank: true, blankLabel: isEdit ? '— Keep current values —' : '— Select a sport from the list —' })}</select>
      </div>
      <div class="form-grid-2">
        <div class="field"><label for="sp-name">Sport Name *</label><input id="sp-name" required value="${esc(existing?.name || '')}" placeholder="e.g. Basketball"></div>
        <div class="field"><label for="sp-code">Short Code</label><input id="sp-code" maxlength="12" value="${esc(existing?.sport_code || '')}" placeholder="e.g. BKB"></div>
        <div class="field">
          <label for="sp-cat">Category *</label>
          <select id="sp-cat" required>${optionsHtml(SPORT_CATEGORY_LABELS, existing?.category || 'team_ball_net')}</select>
        </div>
        <div class="field">
          <label for="sp-part">Participant Mode *</label>
          <select id="sp-part" required>
            <option value="team" ${(existing?.participant_type || 'team') === 'team' ? 'selected' : ''}>Team</option>
            <option value="individual" ${existing?.participant_type === 'individual' ? 'selected' : ''}>Individual</option>
            <option value="doubles" ${existing?.participant_type === 'doubles' ? 'selected' : ''}>Doubles</option>
          </select>
        </div>
        <div class="field">
          <label for="sp-score">Scoring Type *</label>
          <select id="sp-score" required>${optionsHtml(SCORING_TYPE_LABELS, existing?.scoring_type || 'points')}</select>
        </div>
        <div class="field">
          <label for="sp-bracket">Bracketing Format *</label>
          <select id="sp-bracket" required>${optionsHtml(BRACKET_TYPE_LABELS, currentBracket)}</select>
        </div>
        <div class="field"><label for="sp-min">Min Players *</label><input type="number" id="sp-min" min="1" value="${existing?.min_players ?? 1}" required></div>
        <div class="field"><label for="sp-max">Max Players *</label><input type="number" id="sp-max" min="1" value="${existing?.max_players ?? 15}" required></div>
      </div>
      <div class="field"><label for="sp-divs">Divisions (comma-separated)</label><input id="sp-divs" value="${esc((existing?.divisions || ['Open', "Men's", "Women's", 'Mixed']).join(', '))}"></div>
      <div class="field">
        <label for="sp-desc">Notes / Rules Summary</label>
        <textarea id="sp-desc" placeholder="Optional game rules or format notes…">${esc(existing?.description || '')}</textarea>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" data-action="close-modal">Cancel</button>
        <button type="submit" class="btn btn-primary">${isEdit ? 'Save Changes' : 'Save Sport'}</button>
      </div>
    </form>
  `);

  const $ = (id) => document.getElementById(id);
  $('sp-preset').addEventListener('change', () => {
    const key = $('sp-preset').value;
    if (!key || key === '__custom') {
      pickedPreset = null;
      if (key === '__custom') $('sp-name').focus();
      return;
    }
    const p = getMasterSportPreset(key);
    pickedPreset = p;
    $('sp-name').value = p.name;
    $('sp-code').value = p.sport_code || '';
    $('sp-cat').value = p.category;
    $('sp-part').value = p.participant_type;
    $('sp-score').value = p.scoring_type;
    $('sp-bracket').value = p.bracket_type;
    $('sp-min').value = p.min_players;
    $('sp-max').value = p.max_players;
    $('sp-divs').value = (p.divisions || []).join(', ');
    $('sp-desc').value = p.description || '';
  });
  $('sp-score').addEventListener('change', () => {
    if (!pickedPreset) $('sp-bracket').value = defaultBracketFor($('sp-score').value);
  });

  $('add-sport-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const scoringType = $('sp-score').value;
    const bracketType = $('sp-bracket').value;
    const minPlayers = Number($('sp-min').value);
    const maxPlayers = Number($('sp-max').value);
    if (maxPlayers < minPlayers) {
      toast('Max players cannot be less than Min players.', 'warning');
      return;
    }
    let baseRules;
    if (pickedPreset && pickedPreset.scoring_type === scoringType) baseRules = pickedPreset.rules_config;
    else if (isEdit && existing.scoring_type === scoringType) baseRules = existing.rules_config || {};
    else baseRules = (SCORING_DEFAULTS[scoringType] || SCORING_DEFAULTS.points).rules_config;

    const payload = {
      name: $('sp-name').value.trim(),
      sport_code: $('sp-code').value.trim().toUpperCase() || null,
      category: $('sp-cat').value,
      participant_type: $('sp-part').value,
      scoring_type: scoringType,
      min_players: minPlayers,
      max_players: maxPlayers,
      divisions: $('sp-divs').value.split(',').map((d) => d.trim()).filter(Boolean),
      description: $('sp-desc').value.trim() || null,
      rules_config: { ...baseRules, bracket_type: bracketType },
    };
    try {
      if (isEdit) {
        await state.api.updateSport(existing.id, payload);
        toast(`Updated sport "${payload.name}".`, 'success');
      } else {
        await state.api.createSport(payload);
        toast(`Added "${payload.name}" to the catalog.`, 'success');
      }
      closeModal();
      await loadAllData();
      await refreshCurrentView();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

/* ============================================================================
   Registrations
   ============================================================================ */
function openRegistrationModal() {
  if (!state.tournaments.length || !state.teams.length) {
    toast('Create an Event and at least one Team first.', 'warning');
    return;
  }
  openModal('Register Team for Event', `
    <form id="reg-form">
      <div class="field">
        <label for="rg-ev">Event *</label>
        <select id="rg-ev" required>${state.tournaments.map((t) => `<option value="${esc(t.id)}" ${t.id === state.activeEventId ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select>
      </div>
      <div class="field">
        <label for="rg-team">Team *</label>
        <select id="rg-team" required>${state.teams.map((tm) => `<option value="${esc(tm.id)}">${esc(tm.name)} (${esc(getSport(tm.sport_id)?.name || '')} · ${esc(tm.division)})</option>`).join('')}</select>
      </div>
      <div class="field"><label for="rg-notes">Notes</label><textarea id="rg-notes"></textarea></div>
      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" data-action="close-modal">Cancel</button>
        <button type="submit" class="btn btn-primary">Submit</button>
      </div>
    </form>
  `);

  document.getElementById('reg-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await state.api.createRegistration({
        tournament_id: document.getElementById('rg-ev').value,
        team_id: document.getElementById('rg-team').value,
        notes: document.getElementById('rg-notes').value.trim() || null,
      });
      toast('Team registered.', 'success');
      closeModal();
      await loadAllData();
      await refreshCurrentView();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

function openEditRegistrationModal(reg) {
  openModal(`Edit Registration: ${reg.team_name}`, `
    <form id="reg-edit-form">
      <p class="muted small">${esc(reg.tournament_name)} · ${esc(reg.sport_name)} · ${esc(reg.division)}</p>
      <div class="field">
        <label for="rge-status">Status *</label>
        <select id="rge-status">
          ${['PENDING', 'APPROVED', 'REJECTED'].map((s) => `<option value="${s}" ${String(reg.status).toUpperCase() === s ? 'selected' : ''}>${s[0]}${s.slice(1).toLowerCase()}</option>`).join('')}
        </select>
      </div>
      <div class="field"><label for="rge-notes">Notes</label><textarea id="rge-notes">${esc(reg.notes || '')}</textarea></div>
      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" data-action="close-modal">Cancel</button>
        <button type="submit" class="btn btn-primary">Save Changes</button>
      </div>
    </form>
  `);
  document.getElementById('reg-edit-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await state.api.reviewRegistration(reg.id, {
        status: document.getElementById('rge-status').value,
        notes: document.getElementById('rge-notes').value.trim() || null,
      });
      toast('Registration updated.', 'success');
      closeModal();
      await loadAllData();
      await refreshCurrentView();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}
