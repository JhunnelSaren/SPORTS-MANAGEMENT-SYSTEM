/**
 * Module 1: Bento Sports Overview Dashboard (Matches Ultraleads Reference Design)
 */

import { can, getActiveEvent, getEventSports, state } from '../state.js';
import { esc, getViewContainer, renderMatchCompactRow, toast } from '../ui.js';
import { openEventModal } from './events.js';
import { openDynamicScoreModal } from './scoring-modal.js';

let progressTab = 'all';
let chartMode = 'matches';

export const dashboardActions = {
  'open-score-modal': (el) => openDynamicScoreModal(el.dataset.matchId),
  'quick-create-event': () => openEventModal(null),
  'quick-export-schedule': () => {
    state.api.downloadCsv('schedule', { tournament_id: state.activeEventId || '' }).catch((e) => toast(e.message, 'error'));
  },
};

function renderGaugeSvg(pct) {
  const totalSegments = 22;
  const activeCount = Math.round((Math.min(100, Math.max(0, pct)) / 100) * totalSegments);
  const cx = 110;
  const cy = 104;
  const rInner = 64;
  const rOuter = 88;
  const lines = [];

  for (let i = 0; i < totalSegments; i++) {
    const angleDeg = 180 - (i / (totalSegments - 1)) * 180;
    const rad = (angleDeg * Math.PI) / 180;
    const x1 = (cx + rInner * Math.cos(rad)).toFixed(1);
    const y1 = (cy - rInner * Math.sin(rad)).toFixed(1);
    const x2 = (cx + rOuter * Math.cos(rad)).toFixed(1);
    const y2 = (cy - rOuter * Math.sin(rad)).toFixed(1);

    const active = i < activeCount;
    const hueRatio = i / (totalSegments - 1);
    const stroke = active
      ? (hueRatio < 0.5 ? '#21b2d8' : '#34d3bd')
      : '#dce6ef';
    lines.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${stroke}" stroke-width="7.5" stroke-linecap="round"/>`);
  }

  return `
    <svg viewBox="0 0 220 120" style="inline-size:210px; block-size:116px;" aria-hidden="true">
      ${lines.join('')}
    </svg>
  `;
}

