/**
 * Module 5: Operations & Administration Hub
 * Role-based module distribution:
 *   - Admin:       Standings | Schedule Notices | Venues | Equipment | Users | Audit Logs | Login Page
 *   - Scorekeeper: Standings | Schedule Notices | Venues | Equipment
 *   - Athlete:     Standings | Schedule Notices | Venues
 */

import {
  can,
  getActiveEvent,
  getEventSports,
  getReadNoticeIds,
  getSport,
  loadAllData,
  markAllNoticesRead,
  markNoticeRead,
  refreshCurrentView,
  state,
} from '../state.js';
import { bindSearchInput, closeModal, esc, fmtDateTime, getViewContainer, openModal, sortableTh, statusBadgeHtml, toast } from '../ui.js';
import { formatSportDropdownLabel } from '../config.js';
import { openAnnouncementModal } from './notices-modal.js';

const AUDIENCE_LABELS = {
  all: 'All Users',
  admin: 'Admins Only',
  scorekeeper: 'Scorekeepers Only',
  athlete: 'Athletes Only',
};

export const operationsActions = {
  'open-add-venue': () => openVenueModal(null),
  'open-edit-venue': (el) => openVenueModal(state.venues.find((v) => v.id === el.dataset.venueId)),
  'delete-venue': async (el) => {
    const v = state.venues.find((x) => x.id === el.dataset.venueId);
    if (!v || !window.confirm(`Delete venue "${v.name}"?`)) return;
    try {
      await state.api.deleteVenue(v.id);
      toast('Venue deleted.', 'info');
      await loadAllData();
      await refreshCurrentView();
    } catch (err) {
      toast(err.message, 'error');
    }
  },
  'toggle-venue-status': async (el) => {
    const v = state.venues.find((x) => x.id === el.dataset.venueId);
    if (!v) return;
    const next = v.status === 'available' ? 'maintenance' : 'available';
    try {
      await state.api.updateVenue(v.id, { status: next });
      toast(`${v.name} marked ${next}.`, 'success');
      await loadAllData();
      await refreshCurrentView();
    } catch (err) {
      toast(err.message, 'error');
    }
  },
  'open-add-equipment': () => openEquipmentModal(null),
  'open-edit-equipment': (el) => {
    const eq = state.equipment.find((x) => x.id === el.dataset.eqId);
    if (eq) openEquipmentModal(eq);
  },
  'delete-equipment': async (el) => {
    const eq = state.equipment.find((x) => x.id === el.dataset.eqId);
    if (!eq || !window.confirm(`Delete equipment "${eq.name}"?`)) return;
    try {
      await state.api.deleteEquipment(eq.id);
      toast('Equipment deleted.', 'info');
      await loadAllData();
      await refreshCurrentView();
    } catch (err) {
      toast(err.message, 'error');
    }
  },
  'open-eq-checkout': (el) => openEqLoanModal(el.dataset.eqId, 'checkout'),
  'open-eq-checkin': (el) => openEqLoanModal(el.dataset.eqId, 'checkin'),
  'open-post-announcement': () => openAnnouncementModal(null, 'schedule'),
  'open-edit-announcement': (el) => {
    const ann = state.announcements.find((a) => a.id === el.dataset.annId);
    if (ann) openAnnouncementModal(ann, ann.category || 'general');
  },
  'toggle-pin-announcement': async (el) => {
    const ann = state.announcements.find((a) => a.id === el.dataset.annId);
    if (!ann) return;
    try {
      await state.api.updateAnnouncement(ann.id, { is_pinned: !ann.is_pinned });
      toast(ann.is_pinned ? 'Unpinned notice.' : 'Pinned to top.', 'info');
      await loadAllData();
      await refreshCurrentView();
    } catch (err) {
      toast(err.message, 'error');
    }
  },
  'mark-notice-read': (el) => {
    markNoticeRead(el.dataset.annId);
    renderOperationsModule();
  },
  'mark-all-notices-read': () => {
    markAllNoticesRead();
    toast('All notices marked as read.', 'info');
    renderOperationsModule();
  },
  'delete-announcement': async (el) => {
    if (!window.confirm('Delete this notice?')) return;
    try {
      await state.api.deleteAnnouncement(el.dataset.annId);
      toast('Notice removed.', 'info');
      await loadAllData();
      await refreshCurrentView();
    } catch (err) {
      toast(err.message, 'error');
    }
  },
  'open-add-user': () => openUserModal(null),
  'open-edit-user': (el) => openUserModal(state.users.find((u) => u.id === el.dataset.userId)),
  'toggle-user-active': async (el) => {
    const u = state.users.find((x) => x.id === el.dataset.userId);
    if (!u) return;
    const next = !(u.is_active !== false);
    if (!window.confirm(`${next ? 'Activate' : 'Deactivate'} user @${u.username}?`)) return;
    try {
      await state.api.updateUser(u.id, { is_active: next });
      toast(`User @${u.username} ${next ? 'activated' : 'deactivated'}.`, 'success');
      await loadAllData();
      await refreshCurrentView();
    } catch (err) {
      toast(err.message, 'error');
    }
  },
  'delete-user': async (el) => {
    const u = state.users.find((x) => x.id === el.dataset.userId);
    if (!u || !window.confirm(`Permanently delete user @${u.username} (${u.full_name})?`)) return;
    try {
      await state.api.deleteUser(u.id);
      toast(`Deleted user @${u.username}.`, 'info');
      await loadAllData();
      await refreshCurrentView();
    } catch (err) {
      toast(err.message, 'error');
    }
  },
  'refresh-audit': async () => {
    try {
      state.auditLogs = await state.api.getAuditLogs();
      toast('Audit logs refreshed.', 'info');
      renderOperationsModule();
    } catch (err) {
      toast(err.message, 'error');
    }
  },
  'export-audit-csv': () => {
    state.api.downloadCsv('audit').catch((e) => toast(e.message, 'error'));
  },
  'reset-login-settings': async () => {
    if (!window.confirm('Reset all Login & Registration page text back to defaults?')) return;
    try {
      state.loginSettings = await state.api.resetLoginSettings();
      toast('Login page copy restored to defaults.', 'success');
      await refreshCurrentView();
    } catch (err) {
      toast(err.message, 'error');
    }
  },
};

function getAllowedOpsTabs() {
  if (can('admin')) {
    return [
      { id: 'standings', label: 'Standings' },
      { id: 'notices', label: `Notices (${state.announcements.length})` },
      { id: 'venues', label: `Venues (${state.venues.length})` },
      { id: 'equipment', label: `Equipment (${state.equipment.length})` },
      { id: 'users', label: `Users (${state.users.length})` },
      { id: 'audit', label: `Audit Logs (${state.auditLogs.length})` },
      { id: 'login-page', label: 'Login Page' },
    ];
  }
  if (can('scorekeeper')) {
    return [
      { id: 'standings', label: 'Standings' },
      { id: 'notices', label: `Notices (${state.announcements.length})` },
      { id: 'venues', label: `Venues (${state.venues.length})` },
      { id: 'equipment', label: `Equipment (${state.equipment.length})` },
    ];
  }
  return [
    { id: 'standings', label: 'Standings' },
    { id: 'notices', label: `Notices (${state.announcements.length})` },
    { id: 'venues', label: `Venues (${state.venues.length})` },
  ];
}

