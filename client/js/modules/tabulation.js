/**
 * Palaro Overall Point System & Tabulation Matrix Module (client/tabulation.html)
 */

import { PALARO_TIER_META } from '../config.js';
import { can, loadAllData, refreshCurrentView, state } from '../state.js';
import { closeModal, esc, getViewContainer, houseSwatch, openModal, toast } from '../ui.js';

function getTabData() {
  return (
    state.tabulation || {
      tournament: state.tournaments?.[0] || { name: 'ACLC Palaro 2026 Sports Festival' },
      point_systems: PALARO_TIER_META,
      delegations: [],
      events: [],
      total_events_count: 0,
      leaderboard: [],
    }
  );
}

export function renderTabulationRows() {
  const wrapEl = document.getElementById('tabulation-matrix-wrap');
  if (!wrapEl) return;

  const data = getTabData();
  const delegations = data.delegations || [];
  const tierFilter = state.filters.tabulationTier || 'all';
  const search = (state.filters.tabulationSearch || '').trim().toLowerCase();

  document.querySelectorAll('[data-tab-tier]').forEach((btn) => {
    const active = btn.dataset.tabTier === tierFilter;
    btn.classList.toggle('btn-primary', active);
    btn.classList.toggle('btn-secondary', !active);
  });

  const filteredEvents = (data.events || []).filter((ev) => {
    const okTier = tierFilter === 'all' || ev.event_tier === tierFilter;
    const okSearch = !search || ev.name.toLowerCase().includes(search);
    return okTier && okSearch;
  });

  const lbMap = Object.fromEntries((data.leaderboard || []).map((r) => [r.delegation_id, r]));

  wrapEl.innerHTML = `
    <div tabindex="0" role="region" aria-labelledby="palaro-matrix-cap" class="table-wrapper">
      <table class="responsive-stack compact-matrix">
        <caption id="palaro-matrix-cap">
          Events Tabulation Sheet (${filteredEvents.length} of ${data.total_events_count || (data.events || []).length} events)
        </caption>
        <thead>
          <tr>
            <th>#</th>
            <th>Point Tier</th>
            <th>Sports / Event</th>
            ${delegations.map((d) => `
              <th>
                <span class="house-pill">
                  <span class="house-dot" style="background:${houseSwatch(d.color_hex)};"></span>
                  <span>${esc(d.name)}</span>
                </span>
              </th>
            `).join('')}
            ${can('admin', 'scorekeeper') ? '<th style="text-align:end;">Action</th>' : ''}
          </tr>
        </thead>
        <tbody>
          ${filteredEvents.length ? filteredEvents.map((ev, idx) => {
            const meta = PALARO_TIER_META[ev.event_tier] || PALARO_TIER_META.minor;
            return `
              <tr>
                <td data-label="#" class="tabular-nums">${idx + 1}</td>
                <td data-label="Tier"><span class="badge ${meta.badgeClass}">${esc(meta.label)}</span></td>
                <th>${esc(ev.name)}</th>
                ${delegations.map((d) => {
                  const cell = ev.scores?.[d.id];
                  const pts = cell?.points || 0;
                  const isChamp = cell?.placement === 'champion';
                  return `
                    <td data-label="${esc(d.name)}" class="tabular-nums" style="${isChamp ? 'font-weight:800; color:var(--brand);' : ''}">
                      ${pts > 0 ? esc(pts) : '<span class="muted">-</span>'}
                    </td>
                  `;
                }).join('')}
                ${can('admin', 'scorekeeper') ? `
                  <td data-label="Action" style="white-space:nowrap;">
                    <div style="display:flex; gap:0.25rem; justify-content:flex-end;">
                      <button type="button" class="btn btn-secondary btn-sm" data-action="edit-palaro-scores" data-event-id="${esc(ev.id)}">
                        Score
                      </button>
                      ${can('admin') ? `<button type="button" class="btn btn-ghost btn-sm" data-action="delete-palaro-event" data-event-id="${esc(ev.id)}" aria-label="Remove ${esc(ev.name)}">Del</button>` : ''}
                    </div>
                  </td>
                ` : ''}
              </tr>
            `;
          }).join('') : `<tr><td colspan="${delegations.length + 4}" class="muted">No events match your search.</td></tr>`}
        </tbody>
        ${delegations.length ? `
          <tfoot>
            <tr class="summary-total-row">
              <th>-</th>
              <th>TOTAL</th>
              <th>OVERALL POINTS</th>
              ${delegations.map((d) => `<td data-label="${esc(d.name)} Total" class="tabular-nums">${esc(lbMap[d.id]?.total_points ?? 0)}</td>`).join('')}
              ${can('admin', 'scorekeeper') ? '<td></td>' : ''}
            </tr>
            <tr class="summary-total-row">
              <th>-</th>
              <th>RANK</th>
              <th>CURRENT STANDING</th>
              ${delegations.map((d) => `<td data-label="${esc(d.name)} Rank" class="tabular-nums">#${esc(lbMap[d.id]?.rank ?? '-')}</td>`).join('')}
              ${can('admin', 'scorekeeper') ? '<td></td>' : ''}
            </tr>
          </tfoot>
        ` : ''}
      </table>
    </div>
  `;
}

