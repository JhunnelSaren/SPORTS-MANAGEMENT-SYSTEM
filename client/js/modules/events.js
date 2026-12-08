/**
 * Module 2: Events, Included Sports Picker, Master Sports Catalog & Team Registrations.
 */

import { SCORING_TYPE_LABELS, SPORT_CATEGORY_LABELS } from '../config.js';
import { can, loadAllData, refreshCurrentView, state } from '../state.js';
import { closeModal, esc, fmtDateTime, getViewContainer, openModal, sortableTh, statusBadgeHtml, toast } from '../ui.js';

export const eventsActions = {
  'open-create-event': () => openEventModal(null),
  'open-edit-event': (el) => openEventModal(el.dataset.eventId),
  'select-active-event': (el) => {
    state.activeEventId = el.dataset.eventId;
    try { localStorage.setItem('sp_active_event_id', state.activeEventId); } catch {}
    toast('Active event switched.', 'success');
    renderEventsModule();
  },
  'delete-event': async (el) => {
    const ev = state.tournaments.find((t) => t.id === el.dataset.eventId);
    if (!ev || !window.confirm(`Delete event "${ev.name}" and its matches/teams?`)) return;
    try {
      await state.api.deleteTournament(ev.id);
      toast('Event removed.', 'info');
      await loadAllData();
      await refreshCurrentView();
    } catch (err) {
      toast(err.message, 'error');
    }
  },
  'open-add-sport': () => openAddSportModal(),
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
  return `
    <div class="subnav-pills" role="tablist" aria-label="Events Sub-Modules">
      <button type="button" class="subnav-btn" role="tab" aria-selected="${sub === 'events'}" data-events-sub="events">My Events (${state.tournaments.length})</button>
      <button type="button" class="subnav-btn" role="tab" aria-selected="${sub === 'sports'}" data-events-sub="sports">Sports Catalog (${state.sports.length})</button>
      <button type="button" class="subnav-btn" role="tab" aria-selected="${sub === 'registrations'}" data-events-sub="registrations">Team Registrations (${state.registrations.length})</button>
    </div>
  `;
}

