/**
 * Module 5: Operations Hub (Standings & CSV Reports, Venues, Equipment, Notices & Audit Log).
 */

import { can, getActiveEvent, getEventSports, getSport, loadAllData, refreshCurrentView, state } from '../state.js';
import { closeModal, esc, fmtDateTime, getViewContainer, openModal, sortableTh, statusBadgeHtml, toast } from '../ui.js';

export const operationsActions = {
  'open-add-venue': () => openAddVenueModal(),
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
  'open-add-equipment': () => openAddEquipmentModal(),
  'open-eq-checkout': (el) => openEqLoanModal(el.dataset.eqId, 'checkout'),
  'open-eq-checkin': (el) => openEqLoanModal(el.dataset.eqId, 'checkin'),
  'open-post-announcement': () => openAnnouncementModal(),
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
};

export async function renderOperationsModule() {
  const hash = (window.location.hash || '').replace('#', '');
  if (['standings', 'venues', 'equipment', 'audit'].includes(hash)) {
    state.filters.opsSub = hash;
  }
  const sub = state.filters.opsSub || 'standings';
  const container = getViewContainer();

  const subnavHtml = `
    <div class="subnav-pills" role="tablist" aria-label="Operations Sub-Modules">
      <button type="button" class="subnav-btn" role="tab" aria-selected="${sub === 'standings'}" data-ops-sub="standings">Standings &amp; Reports</button>
      <button type="button" class="subnav-btn" role="tab" aria-selected="${sub === 'venues'}" data-ops-sub="venues">Venues (${state.venues.length})</button>
      <button type="button" class="subnav-btn" role="tab" aria-selected="${sub === 'equipment'}" data-ops-sub="equipment">Equipment (${state.equipment.length})</button>
      <button type="button" class="subnav-btn" role="tab" aria-selected="${sub === 'audit'}" data-ops-sub="audit">Notices &amp; Audit</button>
    </div>
  `;

  if (sub === 'venues') renderVenuesSubView(container, subnavHtml);
  else if (sub === 'equipment') renderEquipmentSubView(container, subnavHtml);
  else if (sub === 'audit') renderAuditNoticesSubView(container, subnavHtml);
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
  if (!state.filters.standingsSportId && evSports.length) {
    state.filters.standingsSportId = evSports[0].id;
  }
  const spId = state.filters.standingsSportId;
  let stdData = { mode: 'standings', rows: [] };
  if (spId) {
    try {
      stdData = await state.api.getStandings(spId, state.filters.standingsDivision || '', activeEv?.id || '');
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
          <select id="std-sport-sel" style="max-inline-size:220px;">
            ${evSports.map((s) => `<option value="${esc(s.id)}" ${s.id === spId ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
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
        <button type="button" class="btn btn-primary btn-sm" data-csv="standings">Standings CSV</button>
        <button type="button" class="btn btn-secondary btn-sm" data-csv="schedule">Schedule CSV</button>
        <button type="button" class="btn btn-secondary btn-sm" data-csv="athletes">Players CSV</button>
        <button type="button" class="btn btn-secondary btn-sm" data-csv="teams">Teams CSV</button>
        <button type="button" class="btn btn-secondary btn-sm" data-csv="attendance">Attendance CSV</button>
        <button type="button" class="btn btn-secondary btn-sm" data-csv="statistics">Stats Leaderboard CSV</button>
        <button type="button" class="btn btn-secondary btn-sm" data-csv="audit">Audit Log CSV</button>
      </div>
    </div>
  `;

  document.getElementById('std-sport-sel')?.addEventListener('change', (e) => {
    state.filters.standingsSportId = e.target.value;
    renderOperationsModule();
  });
  document.querySelectorAll('[data-csv]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const type = btn.dataset.csv;
      const params = type === 'standings' ? { sport_id: spId, tournament_id: activeEv?.id || '' }
        : type === 'schedule' || type === 'teams' ? { tournament_id: activeEv?.id || '' }
        : {};
      state.api.downloadCsv(type, params).catch((e) => toast(e.message, 'error'));
    });
  });
}

function renderVenuesSubView(container, subnavHtml) {
  container.innerHTML = `
    <div class="view-header">
      <div><h1>Venues &amp; Facilities</h1><p class="muted">Manage courts, fields, and pools cleanly for conflict-free scheduling.</p></div>
      ${can('admin') ? '<button type="button" class="btn btn-cerulean btn-sm" data-action="open-add-venue">+ Add Venue</button>' : ''}
    </div>
    ${subnavHtml}
    <div class="card-grid">
      ${state.venues.map((v) => `
        <article class="card">
          <div class="card-header-row">
            <div><h2 style="margin:0; font-size:1.05rem;">${esc(v.name)}</h2><span class="hint">${esc(v.venue_type)} · ${esc(v.location)}</span></div>
            ${statusBadgeHtml(v.status)}
          </div>
          <div class="small">Capacity: <strong class="tabular-nums">${esc(v.capacity)}</strong> spectators</div>
          ${can('admin') ? `
            <div style="margin-block-start:auto;">
              <button type="button" class="btn btn-secondary btn-sm" data-action="toggle-venue-status" data-venue-id="${esc(v.id)}">
                ${v.status === 'available' ? 'Set Maintenance' : 'Set Available'}
              </button>
            </div>
          ` : ''}
        </article>
      `).join('')}
    </div>
  `;
}

function renderEquipmentSubView(container, subnavHtml) {
  container.innerHTML = `
    <div class="view-header">
      <div><h1>Equipment Inventory</h1><p class="muted">Track gear quantities, check-outs, and check-ins.</p></div>
      ${can('admin') ? '<button type="button" class="btn btn-cerulean btn-sm" data-action="open-add-equipment">+ Add Gear</button>' : ''}
    </div>
    ${subnavHtml}
    <div class="card-grid">
      ${state.equipment.map((eq) => {
        const sp = getSport(eq.sport_id);
        return `
          <article class="card">
            <div class="card-header-row">
              <div><h2 style="margin:0; font-size:1rem;">${esc(eq.name)}</h2><span class="hint">${esc(eq.category)} ${sp ? `· ${esc(sp.name)}` : ''}</span></div>
              ${statusBadgeHtml(eq.status)}
            </div>
            <div class="small">Available: <strong class="tabular-nums">${eq.available_quantity}</strong> / ${eq.total_quantity}</div>
            ${can('admin', 'scorekeeper') ? `
              <div class="toolbar" style="margin-block-start:auto;">
                <button type="button" class="btn btn-primary btn-sm" data-action="open-eq-checkout" data-eq-id="${esc(eq.id)}" ${eq.available_quantity <= 0 ? 'disabled' : ''}>Check Out</button>
                <button type="button" class="btn btn-secondary btn-sm" data-action="open-eq-checkin" data-eq-id="${esc(eq.id)}" ${eq.available_quantity >= eq.total_quantity ? 'disabled' : ''}>Check In</button>
              </div>
            ` : ''}
          </article>
        `;
      }).join('')}
    </div>
  `;
}

function renderAuditNoticesSubView(container, subnavHtml) {
  const logs = state.auditLogs || [];
  container.innerHTML = `
    <div class="view-header">
      <div><h1>Notices &amp; Activity Audit Trail</h1><p class="muted">Tournament announcements and permanent action logs (including score correction reasons).</p></div>
      ${can('admin') ? '<button type="button" class="btn btn-cerulean btn-sm" data-action="open-post-announcement">+ Post Notice</button>' : ''}
    </div>
    ${subnavHtml}
    <div class="panel-grid-2">
      <div class="card">
        <div class="card-header-row"><strong>Announcements</strong><span class="badge badge-neutral">${state.announcements.length}</span></div>
        ${state.announcements.length ? state.announcements.map((a) => `
          <div style="padding:0.75rem; background:var(--frame-bg); border:1px solid var(--border); border-radius:12px;">
            <div class="card-header-row"><strong>${esc(a.title)}</strong>${statusBadgeHtml(a.priority)}</div>
            <p class="small muted" style="margin:0.35rem 0;">${esc(a.body)}</p>
            <div style="display:flex; justify-content:space-between; align-items:center;">
              <span class="hint">${fmtDateTime(a.published_at)}</span>
              ${can('admin') ? `<button type="button" class="btn btn-danger btn-sm" data-action="delete-announcement" data-ann-id="${esc(a.id)}">Delete</button>` : ''}
            </div>
          </div>
        `).join('') : '<p class="muted small">No announcements posted yet.</p>'}
      </div>

      <div class="card">
        <div class="card-header-row"><strong>Immutable Audit History</strong><span class="badge badge-cerulean">${logs.length} events</span></div>
        <div class="table-wrapper" style="max-block-size:400px;">
          <table id="audit-ops-table" data-sortable>
            <thead><tr>${sortableTh('audit-ops-table', 0, 'Action', 'text')}${sortableTh('audit-ops-table', 1, 'Summary & Reason', 'text')}${sortableTh('audit-ops-table', 2, 'When', 'text')}</tr></thead>
            <tbody>
              ${logs.length ? logs.map((l) => `
                <tr>
                  <td><span class="badge ${l.action === 'SCORE_CORRECTED' ? 'badge-warning' : 'badge-navy'}">${esc(l.action)}</span><div class="hint">${esc(l.actor_name || '')}</div></td>
                  <td><div>${esc(l.summary)}</div>${l.reason ? `<div class="small" style="color:var(--warn-text);">Reason: ${esc(l.reason)}</div>` : ''}</td>
                  <td class="hint tabular-nums">${fmtDateTime(l.created_at)}</td>
                </tr>
              `).join('') : '<tr><td colspan="3" class="muted">No audit events recorded yet.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `;
}

function openAddVenueModal() {
  openModal('Add Venue / Court', `
    <form id="venue-form">
      <div class="field"><label for="vn-name">Venue Name *</label><input id="vn-name" required></div>
      <div class="form-grid-2">
        <div class="field"><label for="vn-type">Type *</label><input id="vn-type" required placeholder="e.g. Indoor Court"></div>
        <div class="field"><label for="vn-loc">Location *</label><input id="vn-loc" required></div>
      </div>
      <div class="field"><label for="vn-cap">Capacity</label><input type="number" id="vn-cap" min="0" value="500"></div>
      <div class="modal-footer"><button type="button" class="btn btn-secondary" data-action="close-modal">Cancel</button><button type="submit" class="btn btn-primary">Save</button></div>
    </form>
  `);
  document.getElementById('venue-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await state.api.createVenue({
        name: document.getElementById('vn-name').value.trim(),
        venue_type: document.getElementById('vn-type').value.trim(),
        location: document.getElementById('vn-loc').value.trim(),
        capacity: Number(document.getElementById('vn-cap').value || 0),
        supported_sports: [],
      });
      toast('Venue added.', 'success');
      closeModal();
      await loadAllData();
      await refreshCurrentView();
    } catch (err) { toast(err.message, 'error'); }
  });
}

