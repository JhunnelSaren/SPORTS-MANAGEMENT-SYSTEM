/**
 * Module 1: Beginner-Friendly Home Dashboard (client/dashboard.html)
 */

import { can, state } from '../state.js';
import {
  esc,
  getViewContainer,
  houseSwatch,
  renderMatchCompactRow,
  statusBadgeHtml,
} from '../ui.js';

export function renderDashboardView() {
  const viewContainer = getViewContainer();
  const liveCount = state.matches.filter((m) => m.status === 'live').length;
  const scheduledCount = state.matches.filter((m) => m.status === 'scheduled').length;
  const clearedCount = state.athletes.filter((a) => a.medical_clearance).length;
  const tab = state.tabulation;
  const houses = tab?.leaderboard || [];
  const topHouse = houses[0];

  const spotlightMatches = [...state.matches]
    .sort((a, b) => {
      const order = { live: 0, scheduled: 1, completed: 2, postponed: 3, cancelled: 4 };
      return (order[a.status] ?? 9) - (order[b.status] ?? 9);
    })
    .slice(0, 5);

  const recentAnnouncements = state.announcements.slice(0, 4);

  viewContainer.innerHTML = `
    <div class="view-header">
      <div>
        <h1>Welcome, ${esc(state.auth?.user?.full_name || 'User')}</h1>
        <p class="muted">Pick a quick task below or check live overall team standings at a glance.</p>
      </div>
      <div class="toolbar">
        <a href="./tabulation.html" class="btn btn-primary">Open Palaro Points Sheet</a>
        ${can('admin', 'scorekeeper') ? '<a href="./scoring.html" class="btn btn-secondary">Enter Match Score</a>' : ''}
      </div>
    </div>

    <!-- Beginner-Friendly Quick Actions -->
    <section class="quick-actions-grid" aria-label="Quick Navigation Shortcuts">
      <a href="./tabulation.html" class="quick-tile">
        <span class="quick-tile-title">&#127942; Palaro Overall Points</span>
        <span class="hint">See overall house scores (${tab?.total_events_count || 52} events) &amp; enter winners.</span>
      </a>
      <a href="./scoring.html" class="quick-tile">
        <span class="quick-tile-title">&#9889; Live Scoreboard</span>
        <span class="hint">Update scores for ongoing or finished games (${liveCount} live now).</span>
      </a>
      <a href="./schedule.html" class="quick-tile">
        <span class="quick-tile-title">&#128197; Game Schedule</span>
        <span class="hint">Check upcoming matches, tournament brackets, or race lanes (${scheduledCount} upcoming).</span>
      </a>
      <a href="./teams.html" class="quick-tile">
        <span class="quick-tile-title">&#128101; Teams &amp; Players</span>
        <span class="hint">View participating teams (${state.teams.length}) &amp; cleared athletes (${clearedCount}/${state.athletes.length}).</span>
      </a>
    </section>

    <!-- Overall House Leaderboard Preview -->
    ${houses.length ? `
      <section class="card" style="margin-block-end:1.25rem;" aria-labelledby="home-houses-heading">
        <div class="card-header-row">
          <div>
            <h2 id="home-houses-heading" style="margin:0; font-size:1.1rem;">Overall Palaro Team Standings</h2>
            <span class="hint">${topHouse ? `Current Leader: ${esc(topHouse.name)} (${topHouse.total_points} pts)` : ''}</span>
          </div>
          <a href="./tabulation.html" class="btn btn-ghost btn-sm">Full Points Matrix &rarr;</a>
        </div>
        <div class="kpi-grid" style="margin-block-end:0;">
          ${houses.map((h) => `
            <article class="card house-kpi-card" style="box-shadow:none; background:var(--surface-alt);">
              <div class="card-header-row">
                <span class="house-pill">
                  <span class="house-dot" style="background:${houseSwatch(h.color_hex)};"></span>
                  <span>${esc(h.name)}</span>
                </span>
                <span class="badge ${h.rank === 1 ? 'badge-success' : 'badge-neutral'}">#${h.rank}</span>
              </div>
              <div class="kpi-value tabular-nums">${esc(h.total_points)} pts</div>
              <span class="hint tabular-nums">Major ${h.major_points} · Minor ${h.minor_points} · Swim ${h.swimming_points}</span>
            </article>
          `).join('')}
        </div>
      </section>
    ` : ''}

    <div class="panel-grid-2">
      <section class="card" aria-labelledby="dash-matches-heading">
        <div class="card-header-row">
          <h2 id="dash-matches-heading" style="margin:0; font-size:1.1rem;">Recent &amp; Upcoming Games</h2>
          <a href="./scoring.html" class="btn btn-ghost btn-sm">All Scores &rarr;</a>
        </div>
        ${spotlightMatches.length ? spotlightMatches.map((m) => renderMatchCompactRow(m)).join('') : '<p class="muted">No games scheduled yet.</p>'}
      </section>

      <section class="card" aria-labelledby="dash-ann-heading">
        <div class="card-header-row">
          <h2 id="dash-ann-heading" style="margin:0; font-size:1.1rem;">Latest Announcements</h2>
          <a href="./announcements.html" class="btn btn-ghost btn-sm">View All &rarr;</a>
        </div>
        ${recentAnnouncements.length ? recentAnnouncements.map((a) => `
          <article style="padding:0.75rem; border:1px solid var(--border); border-radius:var(--radius-sm);">
            <div class="card-header-row">
              <strong>${a.is_pinned ? '&#128204; ' : ''}${esc(a.title)}</strong>
              ${statusBadgeHtml(a.priority)}
            </div>
            <p class="small muted" style="margin:0.35rem 0 0;">${esc(a.body)}</p>
          </article>
        `).join('') : '<p class="muted">No announcements posted yet.</p>'}
      </section>
    </div>
  `;
}