export function renderDashboardView() {
  const container = getViewContainer();
  const activeEvent = getActiveEvent();
  const evMatches = activeEvent ? state.matches.filter((m) => m.tournament_id === activeEvent.id) : state.matches;
  const evTeams = activeEvent ? state.teams.filter((t) => t.tournament_id === activeEvent.id) : state.teams;
  const evSports = getEventSports(activeEvent);

  const completedMatches = evMatches.filter((m) => m.status === 'completed').length;
  const scheduledMatches = evMatches.filter((m) => m.status === 'scheduled').length;
  const liveMatches = evMatches.filter((m) => m.status === 'live').length;
  const totalMatches = evMatches.length;

  const progressCount =
    progressTab === 'live' ? liveMatches
      : progressTab === 'scheduled' ? scheduledMatches
      : progressTab === 'done' ? completedMatches
      : totalMatches;
  const progressPct = totalMatches ? Math.round((completedMatches / totalMatches) * 100) : 0;

  const clearedAthletes = state.athletes.filter((a) => a.medical_clearance && a.is_eligible).length;
  const readyPct = state.athletes.length ? Math.round((clearedAthletes / state.athletes.length) * 100) : 0;

  // 7-bar activity visualization across top Event Sports
  const top7Sports = evSports.slice(0, 7);
  const bars = top7Sports.map((sp) => {
    const val =
      chartMode === 'teams'
        ? evTeams.filter((t) => t.sport_id === sp.id).length
        : chartMode === 'done'
          ? evMatches.filter((m) => m.sport_id === sp.id && m.status === 'completed').length
          : evMatches.filter((m) => m.sport_id === sp.id).length;
    return { label: sp.sport_code || sp.name.slice(0, 5), fullName: sp.name, val };
  });
  while (bars.length < 7) {
    bars.push({ label: '-', fullName: 'Slot', val: 0 });
  }
  const maxBar = Math.max(1, ...bars.map((b) => b.val));

  const recentMatches = [...evMatches]
    .sort((a, b) => new Date(b.scheduled_start) - new Date(a.scheduled_start))
    .slice(0, 4);

  const eventOptions = state.tournaments.length
    ? state.tournaments.map((t) => `<option value="${esc(t.id)}" ${t.id === activeEvent?.id ? 'selected' : ''}>${esc(t.name)} (${esc(t.season)})</option>`).join('')
    : '<option value="">No events created yet</option>';

  container.innerHTML = `
    <div class="view-header">
      <div>
        <h1>Sports Overview</h1>
        <p class="muted">
          ${activeEvent
            ? `Viewing ${esc(activeEvent.name)} · ${evSports.length} included sport(s)`
            : 'No events created yet — create an event to begin managing sports, teams, and matches.'}
        </p>
      </div>
      <div class="toolbar">
        <select id="dash-event-select" aria-label="Select Event" style="inline-size:auto; min-inline-size:190px; border-radius:9999px; min-block-size:38px;">
          ${eventOptions}
        </select>
        <button type="button" class="btn btn-secondary btn-sm" data-action="quick-export-schedule">Export</button>
        ${can('admin') ? '<button type="button" class="btn btn-cerulean btn-sm" data-action="quick-create-event">+ Create Event</button>' : ''}
      </div>
    </div>

    ${!state.tournaments.length ? `
      <section class="status-banner" style="display:flex; justify-content:space-between; align-items:center; gap:1rem; flex-wrap:wrap; background:var(--surface); border-radius:18px; padding:1.15rem 1.35rem;">
        <div>
          <strong>Welcome to SportPulse! Ready to set up your first event?</strong>
          <div class="hint">Create an event such as <em>"ACLC Palaro"</em> or <em>"Varsity Cup 2026"</em> and select which sports are included.</div>
        </div>
        ${can('admin')
          ? '<button type="button" class="btn btn-cerulean" data-action="quick-create-event">+ Create Your First Event</button>'
          : '<a href="./events.html" class="btn btn-secondary btn-sm">Open Events Module</a>'}
      </section>
    ` : ''}

    <!-- Top Bento Row matching Reference Layout -->
    <div class="bento-top">
      <div class="bento-stack">
        <article class="card hero-navy-card">
          <div class="card-header-row">
            <span style="font-weight:600; font-size:0.95rem;">Active Events</span>
            <a href="./events.html" style="color:#ffffff; text-decoration:none; font-weight:700;" aria-label="Manage Events">&bull;&bull;&bull;</a>
          </div>
          <div style="display:flex; align-items:center; gap:0.75rem; flex-wrap:wrap;">
            <span class="hero-metric tabular-nums">${state.tournaments.length}</span>
            <span class="badge badge-mint">${activeEvent ? `${evSports.length} Sports` : 'Ready'}</span>
          </div>
        </article>

        <article class="card">
          <div class="card-header-row">
            <span style="font-weight:600; font-size:0.95rem;">Teams &amp; Athletes</span>
            <a href="./rosters.html" class="muted" style="text-decoration:none; font-weight:700;" aria-label="View Rosters">&bull;&bull;&bull;</a>
          </div>
          <div style="display:flex; align-items:center; gap:0.75rem; flex-wrap:wrap;">
            <span class="hero-metric tabular-nums">${evTeams.length} <span style="font-size:1rem; font-weight:600; color:var(--muted);">/ ${state.athletes.length} players</span></span>
            <span class="badge badge-mint">${evTeams.filter((t) => t.status === 'active').length} Ready</span>
          </div>
        </article>
      </div>

      <article class="card">
        <div class="card-header-row">
          <span style="font-weight:700; font-size:1rem;">Match Volume</span>
          <a href="./matches.html" class="muted" style="text-decoration:none; font-weight:700;">&bull;&bull;&bull;</a>
        </div>
        <div class="pill-tabs-sm" role="group" aria-label="Match progress tabs">
          <button type="button" class="pill-tab-sm" data-prog-tab="all" aria-pressed="${progressTab === 'all'}">All</button>
          <button type="button" class="pill-tab-sm" data-prog-tab="live" aria-pressed="${progressTab === 'live'}">Live</button>
          <button type="button" class="pill-tab-sm" data-prog-tab="scheduled" aria-pressed="${progressTab === 'scheduled'}">Scheduled</button>
          <button type="button" class="pill-tab-sm" data-prog-tab="done" aria-pressed="${progressTab === 'done'}">Done</button>
        </div>
        <div style="display:flex; align-items:center; justify-content:space-between; gap:0.75rem; margin-block-start:0.25rem;">
          <span class="hero-metric tabular-nums">${progressCount} <span style="font-size:0.95rem; font-weight:600; color:var(--muted);">matches</span></span>
          <span class="badge badge-mint tabular-nums">${progressPct}% completed</span>
        </div>
        <div class="striped-track" aria-label="Match completion progress bar">
          <div class="striped-fill" style="inline-size:${Math.max(8, progressPct)}%;"></div>
        </div>
        <div style="display:flex; justify-content:space-between; font-size:0.8rem;" class="muted">
          <span>Completed: <strong>${completedMatches}</strong></span>
          <span>Upcoming: <strong>${scheduledMatches}</strong></span>
        </div>
      </article>

      <article class="card">
        <div class="card-header-row">
          <span style="font-weight:700; font-size:1rem;">Medical Readiness</span>
          <a href="./rosters.html#athletes" class="muted" style="text-decoration:none; font-weight:700;">&bull;&bull;&bull;</a>
        </div>
        <div class="gauge-box">
          ${renderGaugeSvg(readyPct)}
          <div class="gauge-center-label">
            <div class="hero-metric tabular-nums" style="font-size:1.75rem;">${clearedAthletes}</div>
            <div class="hint">Cleared Athletes</div>
          </div>
        </div>
        <div style="display:flex; justify-content:space-between; align-items:center; font-size:0.8rem;" class="muted">
          <span>Eligibility verification rate</span>
          <span class="badge badge-mint">${readyPct}%</span>
        </div>
      </article>
    </div>

    <!-- Bottom Bento Row -->
    <div class="bento-bottom">
      <article class="card">
        <div class="card-header-row">
          <span style="font-weight:700; font-size:1rem;">Sport Activity</span>
          <div class="pill-tabs-sm" role="group" aria-label="Chart metric switcher">
            <button type="button" class="pill-tab-sm" data-chart-mode="matches" aria-pressed="${chartMode === 'matches'}">Matches</button>
            <button type="button" class="pill-tab-sm" data-chart-mode="teams" aria-pressed="${chartMode === 'teams'}">Teams</button>
            <button type="button" class="pill-tab-sm" data-chart-mode="done" aria-pressed="${chartMode === 'done'}">Completed</button>
          </div>
        </div>
        <div class="bar-chart-wrap">
          <div style="min-inline-size:110px;">
            <div class="hero-metric tabular-nums">${progressPct}%</div>
            <p class="hint" style="margin-block-start:0.25rem;">Overall match progress across included sports</p>
          </div>
          <div class="bar-columns">
            ${bars.map((b) => {
              const h = Math.max(18, Math.round((b.val / maxBar) * 116));
              const peak = b.val > 0 && b.val === maxBar;
              return `
                <div class="bar-col" title="${esc(b.fullName)}: ${b.val}">
                  <span class="bar-val-pill tabular-nums">${b.val}</span>
                  <div class="bar-pillar ${peak ? 'peak' : ''}" style="block-size:${h}px;"></div>
                  <span class="hint" style="font-size:0.72rem; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; max-inline-size:46px;">${esc(b.label)}</span>
                </div>
              `;
            }).join('')}
          </div>
        </div>
      </article>

      <article class="card feed-card-bg">
        <div class="card-header-row">
          <span style="font-weight:700; font-size:1rem;">Recent &amp; Upcoming Matches</span>
          <a href="./matches.html" class="btn btn-secondary btn-sm">Open Matches</a>
        </div>
        <div class="feed-pill-list">
          ${recentMatches.length
            ? recentMatches.map((m) => renderMatchCompactRow(m)).join('')
            : '<div class="muted small" style="padding:1rem 0;">No matches scheduled for this event yet. Open <strong>Matches</strong> to schedule fixtures or build brackets.</div>'}
        </div>
      </article>
    </div>
  `;

  document.getElementById('dash-event-select')?.addEventListener('change', (e) => {
    state.activeEventId = e.target.value;
    try { localStorage.setItem('sp_active_event_id', state.activeEventId); } catch {}
    renderDashboardView();
  });

  document.querySelectorAll('[data-prog-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      progressTab = btn.dataset.progTab;
      renderDashboardView();
    });
  });

  document.querySelectorAll('[data-chart-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      chartMode = btn.dataset.chartMode;
      renderDashboardView();
    });
  });
}