export async function renderOperationsModule() {
  const tabs = getAllowedOpsTabs();
  const allowedIds = tabs.map((t) => t.id);
  const hash = (window.location.hash || '').replace('#', '');
  if (allowedIds.includes(hash)) {
    state.filters.opsSub = hash;
  } else if (hash && !allowedIds.includes(hash)) {
    state.filters.opsSub = 'standings';
  }
  if (!allowedIds.includes(state.filters.opsSub)) {
    state.filters.opsSub = 'standings';
  }
  const sub = state.filters.opsSub;
  const container = getViewContainer();

  const subnavHtml = `
    <div class="subnav-pills" role="tablist" aria-label="Operations Sub-Modules">
      ${tabs.map((t) => `
        <button type="button" class="subnav-btn" role="tab" aria-selected="${sub === t.id}" data-ops-sub="${esc(t.id)}">${esc(t.label)}</button>
      `).join('')}
    </div>
  `;

  if (sub === 'notices') renderNoticesSubView(container, subnavHtml);
  else if (sub === 'venues') renderVenuesSubView(container, subnavHtml);
  else if (sub === 'equipment') renderEquipmentSubView(container, subnavHtml);
  else if (sub === 'users' && can('admin')) renderUsersSubView(container, subnavHtml);
  else if (sub === 'audit' && can('admin')) renderAuditLogsSubView(container, subnavHtml);
  else if (sub === 'login-page' && can('admin')) renderLoginPageEditorSubView(container, subnavHtml);
  else await renderStandingsReportsSubView(container, subnavHtml);

  document.querySelectorAll('[data-ops-sub]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.filters.opsSub = btn.dataset.opsSub;
      window.location.hash = state.filters.opsSub;
      renderOperationsModule();
    });
  });
}