export function renderEventsModule() {
  const hash = (window.location.hash || '').replace('#', '');
  if (['events', 'sports', 'registrations'].includes(hash)) {
    state.filters.eventsSub = hash;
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

function renderMyEventsSubView(container, sub) {
  const q = (state.filters.eventsSearch || '').toLowerCase();
  const rows = state.tournaments.filter((t) => {
    if (!q) return true;
    const sportNames = (t.included_sports || []).map((s) => s.name).join(' ');
    return `${t.name} ${t.season} ${t.category_name || ''} ${sportNames}`.toLowerCase().includes(q);
  });

  container.innerHTML = `
    <div class="view-header">
      <div>
        <h1>Events &amp; Sports Selection</h1>
        <p class="muted">Create tournaments manually (such as <em>ACLC Palaro</em>) and select exactly which sports are included.</p>
      </div>
      <div class="toolbar">
        ${can('admin') ? '<button type="button" class="btn btn-cerulean" data-action="open-create-event">+ Create Event</button>' : ''}
      </div>
    </div>

    ${renderSubnav(sub)}

    <div class="toolbar">
      <input type="search" id="events-search" placeholder="Search event name, season, or sport..." value="${esc(state.filters.eventsSearch || '')}" style="max-inline-size:340px;">
    </div>

    ${rows.length ? `
      <div class="card-grid">
        ${rows.map((ev) => {
          const isCurrent = ev.id === state.activeEventId;
          const evSports = ev.included_sports || [];
          const teamsCount = state.teams.filter((t) => t.tournament_id === ev.id).length;
          const matchesCount = state.matches.filter((m) => m.tournament_id === ev.id).length;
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
                    : '<span class="hint">All catalog sports allowed (none restricted)</span>'}
                </div>
              </div>
              <div class="small muted">${teamsCount} team(s) · ${matchesCount} match(es)</div>
              <div class="toolbar" style="margin-block-start:auto;">
                <button type="button" class="btn btn-sm ${isCurrent ? 'btn-primary' : 'btn-secondary'}" data-action="select-active-event" data-event-id="${esc(ev.id)}">
                  ${isCurrent ? 'Active Event' : 'Set Active'}
                </button>
                ${can('admin') ? `<button type="button" class="btn btn-secondary btn-sm" data-action="open-edit-event" data-event-id="${esc(ev.id)}">Edit Sports</button>` : ''}
                ${can('admin') ? `<button type="button" class="btn btn-danger btn-sm" data-action="delete-event" data-event-id="${esc(ev.id)}">Delete</button>` : ''}
              </div>
            </article>
          `;
        }).join('')}
      </div>
    ` : `
      <div class="card" style="text-align:center; padding:2.5rem 1.5rem;">
        <h2 style="margin-block-end:0.4rem;">No Events Created Yet</h2>
        <p class="muted" style="max-inline-size:520px; margin-inline:auto;">
          Click <strong>+ Create Event</strong> to manually create an event (for example, <strong>ACLC Palaro</strong>) and select which sports will be competed in that event.
        </p>
        ${can('admin') ? '<div style="margin-block-start:0.5rem;"><button type="button" class="btn btn-cerulean" data-action="open-create-event">+ Create Your First Event</button></div>' : ''}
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
        <h1>Master Sports Catalog</h1>
        <p class="muted">Universal sports templates you can include inside any tournament event.</p>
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
        </article>
      `).join('')}
    </div>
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
        <p class="muted">Approve participating teams into active events and track registration readiness.</p>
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

  openModal(existing ? `Edit Event: ${existing.name}` : 'Create New Sports Event', `
    <form id="event-form">
      <div class="field">
        <label for="ev-name">Event Name * (e.g. ACLC Palaro)</label>
        <input id="ev-name" required value="${esc(existing?.name || '')}" placeholder="ACLC Palaro">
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
            <option value="ROUND_ROBIN" ${existing?.format === 'ROUND_ROBIN' ? 'selected' : ''}>Round Robin</option>
            <option value="KNOCKOUT" ${existing?.format === 'KNOCKOUT' ? 'selected' : ''}>Knockout Bracket</option>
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

      <div class="field">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:0.5rem;">
          <label>Select Sports Included in This Event *</label>
          <div style="display:flex; gap:0.4rem;">
            <button type="button" id="ev-select-all" class="btn btn-secondary btn-sm">Select All</button>
            <button type="button" id="ev-clear-all" class="btn btn-secondary btn-sm">Clear</button>
          </div>
        </div>
        <div class="sport-checklist-grid">
          ${state.sports.map((s) => `
            <label class="sport-check-item">
              <input type="checkbox" class="ev-sport-cb" value="${esc(s.id)}" ${selectedIds.has(s.id) ? 'checked' : ''}>
              <span>${esc(s.name)}</span>
            </label>
          `).join('')}
        </div>
      </div>

      <div class="field">
        <label for="ev-desc">Description</label>
        <textarea id="ev-desc" placeholder="Optional event schedule overview or rules...">${esc(existing?.description || '')}</textarea>
      </div>

      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" data-action="close-modal">Cancel</button>
        <button type="submit" class="btn btn-primary">${existing ? 'Save Changes' : 'Create Event'}</button>
      </div>
    </form>
  `, true);

  document.getElementById('ev-select-all').addEventListener('click', () => {
    document.querySelectorAll('.ev-sport-cb').forEach((cb) => { cb.checked = true; });
  });
  document.getElementById('ev-clear-all').addEventListener('click', () => {
    document.querySelectorAll('.ev-sport-cb').forEach((cb) => { cb.checked = false; });
  });

  document.getElementById('event-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const checkedSports = [...document.querySelectorAll('.ev-sport-cb:checked')].map((cb) => cb.value);
    if (!checkedSports.length) {
      toast('Please select at least 1 sport included in this event.', 'warning');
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
      description: document.getElementById('ev-desc').value.trim() || null,
    };
    try {
      if (existing) {
        await state.api.updateTournament(existing.id, payload);
        toast(`Updated "${payload.name}" with ${checkedSports.length} sport(s).`, 'success');
      } else {
        const created = await state.api.createTournament(payload);
        state.activeEventId = created.id;
        try { localStorage.setItem('sp_active_event_id', created.id); } catch {}
        toast(`Created "${created.name}"!`, 'success');
      }
      closeModal();
      await loadAllData();
      await refreshCurrentView();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

function openAddSportModal() {
  openModal('Add Custom Sport', `
    <form id="add-sport-form">
      <div class="form-grid-2">
        <div class="field"><label for="sp-name">Sport Name *</label><input id="sp-name" required placeholder="e.g. Dodgeball"></div>
        <div class="field"><label for="sp-code">Code</label><input id="sp-code" maxlength="12" placeholder="e.g. DGB"></div>
        <div class="field">
          <label for="sp-cat">Category *</label>
          <select id="sp-cat" required>${Object.entries(SPORT_CATEGORY_LABELS).map(([k, v]) => `<option value="${esc(k)}">${esc(v)}</option>`).join('')}</select>
        </div>
        <div class="field">
          <label for="sp-part">Participant Mode *</label>
          <select id="sp-part" required><option value="team">Team</option><option value="individual">Individual</option><option value="doubles">Doubles</option></select>
        </div>
        <div class="field">
          <label for="sp-score">Scoring Type *</label>
          <select id="sp-score" required>${Object.entries(SCORING_TYPE_LABELS).map(([k, v]) => `<option value="${esc(k)}">${esc(v)}</option>`).join('')}</select>
        </div>
        <div class="field"><label for="sp-divs">Divisions</label><input id="sp-divs" value="Men's, Women's, Mixed"></div>
        <div class="field"><label for="sp-min">Min Players *</label><input type="number" id="sp-min" min="1" value="1" required></div>
        <div class="field"><label for="sp-max">Max Players *</label><input type="number" id="sp-max" min="1" value="5" required></div>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" data-action="close-modal">Cancel</button>
        <button type="submit" class="btn btn-primary">Save Sport</button>
      </div>
    </form>
  `);

  document.getElementById('add-sport-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await state.api.createSport({
        name: document.getElementById('sp-name').value.trim(),
        sport_code: document.getElementById('sp-code').value.trim().toUpperCase() || null,
        category: document.getElementById('sp-cat').value,
        participant_type: document.getElementById('sp-part').value,
        scoring_type: document.getElementById('sp-score').value,
        min_players: Number(document.getElementById('sp-min').value),
        max_players: Number(document.getElementById('sp-max').value),
        divisions: document.getElementById('sp-divs').value.split(',').map((d) => d.trim()).filter(Boolean),
      });
      toast('Sport added to master catalog.', 'success');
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
        <select id="rg-team" required>${state.teams.map((tm) => `<option value="${esc(tm.id)}">${esc(tm.name)} (${esc(tm.division)})</option>`).join('')}</select>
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