function openAddEquipmentModal() {
  openModal('Add Equipment Item', `
    <form id="eq-form">
      <div class="field"><label for="eq-name">Name *</label><input id="eq-name" required></div>
      <div class="form-grid-2">
        <div class="field"><label for="eq-cat">Category *</label><input id="eq-cat" value="Balls" required></div>
        <div class="field"><label for="eq-qty">Total Quantity *</label><input type="number" id="eq-qty" min="1" value="10" required></div>
      </div>
      <div class="modal-footer"><button type="button" class="btn btn-secondary" data-action="close-modal">Cancel</button><button type="submit" class="btn btn-primary">Add</button></div>
    </form>
  `);
  document.getElementById('eq-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await state.api.createEquipment({
        name: document.getElementById('eq-name').value.trim(),
        category: document.getElementById('eq-cat').value.trim(),
        total_quantity: Number(document.getElementById('eq-qty').value),
      });
      toast('Equipment added.', 'success');
      closeModal();
      await loadAllData();
      await refreshCurrentView();
    } catch (err) { toast(err.message, 'error'); }
  });
}

function openEqLoanModal(eqId, action) {
  const eq = state.equipment.find((x) => x.id === eqId);
  if (!eq) return;
  openModal(`${action === 'checkout' ? 'Check Out' : 'Check In'} · ${eq.name}`, `
    <form id="loan-form">
      <div class="field"><label for="ln-qty">Quantity *</label><input type="number" id="ln-qty" min="1" max="${action === 'checkout' ? eq.available_quantity : eq.total_quantity - eq.available_quantity}" value="1" required></div>
      <div class="field"><label for="ln-who">Borrower Name *</label><input id="ln-who" value="${esc(state.auth?.user?.full_name || '')}" required></div>
      <div class="modal-footer"><button type="button" class="btn btn-secondary" data-action="close-modal">Cancel</button><button type="submit" class="btn btn-primary">Confirm</button></div>
    </form>
  `);
  document.getElementById('loan-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = { quantity: Number(document.getElementById('ln-qty').value), borrower_name: document.getElementById('ln-who').value.trim() };
    try {
      if (action === 'checkout') await state.api.checkoutEquipment(eqId, payload);
      else await state.api.checkinEquipment(eqId, payload);
      toast('Inventory updated.', 'success');
      closeModal();
      await loadAllData();
      await refreshCurrentView();
    } catch (err) { toast(err.message, 'error'); }
  });
}