async function renderStandingsReportsSubView(container, subnavHtml) {
  const activeEv = getActiveEvent();
  const evSports = getEventSports(activeEv);
  if ((!state.filters.standingsSportId || !evSports.some((s) => s.id === state.filters.standingsSportId)) && evSports.length) {
    state.filters.standingsSportId = evSports[0].id;
  }
  const spId = state.filters.standingsSportId;
  const selSport = getSport(spId);
  const availDivs = Array.isArray(selSport?.divisions) && selSport.divisions.length ? selSport.divisions : ['Open'];
  if (state.filters.standingsDivision && !availDivs.includes(state.filters.standingsDivision)) {
    state.filters.standingsDivision = '';
  }
  const selDiv = state.filters.standingsDivision || '';
  let stdData = { mode: 'standings', rows: [] };
  if (spId) {
    try {
      stdData = await state.api.getStandings(spId, selDiv, activeEv?.id || '');
    } catch {}
  }

  container.innerHTML = `
    <div class="view-header">
      <div>
        <h1>Standings &amp; CSV Reports</h1>
        <p class="muted">Real-time team rankings per included sport and clean spreadsheet downloads.</p>
      </div>
    </div>

    ${subnavHtml}

    <div class="card">
      <div class="card-header-row">
        <strong>Live Standings / Leaderboard</strong>
        <div class="toolbar">
          <select id="std-sport-sel" style="max-inline-size:330px;" ${!evSports.length ? 'disabled' : ''}>
            ${evSports.length
              ? evSports.map((s) => `<option value="${esc(s.id)}" ${s.id === spId ? 'selected' : ''}>${esc(formatSportDropdownLabel(s))}</option>`).join('')
              : '<option value="">No sports added yet</option>'}
          </select>
          <select id="std-div-sel" style="max-inline-size:170px;" ${!evSports.length ? 'disabled' : ''}>
            <option value="">All Divisions</option>
            ${availDivs.map((d) => `<option value="${esc(d)}" ${selDiv === d ? 'selected' : ''}>${esc(d)}</option>`).join('')}
          </select>
        </div>
      </div>

      <div class="table-wrapper">
        <table id="standings-table" class="responsive-stack" data-sortable>
          <thead>
            ${stdData.mode === 'leaderboard'
              ? `<tr>${sortableTh('standings-table', 0, 'Rank', 'number')}${sortableTh('standings-table', 1, 'Competitor', 'text')}${sortableTh('standings-table', 2, 'Gold', 'number')}${sortableTh('standings-table', 3, 'Silver', 'number')}${sortableTh('standings-table', 4, 'Bronze', 'number')}${sortableTh('standings-table', 5, 'Best', 'text')}${sortableTh('standings-table', 6, 'Points', 'number')}</tr>`
              : `<tr>${sortableTh('standings-table', 0, 'Rank', 'number')}${sortableTh('standings-table', 1, 'Team', 'text')}${sortableTh('standings-table', 2, 'P', 'number')}${sortableTh('standings-table', 3, 'W', 'number')}${sortableTh('standings-table', 4, 'D', 'number')}${sortableTh('standings-table', 5, 'L', 'number')}${sortableTh('standings-table', 6, 'Diff', 'number')}${sortableTh('standings-table', 7, 'Points', 'number')}</tr>`}
          </thead>
          <tbody>
            ${stdData.rows?.length ? stdData.rows.map((r) => stdData.mode === 'leaderboard'
              ? `<tr><td><strong>#${r.rank}</strong></td><th>${esc(r.name)}</th><td>${r.gold}</td><td>${r.silver}</td><td>${r.bronze}</td><td>${esc(r.best_display)}</td><td><span class="badge badge-cerulean">${r.total_points}</span></td></tr>`
              : `<tr><td><strong>#${r.rank}</strong></td><th>${esc(r.team_name)} <span class="hint">${esc(r.division)}</span></th><td>${r.played}</td><td>${r.wins}</td><td>${r.draws}</td><td>${r.losses}</td><td>${r.diff}</td><td><span class="badge badge-cerulean">${r.standings_points}</span></td></tr>`
            ).join('') : '<tr><td colspan="8" class="muted">No completed results recorded yet for this sport.</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>

    <div class="card">
      <div class="card-header-row"><strong>Spreadsheet Exports (CSV)</strong></div>
      <div class="toolbar">
        <button type="button" class="btn btn-primary btn-sm" data-csv="standings" ${!spId ? 'disabled' : ''}>Standings CSV</button>
        <button type="button" class="btn btn-secondary btn-sm" data-csv="schedule">Schedule CSV</button>
        <button type="button" class="btn btn-secondary btn-sm" data-csv="athletes">Players CSV</button>
        <button type="button" class="btn btn-secondary btn-sm" data-csv="teams">Teams CSV</button>
        <button type="button" class="btn btn-secondary btn-sm" data-csv="attendance">Attendance CSV</button>
        <button type="button" class="btn btn-secondary btn-sm" data-csv="statistics">Stats Leaderboard CSV</button>
        ${can('admin') ? '<button type="button" class="btn btn-secondary btn-sm" data-csv="audit">Audit Log CSV</button>' : ''}
      </div>
    </div>
  `;

  document.getElementById('std-sport-sel')?.addEventListener('change', (e) => {
    state.filters.standingsSportId = e.target.value;
    state.filters.standingsDivision = '';
    renderOperationsModule();
  });
  document.getElementById('std-div-sel')?.addEventListener('change', (e) => {
    state.filters.standingsDivision = e.target.value;
    renderOperationsModule();
  });
  document.querySelectorAll('[data-csv]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const type = btn.dataset.csv;
      const params = type === 'standings' ? { sport_id: spId, division: selDiv, tournament_id: activeEv?.id || '' }
        : type === 'schedule' || type === 'teams' ? { tournament_id: activeEv?.id || '' }
        : {};
      state.api.downloadCsv(type, params).catch((e) => toast(e.message, 'error'));
    });
  });
}

function renderNoticesSubView(container, subnavHtml) {
  const catFilter = state.filters.noticeCategory || '';
  const roleFilter = state.filters.noticeRole || '';
  const readSet = getReadNoticeIds();

  const rows = (state.announcements || []).filter((a) => {
    if (catFilter && (a.category || 'general') !== catFilter) return false;
    if (can('admin') && roleFilter && a.target_role !== roleFilter) return false;
    return true;
  });

  container.innerHTML = `
    <div class="view-header">
      <div>
        <h1>Schedule Announcements &amp; Notices</h1>
        <p class="muted">
          ${can('admin')
            ? 'Publish schedule announcements and target specific user roles (All Users, Athletes, Scorekeepers, or Admins).'
            : `Showing notices targeted for your role (@${esc(state.auth?.user?.username || state.auth?.user?.role)}).`}
        </p>
      </div>
      <div class="toolbar">
        ${state.announcements.length ? '<button type="button" class="btn btn-secondary btn-sm" data-action="mark-all-notices-read">Mark All Read</button>' : ''}
        ${can('admin') ? '<button type="button" class="btn btn-cerulean btn-sm" data-action="open-post-announcement">+ Announce Schedule</button>' : ''}
      </div>
    </div>

    ${subnavHtml}

    <div class="toolbar">
      <div class="pill-tabs-sm">
        <button type="button" class="pill-tab-sm" data-ncat="" aria-pressed="${catFilter === ''}">All (${state.announcements.length})</button>
        <button type="button" class="pill-tab-sm" data-ncat="schedule" aria-pressed="${catFilter === 'schedule'}">Schedules</button>
        <button type="button" class="pill-tab-sm" data-ncat="general" aria-pressed="${catFilter === 'general'}">General</button>
        <button type="button" class="pill-tab-sm" data-ncat="alert" aria-pressed="${catFilter === 'alert'}">Alerts</button>
      </div>
      ${can('admin') ? `
        <select id="notice-role-filter" style="max-inline-size:200px;">
          <option value="">All Audiences</option>
          <option value="all" ${roleFilter === 'all' ? 'selected' : ''}>All Users</option>
          <option value="athlete" ${roleFilter === 'athlete' ? 'selected' : ''}>Athletes Only</option>
          <option value="scorekeeper" ${roleFilter === 'scorekeeper' ? 'selected' : ''}>Scorekeepers Only</option>
          <option value="admin" ${roleFilter === 'admin' ? 'selected' : ''}>Admins Only</option>
        </select>
      ` : ''}
    </div>

    ${rows.length ? `
      <div class="card-grid">
        ${rows.map((a) => {
          const isUnread = !readSet.has(String(a.id));
          const sp = a.sport_id ? getSport(a.sport_id) : null;
          const ev = a.tournament_id ? state.tournaments.find((t) => t.id === a.tournament_id) : null;
          return `
            <article class="card" style="${isUnread ? 'border-color:var(--cerulean);' : ''}">
              <div class="card-header-row">
                <div style="display:flex; align-items:center; gap:0.45rem; flex-wrap:wrap;">
                  ${isUnread ? '<span class="notif-dot" title="Unread"></span>' : ''}
                  <h2 style="margin:0; font-size:1.02rem;">${a.is_pinned ? '&#128204; ' : ''}${esc(a.title)}</h2>
                </div>
                ${statusBadgeHtml(a.priority || 'normal')}
              </div>
              <div style="display:flex; gap:0.35rem; flex-wrap:wrap;">
                ${statusBadgeHtml(a.category || 'general')}
                <span class="badge badge-navy">${esc(AUDIENCE_LABELS[a.target_role] || 'All Users')}</span>
                ${ev ? `<span class="badge badge-neutral">${esc(ev.name)}</span>` : ''}
                ${sp ? `<span class="badge badge-mint">${esc(sp.name)}</span>` : ''}
              </div>
              <p class="small" style="margin:0.2rem 0; white-space:pre-line;">${esc(a.body)}</p>
              ${(a.event_datetime || a.venue_name) ? `
                <div class="small muted" style="padding:0.45rem 0.65rem; background:var(--frame-bg); border-radius:10px; border:1px solid var(--border);">
                  ${a.event_datetime ? `<strong>When:</strong> ${fmtDateTime(a.event_datetime)}` : ''}
                  ${a.event_datetime && a.venue_name ? ' &nbsp;·&nbsp; ' : ''}
                  ${a.venue_name ? `<strong>Venue:</strong> ${esc(a.venue_name)}` : ''}
                </div>
              ` : ''}
              <div class="card-header-row" style="margin-block-start:auto; padding-block-start:0.35rem;">
                <span class="hint">Posted ${fmtDateTime(a.published_at)}</span>
                <div style="display:flex; gap:0.3rem; flex-wrap:wrap;">
                  ${isUnread ? `<button type="button" class="btn btn-secondary btn-sm" data-action="mark-notice-read" data-ann-id="${esc(a.id)}">Mark Read</button>` : ''}
                  ${can('admin') ? `<button type="button" class="btn btn-secondary btn-sm" data-action="toggle-pin-announcement" data-ann-id="${esc(a.id)}">${a.is_pinned ? 'Unpin' : 'Pin'}</button>` : ''}
                  ${can('admin') ? `<button type="button" class="btn btn-secondary btn-sm" data-action="open-edit-announcement" data-ann-id="${esc(a.id)}">Edit</button>` : ''}
                  ${can('admin') ? `<button type="button" class="btn btn-danger-soft btn-sm" data-action="delete-announcement" data-ann-id="${esc(a.id)}">Delete</button>` : ''}
                </div>
              </div>
            </article>
          `;
        }).join('')}
      </div>
    ` : `
      <div class="card" style="text-align:center; padding:2.25rem 1.5rem;">
        <h2 style="margin-block-end:0.35rem;">No Announcements Yet</h2>
        <p class="muted" style="max-inline-size:480px; margin-inline:auto;">
          ${can('admin')
            ? 'Click <strong>+ Announce Schedule</strong> to post match schedules or bulletins directly to Athletes, Scorekeepers, Admins, or All Users.'
            : 'No announcements have been posted for your role yet.'}
        </p>
      </div>
    `}
  `;

  document.querySelectorAll('[data-ncat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.filters.noticeCategory = btn.dataset.ncat;
      renderOperationsModule();
    });
  });
  document.getElementById('notice-role-filter')?.addEventListener('change', (e) => {
    state.filters.noticeRole = e.target.value;
    renderOperationsModule();
  });
}

function renderVenuesSubView(container, subnavHtml) {
  container.innerHTML = `
    <div class="view-header">
      <div><h1>Venues &amp; Facilities</h1><p class="muted">Manage courts, fields, gyms, and rooms for conflict-free scheduling.</p></div>
      ${can('admin') ? '<button type="button" class="btn btn-cerulean btn-sm" data-action="open-add-venue">+ Add Venue</button>' : ''}
    </div>
    ${subnavHtml}
    <section class="section-card" aria-label="Venues table">
      <search class="filter-bar">
        <input type="search" id="venue-search" placeholder="Search venue, type or location…" value="${esc(state.filters.venueSearch || '')}" aria-label="Search venues">
        <span class="filter-count">${state.venues.length} venue${state.venues.length === 1 ? '' : 's'}</span>
      </search>
      <div class="table-wrapper" tabindex="0" role="region" aria-label="Venues data table">
        <table id="venues-table" class="responsive-stack" data-sortable>
          <thead>
            <tr>
              ${sortableTh('venues-table', 0, 'Venue', 'text')}
              ${sortableTh('venues-table', 1, 'Type', 'text')}
              ${sortableTh('venues-table', 2, 'Location', 'text')}
              ${sortableTh('venues-table', 3, 'Capacity', 'number')}
              ${sortableTh('venues-table', 4, 'Status', 'text')}
              ${can('admin') ? '<th scope="col">Actions</th>' : ''}
            </tr>
          </thead>
          <tbody>
            ${(() => {
              const vq = (state.filters.venueSearch || '').toLowerCase();
              const list = state.venues.filter((v) => !vq || `${v.name} ${v.venue_type || ''} ${v.location || ''}`.toLowerCase().includes(vq));
              if (!list.length) {
                return `<tr><td colspan="6" class="empty-cell"><strong>${state.venues.length ? 'No venues match your search.' : 'No venues added yet.'}</strong><div class="hint">Add courts, gyms, fields or digital halls to assign to brackets and matches.</div>${can('admin') && !state.venues.length ? '<div style="margin-block-start:0.65rem;"><button type="button" class="btn btn-cerulean btn-sm" data-action="open-add-venue">+ Add Your First Venue</button></div>' : ''}</td></tr>`;
              }
              return list.map((v) => `
                <tr>
                  <th scope="row"><div class="cell-title">${esc(v.name)}</div></th>
                  <td data-label="Type" style="text-transform:capitalize;">${esc(v.venue_type)}</td>
                  <td data-label="Location">${esc(v.location || '—')}</td>
                  <td data-label="Capacity" class="tabular-nums">${esc(v.capacity)}</td>
                  <td data-label="Status">${statusBadgeHtml(v.status)}</td>
                  ${can('admin') ? `
                  <td data-label="Actions">
                    <div class="row-actions">
                      <button type="button" class="btn btn-secondary btn-sm" data-action="toggle-venue-status" data-venue-id="${esc(v.id)}">${v.status === 'available' ? 'Set Maintenance' : 'Set Available'}</button>
                      <button type="button" class="btn btn-secondary btn-sm" data-action="open-edit-venue" data-venue-id="${esc(v.id)}">Edit</button>
                      <button type="button" class="btn btn-danger-soft btn-sm" data-action="delete-venue" data-venue-id="${esc(v.id)}">Delete</button>
                    </div>
                  </td>` : ''}
                </tr>`).join('');
            })()}
          </tbody>
        </table>
      </div>
    </section>
  `;
  bindSearchInput('venue-search', (val) => { state.filters.venueSearch = val; }, renderOperationsModule);
}

function renderEquipmentSubView(container, subnavHtml) {
  const eqById = Object.fromEntries(state.equipment.map((e) => [e.id, e.name]));
  container.innerHTML = `
    <div class="view-header">
      <div><h1>Equipment Inventory</h1><p class="muted">Track gear quantities, check-outs, and check-ins.</p></div>
      ${can('admin') ? '<button type="button" class="btn btn-cerulean btn-sm" data-action="open-add-equipment">+ Add Gear</button>' : ''}
    </div>
    ${subnavHtml}
    <section class="section-card" aria-label="Equipment table">
      <search class="filter-bar">
        <input type="search" id="eq-search" placeholder="Search equipment, category or sport…" value="${esc(state.filters.eqSearch || '')}" aria-label="Search equipment">
        <span class="filter-count">${state.equipment.length} item${state.equipment.length === 1 ? '' : 's'}</span>
      </search>
      <div class="table-wrapper" tabindex="0" role="region" aria-label="Equipment data table">
        <table id="equipment-table" class="responsive-stack" data-sortable>
          <thead>
            <tr>
              ${sortableTh('equipment-table', 0, 'Category', 'text')}
              ${sortableTh('equipment-table', 1, 'Equipment', 'text')}
              ${sortableTh('equipment-table', 2, 'Linked Sport', 'text')}
              ${sortableTh('equipment-table', 3, 'Total', 'number')}
              ${sortableTh('equipment-table', 4, 'On Loan', 'number')}
              ${sortableTh('equipment-table', 5, 'Available', 'number')}
              ${sortableTh('equipment-table', 6, 'Condition', 'text')}
              ${sortableTh('equipment-table', 7, 'Status', 'text')}
              ${can('admin', 'scorekeeper') ? '<th scope="col">Actions</th>' : ''}
            </tr>
          </thead>
          <tbody>
            ${(() => {
              const eqQ = (state.filters.eqSearch || '').toLowerCase();
              const list = state.equipment.filter((eq) => !eqQ || `${eq.name} ${eq.category || ''} ${getSport(eq.sport_id)?.name || ''}`.toLowerCase().includes(eqQ));
              if (!list.length) {
                return `<tr><td colspan="9" class="empty-cell"><strong>${state.equipment.length ? 'No equipment matches your search.' : 'No equipment added yet.'}</strong><div class="hint">Track balls, nets, stopwatches, chess clocks, jerseys and official gear here.</div>${can('admin') && !state.equipment.length ? '<div style="margin-block-start:0.65rem;"><button type="button" class="btn btn-cerulean btn-sm" data-action="open-add-equipment">+ Add First Equipment</button></div>' : ''}</td></tr>`;
              }
              return list.map((eq) => {
                const sp = getSport(eq.sport_id);
                const loaned = Math.max(0, Number(eq.total_quantity || 0) - Number(eq.available_quantity || 0));
                return `
                  <tr>
                    <td data-label="Category"><span class="mono-code">${esc(eq.category || 'general')}</span></td>
                    <th scope="row"><div class="cell-title">${esc(eq.name)}</div>${eq.notes ? `<div class="hint">${esc(eq.notes)}</div>` : ''}</th>
                    <td data-label="Sport">${sp ? esc(sp.name) : '<span class="hint">General</span>'}</td>
                    <td data-label="Total" class="tabular-nums">${eq.total_quantity}</td>
                    <td data-label="On Loan" class="tabular-nums">${loaned}</td>
                    <td data-label="Available" class="tabular-nums"><strong>${eq.available_quantity}</strong></td>
                    <td data-label="Condition" style="text-transform:capitalize;">${esc(eq.condition || 'good')}</td>
                    <td data-label="Status">${statusBadgeHtml(eq.status)}</td>
                    ${can('admin', 'scorekeeper') ? `
                    <td data-label="Actions">
                      <div class="row-actions">
                        <button type="button" class="btn btn-primary btn-sm" data-action="open-eq-checkout" data-eq-id="${esc(eq.id)}" ${eq.available_quantity <= 0 || eq.status === 'maintenance' ? 'disabled' : ''}>Check Out</button>
                        <button type="button" class="btn btn-secondary btn-sm" data-action="open-eq-checkin" data-eq-id="${esc(eq.id)}" ${eq.available_quantity >= eq.total_quantity ? 'disabled' : ''}>Check In</button>
                        ${can('admin') ? `<button type="button" class="btn btn-secondary btn-sm" data-action="open-edit-equipment" data-eq-id="${esc(eq.id)}">Edit</button>` : ''}
                        ${can('admin') ? `<button type="button" class="btn btn-danger-soft btn-sm" data-action="delete-equipment" data-eq-id="${esc(eq.id)}">Delete</button>` : ''}
                      </div>
                    </td>` : ''}
                  </tr>`;
              }).join('');
            })()}
          </tbody>
        </table>
      </div>
    </section>

    ${state.equipmentLogs.length ? `
      <div class="card">
        <div class="card-header-row"><strong>Recent Check-Out / Check-In Activity</strong><span class="badge badge-neutral">${state.equipmentLogs.length}</span></div>
        <div class="table-wrapper" style="max-block-size:280px;">
          <table>
            <thead><tr><th>Item</th><th>Action</th><th>Qty</th><th>Borrower / Team</th><th>When</th></tr></thead>
            <tbody>
              ${state.equipmentLogs.slice(0, 20).map((lg) => {
                const loanTeam = lg.team_id ? state.teams.find((t) => t.id === lg.team_id) : null;
                return `
                  <tr>
                    <th>${esc(eqById[lg.equipment_id] || 'Equipment')}</th>
                    <td><span class="badge ${lg.action === 'check_out' ? 'badge-warning' : 'badge-mint'}">${esc(lg.action === 'check_out' ? 'Check Out' : 'Check In')}</span></td>
                    <td class="tabular-nums">${esc(lg.quantity)}</td>
                    <td>
                      <div>${esc(lg.borrower_name || '-')}</div>
                      ${loanTeam || lg.notes ? `<div class="hint">${loanTeam ? `${esc(loanTeam.name)}` : ''}${loanTeam && lg.notes ? ' · ' : ''}${lg.notes ? esc(lg.notes) : ''}</div>` : ''}
                    </td>
                    <td class="hint tabular-nums">${fmtDateTime(lg.created_at)}</td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>
    ` : ''}
  `;
  bindSearchInput('eq-search', (val) => { state.filters.eqSearch = val; }, renderOperationsModule);
}

