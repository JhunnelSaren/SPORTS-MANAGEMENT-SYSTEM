/**
 * Module 2: Events, Inline Sports & Participating Teams Setup, Master Sports Catalog & Team Registrations.
 */

import { SCORING_TYPE_LABELS, SPORT_CATEGORY_LABELS } from '../config.js';
import { can, getSport, loadAllData, refreshCurrentView, state } from '../state.js';
import { closeModal, esc, fmtDateTime, getViewContainer, openModal, sortableTh, statusBadgeHtml, toast } from '../ui.js';

const TEAM_COLOR_PALETTE = [
  '#475569', // Slate (e.g. White Eagles Society)
  '#d97706', // Gold (e.g. Golden Dragon)
  '#18181b', // Charcoal (e.g. Black Bulls)
  '#dc2626', // Crimson (e.g. Red Phoenix)
  '#64748b', // Cool Gray (e.g. Gray Wolves)
  '#113b67', // Deep Navy
  '#0d9488', // Teal
  '#2563eb', // Royal Blue
  '#7c3aed', // Violet
];

const QUICK_SPORT_PRESETS = {
  points: { category: 'team_ball_net', participant_type: 'team', scoring_type: 'points', min_players: 1, max_players: 15, rules_config: { periods: 4, period_label: 'Quarter', allow_draw: false, win_points: 2, loss_points: 1 } },
  sets: { category: 'team_ball_net', participant_type: 'team', scoring_type: 'sets', min_players: 1, max_players: 14, rules_config: { best_of_sets: 3, points_per_set: 25, win_by: 2, win_points: 2, loss_points: 0 } },
  rounds: { category: 'individual_dual_combat', participant_type: 'individual', scoring_type: 'rounds', min_players: 1, max_players: 2, rules_config: { rounds: 3, win_points: 2, loss_points: 0 } },
  time_asc: { category: 'timed_measured_race', participant_type: 'individual', scoring_type: 'time_asc', min_players: 1, max_players: 4, rules_config: { unit: 'seconds' } },
  match_points: { category: 'mind_judged_esports', participant_type: 'team', scoring_type: 'match_points', min_players: 1, max_players: 6, rules_config: { format: 'chess', allow_draw: true, win_points: 1, draw_points: 0.5, loss_points: 0 } },
  judged_score: { category: 'mind_judged_esports', participant_type: 'team', scoring_type: 'judged_score', min_players: 1, max_players: 25, rules_config: { criteria: ['Performance', 'Execution', 'Presentation'], max_score: 10 } },
};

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
    if (!ev || !window.confirm(`Delete event "${ev.name}" and all its teams and matches?`)) return;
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
    if (!sp || !window.confirm(`Delete sport "${sp.name}" from the catalog?`)) return;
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
  return `
    <div class="subnav-pills" role="tablist" aria-label="Events Sub-Modules">
      <button type="button" class="subnav-btn" role="tab" aria-selected="${sub === 'events'}" data-events-sub="events">My Events (${state.tournaments.length})</button>
      <button type="button" class="subnav-btn" role="tab" aria-selected="${sub === 'sports'}" data-events-sub="sports">Sports Catalog (${state.sports.length})</button>
      ${showRegs ? `<button type="button" class="subnav-btn" role="tab" aria-selected="${sub === 'registrations'}" data-events-sub="registrations">Team Registrations (${state.registrations.length})</button>` : ''}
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

function renderMyEventsSubView(container, sub) {
  const q = (state.filters.eventsSearch || '').toLowerCase();
  const rows = state.tournaments.filter((t) => {
    if (!q) return true;
    const sportNames = (t.included_sports || []).map((s) => s.name).join(' ');
    const teamNames = getDistinctEventTeams(t).map((tm) => tm.name).join(' ');
    return `${t.name} ${t.season} ${t.category_name || ''} ${sportNames} ${teamNames}`.toLowerCase().includes(q);
  });

  container.innerHTML = `
    <div class="view-header">
      <div>
        <h1>Events, Sports &amp; Teams</h1>
        <p class="muted">Create tournaments manually, select included sports, and enroll participating teams in one place.</p>
      </div>
      <div class="toolbar">
        ${can('admin') ? '<button type="button" class="btn btn-cerulean" data-action="open-create-event">+ Create Event</button>' : ''}
      </div>
    </div>

    ${renderSubnav(sub)}

    <div class="toolbar">
      <input type="search" id="events-search" placeholder="Search event name, season, sport, or team..." value="${esc(state.filters.eventsSearch || '')}" style="max-inline-size:360px;">
    </div>

    ${rows.length ? `
      <div class="card-grid">
        ${rows.map((ev) => {
          const isCurrent = ev.id === state.activeEventId;
          const evSports = ev.included_sports || [];
          const distinctTeams = getDistinctEventTeams(ev);
          const totalTeamEntries = state.teams.filter((t) => t.tournament_id === ev.id).length;
          const matchesCount = state.matches.filter((m) => m.tournament_id === ev.id && !m.score_details?.bye).length;
          return `
            <article class="card" style="${isCurrent ? 'border-color:var(--cerulean); box-shadow:0 0 0 2px rgb(36 179 216 / 0.16);' : ''}">
              <div class="card-header-row">
                <div>
                  <h2 style="margin:0; font-size:1.1rem;">${esc(ev.name)}</h2>
                  <span class="hint">${esc(ev.season)} · ${esc(ev.category_name || 'Open')}</span>
                </div>
                ${statusBadgeHtml(ev.status)}
              </div>
              <div class="small muted tabular-nums">
                ${esc(ev.start_date)} &rarr; ${esc(ev.end_date)} · <span class="badge badge-navy">${esc(ev.format || 'MIXED')}</span>
              </div>
              <div>
                <div class="small" style="font-weight:600; margin-block-end:0.35rem;">Included Sports (${evSports.length}):</div>
                <div style="display:flex; flex-wrap:wrap; gap:0.35rem;">
                  ${evSports.length
                    ? evSports.map((s) => `<span class="badge badge-mint">${esc(s.name)}</span>`).join('')
                    : '<span class="hint">No sports selected yet</span>'}
                </div>
              </div>
              <div>
                <div class="small" style="font-weight:600; margin-block-end:0.35rem;">Participating Teams (${distinctTeams.length}):</div>
                <div style="display:flex; flex-wrap:wrap; gap:0.35rem;">
                  ${distinctTeams.length
                    ? distinctTeams.map((tm) => `
                        <span class="team-chip-pill">
                          <span class="team-dot" style="background:${esc(tm.color_hex || '#113b67')};"></span>
                          <span>${esc(tm.name)}</span>
                        </span>
                      `).join('')
                    : '<span class="hint">No teams added yet</span>'}
                </div>
              </div>
              <div class="small muted">${totalTeamEntries} sport roster entries · ${matchesCount} match(es)</div>
              <div class="toolbar" style="margin-block-start:auto;">
                <button type="button" class="btn btn-sm ${isCurrent ? 'btn-primary' : 'btn-secondary'}" data-action="select-active-event" data-event-id="${esc(ev.id)}">
                  ${isCurrent ? 'Active Event' : 'Set Active'}
                </button>
                <button type="button" class="btn btn-secondary btn-sm" data-action="open-event-brackets" data-event-id="${esc(ev.id)}">Brackets</button>
                ${can('admin') ? `<button type="button" class="btn btn-secondary btn-sm" data-action="open-edit-event" data-event-id="${esc(ev.id)}">Edit</button>` : ''}
                ${can('admin') ? `<button type="button" class="btn btn-danger btn-sm" data-action="delete-event" data-event-id="${esc(ev.id)}">Delete</button>` : ''}
              </div>
            </article>
          `;
        }).join('')}
      </div>
    ` : `
      <div class="card" style="text-align:center; padding:2.5rem 1.5rem;">
        <h2 style="margin-block-end:0.4rem;">No Events Created Yet</h2>
        <p class="muted" style="max-inline-size:560px; margin-inline:auto;">
          Click <strong>+ Create Event</strong> to build your own event, add the sports you want right inside the form, and enter participating teams such as <em>White Eagles Society, Golden Dragon, Black Bulls, Red Phoenix, Gray Wolves</em>.
        </p>
        ${can('admin') ? '<div style="margin-block-start:0.75rem;"><button type="button" class="btn btn-cerulean" data-action="open-create-event">+ Create Your First Event</button></div>' : ''}
      </div>
    `}
  `;

  document.getElementById('events-search')?.addEventListener('input', (e) => {
    state.filters.eventsSearch = e.target.value;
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

  container.innerHTML = `
    <div class="view-header">
      <div>
        <h1>Sports Catalog</h1>
        <p class="muted">Define your sports and scoring rules (points, sets, rounds, timed race, match points, or judged).</p>
      </div>
      ${can('admin') ? '<button type="button" class="btn btn-cerulean" data-action="open-add-sport">+ Add Sport</button>' : ''}
    </div>

    ${renderSubnav(sub)}

    <div class="toolbar">
      <input type="search" id="sports-search" placeholder="Search sport..." value="${esc(state.filters.sportsSearch || '')}" style="max-inline-size:260px;">
      <div class="pill-tabs-sm">
        <button type="button" class="pill-tab-sm" data-sport-cat="all" aria-pressed="${cat === 'all'}">All (${state.sports.length})</button>
        ${Object.entries(SPORT_CATEGORY_LABELS).map(([k, lbl]) => `
          <button type="button" class="pill-tab-sm" data-sport-cat="${esc(k)}" aria-pressed="${cat === k}">${esc(lbl)}</button>
        `).join('')}
      </div>
    </div>

    ${filtered.length ? `
      <div class="card-grid">
        ${filtered.map((s) => `
          <article class="card">
            <div class="card-header-row">
              <div>
                <h2 style="margin:0; font-size:1rem;">${esc(s.name)}</h2>
                <span class="hint">${esc(SPORT_CATEGORY_LABELS[s.category] || s.category)}</span>
              </div>
              ${s.sport_code ? `<span class="badge badge-navy">${esc(s.sport_code)}</span>` : ''}
            </div>
            <div class="small"><strong>Players:</strong> ${s.min_players}–${s.max_players} · <strong>Mode:</strong> ${esc(s.participant_type)}</div>
            <div class="small muted">${esc(SCORING_TYPE_LABELS[s.scoring_type] || s.scoring_type)}</div>
            <div style="display:flex; flex-wrap:wrap; gap:0.35rem;">
              ${(s.divisions || []).slice(0, 4).map((d) => `<span class="badge badge-neutral">${esc(d)}</span>`).join('')}
            </div>
            ${can('admin') ? `
              <div class="toolbar" style="margin-block-start:auto;">
                <button type="button" class="btn btn-secondary btn-sm" data-action="open-edit-sport" data-sport-id="${esc(s.id)}">Edit</button>
                <button type="button" class="btn btn-danger btn-sm" data-action="delete-sport" data-sport-id="${esc(s.id)}">Delete</button>
              </div>
            ` : ''}
          </article>
        `).join('')}
      </div>
    ` : `
      <div class="card" style="text-align:center; padding:2.25rem 1.5rem;">
        <h2 style="margin-block-end:0.35rem;">No Sports Added Yet</h2>
        <p class="muted" style="max-inline-size:480px; margin-inline:auto;">
          Add your own sports here (e.g. Basketball, Volleyball, Chess, Badminton, MLBB) — or add them inline while creating a new event.
        </p>
        ${can('admin') ? '<div style="margin-block-start:0.65rem;"><button type="button" class="btn btn-cerulean" data-action="open-add-sport">+ Add Your First Sport</button></div>' : ''}
      </div>
    `}
  `;

  document.getElementById('sports-search').addEventListener('input', (e) => {
    state.filters.sportsSearch = e.target.value;
    renderEventsModule();
  });
  document.querySelectorAll('[data-sport-cat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.filters.sportCategory = btn.dataset.sportCat;
      renderEventsModule();
    });
  });
}

function renderRegistrationsSubView(container, sub) {
  const statusFilter = state.filters.regStatus || '';
  const rows = state.registrations.filter((r) => !statusFilter || String(r.status || '').toUpperCase() === statusFilter);

  container.innerHTML = `
    <div class="view-header">
      <div>
        <h1>Team Event Registrations</h1>
        <p class="muted">Approve participating teams into active events and track registration status.</p>
      </div>
      ${can('admin') ? '<button type="button" class="btn btn-cerulean" data-action="open-register-team">+ Register Team</button>' : ''}
    </div>

    ${renderSubnav(sub)}

    <div class="toolbar">
      <select id="reg-status-filter" style="max-inline-size:210px;">
        <option value="">All Statuses</option>
        <option value="PENDING" ${statusFilter === 'PENDING' ? 'selected' : ''}>Pending</option>
        <option value="APPROVED" ${statusFilter === 'APPROVED' ? 'selected' : ''}>Approved</option>
        <option value="REJECTED" ${statusFilter === 'REJECTED' ? 'selected' : ''}>Rejected</option>
      </select>
    </div>

    <div class="table-wrapper">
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
              <th scope="row">${esc(r.team_name)}</th>
              <td data-label="Event">${esc(r.tournament_name)}</td>
              <td data-label="Sport">${esc(r.sport_name)} · ${esc(r.division)}</td>
              <td data-label="Submitted">${fmtDateTime(r.registration_date)}</td>
              <td data-label="Status">${statusBadgeHtml(r.status)}</td>
              <td data-label="Actions">
                <div style="display:flex; gap:0.35rem; flex-wrap:wrap;">
                  ${can('admin') && r.status !== 'APPROVED' ? `<button type="button" class="btn btn-primary btn-sm" data-action="approve-registration" data-reg-id="${esc(r.id)}">Approve</button>` : ''}
                  ${can('admin') && r.status !== 'REJECTED' ? `<button type="button" class="btn btn-secondary btn-sm" data-action="reject-registration" data-reg-id="${esc(r.id)}">Reject</button>` : ''}
                  ${can('admin') ? `<button type="button" class="btn btn-danger btn-sm" data-action="delete-registration" data-reg-id="${esc(r.id)}">Remove</button>` : ''}
                </div>
              </td>
            </tr>
          `).join('') : '<tr><td colspan="6" class="muted">No team registrations submitted yet.</td></tr>'}
        </tbody>
      </table>
    </div>
  `;

  document.getElementById('reg-status-filter').addEventListener('change', (e) => {
    state.filters.regStatus = e.target.value;
    renderEventsModule();
  });
}