function openAnnouncementModal() {
  openModal('Post Tournament Notice', `
    <form id="ann-form">
      <div class="field"><label for="an-title">Title *</label><input id="an-title" required></div>
      <div class="field"><label for="an-body">Message *</label><textarea id="an-body" required></textarea></div>
      <div class="form-grid-2">
        <div class="field"><label for="an-pri">Priority</label><select id="an-pri"><option value="normal">Normal</option><option value="important">Important</option><option value="urgent">Urgent</option></select></div>
        <div class="field"><label for="an-role">Target Audience</label><select id="an-role"><option value="all">All Users</option><option value="admin">Admins</option><option value="scorekeeper">Scorekeepers</option><option value="athlete">Athletes</option></select></div>
      </div>
      <div class="modal-footer"><button type="button" class="btn btn-secondary" data-action="close-modal">Cancel</button><button type="submit" class="btn btn-primary">Publish</button></div>
    </form>
  `);
  document.getElementById('ann-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await state.api.createAnnouncement({
        title: document.getElementById('an-title').value.trim(),
        body: document.getElementById('an-body').value.trim(),
        priority: document.getElementById('an-pri').value,
        target_role: document.getElementById('an-role').value,
      });
      toast('Notice published.', 'success');
      closeModal();
      await loadAllData();
      await refreshCurrentView();
    } catch (err) { toast(err.message, 'error'); }
  });
}
