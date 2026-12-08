/**
 * Module 1: Bento Sports Overview Dashboard (Ultraleads Reference Design — No Medical Readiness)
 */

import { can, getActiveEvent, getEventSports, getSport, getUnreadNotices, state } from '../state.js';
import { esc, fmtDateTime, getViewContainer, renderMatchCompactRow, statusBadgeHtml, toast } from '../ui.js';
import { openEventModal } from './events.js';
import { openAnnouncementModal } from './notices-modal.js';
import { openDynamicScoreModal } from './scoring-modal.js';

let progressTab = 'all';
let chartMode = 'matches';

export const dashboardActions = {
  'open-score-modal': (el) => openDynamicScoreModal(el.dataset.matchId),
  'quick-create-event': () => openEventModal(null),
  'quick-announce-schedule': () => openAnnouncementModal(null, 'schedule'),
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

  const uniqueTeamNames = new Set(evTeams.map((t) => (t.name || '').trim().toLowerCase()).filter(Boolean));
  (activeEvent?.event_teams || []).forEach((t) => {
    if (t?.name) uniqueTeamNames.add(t.name.trim().toLowerCase());
  });
  const houseCount = uniqueTeamNames.size;

  const playableMatches = evMatches.filter((m) => !m.score_details?.bye && m.status !== 'cancelled');
  const completedMatches = playableMatches.filter((m) => m.status === 'completed').length;
  const scheduledMatches = playableMatches.filter((m) => m.status === 'scheduled').length;
  const liveMatches = playableMatches.filter((m) => m.status === 'live').length;
  const totalMatches = playableMatches.length;

  const progressCount =
    progressTab === 'live' ? liveMatches
      : progressTab === 'scheduled' ? scheduledMatches
      : progressTab === 'done' ? completedMatches
      : totalMatches;
  const progressPct = totalMatches ? Math.round((completedMatches / totalMatches) * 100) : 0;

  // Bracket readiness gauge across included sports (replaces Medical Readiness)
  const bracketedSportIds = new Set(
    evMatches
      .filter((m) => m.match_format === 'single_elimination' || m.match_format === 'round_robin')
      .map((m) => m.sport_id)
  );
  const bracketReadySports = evSports.filter((s) => bracketedSportIds.has(s.id)).length;
  const gaugePct = totalMatches > 0
    ? progressPct
    : (evSports.length ? Math.round((bracketReadySports / evSports.length) * 100) : 0);
  const gaugeTitle = totalMatches > 0 ? 'Match Progress' : 'Bracket Readiness';
  const gaugeNumber = totalMatches > 0 ? completedMatches : bracketReadySports;
  const gaugeSub = totalMatches > 0 ? `of ${totalMatches} Finished` : `of ${evSports.length} Sports`;
  const gaugeFooter = totalMatches > 0 ? 'Official match completion rate' : 'Sports with generated brackets';

  // 7-bar activity visualization across top Event Sports
  const top7Sports = evSports.slice(0, 7);
  const bars = top7Sports.map((sp) => {
    const spMatches = playableMatches.filter((m) => m.sport_id === sp.id);
    const val =
      chartMode === 'teams'
        ? evTeams.filter((t) => t.sport_id === sp.id).length
        : chartMode === 'done'
          ? spMatches.filter((m) => m.status === 'completed').length
          : spMatches.length;
    return { label: sp.sport_code || sp.name.slice(0, 5), fullName: sp.name, val };
  });
  while (bars.length < 7) {
    bars.push({ label: '-', fullName: 'Slot', val: 0 });
  }
  const maxBar = Math.max(1, ...bars.map((b) => b.val));

  const recentMatches = [...playableMatches]
    .sort((a, b) => new Date(b.scheduled_start) - new Date(a.scheduled_start))
    .slice(0, 4);

  const roleNotices = (state.announcements || []).slice(0, 4);
  const unreadCount = getUnreadNotices().length;
  const roleLabel =
    state.auth?.user?.role === 'admin'
      ? 'All Role Notices'
      : state.auth?.user?.role === 'scorekeeper'
        ? 'Scorekeeper & General Notices'
        : 'Athlete & General Notices';

  const eventOptions = state.tournaments.length
    ? state.tournaments.map((t) => `<option value="${esc(t.id)}" ${t.id === activeEvent?.id ? 'selected' : ''}>${esc(t.name)} (${esc(t.season)})</option>`).join('')
    : '<option value="">No events created yet</option>';

  const brandName = state.loginSettings?.brand_name || 'SportPulse';

  container.innerHTML = `
    <div class="view-header">
      <div>
        <h1>Sports Overview</h1>
        <p class="muted">
          ${activeEvent
            ? `Viewing ${esc(activeEvent.name)} · ${evSports.length} included sport(s) · ${houseCount} participating team(s)`
            : 'Clean slate — add your sports, create an event with your teams, and announce schedules.'}
        </p>
      </div>
      <div class="toolbar">
        <select id="dash-event-select" aria-label="Select Event" style="inline-size:auto; min-inline-size:190px; border-radius:9999px; min-block-size:38px;">
          ${eventOptions}
        </select>
        <button type="button" class="btn btn-secondary btn-sm" data-action="quick-export-schedule">Export</button>
        ${can('admin') ? '<button type="button" class="btn btn-secondary btn-sm" data-action="quick-announce-schedule">+ Announce Schedule</button>' : ''}
        ${can('admin') ? '<button type="button" class="btn btn-cerulean btn-sm" data-action="quick-create-event">+ Create Event</button>' : ''}
      </div>
    </div>

    ${!state.tournaments.length ? `
      <section class="status-banner" style="display:flex; justify-content:space-between; align-items:center; gap:1rem; flex-wrap:wrap; background:var(--surface); border-radius:18px; padding:1.15rem 1.35rem;">
        <div>
          <strong>Welcome to ${esc(brandName)}! Your workspace is clean and ready.</strong>
          <div class="hint">
            ${can('admin')
              ? 'Click <strong>+ Create Event</strong> to add your sports inline, create an event, and enter participating teams (e.g. White Eagles Society, Golden Dragon, Black Bulls, Red Phoenix, Gray Wolves).'
              : 'Waiting for your tournament administrator to create the first event and publish schedules.'}
          </div>
        </div>
        ${can('admin')
          ? '<button type="button" class="btn btn-cerulean" data-action="quick-create-event">+ Create Your First Event</button>'
          : '<a href="./operations.html#notices" class="btn btn-secondary btn-sm">Check Notices</a>'}
      </section>
    ` : ''}

    <!-- Top Bento Row matching Reference Layout -->
    <div class="bento-top">
      <div class="bento-stack">
        <article class="card hero-navy-card">
          <div class="card-header-row">
            <span style="font-weight:600; font-size:0.95rem;">Active Events</span>
            <a href="${can('scorekeeper') ? './matches.html' : './events.html'}" style="color:#ffffff; text-decoration:none; font-weight:700;" aria-label="Manage Events">&bull;&bull;&bull;</a>
          </div>
          <div style="display:flex; align-items:center; gap:0.75rem; flex-wrap:wrap;">
            <span class="hero-metric tabular-nums">${state.tournaments.length}</span>
            <span class="badge badge-mint">${activeEvent ? `${evSports.length} Sports` : 'Fresh'}</span>
          </div>
        </article>

        <article class="card">
          <div class="card-header-row">
            <span style="font-weight:600; font-size:0.95rem;">Teams &amp; Players</span>
            <a href="./rosters.html" class="muted" style="text-decoration:none; font-weight:700;" aria-label="View Rosters">&bull;&bull;&bull;</a>
          </div>
          <div style="display:flex; align-items:center; gap:0.75rem; flex-wrap:wrap;">
            <span class="hero-metric tabular-nums">${houseCount} <span style="font-size:1rem; font-weight:600; color:var(--muted);">teams · ${state.athletes.length} players</span></span>
            <span class="badge badge-mint">${evTeams.length} Entries</span>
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
          <div class="striped-fill" style="inline-size:${totalMatches ? Math.max(8, progressPct) : 0}%;"></div>
        </div>
        <div style="display:flex; justify-content:space-between; font-size:0.8rem;" class="muted">
          <span>Completed: <strong>${completedMatches}</strong></span>
          <span>Live: <strong>${liveMatches}</strong> · Upcoming: <strong>${scheduledMatches}</strong></span>
        </div>
      </article>

      <article class="card">
        <div class="card-header-row">
          <span style="font-weight:700; font-size:1rem;">${esc(gaugeTitle)}</span>
          <a href="./matches.html#brackets" class="muted" style="text-decoration:none; font-weight:700;" aria-label="View Brackets">&bull;&bull;&bull;</a>
        </div>
        <div class="gauge-box">
          ${renderGaugeSvg(gaugePct)}
          <div class="gauge-center-label">
            <div class="hero-metric tabular-nums" style="font-size:1.75rem;">${gaugeNumber}</div>
            <div class="hint">${esc(gaugeSub)}</div>
          </div>
        </div>
        <div style="display:flex; justify-content:space-between; align-items:center; font-size:0.8rem;" class="muted">
          <span>${esc(gaugeFooter)}</span>
          <span class="badge badge-mint tabular-nums">${gaugePct}%</span>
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
            : '<div class="muted small" style="padding:1rem 0;">No matches scheduled for this event yet. Open <strong>Matches</strong> to build per-sport brackets or schedule fixtures.</div>'}
        </div>
      </article>
    </div>

    <!-- Role-Targeted Schedule Announcements Strip -->
    <article class="card">
      <div class="card-header-row">
        <div>
          <strong style="font-size:1rem;">Schedule Announcements &amp; Notices</strong>
          <span class="hint" style="margin-inline-start:0.5rem;">${esc(roleLabel)}${unreadCount ? ` · ${unreadCount} unread` : ''}</span>
        </div>
        <div class="toolbar">
          ${can('admin') ? '<button type="button" class="btn btn-cerulean btn-sm" data-action="quick-announce-schedule">+ Announce Schedule</button>' : ''}
          <a href="./operations.html#notices" class="btn btn-secondary btn-sm">View All</a>
        </div>
      </div>
      ${roleNotices.length ? `
        <div class="card-grid" style="grid-template-columns:repeat(auto-fill, minmax(260px, 1fr));">
          ${roleNotices.map((a) => {
            const sp = a.sport_id ? getSport(a.sport_id) : null;
            return `
              <div style="padding:0.85rem 1rem; border-radius:14px; background:var(--frame-bg); border:1px solid var(--border); display:flex; flex-direction:column; gap:0.35rem;">
                <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:0.4rem;">
                  <strong style="font-size:0.9rem;">${a.is_pinned ? '&#128204; ' : ''}${esc(a.title)}</strong>
                  ${statusBadgeHtml(a.priority || 'normal')}
                </div>
                <p class="small muted" style="margin:0;">${esc(a.body)}</p>
                <div style="display:flex; gap:0.3rem; flex-wrap:wrap; margin-block-start:auto; padding-block-start:0.25rem;">
                  ${statusBadgeHtml(a.category || 'general')}
                  <span class="badge badge-navy">${esc(a.target_role === 'all' ? 'All Roles' : a.target_role)}</span>
                  ${sp ? `<span class="badge badge-mint">${esc(sp.name)}</span>` : ''}
                </div>
                ${(a.event_datetime || a.venue_name) ? `
                  <div class="hint">${a.event_datetime ? fmtDateTime(a.event_datetime) : ''}${a.event_datetime && a.venue_name ? ' · ' : ''}${esc(a.venue_name || '')}</div>
                ` : `<div class="hint">${fmtDateTime(a.published_at)}</div>`}
              </div>
            `;
          }).join('')}
        </div>
      ` : '<div class="muted small">No schedule announcements posted for your role yet.</div>'}
    </article>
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