function renderUsersSubView(container, subnavHtml) {
  const q = (state.filters.usersSearch || '').toLowerCase();
  const rFilter = state.filters.usersRole || '';
  const selfId = state.auth?.user?.id;
  const users = (state.users || []).filter((u) => {
    if (rFilter && u.role !== rFilter) return false;
    if (q && !`${u.username || ''} ${u.full_name || ''} ${u.email || ''}`.toLowerCase().includes(q)) return false;
    return true;
  });

  const adminCnt = state.users.filter((u) => u.role === 'admin').length;
  const skCnt = state.users.filter((u) => u.role === 'scorekeeper').length;
  const athCnt = state.users.filter((u) => u.role === 'athlete').length;

  container.innerHTML = `
    <div class="view-header">
      <div>
        <h1>User Management</h1>
        <p class="muted">Admin-only directory: create confirmed accounts, assign roles, update usernames/passwords, or deactivate access.</p>
      </div>
      <button type="button" class="btn btn-cerulean btn-sm" data-action="open-add-user">+ Add User</button>
    </div>

    ${subnavHtml}

    <div class="toolbar" style="justify-content:space-between;">
      <div class="toolbar">
        <input type="search" id="users-search" placeholder="Search @username, name, or email..." value="${esc(state.filters.usersSearch || '')}" style="max-inline-size:280px;">
        <select id="users-role-filter" style="max-inline-size:180px;">
          <option value="">All Roles (${state.users.length})</option>
          <option value="admin" ${rFilter === 'admin' ? 'selected' : ''}>Admins (${adminCnt})</option>
          <option value="scorekeeper" ${rFilter === 'scorekeeper' ? 'selected' : ''}>Scorekeepers (${skCnt})</option>
          <option value="athlete" ${rFilter === 'athlete' ? 'selected' : ''}>Athletes (${athCnt})</option>
        </select>
      </div>
      <div style="display:flex; gap:0.4rem; flex-wrap:wrap;">
        <span class="badge badge-navy">${adminCnt} Admin</span>
        <span class="badge badge-cerulean">${skCnt} Scorekeeper</span>
        <span class="badge badge-mint">${athCnt} Athlete</span>
      </div>
    </div>

    <div class="table-wrapper">
      <table id="users-table" class="responsive-stack" data-sortable>
        <thead>
          <tr>
            ${sortableTh('users-table', 0, 'Username', 'text')}
            ${sortableTh('users-table', 1, 'Full Name', 'text')}
            ${sortableTh('users-table', 2, 'Email', 'text')}
            ${sortableTh('users-table', 3, 'Role', 'text')}
            ${sortableTh('users-table', 4, 'Status', 'text')}
            ${sortableTh('users-table', 5, 'Created', 'text')}
            <th scope="col">Actions</th>
          </tr>
        </thead>
        <tbody>
          ${users.length ? users.map((u) => {
            const isSelf = u.id === selfId;
            const active = u.is_active !== false;
            const roleCls = u.role === 'admin' ? 'badge-navy' : u.role === 'scorekeeper' ? 'badge-cerulean' : 'badge-mint';
            return `
              <tr>
                <td data-label="Username"><code>@${esc(u.username || 'user')}</code>${isSelf ? ' <span class="hint">(you)</span>' : ''}</td>
                <th scope="row">${esc(u.full_name || '')}</th>
                <td data-label="Email" class="small muted">${esc(u.email || '')}</td>
                <td data-label="Role"><span class="badge ${roleCls}" style="text-transform:capitalize;">${esc(u.role)}</span></td>
                <td data-label="Status">${statusBadgeHtml(active ? 'Active' : 'Deactivated')}</td>
                <td data-label="Created" class="hint tabular-nums">${fmtDateTime(u.created_at)}</td>
                <td data-label="Actions">
                  <div style="display:flex; gap:0.35rem; flex-wrap:wrap;">
                    <button type="button" class="btn btn-secondary btn-sm" data-action="open-edit-user" data-user-id="${esc(u.id)}">Edit</button>
                    ${!isSelf ? `<button type="button" class="btn btn-secondary btn-sm" data-action="toggle-user-active" data-user-id="${esc(u.id)}">${active ? 'Disable' : 'Enable'}</button>` : ''}
                    ${!isSelf ? `<button type="button" class="btn btn-danger btn-sm" data-action="delete-user" data-user-id="${esc(u.id)}">Delete</button>` : ''}
                  </div>
                </td>
              </tr>
            `;
          }).join('') : '<tr><td colspan="7" class="muted">No matching users found.</td></tr>'}
        </tbody>
      </table>
    </div>
  `;

  bindSearchInput('users-search', (val) => { state.filters.usersSearch = val; }, renderOperationsModule);
  document.getElementById('users-role-filter')?.addEventListener('change', (e) => {
    state.filters.usersRole = e.target.value;
    renderOperationsModule();
  });
}