export function openEventModal(eventId = null) {
  const existing = eventId ? state.tournaments.find((t) => t.id === eventId) : null;
  const selectedIds = new Set(existing?.included_sport_ids || []);
  const stagedTeams = existing ? getDistinctEventTeams(existing).map((t) => ({ ...t })) : [];

  openModal(existing ? `Edit Event: ${existing.name}` : 'Create New Sports Event', `
    <form id="event-form">
      <div class="field">
        <label for="ev-name">Event Name * (e.g. ACLC Palaro, Intramurals 2026)</label>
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

      <!-- Inline Sports Picker + Quick Add Sport -->
      <div class="field" style="padding:0.85rem; background:var(--frame-bg); border:1px solid var(--border); border-radius:14px;">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:0.5rem; flex-wrap:wrap; margin-block-end:0.45rem;">
          <label style="margin:0;">1. Select Sports Included in This Event *</label>
          <div style="display:flex; gap:0.35rem;">
            <button type="button" id="ev-select-all" class="btn btn-secondary btn-sm">Select All</button>
            <button type="button" id="ev-clear-all" class="btn btn-secondary btn-sm">Clear</button>
          </div>
        </div>
        <div id="ev-sports-grid" class="sport-checklist-grid"></div>
        <div class="inline-add-row" style="margin-block-start:0.65rem;">
          <input type="text" id="ev-quick-sport-name" placeholder="Add sport directly (e.g. Basketball, Volleyball, Chess)..." style="flex:1.4; min-inline-size:180px;">
          <select id="ev-quick-sport-rule" style="flex:1; min-inline-size:150px;">
            <option value="points">Points (Quarters/Halves)</option>
            <option value="sets">Best of Sets (Volleyball/Badminton)</option>
            <option value="match_points">Match Points (Chess/Esports)</option>
            <option value="rounds">Rounds (Combat)</option>
            <option value="time_asc">Timed Race (Track/Swim)</option>
            <option value="judged_score">Judged Score (Dance/Cultural)</option>
          </select>
          <button type="button" id="ev-quick-sport-btn" class="btn btn-secondary btn-sm">+ Add Sport</button>
        </div>
      </div>

      <!-- Participating Teams / Houses Builder -->
      <div class="field" style="padding:0.85rem; background:var(--frame-bg); border:1px solid var(--border); border-radius:14px;">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:0.5rem; flex-wrap:wrap;">
          <label style="margin:0;">2. Add Participating Teams <span class="hint">(auto-enrolled into every selected sport)</span></label>
          <span id="ev-teams-count" class="badge badge-cerulean">0 teams</span>
        </div>
        <div class="hint" style="margin-block:0.2rem 0.5rem;">
          Add one by one or paste comma-separated names (e.g. <em>White Eagles Society, Golden Dragon, Black Bulls, Red Phoenix, Gray Wolves</em>).
        </div>
        <div class="inline-add-row">
          <input type="text" id="ev-team-name" placeholder="Team name(s)..." style="flex:2; min-inline-size:200px;">
          <input type="text" id="ev-team-code" maxlength="8" placeholder="Code" style="inline-size:84px;">
          <input type="color" id="ev-team-color" value="${TEAM_COLOR_PALETTE[stagedTeams.length % TEAM_COLOR_PALETTE.length]}" title="Team badge color" style="inline-size:44px; padding:0.15rem; block-size:40px; cursor:pointer;">
          <input type="text" id="ev-team-mgr" placeholder="Manager (optional)" style="flex:1; min-inline-size:130px;">
          <button type="button" id="ev-add-team-btn" class="btn btn-primary btn-sm">+ Add Team</button>
        </div>
        <div id="ev-teams-list" class="event-teams-chips" style="margin-block-start:0.65rem;"></div>
      </div>

      <div class="field">
        <label for="ev-desc">Description</label>
        <textarea id="ev-desc" placeholder="Optional event schedule overview or rules...">${esc(existing?.description || '')}</textarea>
      </div>

      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" data-action="close-modal">Cancel</button>
        <button type="submit" id="ev-submit-btn" class="btn btn-primary">${existing ? 'Save Event Changes' : 'Create Event &amp; Enroll Teams'}</button>
      </div>
    </form>
  `, true);

  const sportsGrid = document.getElementById('ev-sports-grid');
  const renderSportsChecklist = () => {
    if (!state.sports.length) {
      sportsGrid.innerHTML = '<div class="hint" style="grid-column:1/-1; padding:0.4rem;">No sports in catalog yet — use the <strong>+ Add Sport</strong> box below to add sports immediately.</div>';
      return;
    }
    sportsGrid.innerHTML = state.sports.map((s) => `
      <label class="sport-check-item">
        <input type="checkbox" class="ev-sport-cb" value="${esc(s.id)}" ${selectedIds.has(s.id) ? 'checked' : ''}>
        <span>${esc(s.name)}</span>
      </label>
    `).join('');
    sportsGrid.querySelectorAll('.ev-sport-cb').forEach((cb) => {
      cb.addEventListener('change', () => {
        if (cb.checked) selectedIds.add(cb.value);
        else selectedIds.delete(cb.value);
      });
    });
  };
  renderSportsChecklist();

  const quickSportName = document.getElementById('ev-quick-sport-name');
  const quickSportRule = document.getElementById('ev-quick-sport-rule');
  const addQuickSport = async () => {
    const raw = quickSportName.value.trim();
    if (!raw) return;
    const names = raw.split(',').map((x) => x.trim()).filter((x) => x.length >= 2);
    if (!names.length) return toast('Enter at least 2 characters for the sport name.', 'warning');
    const preset = QUICK_SPORT_PRESETS[quickSportRule.value] || QUICK_SPORT_PRESETS.points;
    const btn = document.getElementById('ev-quick-sport-btn');
    btn.disabled = true;
    try {
      let added = 0;
      for (const nm of names) {
        const exists = state.sports.find((s) => s.name.toLowerCase() === nm.toLowerCase());
        if (exists) {
          selectedIds.add(exists.id);
          continue;
        }
        const created = await state.api.createSport({
          name: nm,
          ...preset,
          divisions: ['Open', "Men's", "Women's", 'Mixed'],
        });
        state.sports.push(created);
        selectedIds.add(created.id);
        added++;
      }
      quickSportName.value = '';
      renderSportsChecklist();
      toast(added ? `Added & selected ${added} sport(s)!` : 'Sport selected.', 'success');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      btn.disabled = false;
    }
  };
  document.getElementById('ev-quick-sport-btn').addEventListener('click', addQuickSport);
  quickSportName.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addQuickSport();
    }
  });

  // Teams builder
  const teamsListEl = document.getElementById('ev-teams-list');
  const teamsCountEl = document.getElementById('ev-teams-count');
  const teamNameInput = document.getElementById('ev-team-name');
  const teamCodeInput = document.getElementById('ev-team-code');
  const teamColorInput = document.getElementById('ev-team-color');
  const teamMgrInput = document.getElementById('ev-team-mgr');

  const renderStagedTeams = () => {
    teamsCountEl.textContent = `${stagedTeams.length} team${stagedTeams.length === 1 ? '' : 's'}`;
    if (!stagedTeams.length) {
      teamsListEl.innerHTML = '<div class="hint">No participating teams added yet (optional — you can also add teams later in Rosters).</div>';
      return;
    }
    teamsListEl.innerHTML = stagedTeams.map((tm, idx) => `
      <span class="team-chip-pill editable">
        <span class="team-dot" style="background:${esc(tm.color_hex || '#113b67')};"></span>
        <strong>${esc(tm.name)}</strong>
        <span class="hint">(${esc(tm.short_code)})</span>
        ${tm.manager_name ? `<span class="hint">· ${esc(tm.manager_name)}</span>` : ''}
        <button type="button" class="chip-remove-btn" data-rm-team="${idx}" aria-label="Remove ${esc(tm.name)}">&times;</button>
      </span>
    `).join('');
    teamsListEl.querySelectorAll('[data-rm-team]').forEach((btn) => {
      btn.addEventListener('click', () => {
        stagedTeams.splice(Number(btn.dataset.rmTeam), 1);
        renderStagedTeams();
      });
    });
  };
  renderStagedTeams();

  const addStagedTeam = () => {
    const raw = teamNameInput.value.trim();
    if (!raw) return;
    const parts = raw.split(',').map((s) => s.trim()).filter((s) => s.length >= 2);
    if (!parts.length) return toast('Enter a team name (at least 2 characters).', 'warning');
    const explicitCode = parts.length === 1 ? teamCodeInput.value.trim() : '';
    const mgr = teamMgrInput.value.trim();
    let added = 0;
    for (const nm of parts) {
      if (stagedTeams.some((t) => t.name.toLowerCase() === nm.toLowerCase())) continue;
      const color = parts.length === 1
        ? teamColorInput.value
        : TEAM_COLOR_PALETTE[stagedTeams.length % TEAM_COLOR_PALETTE.length];
      stagedTeams.push({
        name: nm,
        short_code: deriveTeamCode(nm, explicitCode),
        color_hex: color,
        manager_name: mgr || null,
      });
      added++;
    }
    teamNameInput.value = '';
    teamCodeInput.value = '';
    teamMgrInput.value = '';
    teamColorInput.value = TEAM_COLOR_PALETTE[stagedTeams.length % TEAM_COLOR_PALETTE.length];
    teamNameInput.focus();
    renderStagedTeams();
    if (!added) toast('That team is already in the event list.', 'info');
  };

  document.getElementById('ev-add-team-btn').addEventListener('click', addStagedTeam);
  teamNameInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addStagedTeam();
    }
  });

  document.getElementById('ev-select-all').addEventListener('click', () => {
    state.sports.forEach((s) => selectedIds.add(s.id));
    renderSportsChecklist();
  });
  document.getElementById('ev-clear-all').addEventListener('click', () => {
    selectedIds.clear();
    renderSportsChecklist();
  });

  document.getElementById('event-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    // Auto-include any pending text typed in the team input so users don't lose it if they forgot to click "+ Add Team"
    if (teamNameInput.value.trim().length >= 2) {
      addStagedTeam();
    }
    const checkedSports = [...selectedIds];
    if (!checkedSports.length) {
      toast('Please add & select at least 1 sport included in this event.', 'warning');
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
        toast(`Created "${created.name}" with ${checkedSports.length} sport(s) and ${stagedTeams.length} participating team(s)!`, 'success');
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

function openSportModal(existing = null) {
  const isEdit = Boolean(existing);
  openModal(isEdit ? `Edit Sport: ${existing.name}` : 'Add Custom Sport', `
    <form id="add-sport-form">
      <div class="form-grid-2">
        <div class="field"><label for="sp-name">Sport Name *</label><input id="sp-name" required value="${esc(existing?.name || '')}" placeholder="e.g. Basketball"></div>
        <div class="field"><label for="sp-code">Short Code</label><input id="sp-code" maxlength="12" value="${esc(existing?.sport_code || '')}" placeholder="e.g. BKB"></div>
        <div class="field">
          <label for="sp-cat">Category *</label>
          <select id="sp-cat" required>${Object.entries(SPORT_CATEGORY_LABELS).map(([k, v]) => `<option value="${esc(k)}" ${existing?.category === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>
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
          <select id="sp-score" required>${Object.entries(SCORING_TYPE_LABELS).map(([k, v]) => `<option value="${esc(k)}" ${existing?.scoring_type === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>
        </div>
        <div class="field"><label for="sp-divs">Divisions (comma-separated)</label><input id="sp-divs" value="${esc((existing?.divisions || ['Open', "Men's", "Women's", 'Mixed']).join(', '))}"></div>
        <div class="field"><label for="sp-min">Min Players *</label><input type="number" id="sp-min" min="1" value="${existing?.min_players ?? 1}" required></div>
        <div class="field"><label for="sp-max">Max Players *</label><input type="number" id="sp-max" min="1" value="${existing?.max_players ?? 15}" required></div>
      </div>
      <div class="field">
        <label for="sp-desc">Notes / Rules Summary</label>
        <textarea id="sp-desc" placeholder="Optional game rules or format notes...">${esc(existing?.description || '')}</textarea>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" data-action="close-modal">Cancel</button>
        <button type="submit" class="btn btn-primary">${isEdit ? 'Save Changes' : 'Save Sport'}</button>
      </div>
    </form>
  `);

  document.getElementById('add-sport-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const scoringType = document.getElementById('sp-score').value;
    const presetRules = QUICK_SPORT_PRESETS[scoringType]?.rules_config || {};
    const payload = {
      name: document.getElementById('sp-name').value.trim(),
      sport_code: document.getElementById('sp-code').value.trim().toUpperCase() || null,
      category: document.getElementById('sp-cat').value,
      participant_type: document.getElementById('sp-part').value,
      scoring_type: scoringType,
      min_players: Number(document.getElementById('sp-min').value),
      max_players: Number(document.getElementById('sp-max').value),
      divisions: document.getElementById('sp-divs').value.split(',').map((d) => d.trim()).filter(Boolean),
      description: document.getElementById('sp-desc').value.trim() || null,
    };
    if (!isEdit) payload.rules_config = presetRules;
    try {
      if (isEdit) {
        await state.api.updateSport(existing.id, payload);
        toast(`Updated sport "${payload.name}".`, 'success');
      } else {
        await state.api.createSport(payload);
        toast('Sport added to catalog.', 'success');
      }
      closeModal();
      await loadAllData();
      await refreshCurrentView();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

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
      toast('Team registered cleanly.', 'success');
      closeModal();
      await loadAllData();
      await refreshCurrentView();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}