export function renderTabulationView() {
  const viewContainer = getViewContainer();
  const data = getTabData();
  const leaderboard = data.leaderboard || [];
  const maxPts = Math.max(...leaderboard.map((r) => Number(r.total_points || 0)), 1);
  const tierFilter = state.filters.tabulationTier || 'all';

  viewContainer.innerHTML = `
    <div class="view-header">
      <div>
        <h1>Palaro Overall Points &amp; Tabulation</h1>
        <p class="muted">
          Track team scores across Major, Minor, and Swimming events. Click <strong>Score</strong> on any event to record winners.
        </p>
      </div>
      <div class="toolbar">
        <button type="button" class="btn btn-secondary" data-action="export-tabulation-csv">Download Sheet (CSV)</button>
        ${can('admin') ? '<button type="button" class="btn btn-secondary" data-action="open-add-delegation">+ Add Team / House</button>' : ''}
        ${can('admin') ? '<button type="button" class="btn btn-primary" data-action="open-add-palaro-event">+ Add Event</button>' : ''}
      </div>
    </div>

    <!-- Overall House Score Cards (Ranked 1st to 4th) -->
    <section class="kpi-grid" aria-label="Overall House Standings">
      ${leaderboard.map((row) => `
        <article class="card house-kpi-card">
          <div class="card-header-row">
            <span class="house-pill">
              <span class="house-dot" style="background:${houseSwatch(row.color_hex)};"></span>
              <span>${esc(row.name)}</span>
            </span>
            <span class="badge ${row.rank === 1 ? 'badge-success' : 'badge-brand'}">Rank #${row.rank}</span>
          </div>
          <div class="kpi-value tabular-nums">${esc(row.total_points)} pts</div>
          <div class="hint tabular-nums">
            Major: <strong>${row.major_points}</strong> · Minor: <strong>${row.minor_points}</strong> · Swim: <strong>${row.swimming_points}</strong>
          </div>
        </article>
      `).join('')}
    </section>

    <!-- Point System Reference + Teams Trend Bars -->
    <div class="panel-grid-2" style="margin-block-end:1.25rem;">
      <section class="card" aria-labelledby="trend-heading">
        <h2 id="trend-heading" style="margin:0; font-size:1.05rem;">Teams Trend Comparison</h2>
        <div>
          ${leaderboard.map((row) => {
            const pct = Math.max(4, Math.round((Number(row.total_points || 0) / maxPts) * 100));
            return `
              <div class="trend-row">
                <span class="house-pill small">
                  <span class="house-dot" style="background:${houseSwatch(row.color_hex)};"></span>
                  <span>#${row.rank} ${esc(row.name)}</span>
                </span>
                <div class="trend-track" aria-hidden="true">
                  <div class="trend-fill" style="inline-size:${pct}%; background:${houseSwatch(row.color_hex)};"></div>
                </div>
                <strong class="tabular-nums" style="text-align:end;">${esc(row.total_points)} pts</strong>
              </div>
            `;
          }).join('')}
        </div>
      </section>

      <section class="card" aria-labelledby="points-guide-heading">
        <h2 id="points-guide-heading" style="margin:0; font-size:1.05rem;">Points System Guide</h2>
        <div class="tier-pills">
          <div style="inline-size:100%;">
            <span class="badge badge-danger">MAJOR EVENTS</span>
            <span class="small muted">Champion: <strong>100</strong> · 1st: <strong>75</strong> · 2nd: <strong>50</strong> · 3rd: <strong>25</strong></span>
          </div>
          <div style="inline-size:100%;">
            <span class="badge badge-brand">MINOR EVENTS</span>
            <span class="small muted">Champion: <strong>50</strong> · 1st: <strong>35</strong> · 2nd: <strong>25</strong> · 3rd: <strong>15</strong></span>
          </div>
          <div style="inline-size:100%;">
            <span class="badge badge-accent">SWIMMING</span>
            <span class="small muted">Champion: <strong>30</strong> · 1st: <strong>20</strong> · 2nd: <strong>10</strong> · 3rd: <strong>5</strong></span>
          </div>
        </div>
      </section>
    </div>

    <!-- Filter & Search -->
    <div class="toolbar">
      <search>
        <label for="tab-search" class="visually-hidden">Search events</label>
        <input type="search" id="tab-search" placeholder="Search event name (e.g. Basketball, Chess, Swimming)..." value="${esc(state.filters.tabulationSearch || '')}">
      </search>
      <div class="toolbar" role="group" aria-label="Filter by point category">
        <button type="button" class="btn btn-sm ${tierFilter === 'all' ? 'btn-primary' : 'btn-secondary'}" data-tab-tier="all">All (${(data.events || []).length})</button>
        <button type="button" class="btn btn-sm ${tierFilter === 'major' ? 'btn-primary' : 'btn-secondary'}" data-tab-tier="major">Major Events</button>
        <button type="button" class="btn btn-sm ${tierFilter === 'minor' ? 'btn-primary' : 'btn-secondary'}" data-tab-tier="minor">Minor Events</button>
        <button type="button" class="btn btn-sm ${tierFilter === 'swimming' ? 'btn-primary' : 'btn-secondary'}" data-tab-tier="swimming">Swimming</button>
      </div>
    </div>

    <div id="tabulation-matrix-wrap"></div>
  `;

  document.getElementById('tab-search').addEventListener('input', (e) => {
    state.filters.tabulationSearch = e.target.value;
    renderTabulationRows();
  });

  document.querySelectorAll('[data-tab-tier]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.filters.tabulationTier = btn.dataset.tabTier;
      renderTabulationRows();
    });
  });

  renderTabulationRows();
}