function renderAuditLogsSubView(container, subnavHtml) {
  const q = (state.filters.auditSearch || '').toLowerCase();
  const ent = state.filters.auditEntity || '';
  const roleF = state.filters.auditRole || '';
  const allLogs = state.auditLogs || [];
  const entities = [...new Set(allLogs.map((l) => l.entity_type).filter(Boolean))].sort();

  const filtered = allLogs.filter((l) => {
    if (ent && l.entity_type !== ent) return false;
    if (roleF && l.actor_role !== roleF) return false;
    if (q) {
      const hay = `${l.action || ''} ${l.actor_name || ''} ${l.entity_type || ''} ${l.summary || ''} ${l.reason || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  container.innerHTML = `
    <div class="view-header">
      <div>
        <h1>System Audit Logs</h1>
        <p class="muted">Admin-only immutable trail of all events, brackets, scores, corrections, user changes, and settings edits.</p>
      </div>
      <div class="toolbar">
        <button type="button" class="btn btn-secondary btn-sm" data-action="refresh-audit">Refresh</button>
        <button type="button" class="btn btn-primary btn-sm" data-action="export-audit-csv">Export CSV</button>
      </div>
    </div>

    ${subnavHtml}

    <div class="toolbar">
      <input type="search" id="audit-search" placeholder="Search action, actor, summary, or reason..." value="${esc(state.filters.auditSearch || '')}" style="max-inline-size:300px;">
      <select id="audit-entity-filter" style="max-inline-size:180px;">
        <option value="">All Modules</option>
        ${entities.map((e) => `<option value="${esc(e)}" ${ent === e ? 'selected' : ''}>${esc(e)}</option>`).join('')}
      </select>
      <select id="audit-role-filter" style="max-inline-size:160px;">
        <option value="">All Roles</option>
        <option value="admin" ${roleF === 'admin' ? 'selected' : ''}>Admin</option>
        <option value="scorekeeper" ${roleF === 'scorekeeper' ? 'selected' : ''}>Scorekeeper</option>
        <option value="athlete" ${roleF === 'athlete' ? 'selected' : ''}>Athlete</option>
      </select>
      <span class="badge badge-cerulean tabular-nums">${filtered.length} / ${allLogs.length} logs</span>
    </div>

    <div class="table-wrapper">
      <table id="audit-ops-table" class="responsive-stack" data-sortable>
        <thead>
          <tr>
            ${sortableTh('audit-ops-table', 0, 'Timestamp', 'text')}
            ${sortableTh('audit-ops-table', 1, 'Action', 'text')}
            ${sortableTh('audit-ops-table', 2, 'Actor & Role', 'text')}
            ${sortableTh('audit-ops-table', 3, 'Module', 'text')}
            ${sortableTh('audit-ops-table', 4, 'Summary & Reason', 'text')}
          </tr>
        </thead>
        <tbody>
          ${filtered.length ? filtered.map((l) => {
            const act = String(l.action || '');
            const badgeCls = act.includes('DELETE') || act.includes('CLEAR') || act.includes('CANCEL')
              ? 'badge-danger'
              : act.includes('CORRECT')
                ? 'badge-warning'
                : act.includes('CREATE') || act.includes('GENERATED') || act.includes('ANNOUNCED')
                  ? 'badge-mint'
                  : 'badge-navy';
            return `
              <tr>
                <td data-label="When" class="hint tabular-nums" data-sort-val="${esc(l.created_at)}">${fmtDateTime(l.created_at)}</td>
                <td data-label="Action"><span class="badge ${badgeCls}">${esc(act)}</span></td>
                <td data-label="Actor"><strong>${esc(l.actor_name || 'System')}</strong> <div class="hint" style="text-transform:capitalize;">${esc(l.actor_role || '')}</div></td>
                <td data-label="Module"><span class="badge badge-neutral">${esc(l.entity_type || '-')}</span></td>
                <td data-label="Summary">
                  <div>${esc(l.summary || '')}</div>
                  ${l.reason ? `<div class="small" style="color:var(--warn-text); font-weight:600;">Reason: ${esc(l.reason)}</div>` : ''}
                </td>
              </tr>
            `;
          }).join('') : '<tr><td colspan="5" class="muted">No audit logs recorded yet.</td></tr>'}
        </tbody>
      </table>
    </div>
  `;

  bindSearchInput('audit-search', (val) => { state.filters.auditSearch = val; }, renderOperationsModule);
  document.getElementById('audit-entity-filter')?.addEventListener('change', (e) => {
    state.filters.auditEntity = e.target.value;
    renderOperationsModule();
  });
  document.getElementById('audit-role-filter')?.addEventListener('change', (e) => {
    state.filters.auditRole = e.target.value;
    renderOperationsModule();
  });
}

function renderLoginPageEditorSubView(container, subnavHtml) {
  const cfg = state.loginSettings || {
    brand_name: 'SportPulse',
    hero_title: 'Modern Sports & Event Operations',
    hero_description: 'Create custom sports events, enroll participating teams, announce role-targeted schedules, generate per-sport brackets, and track live scores in real time.',
    feature_1_title: '1. Custom Events, Sports & Teams',
    feature_1_body: 'Build any event, choose included sports, and enroll participating teams in one clean setup flow.',
    feature_2_title: '2. Per-Sport Brackets & Role Schedules',
    feature_2_body: 'Generate elimination brackets or round-robin fixtures for each sport and publish role-targeted schedule notices.',
    feature_3_title: '3. Live Scoring, Stats & Audit Logs',
    feature_3_body: 'Record official match results dynamically with mandatory audit trails, attendance, box scores, and CSV exports.',
    hero_footer: 'Connected directly to Supabase PostgreSQL & FastAPI REST Services.',
    form_title: 'Welcome Back',
    form_subtitle: 'Sign in with your username and password to continue.',
    register_title: 'Create Your Account',
    register_description: 'Register with a username and email to join as an Athlete / Viewer.',
  };

  container.innerHTML = `
    <div class="view-header">
      <div>
        <h1>Login Page Editor</h1>
        <p class="muted">Customize every headline, highlight card, description, and brand name displayed on the Sign In &amp; Sign Up pages.</p>
      </div>
      <div class="toolbar">
        <button type="button" class="btn btn-secondary btn-sm" data-action="reset-login-settings">Reset Defaults</button>
      </div>
    </div>

    ${subnavHtml}

    <div class="panel-grid-2" style="align-items:start;">
      <form id="login-settings-form" class="card">
        <div class="card-header-row"><strong>Portal Words &amp; Descriptions</strong></div>
        <div class="form-grid-2">
          <div class="field"><label for="ls-brand">Brand / System Name *</label><input id="ls-brand" required value="${esc(cfg.brand_name || '')}"></div>
          <div class="field"><label for="ls-ftitle">Sign-In Card Title *</label><input id="ls-ftitle" required value="${esc(cfg.form_title || '')}"></div>
        </div>
        <div class="field"><label for="ls-fsub">Sign-In Card Subtitle</label><input id="ls-fsub" value="${esc(cfg.form_subtitle || '')}"></div>
        <div class="field"><label for="ls-htitle">Hero Headline *</label><input id="ls-htitle" required value="${esc(cfg.hero_title || '')}"></div>
        <div class="field"><label for="ls-hdesc">Hero Description *</label><textarea id="ls-hdesc" required rows="3">${esc(cfg.hero_description || '')}</textarea></div>

        <div class="form-grid-2">
          <div class="field"><label for="ls-f1t">Highlight 1 Title</label><input id="ls-f1t" value="${esc(cfg.feature_1_title || '')}"></div>
          <div class="field"><label for="ls-f1b">Highlight 1 Description</label><input id="ls-f1b" value="${esc(cfg.feature_1_body || '')}"></div>
          <div class="field"><label for="ls-f2t">Highlight 2 Title</label><input id="ls-f2t" value="${esc(cfg.feature_2_title || '')}"></div>
          <div class="field"><label for="ls-f2b">Highlight 2 Description</label><input id="ls-f2b" value="${esc(cfg.feature_2_body || '')}"></div>
          <div class="field"><label for="ls-f3t">Highlight 3 Title</label><input id="ls-f3t" value="${esc(cfg.feature_3_title || '')}"></div>
          <div class="field"><label for="ls-f3b">Highlight 3 Description</label><input id="ls-f3b" value="${esc(cfg.feature_3_body || '')}"></div>
        </div>

        <div class="field"><label for="ls-footer">Hero Footer Note</label><input id="ls-footer" value="${esc(cfg.hero_footer || '')}"></div>
        <div class="form-grid-2">
          <div class="field"><label for="ls-rtitle">Register Page Title</label><input id="ls-rtitle" value="${esc(cfg.register_title || '')}"></div>
          <div class="field"><label for="ls-rdesc">Register Page Description</label><input id="ls-rdesc" value="${esc(cfg.register_description || '')}"></div>
        </div>

        <div style="display:flex; justify-content:flex-end; gap:0.5rem;">
          <button type="submit" id="ls-save-btn" class="btn btn-primary">Save Login Page Copy</button>
        </div>
      </form>

      <div class="card">
        <div class="card-header-row">
          <strong>Live Login Page Preview</strong>
          <span class="badge badge-mint">Updates as you type</span>
        </div>
        <div class="login-mini-preview">
          <div class="login-mini-hero">
            <div style="font-weight:800; font-size:0.92rem; display:flex; align-items:center; gap:0.35rem;">
              <span style="display:inline-block; inline-size:10px; block-size:10px; border-radius:2px; background:#34d3bd;"></span>
              <span id="pv-brand">${esc(cfg.brand_name)}</span>
            </div>
            <h3 id="pv-htitle" style="margin:0.65rem 0 0.35rem; font-size:1.15rem; line-height:1.2;">${esc(cfg.hero_title)}</h3>
            <p id="pv-hdesc" style="font-size:0.78rem; opacity:0.88; margin:0 0 0.75rem;">${esc(cfg.hero_description)}</p>
            <div class="login-mini-feat" id="pv-f1-box">
              <strong id="pv-f1t">${esc(cfg.feature_1_title)}</strong>
              <div id="pv-f1b">${esc(cfg.feature_1_body)}</div>
            </div>
            <div class="login-mini-feat" id="pv-f2-box">
              <strong id="pv-f2t">${esc(cfg.feature_2_title)}</strong>
              <div id="pv-f2b">${esc(cfg.feature_2_body)}</div>
            </div>
            <div class="login-mini-feat" id="pv-f3-box">
              <strong id="pv-f3t">${esc(cfg.feature_3_title)}</strong>
              <div id="pv-f3b">${esc(cfg.feature_3_body)}</div>
            </div>
            <div id="pv-footer" style="font-size:0.7rem; opacity:0.75; margin-block-start:0.8rem;">${esc(cfg.hero_footer)}</div>
          </div>
          <div class="login-mini-form">
            <strong id="pv-ftitle" style="font-size:1rem;">${esc(cfg.form_title)}</strong>
            <div id="pv-fsub" class="hint" style="margin-block:0.15rem 0.75rem;">${esc(cfg.form_subtitle)}</div>
            <div class="mini-input-bar">Username or Email</div>
            <div class="mini-input-bar">Password</div>
            <div class="mini-submit-bar">Sign In</div>
          </div>
        </div>
        <p class="hint" style="margin:0;">Changes are saved straight to PostgreSQL and appear immediately for everyone opening <code>login.html</code> or <code>register.html</code>. Clear both title &amp; description of a highlight card to hide it.</p>
      </div>
    </div>
  `;

  const bindPreview = (inputId, targetId) => {
    document.getElementById(inputId)?.addEventListener('input', (e) => {
      const el = document.getElementById(targetId);
      if (el) el.textContent = e.target.value;
    });
  };
  bindPreview('ls-brand', 'pv-brand');
  bindPreview('ls-htitle', 'pv-htitle');
  bindPreview('ls-hdesc', 'pv-hdesc');
  bindPreview('ls-f1t', 'pv-f1t');
  bindPreview('ls-f1b', 'pv-f1b');
  bindPreview('ls-f2t', 'pv-f2t');
  bindPreview('ls-f2b', 'pv-f2b');
  bindPreview('ls-f3t', 'pv-f3t');
  bindPreview('ls-f3b', 'pv-f3b');
  bindPreview('ls-footer', 'pv-footer');
  bindPreview('ls-ftitle', 'pv-ftitle');
  bindPreview('ls-fsub', 'pv-fsub');

  document.getElementById('login-settings-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = document.getElementById('ls-save-btn');
    btn.disabled = true;
    try {
      const payload = {
        brand_name: document.getElementById('ls-brand').value.trim(),
        hero_title: document.getElementById('ls-htitle').value.trim(),
        hero_description: document.getElementById('ls-hdesc').value.trim(),
        feature_1_title: document.getElementById('ls-f1t').value.trim(),
        feature_1_body: document.getElementById('ls-f1b').value.trim(),
        feature_2_title: document.getElementById('ls-f2t').value.trim(),
        feature_2_body: document.getElementById('ls-f2b').value.trim(),
        feature_3_title: document.getElementById('ls-f3t').value.trim(),
        feature_3_body: document.getElementById('ls-f3b').value.trim(),
        hero_footer: document.getElementById('ls-footer').value.trim(),
        form_title: document.getElementById('ls-ftitle').value.trim(),
        form_subtitle: document.getElementById('ls-fsub').value.trim(),
        register_title: document.getElementById('ls-rtitle').value.trim(),
        register_description: document.getElementById('ls-rdesc').value.trim(),
      };
      state.loginSettings = await state.api.updateLoginSettings(payload);
      toast('Login page words & descriptions saved!', 'success');
      await loadAllData();
      await refreshCurrentView();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      btn.disabled = false;
    }
  });
}

function openUserModal(existing = null) {
  const isEdit = Boolean(existing);
  const isSelf = isEdit && existing.id === state.auth?.user?.id;
  openModal(isEdit ? `Edit User · @${existing.username}` : 'Create New User Account', `
    <form id="admin-user-form">
      <div class="form-grid-2">
        <div class="field">
          <label for="au-username">Username *</label>
          <input id="au-username" required pattern="[a-zA-Z0-9_.\\-]{2,32}" value="${esc(existing?.username || '')}" placeholder="e.g. scorekeeper2" autocapitalize="none" spellcheck="false">
        </div>
        <div class="field">
          <label for="au-name">Full Name *</label>
          <input id="au-name" required value="${esc(existing?.full_name || '')}" placeholder="Full display name">
        </div>
        ${!isEdit ? `
          <div class="field">
            <label for="au-email">Email (optional)</label>
            <input type="email" id="au-email" placeholder="Auto: username@sportsportal.com">
          </div>
        ` : `
          <div class="field">
            <label>Email</label>
            <input type="email" value="${esc(existing.email || '')}" disabled>
          </div>
        `}
        <div class="field">
          <label for="au-role">Assigned Role *</label>
          <select id="au-role" ${isSelf ? 'disabled' : ''}>
            <option value="athlete" ${(existing?.role || 'athlete') === 'athlete' ? 'selected' : ''}>Athlete / Viewer</option>
            <option value="scorekeeper" ${existing?.role === 'scorekeeper' ? 'selected' : ''}>Official Scorekeeper</option>
            <option value="admin" ${existing?.role === 'admin' ? 'selected' : ''}>Organizer (Admin)</option>
          </select>
        </div>
      </div>

      <div class="field">
        <label for="au-pass">${isEdit ? 'Reset Password (leave blank to keep current)' : 'Password (min 6 chars) *'}</label>
        <input type="password" id="au-pass" ${isEdit ? '' : 'required'} minlength="6" placeholder="${isEdit ? 'Optional new password...' : 'At least 6 characters'}">
      </div>

      ${isEdit && !isSelf ? `
        <label class="checkbox-row">
          <input type="checkbox" id="au-active" ${existing.is_active !== false ? 'checked' : ''}>
          <span>Account Active (can sign in)</span>
        </label>
      ` : ''}

      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" data-action="close-modal">Cancel</button>
        <button type="submit" class="btn btn-primary">${isEdit ? 'Save Changes' : 'Create Confirmed User'}</button>
      </div>
    </form>
  `);

  document.getElementById('admin-user-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const uname = document.getElementById('au-username').value.trim().toLowerCase();
      const fname = document.getElementById('au-name').value.trim();
      const pass = document.getElementById('au-pass').value;
      if (isEdit) {
        const patch = {
          username: uname,
          full_name: fname,
        };
        if (!isSelf) {
          patch.role = document.getElementById('au-role').value;
          patch.is_active = document.getElementById('au-active').checked;
        }
        if (pass && pass.trim().length > 0) patch.new_password = pass;
        await state.api.updateUser(existing.id, patch);
        toast(`Updated @${uname}.`, 'success');
      } else {
        const emailVal = document.getElementById('au-email').value.trim();
        await state.api.createUser({
          username: uname,
          email: emailVal || null,
          full_name: fname,
          role: document.getElementById('au-role').value,
          password: pass,
        });
        toast(`Created confirmed account @${uname}! Ready to sign in immediately.`, 'success');
      }
      closeModal();
      await loadAllData();
      await refreshCurrentView();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

function openVenueModal(existing = null) {
  const isEdit = Boolean(existing);
  openModal(isEdit ? `Edit Venue · ${existing.name}` : 'Add Venue / Court', `
    <form id="venue-form">
      <div class="field"><label for="vn-name">Venue Name *</label><input id="vn-name" required value="${esc(existing?.name || '')}" placeholder="e.g. Main Gym Court A"></div>
      <div class="form-grid-2">
        <div class="field"><label for="vn-type">Type *</label><input id="vn-type" required value="${esc(existing?.venue_type || '')}" placeholder="e.g. Indoor Court"></div>
        <div class="field"><label for="vn-loc">Location *</label><input id="vn-loc" required value="${esc(existing?.location || '')}" placeholder="e.g. Campus Gym"></div>
      </div>
      <div class="field"><label for="vn-cap">Capacity</label><input type="number" id="vn-cap" min="0" value="${existing?.capacity ?? 500}"></div>
      <div class="field">
        <label for="vn-status">Status</label>
        <select id="vn-status">
          <option value="available" ${(existing?.status || 'available') === 'available' ? 'selected' : ''}>Available</option>
          <option value="maintenance" ${existing?.status === 'maintenance' ? 'selected' : ''}>Maintenance</option>
          <option value="reserved" ${existing?.status === 'reserved' ? 'selected' : ''}>Reserved</option>
        </select>
      </div>
      <div class="modal-footer"><button type="button" class="btn btn-secondary" data-action="close-modal">Cancel</button><button type="submit" class="btn btn-primary">Save</button></div>
    </form>
  `);
  document.getElementById('venue-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = {
      name: document.getElementById('vn-name').value.trim(),
      venue_type: document.getElementById('vn-type').value.trim(),
      location: document.getElementById('vn-loc').value.trim(),
      capacity: Number(document.getElementById('vn-cap').value || 0),
      status: document.getElementById('vn-status').value,
    };
    try {
      if (isEdit) {
        await state.api.updateVenue(existing.id, payload);
        toast('Venue updated.', 'success');
      } else {
        await state.api.createVenue({ ...payload, supported_sports: [] });
        toast('Venue added.', 'success');
      }
      closeModal();
      await loadAllData();
      await refreshCurrentView();
    } catch (err) { toast(err.message, 'error'); }
  });
}

function openEquipmentModal(existing = null) {
  const isEdit = Boolean(existing);
  openModal(isEdit ? `Edit Equipment · ${existing.name}` : 'Add Equipment Item', `
    <form id="eq-form">
      <div class="field"><label for="eq-name">Name *</label><input id="eq-name" required value="${esc(existing?.name || '')}" placeholder="e.g. Official Basketballs"></div>
      <div class="form-grid-2">
        <div class="field"><label for="eq-cat">Category *</label><input id="eq-cat" value="${esc(existing?.category || 'Balls')}" required></div>
        <div class="field"><label for="eq-qty">Total Quantity *</label><input type="number" id="eq-qty" min="0" value="${existing?.total_quantity ?? 10}" required></div>
        <div class="field">
          <label for="eq-cond">Condition</label>
          <select id="eq-cond">
            <option value="new" ${existing?.condition === 'new' ? 'selected' : ''}>New</option>
            <option value="good" ${(existing?.condition || 'good') === 'good' ? 'selected' : ''}>Good</option>
            <option value="fair" ${existing?.condition === 'fair' ? 'selected' : ''}>Fair</option>
            <option value="damaged" ${existing?.condition === 'damaged' ? 'selected' : ''}>Damaged</option>
            <option value="retired" ${existing?.condition === 'retired' ? 'selected' : ''}>Retired</option>
          </select>
        </div>
        ${isEdit ? `
          <div class="field">
            <label for="eq-avail">Available Now <span class="hint">(reconcile stock)</span></label>
            <input type="number" id="eq-avail" min="0" value="${existing?.available_quantity ?? 0}">
          </div>
          <div class="field">
            <label for="eq-status">Status</label>
            <select id="eq-status">
              <option value="available" ${existing?.status === 'available' ? 'selected' : ''}>Available</option>
              <option value="checked_out" ${existing?.status === 'checked_out' ? 'selected' : ''}>Checked Out</option>
              <option value="maintenance" ${existing?.status === 'maintenance' ? 'selected' : ''}>Maintenance</option>
            </select>
          </div>
        ` : ''}
      </div>
      <div class="field">
        <label for="eq-sport">Sport (Optional)</label>
        <select id="eq-sport">
          <option value="">General</option>
          ${state.sports.map((s) => `<option value="${esc(s.id)}" ${existing?.sport_id === s.id ? 'selected' : ''}>${esc(formatSportDropdownLabel(s))}</option>`).join('')}
        </select>
      </div>
      <div class="field"><label for="eq-notes">Notes (Optional)</label><input id="eq-notes" value="${esc(existing?.notes || '')}" placeholder="Storage room, serial tag, etc."></div>
      <div class="modal-footer"><button type="button" class="btn btn-secondary" data-action="close-modal">Cancel</button><button type="submit" class="btn btn-primary">${isEdit ? 'Save Changes' : 'Add'}</button></div>
    </form>
  `);
  document.getElementById('eq-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = {
      name: document.getElementById('eq-name').value.trim(),
      category: document.getElementById('eq-cat').value.trim(),
      total_quantity: Number(document.getElementById('eq-qty').value),
      condition: document.getElementById('eq-cond').value,
      sport_id: document.getElementById('eq-sport').value || null,
      notes: document.getElementById('eq-notes').value.trim() || null,
    };
    if (isEdit) {
      payload.status = document.getElementById('eq-status').value;
      const availVal = Number(document.getElementById('eq-avail').value);
      if (availVal > payload.total_quantity) {
        toast('Available quantity cannot exceed total quantity.', 'warning');
        return;
      }
      if (availVal !== Number(existing.available_quantity)) payload.available_quantity = availVal;
    }
    try {
      if (isEdit) {
        const updatedEq = await state.api.updateEquipment(existing.id, payload);
        const idx = state.equipment.findIndex((x) => x.id === existing.id);
        if (idx >= 0 && updatedEq) state.equipment[idx] = updatedEq;
        toast('Equipment updated.', 'success');
      } else {
        const createdEq = await state.api.createEquipment(payload);
        if (createdEq) state.equipment.unshift(createdEq);
        toast('Equipment added.', 'success');
      }
      closeModal();
      await refreshCurrentView();
      await loadAllData();
      await refreshCurrentView();
    } catch (err) { toast(err.message, 'error'); }
  });
}

function openEqLoanModal(eqId, action) {
  const eq = state.equipment.find((x) => x.id === eqId);
  if (!eq) return;
  const maxQty = action === 'checkout' ? eq.available_quantity : eq.total_quantity - eq.available_quantity;
  const teamOpts = state.teams.map((t) => `<option value="${esc(t.id)}" ${eq.checked_out_to_team_id === t.id ? 'selected' : ''}>${esc(t.name)} (${esc(t.division)})</option>`).join('');
  openModal(`${action === 'checkout' ? 'Check Out' : 'Check In'} · ${eq.name}`, `
    <form id="loan-form">
      <div class="field"><label for="ln-qty">Quantity *</label><input type="number" id="ln-qty" min="1" max="${maxQty}" value="1" required></div>
      <div class="field"><label for="ln-who">Borrower Name *</label><input id="ln-who" value="${esc(state.auth?.user?.full_name || '')}" required></div>
      <div class="field">
        <label for="ln-team">Team (Optional)</label>
        <select id="ln-team">
          <option value="">General / Unassigned</option>
          ${teamOpts}
        </select>
      </div>
      <div class="field"><label for="ln-notes">Notes (Optional)</label><input id="ln-notes" placeholder="e.g. Court A Game 1"></div>
      <div class="modal-footer"><button type="button" class="btn btn-secondary" data-action="close-modal">Cancel</button><button type="submit" class="btn btn-primary">Confirm</button></div>
    </form>
  `);
  document.getElementById('loan-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = {
      quantity: Number(document.getElementById('ln-qty').value),
      borrower_name: document.getElementById('ln-who').value.trim(),
      team_id: document.getElementById('ln-team').value || null,
      notes: document.getElementById('ln-notes').value.trim() || null,
    };
    try {
      const updatedEq = action === 'checkout'
        ? await state.api.checkoutEquipment(eqId, payload)
        : await state.api.checkinEquipment(eqId, payload);
      const idx = state.equipment.findIndex((x) => x.id === eqId);
      if (idx >= 0 && updatedEq) state.equipment[idx] = updatedEq;
      toast('Inventory updated.', 'success');
      closeModal();
      await refreshCurrentView();
      await loadAllData();
      await refreshCurrentView();
    } catch (err) { toast(err.message, 'error'); }
  });
}
