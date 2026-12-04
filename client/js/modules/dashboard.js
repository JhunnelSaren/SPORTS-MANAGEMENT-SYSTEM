/**
 * Module 1: Dashboard Overview
 */

import { can, state } from '../state.js';
import {
  esc,
  getViewContainer,
  renderMatchCompactRow,
  statusBadgeHtml,
} from '../ui.js';

export function renderDashboardView() {
  const viewContainer = getViewContainer();
  const liveCount = state.matches.filter((m) => m.status === 'live').length;
  const scheduledCount = state.matches.filter((m) => m.status === 'scheduled').length;
  const clearedCount = state.athletes.filter((a) => a.medical_clearance).length;
  const availableGear = state.equipment.reduce((sum, e) => sum + Number(e.available_quantity || 0), 0);

  const spotlightMatches = [...state.matches]
    .sort((a, b) => {
      const order = { live: 0, scheduled: 1, completed: 2, postponed: 3, cancelled: 4 };
      return (order[a.status] ?? 9) - (order[b.status] ?? 9);
    })
    .slice(0, 6);

  const recentAnnouncements = state.announcements.slice(0, 4);

  viewContainer.innerHTML = `
    <div class="view-header">
      <div>
        <h1>Tournament Operations Overview</h1>
        <p class="muted">Real-time multi-sport metrics, upcoming fixtures, and official bulletins.</p>
      </div>
      <div class="toolbar">
        ${can('admin') ? '<button type="button" class="btn btn-primary" data-action="open-add-sport">+ Add Sport</button>' : ''}
        ${can('admin') ? '<button type="button" class="btn btn-secondary" data-action="open-generate-modal">Auto-Generate Fixtures</button>' : ''}
        ${can('admin', 'coach') ? '<button type="button" class="btn btn-secondary" data-action="open-add-team">+ Create Team</button>' : ''}
      </div>
    </div>

    <section class="kpi-grid" aria-label="Key Metrics">
      <article class="card">
        <span class="muted small">Configured Sports</span>
        <div class="kpi-value tabular-nums">${state.sports.length}</div>
        <span class="hint">4 universal sport rule engines</span>
      </article>
      <article class="card">
        <span class="muted small">Active Teams / Entries</span>
        <div class="kpi-value tabular-nums">${state.teams.length}</div>
        <span class="hint">Across all divisions</span>
      </article>
      <article class="card">
        <span class="muted small">Registered Athletes</span>
        <div class="kpi-value tabular-nums">${state.athletes.length}</div>
        <span class="hint">${clearedCount} medically cleared</span>
      </article>
      <article class="card">
        <span class="muted small">Live / Scheduled</span>
        <div class="kpi-value tabular-nums">${liveCount} / ${scheduledCount}</div>
        <span class="hint">${state.matches.length} total fixtures</span>
      </article>
      <article class="card">
        <span class="muted small">Venues Online</span>
        <div class="kpi-value tabular-nums">${state.venues.filter((v) => v.status === 'available').length}/${state.venues.length}</div>
        <span class="hint">Conflict-protected booking</span>
      </article>
      <article class="card">
        <span class="muted small">Equipment Available</span>
        <div class="kpi-value tabular-nums">${availableGear}</div>
        <span class="hint">${state.equipment.length} inventory lines</span>
      </article>
    </section>

    <div class="panel-grid-2">
      <section class="card" aria-labelledby="dash-matches-heading">
        <div class="card-header-row">
          <h2 id="dash-matches-heading" style="margin:0; font-size:1.1rem;">Spotlight &amp; Live Matches</h2>
          <button type="button" class="btn btn-ghost btn-sm" data-goto="scoring">Open Scoring &rarr;</button>
        </div>
        ${spotlightMatches.length ? spotlightMatches.map((m) => renderMatchCompactRow(m)).join('') : '<p class="muted">No matches scheduled yet.</p>'}
      </section>

      <section class="card" aria-labelledby="dash-ann-heading">
        <div class="card-header-row">
          <h2 id="dash-ann-heading" style="margin:0; font-size:1.1rem;">Tournament Bulletins</h2>
          <button type="button" class="btn btn-ghost btn-sm" data-goto="announcements">All Bulletins &rarr;</button>
        </div>
        ${recentAnnouncements.length ? recentAnnouncements.map((a) => `
          <article style="padding:0.75rem; border:1px solid var(--border); border-radius:var(--radius-sm);">
            <div class="card-header-row">
              <strong>${a.is_pinned ? '&#128204; ' : ''}${esc(a.title)}</strong>
              ${statusBadgeHtml(a.priority)}
            </div>
            <p class="small muted" style="margin:0.35rem 0 0;">${esc(a.body)}</p>
          </article>
        `).join('') : '<p class="muted">No announcements posted.</p>'}
      </section>
    </div>
  `;
}