export function openEditPalaroEventModal(eventId) {
  const data = getTabData();
  const ev = (data.events || []).find((e) => e.id === eventId);
  if (!ev) return;

  const delegations = data.delegations || [];
  const meta = PALARO_TIER_META[ev.event_tier] || PALARO_TIER_META.minor;
  const scale = ev.point_scale || meta;

  openModal(`Record Points · ${ev.name}`, `
    <div class="status-banner">
      <strong>${esc(meta.label)} Point Scale:</strong>
      Champion = <strong>${scale.champion}</strong> ·
      1st = <strong>${scale.first}</strong> ·
      2nd = <strong>${scale.second}</strong> ·
      3rd = <strong>${scale.third}</strong>
    </div>
    <form id="palaro-score-form">
      <div class="field">
        <label for="palaro-ev-status">Event Status</label>
        <select id="palaro-ev-status" name="status">
          <option value="completed" ${ev.status === 'completed' ? 'selected' : ''}>Completed (Final)</option>
          <option value="live" ${ev.status === 'live' ? 'selected' : ''}>Live / In Progress</option>
          <option value="upcoming" ${ev.status === 'upcoming' ? 'selected' : ''}>Upcoming</option>
        </select>
      </div>

      ${delegations.map((d) => {
        const cur = ev.scores?.[d.id] || { placement: null, points: 0 };
        const pl = cur.placement || '';
        return `
          <div class="score-row" style="grid-template-columns: 1fr 190px 100px; margin-block-end:0.65rem;" data-del-row="${esc(d.id)}">
            <span class="house-pill">
              <span class="house-dot" style="background:${houseSwatch(d.color_hex)};"></span>
              <span>${esc(d.name)}</span>
            </span>
            <select class="palaro-placement" aria-label="${esc(d.name)} placement">
              <option value="" ${pl === '' ? 'selected' : ''}>No Points (0)</option>
              <option value="champion" ${pl === 'champion' ? 'selected' : ''}>Champion (+${scale.champion})</option>
              <option value="first" ${pl === 'first' ? 'selected' : ''}>1st Runner-Up (+${scale.first})</option>
              <option value="second" ${pl === 'second' ? 'selected' : ''}>2nd Runner-Up (+${scale.second})</option>
              <option value="third" ${pl === 'third' ? 'selected' : ''}>3rd Runner-Up (+${scale.third})</option>
              <option value="custom" ${pl === 'custom' ? 'selected' : ''}>Custom / Combined</option>
            </select>
            <input type="number" min="0" step="0.5" class="palaro-points" value="${Number(cur.points || 0)}" aria-label="${esc(d.name)} points">
          </div>
        `;
      }).join('')}

      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" data-action="close-modal">Cancel</button>
        <button type="submit" class="btn btn-primary">Save Points</button>
      </div>
    </form>
  `, true);

  const formEl = document.getElementById('palaro-score-form');
  formEl.querySelectorAll('[data-del-row]').forEach((row) => {
    const sel = row.querySelector('.palaro-placement');
    const num = row.querySelector('.palaro-points');
    sel.addEventListener('change', () => {
      if (sel.value === '') num.value = '0';
      else if (sel.value !== 'custom') num.value = String(scale[sel.value] ?? 0);
    });
    num.addEventListener('input', () => {
      const val = Number(num.value || 0);
      if (val === 0) sel.value = '';
      else if (val === Number(scale.champion)) sel.value = 'champion';
      else if (val === Number(scale.first)) sel.value = 'first';
      else if (val === Number(scale.second)) sel.value = 'second';
      else if (val === Number(scale.third)) sel.value = 'third';
      else sel.value = 'custom';
    });
  });

  formEl.addEventListener('submit', async (e) => {
    e.preventDefault();
    const entries = Array.from(formEl.querySelectorAll('[data-del-row]')).map((row) => ({
      delegation_id: row.dataset.delRow,
      placement: row.querySelector('.palaro-placement').value || null,
      points: Number(row.querySelector('.palaro-points').value || 0),
    }));

    try {
      await state.api.savePalaroEventScores(eventId, {
        status: document.getElementById('palaro-ev-status').value,
        entries,
      });
      toast('Palaro event scores saved!', 'success');
      closeModal();
      await loadAllData();
      await refreshCurrentView();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

export function openAddPalaroEventModal() {
  openModal('Add New Palaro Event', `
    <form id="add-palaro-event-form">
      <div class="field">
        <label for="pe-name">Event Name *</label>
        <input type="text" id="pe-name" name="name" placeholder="e.g. Track Relay 4x100m" required>
      </div>
      <div class="field">
        <label for="pe-tier">Point System Tier *</label>
        <select id="pe-tier" name="event_tier" required>
          <option value="major">Major Event (100 / 75 / 50 / 25)</option>
          <option value="minor">Minor Event (50 / 35 / 25 / 15)</option>
          <option value="swimming">Swimming Event (30 / 20 / 10 / 5)</option>
        </select>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" data-action="close-modal">Cancel</button>
        <button type="submit" class="btn btn-primary">Add Event</button>
      </div>
    </form>
  `);

  document.getElementById('add-palaro-event-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    try {
      await state.api.createPalaroEvent({
        name: f.name.value.trim(),
        event_tier: f.event_tier.value,
        status: 'upcoming',
      });
      toast('Event added to tabulation sheet!', 'success');
      closeModal();
      await loadAllData();
      await refreshCurrentView();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

export function openAddDelegationModal() {
  openModal('Add School House / Team Delegation', `
    <form id="add-delegation-form">
      <div class="field">
        <label for="dl-name">Team / House Name *</label>
        <input type="text" id="dl-name" name="name" placeholder="e.g. Blue Titans" required>
      </div>
      <div class="form-grid-2">
        <div class="field">
          <label for="dl-code">Short Code *</label>
          <input type="text" id="dl-code" name="short_code" maxlength="6" placeholder="BT" required>
        </div>
        <div class="field">
          <label for="dl-color">Badge Color</label>
          <input type="color" id="dl-color" name="color_hex" value="#2563eb" style="inline-size:100%; block-size:44px; padding:4px;">
        </div>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" data-action="close-modal">Cancel</button>
        <button type="submit" class="btn btn-primary">Save House</button>
      </div>
    </form>
  `);

  document.getElementById('add-delegation-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    try {
      await state.api.createDelegation({
        name: f.name.value.trim(),
        short_code: f.short_code.value.trim().toUpperCase(),
        color_hex: f.color_hex.value,
      });
      toast('House added to overall standings!', 'success');
      closeModal();
      await loadAllData();
      await refreshCurrentView();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

export async function deletePalaroEventRecord(eventId) {
  try {
    await state.api.deletePalaroEvent(eventId);
    toast('Event removed from tabulation sheet.', 'info');
    await loadAllData();
    await refreshCurrentView();
  } catch (err) {
    toast(err.message, 'error');
  }
}
