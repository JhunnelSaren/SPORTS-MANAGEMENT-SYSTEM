/**
 * Sports Management System - Main SPA Application Controller
 * Renders all 11 views, dynamic sport rule forms, live scoring modals,
 * tournament brackets, heat sheets, standings, equipment, and CSV reports.
 */

import {
  SPORT_CATEGORY_LABELS,
  SCORING_TYPE_LABELS,
  ROLE_META,
} from './config.js';
import {
  getActiveAuthContext,
  hasAnyRole,
  signOutAll,
  enterDemoSession,
  initColorSchemeController,
  initModalDismissFallback,
} from './auth.js';
import { createApiClient, resetDemoStore } from './api.js';

// ----------------------------------------------------------------------------
// XSS-Safe Helpers & Formatting
// ----------------------------------------------------------------------------
function esc(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fmtDateTime(iso) {
  if (!iso) return 'TBD';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return esc(iso);
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function toLocalInputValue(dateObj) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${dateObj.getFullYear()}-${pad(dateObj.getMonth() + 1)}-${pad(dateObj.getDate())}T${pad(dateObj.getHours())}:${pad(dateObj.getMinutes())}`;
}

function statusBadgeHtml(status) {
  const s = String(status || '').toLowerCase();
  const map = {
    live: 'badge-live',
    completed: 'badge-success',
    scheduled: 'badge-brand',
    active: 'badge-success',
    available: 'badge-success',
    pending: 'badge-warning',
    checked_out: 'badge-warning',
    maintenance: 'badge-danger',
    postponed: 'badge-warning',
    cancelled: 'badge-danger',
    urgent: 'badge-danger',
    important: 'badge-warning',
    normal: 'badge-neutral',
  };
  return `<span class="badge ${map[s] || 'badge-neutral'}">${esc(status)}</span>`;
}

// ----------------------------------------------------------------------------
// Global App State
// ----------------------------------------------------------------------------
const state = {
  auth: null,
  api: null,
  currentView: 'dashboard',
  tournaments: [],
  sports: [],
  teams: [],
  athletes: [],
  venues: [],
  matches: [],
  equipment: [],
  equipmentLogs: [],
  announcements: [],
  coaches: [],
  filters: {
    sportCategory: 'all',
    sportsSearch: '',
    teamsSportId: '',
    teamsSearch: '',
    athletesSportId: '',
    athletesSearch: '',
    scheduleSportId: '',
    scheduleStatus: '',
    scheduleDisplay: 'list', // 'list' | 'bracket' | 'heats'
    scoringSportId: '',
    standingsSportId: '',
    standingsDivision: '',
  },
};

const viewContainer = document.getElementById('view-container');
const modalEl = document.getElementById('dynamic-modal');
const modalTitleEl = document.getElementById('dynamic-modal-title');
const modalBodyEl = document.getElementById('dynamic-modal-body');

function toast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  container.append(el);
  setTimeout(() => el.remove(), 4500);
}

function openModal(title, bodyHtml, wide = false) {
  modalEl.classList.toggle('modal-wide', wide);
  modalTitleEl.textContent = title;
  modalBodyEl.innerHTML = bodyHtml;
  modalEl.showModal();
  const firstInput = modalBodyEl.querySelector('input, select, textarea');
  if (firstInput) firstInput.focus();
}

function closeModal() {
  if (modalEl.open) modalEl.close();
  modalBodyEl.innerHTML = '';
}

function getSport(id) {
  return state.sports.find((s) => s.id === id) || null;
}

function getTeam(id) {
  return state.teams.find((t) => t.id === id) || null;
}

function getAthlete(id) {
  return state.athletes.find((a) => a.id === id) || null;
}

function getVenue(id) {
  return state.venues.find((v) => v.id === id) || null;
}

function can(...roles) {
  return hasAnyRole(state.auth?.user?.role, roles);
}

// ----------------------------------------------------------------------------
// Data Loader
// ----------------------------------------------------------------------------
async function loadAllData() {
  const [tournaments, sports, teams, athletes, venues, matches, equipment, announcements] =
    await Promise.all([
      state.api.getTournaments(),
      state.api.getSports(),
      state.api.getTeams(),
      state.api.getAthletes(),
      state.api.getVenues(),
      state.api.getMatches(),
      state.api.getEquipment(),
      state.api.getAnnouncements(),
    ]);

  state.tournaments = tournaments || [];
  state.sports = sports || [];
  state.teams = teams || [];
  state.athletes = athletes || [];
  state.venues = venues || [];
  state.matches = matches || [];
  state.equipment = equipment || [];
  state.announcements = announcements || [];

  if (!state.filters.standingsSportId && state.sports.length) {
    state.filters.standingsSportId = state.sports[0].id;
  }

  try {
    state.coaches = await state.api.getProfiles('coach');
  } catch {
    state.coaches = [];
  }

  try {
    state.equipmentLogs = await state.api.getEquipmentLogs();
  } catch {
    state.equipmentLogs = [];
  }

  const activeTournament = state.tournaments.find((t) => t.status === 'active') || state.tournaments[0];
  if (activeTournament) {
    document.getElementById('topbar-tournament').textContent = activeTournament.name;
  }
}

// ----------------------------------------------------------------------------
// View Router
// ----------------------------------------------------------------------------
async function navigateTo(view) {
  state.currentView = view;
  document.querySelectorAll('.nav-item-btn').forEach((btn) => {
    btn.setAttribute('aria-current', btn.dataset.view === view ? 'page' : 'false');
  });

  // Close mobile sidebar drawer if open
  document.getElementById('app-sidebar').classList.remove('open');
  document.getElementById('sidebar-backdrop').classList.remove('open');
  document.getElementById('sidebar-backdrop').hidden = true;
  document.getElementById('mobile-menu-btn').setAttribute('aria-expanded', 'false');

  await renderCurrentView();
}

async function renderCurrentView() {
  const renderers = {
    dashboard: renderDashboardView,
    sports: renderSportsView,
    teams: renderTeamsView,
    athletes: renderAthletesView,
    venues: renderVenuesView,
    schedule: renderScheduleView,
    scoring: renderScoringView,
    standings: renderStandingsView,
    equipment: renderEquipmentView,
    announcements: renderAnnouncementsView,
    reports: renderReportsView,
  };
  const fn = renderers[state.currentView] || renderDashboardView;
  await fn();
}

// ----------------------------------------------------------------------------
// 1. Dashboard Overview
// ----------------------------------------------------------------------------
function renderDashboardView() {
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

function formatScoreSummary(match, sport) {
  const sd = match.score_details || {};
  if (sd.bye) return 'BYE (Auto-Advance)';
  if (!sport) return '';
  if (sport.scoring_type === 'points' && sd.team_a_total !== undefined) {
    return `${sd.team_a_total} - ${sd.team_b_total}`;
  }
  if (sport.scoring_type === 'sets' && sd.sets_won_a !== undefined) {
    const setsList = (sd.sets || []).map((s) => `${s.a}-${s.b}`).join(', ');
    return `Sets ${sd.sets_won_a}-${sd.sets_won_b}${setsList ? ` (${setsList})` : ''}`;
  }
  if (sport.scoring_type === 'rounds' && sd.total_a !== undefined) {
    return `${sd.total_a} - ${sd.total_b} (${sd.decision || 'PTS'})`;
  }
  if (sport.scoring_type === 'match_points') {
    if (sd.format === 'series_maps' && sd.a_maps_won !== undefined) {
      return `Maps ${sd.a_maps_won} - ${sd.b_maps_won}`;
    }
    if (sd.result) return `Result: ${sd.result}`;
  }
  if (['time_asc', 'distance_desc', 'judged_score'].includes(sport.scoring_type)) {
    const entries = sd.entries || [];
    const leader = entries.find((e) => e.placement === 1);
    return leader ? `1st: ${leader.name} (${leader.result_display})` : `${match.participants?.length || entries.length} entries`;
  }
  return 'Awaiting score';
}

function renderMatchCompactRow(m) {
  const sport = getSport(m.sport_id);
  const venue = getVenue(m.venue_id);
  const teamA = getTeam(m.team_a_id);
  const teamB = getTeam(m.team_b_id);
  const label = m.match_format === 'heat_race'
    ? `${esc(sport?.name || '')} · ${esc(m.division)} (${esc(m.bracket_slot || 'Heat')})`
    : `${esc(teamA?.name || 'TBD')} vs ${esc(teamB?.name || 'TBD')}`;
  const scoreText = formatScoreSummary(m, sport);

  return `
    <div style="display:flex; justify-content:space-between; align-items:center; gap:0.75rem; padding:0.65rem 0; border-block-end:1px solid var(--border); flex-wrap:wrap;">
      <div>
        <div style="font-weight:600;">${label}</div>
        <div class="hint">${esc(sport?.name || '')} · ${esc(m.division)} · ${esc(venue?.name || 'TBD')} · ${fmtDateTime(m.scheduled_start)}</div>
      </div>
      <div style="display:flex; align-items:center; gap:0.5rem;">
        <span class="small tabular-nums" style="font-weight:600;">${esc(scoreText)}</span>
        ${statusBadgeHtml(m.status)}
        ${can('admin', 'scorekeeper') ? `<button type="button" class="btn btn-secondary btn-sm" data-action="open-score-modal" data-match-id="${esc(m.id)}">Score</button>` : ''}
      </div>
    </div>
  `;
}

// ----------------------------------------------------------------------------
// 2. Sports Catalog & Dynamic "+ Add New Sport"
// ----------------------------------------------------------------------------
function renderSportsView() {
  const q = state.filters.sportsSearch.toLowerCase();
  const cat = state.filters.sportCategory;
  const filtered = state.sports.filter((s) => {
    const matchCat = cat === 'all' || s.category === cat;
    const matchText = !q || s.name.toLowerCase().includes(q) || s.scoring_type.toLowerCase().includes(q);
    return matchCat && matchText;
  });

  viewContainer.innerHTML = `
    <div class="view-header">
      <div>
        <h1>Dynamic Sports Catalog</h1>
        <p class="muted">4 universal sport models powering rosters, scoring forms, and standings automatically.</p>
      </div>
      ${can('admin') ? '<button type="button" class="btn btn-primary" data-action="open-add-sport">+ Add New Sport</button>' : ''}
    </div>

    <div class="toolbar">
      <search>
        <label for="sports-search" class="visually-hidden">Search sports</label>
        <input type="search" id="sports-search" placeholder="Search sports or scoring type..." value="${esc(state.filters.sportsSearch)}">
      </search>
      <div class="toolbar" role="group" aria-label="Filter by sport category">
        <button type="button" class="btn btn-sm ${cat === 'all' ? 'btn-primary' : 'btn-secondary'}" data-sport-cat="all">All (${state.sports.length})</button>
        ${Object.entries(SPORT_CATEGORY_LABELS).map(([k, label]) => `
          <button type="button" class="btn btn-sm ${cat === k ? 'btn-primary' : 'btn-secondary'}" data-sport-cat="${esc(k)}">${esc(label)}</button>
        `).join('')}
      </div>
    </div>

    <div class="card-grid">
      ${filtered.map((s) => `
        <article class="card">
          <div class="card-header-row">
            <div>
              <h2 style="margin:0; font-size:1.05rem;">${esc(s.name)}</h2>
              <span class="hint">${esc(SPORT_CATEGORY_LABELS[s.category] || s.category)}</span>
            </div>
            <span class="badge badge-brand">${esc(s.scoring_type)}</span>
          </div>
          <div class="small">
            <strong>Participant Model:</strong> ${esc(s.participant_type)} ·
            <strong>Roster:</strong> <span class="tabular-nums">${esc(s.min_players)}–${esc(s.max_players)}</span> players
          </div>
          <div class="small muted">
            <strong>Scoring:</strong> ${esc(SCORING_TYPE_LABELS[s.scoring_type] || s.scoring_type)}
          </div>
          <div style="display:flex; gap:0.35rem; flex-wrap:wrap;">
            ${(s.divisions || []).slice(0, 5).map((d) => `<span class="badge badge-neutral">${esc(d)}</span>`).join('')}
            ${(s.divisions || []).length > 5 ? `<span class="badge badge-neutral">+${s.divisions.length - 5} more</span>` : ''}
          </div>
        </article>
      `).join('')}
    </div>
  `;

  document.getElementById('sports-search').addEventListener('input', (e) => {
    state.filters.sportsSearch = e.target.value;
    renderSportsView();
  });
}

function openAddSportModal() {
  openModal('Add New Sport to Rules Engine', `
    <form id="add-sport-form">
      <div class="form-grid-2">
        <div class="field">
          <label for="sp-name">Sport Name *</label>
          <input type="text" id="sp-name" name="name" placeholder="e.g. Pickleball" required>
        </div>
        <div class="field">
          <label for="sp-cat">Universal Category *</label>
          <select id="sp-cat" name="category" required>
            ${Object.entries(SPORT_CATEGORY_LABELS).map(([k, v]) => `<option value="${esc(k)}">${esc(v)}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label for="sp-part">Participant Type *</label>
          <select id="sp-part" name="participant_type" required>
            <option value="team">Team</option>
            <option value="individual">Individual</option>
            <option value="doubles">Doubles / Pair</option>
          </select>
        </div>
        <div class="field">
          <label for="sp-score">Scoring Type *</label>
          <select id="sp-score" name="scoring_type" required>
            ${Object.entries(SCORING_TYPE_LABELS).map(([k, v]) => `<option value="${esc(k)}">${esc(v)} (${esc(k)})</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label for="sp-min">Min Players *</label>
          <input type="number" id="sp-min" name="min_players" min="1" max="100" value="1" required>
        </div>
        <div class="field">
          <label for="sp-max">Max Players *</label>
          <input type="number" id="sp-max" name="max_players" min="1" max="100" value="2" required>
        </div>
      </div>

      <div class="field">
        <label for="sp-divs">Divisions (comma-separated)</label>
        <input type="text" id="sp-divs" name="divisions" value="Men's, Women's, Mixed">
      </div>

      <div class="form-grid-2">
        <div class="field">
          <label for="sp-periods">Periods / Best-Of Sets / Rounds</label>
          <input type="number" id="sp-periods" name="rule_count" min="1" max="20" value="3">
        </div>
        <div class="field">
          <label for="sp-winpts">Standings Points per Win</label>
          <input type="number" id="sp-winpts" name="win_points" min="0" step="0.5" value="2">
        </div>
      </div>

      <div class="checkbox-row">
        <input type="checkbox" id="sp-draw" name="allow_draw">
        <label for="sp-draw">Allow Draws / Ties in Completed Matches</label>
      </div>

      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" data-action="close-modal">Cancel</button>
        <button type="submit" class="btn btn-primary">Save Sport</button>
      </div>
    </form>
  `);

  document.getElementById('add-sport-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    const minP = Number(f.min_players.value);
    const maxP = Number(f.max_players.value);
    if (maxP < minP) {
      toast('Max players must be greater than or equal to min players.', 'error');
      return;
    }
    const scoring = f.scoring_type.value;
    const ruleCount = Number(f.rule_count.value || 3);
    const rules = {
      win_points: Number(f.win_points.value || 2),
      loss_points: 0,
      allow_draw: f.allow_draw.checked,
      draw_points: f.allow_draw.checked ? 1 : 0,
    };
    if (scoring === 'points') rules.periods = ruleCount;
    if (scoring === 'sets') { rules.best_of_sets = ruleCount; rules.points_per_set = 11; rules.win_by = 2; }
    if (scoring === 'rounds') rules.rounds = ruleCount;

    try {
      await state.api.createSport({
        name: f.name.value.trim(),
        category: f.category.value,
        participant_type: f.participant_type.value,
        scoring_type: scoring,
        min_players: minP,
        max_players: maxP,
        divisions: f.divisions.value.split(',').map((d) => d.trim()).filter(Boolean),
        rules_config: rules,
      });
      toast('New sport added to dynamic catalog!', 'success');
      closeModal();
      await loadAllData();
      renderSportsView();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

// ----------------------------------------------------------------------------
// 3. Teams & Rosters View
// ----------------------------------------------------------------------------
function renderTeamsView() {
  const sportFilter = state.filters.teamsSportId;
  const q = state.filters.teamsSearch.toLowerCase();
  const filtered = state.teams.filter((t) => {
    const okSport = !sportFilter || t.sport_id === sportFilter;
    const okSearch = !q || t.name.toLowerCase().includes(q) || (t.division || '').toLowerCase().includes(q);
    return okSport && okSearch;
  });

  viewContainer.innerHTML = `
    <div class="view-header">
      <div>
        <h1>Teams &amp; Roster Management</h1>
        <p class="muted">Enforces sport min/max player rules and prevents duplicate tournament registrations.</p>
      </div>
      ${can('admin', 'coach') ? '<button type="button" class="btn btn-primary" data-action="open-add-team">+ Create Team</button>' : ''}
    </div>

    <div class="toolbar">
      <search>
        <label for="teams-search" class="visually-hidden">Search teams</label>
        <input type="search" id="teams-search" placeholder="Search team or division..." value="${esc(state.filters.teamsSearch)}">
      </search>
      <select id="teams-sport-filter" aria-label="Filter teams by sport" style="max-inline-size:260px;">
        <option value="">All Sports</option>
        ${state.sports.map((s) => `<option value="${esc(s.id)}" ${sportFilter === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
      </select>
    </div>

    <div class="card-grid">
      ${filtered.length ? filtered.map((t) => {
        const sp = getSport(t.sport_id);
        const minP = sp?.min_players || 1;
        const maxP = sp?.max_players || 1;
        const count = Number(t.roster_count || 0);
        const pct = Math.min(100, Math.round((count / Math.max(minP, 1)) * 100));
        const ready = count >= minP;
        return `
          <article class="card">
            <div class="card-header-row">
              <div style="display:flex; align-items:center; gap:0.75rem;">
                ${t.logo_url
                  ? `<img class="avatar" src="${esc(t.logo_url)}" alt="${esc(t.name)} logo" width="48" height="48">`
                  : `<div class="avatar" aria-hidden="true">${esc((t.short_code || t.name.slice(0, 2)).toUpperCase())}</div>`}
                <div>
                  <h2 style="margin:0; font-size:1.05rem;">${esc(t.name)}</h2>
                  <span class="hint">${esc(sp?.name || 'Sport')} · ${esc(t.division)}</span>
                </div>
              </div>
              ${statusBadgeHtml(t.status)}
            </div>

            <div>
              <div style="display:flex; justify-content:space-between; font-size:0.85rem; margin-block-end:0.35rem;">
                <span>Roster Readiness</span>
                <strong class="tabular-nums">${count} / ${minP} min (max ${maxP})</strong>
              </div>
              <div class="progress-track" aria-hidden="true">
                <div class="progress-fill ${ready ? 'ready' : ''}" style="inline-size:${pct}%;"></div>
              </div>
            </div>

            <div class="card-actions">
              <button type="button" class="btn btn-secondary btn-sm" data-action="open-roster-modal" data-team-id="${esc(t.id)}">
                ${can('admin', 'coach') ? 'Manage Roster' : 'View Roster'}
              </button>
            </div>
          </article>
        `;
      }).join('') : '<div class="card"><p class="muted">No teams match the current filters.</p></div>'}
    </div>
  `;

  document.getElementById('teams-search').addEventListener('input', (e) => {
    state.filters.teamsSearch = e.target.value;
    renderTeamsView();
  });
  document.getElementById('teams-sport-filter').addEventListener('change', (e) => {
    state.filters.teamsSportId = e.target.value;
    renderTeamsView();
  });
}

function openCreateTeamModal() {
  const defaultTournament = state.tournaments[0];
  const defaultSport = state.sports[0];

  openModal('Create Team / Entry', `
    <form id="create-team-form">
      <div class="form-grid-2">
        <div class="field">
          <label for="tm-tournament">Tournament *</label>
          <select id="tm-tournament" name="tournament_id" required>
            ${state.tournaments.map((t) => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label for="tm-sport">Sport *</label>
          <select id="tm-sport" name="sport_id" required>
            ${state.sports.map((s) => `<option value="${esc(s.id)}">${esc(s.name)} (${s.min_players}-${s.max_players} players)</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label for="tm-name">Team / Competitor Name *</label>
          <input type="text" id="tm-name" name="name" required placeholder="e.g. Phoenix Strikers">
        </div>
        <div class="field">
          <label for="tm-code">Short Code</label>
          <input type="text" id="tm-code" name="short_code" maxlength="8" placeholder="PHX">
        </div>
        <div class="field">
          <label for="tm-div">Division *</label>
          <select id="tm-div" name="division" required></select>
        </div>
        <div class="field">
          <label for="tm-coach">Assigned Coach</label>
          <select id="tm-coach" name="coach_id">
            <option value="">Unassigned / Current Coach</option>
            ${state.coaches.map((c) => `<option value="${esc(c.id)}">${esc(c.full_name)} (${esc(c.email)})</option>`).join('')}
          </select>
        </div>
      </div>

      <div class="form-grid-2">
        <div class="field">
          <label for="tm-logo-url">Team Logo URL (Optional)</label>
          <input type="url" id="tm-logo-url" name="logo_url" placeholder="https://...">
        </div>
        <div class="field">
          <label for="tm-logo-file">Or Upload Team Logo</label>
          <input type="file" id="tm-logo-file" accept="image/*">
        </div>
      </div>

      <div class="field">
        <label for="tm-athletes">Initial Eligible Athletes (Hold Ctrl/Cmd to multi-select)</label>
        <select id="tm-athletes" name="athlete_ids" multiple size="5">
          ${state.athletes.filter((a) => a.is_eligible).map((a) => `<option value="${esc(a.id)}">${esc(a.full_name)}${a.jersey_number != null ? ` (#${a.jersey_number})` : ''}</option>`).join('')}
        </select>
        <span id="tm-roster-hint" class="hint"></span>
      </div>

      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" data-action="close-modal">Cancel</button>
        <button type="submit" class="btn btn-primary">Create Team</button>
      </div>
    </form>
  `);

  const sportSelect = document.getElementById('tm-sport');
  const divSelect = document.getElementById('tm-div');
  const hintEl = document.getElementById('tm-roster-hint');

  const syncSportDivs = () => {
    const sp = getSport(sportSelect.value) || defaultSport;
    const divs = sp?.divisions?.length ? sp.divisions : ['Open'];
    divSelect.innerHTML = divs.map((d) => `<option value="${esc(d)}">${esc(d)}</option>`).join('');
    hintEl.textContent = sp
      ? `Rule: ${sp.name} requires ${sp.min_players}–${sp.max_players} active players. Teams created with fewer than ${sp.min_players} start as 'pending' until roster is filled.`
      : '';
  };
  sportSelect.addEventListener('change', syncSportDivs);
  syncSportDivs();

  document.getElementById('create-team-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    let logoUrl = f.logo_url.value.trim() || null;
    const fileInput = document.getElementById('tm-logo-file');
    try {
      if (fileInput.files?.[0]) {
        logoUrl = await state.api.uploadMedia(fileInput.files[0], 'team-logos');
      }
      const selectedAthletes = Array.from(document.getElementById('tm-athletes').selectedOptions).map((o) => o.value);
      await state.api.createTeam({
        tournament_id: f.tournament_id.value || defaultTournament?.id,
        sport_id: f.sport_id.value,
        name: f.name.value.trim(),
        short_code: f.short_code.value.trim() || null,
        division: f.division.value,
        coach_id: f.coach_id.value || null,
        logo_url: logoUrl,
        athlete_ids: selectedAthletes,
      });
      toast('Team created successfully!', 'success');
      closeModal();
      await loadAllData();
      renderTeamsView();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

async function openRosterModal(teamId) {
  try {
    const data = await state.api.getTeamRoster(teamId);
    const { team, sport, min_players, max_players, roster_count, roster_ready, members } = data;
    const memberIds = new Set(members.map((m) => m.athlete_id));
    const availableAthletes = state.athletes.filter((a) => a.is_eligible && !memberIds.has(a.id));

    openModal(`Roster: ${team.name}`, `
      <div class="status-banner ${roster_ready ? 'success' : ''}">
        <strong>${esc(sport.name)} (${esc(team.division)})</strong> ·
        Active Players: <strong class="tabular-nums">${roster_count}</strong> / Min ${min_players} · Max ${max_players}
        ${roster_ready ? '— Ready for scheduling' : `— Needs ${min_players - roster_count} more player(s)`}
      </div>

      ${can('admin', 'coach') ? `
        <form id="add-roster-form" style="margin-block-end: 1rem;">
          <div class="form-grid-2">
            <div class="field">
              <label for="rst-athlete">Add Eligible Athlete</label>
              <select id="rst-athlete" name="athlete_id" required>
                <option value="">Choose an athlete...</option>
                ${availableAthletes.map((a) => `<option value="${esc(a.id)}">${esc(a.full_name)} ${a.medical_clearance ? '(Cleared)' : '(Med Pending)'}</option>`).join('')}
              </select>
            </div>
            <div class="field">
              <label for="rst-role">Role / Position</label>
              <input type="text" id="rst-role" name="role_in_team" value="Player">
            </div>
          </div>
          <button type="submit" class="btn btn-primary btn-sm" ${roster_count >= max_players ? 'disabled' : ''}>+ Add to Roster</button>
        </form>
      ` : ''}

      <div tabindex="0" role="region" aria-labelledby="roster-table-cap" class="table-wrapper">
        <table class="responsive-stack">
          <caption id="roster-table-cap">Current Active Roster</caption>
          <thead>
            <tr><th>Athlete</th><th>Jersey</th><th>Role</th><th>Medical</th>${can('admin', 'coach') ? '<th>Action</th>' : ''}</tr>
          </thead>
          <tbody>
            ${members.length ? members.map((m) => `
              <tr>
                <th>${esc(m.athlete?.full_name || m.athlete_id)}</th>
                <td data-label="Jersey" class="tabular-nums">${esc(m.jersey_number ?? m.athlete?.jersey_number ?? '-')}</td>
                <td data-label="Role">${esc(m.role_in_team || 'Player')}</td>
                <td data-label="Medical">${m.athlete?.medical_clearance ? '<span class="badge badge-success">Cleared</span>' : '<span class="badge badge-warning">Pending</span>'}</td>
                ${can('admin', 'coach') ? `
                  <td data-label="Action">
                    <button type="button" class="btn btn-danger btn-sm" data-remove-athlete="${esc(m.athlete_id)}">Remove</button>
                  </td>
                ` : ''}
              </tr>
            `).join('') : '<tr><td colspan="5" class="muted">No athletes assigned yet.</td></tr>'}
          </tbody>
        </table>
      </div>
    `, true);

    const addForm = document.getElementById('add-roster-form');
    if (addForm) {
      addForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          await state.api.addRosterMember(teamId, {
            athlete_id: addForm.athlete_id.value,
            role_in_team: addForm.role_in_team.value.trim() || 'Player',
          });
          toast('Athlete added to roster!', 'success');
          await loadAllData();
          await openRosterModal(teamId);
          if (state.currentView === 'teams') renderTeamsView();
        } catch (err) {
          toast(err.message, 'error');
        }
      });
    }

    modalBodyEl.querySelectorAll('[data-remove-athlete]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await state.api.removeRosterMember(teamId, btn.dataset.removeAthlete);
          toast('Athlete removed from roster.', 'info');
          await loadAllData();
          await openRosterModal(teamId);
          if (state.currentView === 'teams') renderTeamsView();
        } catch (err) {
          toast(err.message, 'error');
        }
      });
    });
  } catch (err) {
    toast(err.message, 'error');
  }
}

// ----------------------------------------------------------------------------
// 4. Athletes View (CRUD + Medical Clearance Toggle + Photo Upload)
// ----------------------------------------------------------------------------
function renderAthletesView() {
  const spFilter = state.filters.athletesSportId;
  const q = state.filters.athletesSearch.toLowerCase();
  const filtered = state.athletes.filter((a) => {
    const okSport = !spFilter || a.primary_sport_id === spFilter;
    const okSearch = !q || a.full_name.toLowerCase().includes(q) || (a.position || '').toLowerCase().includes(q);
    return okSport && okSearch;
  });

  viewContainer.innerHTML = `
    <div class="view-header">
      <div>
        <h1>Athletes &amp; Eligibility Directory</h1>
        <p class="muted">Manage jerseys, positions, medical clearances, eligibility, and Supabase Storage photos.</p>
      </div>
      <div class="toolbar">
        <button type="button" class="btn btn-secondary" data-action="export-athletes-csv">Export CSV</button>
        ${can('admin', 'coach') ? '<button type="button" class="btn btn-primary" data-action="open-add-athlete">+ Register Athlete</button>' : ''}
      </div>
    </div>

    <div class="toolbar">
      <search>
        <label for="athletes-search" class="visually-hidden">Search athletes</label>
        <input type="search" id="athletes-search" placeholder="Search athlete name or position..." value="${esc(state.filters.athletesSearch)}">
      </search>
      <select id="athletes-sport-filter" aria-label="Filter athletes by sport" style="max-inline-size:260px;">
        <option value="">All Sports</option>
        ${state.sports.map((s) => `<option value="${esc(s.id)}" ${spFilter === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
      </select>
    </div>

    <div tabindex="0" role="region" aria-labelledby="athletes-cap" class="table-wrapper">
      <table class="responsive-stack">
        <caption id="athletes-cap">Registered Athletes (${filtered.length})</caption>
        <thead>
          <tr>
            <th>Athlete</th>
            <th>Jersey #</th>
            <th>Primary Sport / Division</th>
            <th>Position</th>
            <th>Medical Clearance</th>
            <th>Eligibility</th>
            ${can('admin', 'coach') ? '<th>Actions</th>' : ''}
          </tr>
        </thead>
        <tbody>
          ${filtered.length ? filtered.map((a) => {
            const sp = getSport(a.primary_sport_id);
            const initials = a.full_name.split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase();
            return `
              <tr>
                <th>
                  <div style="display:flex; align-items:center; gap:0.65rem;">
                    ${a.photo_url
                      ? `<img class="avatar" src="${esc(a.photo_url)}" alt="${esc(a.full_name)}" width="40" height="40" style="inline-size:40px; block-size:40px;">`
                      : `<div class="avatar" style="inline-size:40px; block-size:40px; font-size:0.8rem;" aria-hidden="true">${esc(initials)}</div>`}
                    <div>
                      <div>${esc(a.full_name)}</div>
                      <div class="hint">${esc(a.email || '')}</div>
                    </div>
                  </div>
                </th>
                <td data-label="Jersey #" class="tabular-nums">${a.jersey_number != null ? `#${esc(a.jersey_number)}` : '-'}</td>
                <td data-label="Sport">${esc(sp?.name || 'Unassigned')}<br><span class="hint">${esc(a.division || '')}</span></td>
                <td data-label="Position">${esc(a.position || '-')}</td>
                <td data-label="Medical">
                  ${can('admin', 'coach')
                    ? `<button type="button" class="btn btn-sm ${a.medical_clearance ? 'btn-accent' : 'btn-secondary'}" data-action="toggle-medical" data-athlete-id="${esc(a.id)}">${a.medical_clearance ? 'Cleared' : 'Pending'}</button>`
                    : (a.medical_clearance ? '<span class="badge badge-success">Cleared</span>' : '<span class="badge badge-warning">Pending</span>')}
                </td>
                <td data-label="Eligible">
                  ${a.is_eligible ? '<span class="badge badge-success">Eligible</span>' : '<span class="badge badge-danger">Ineligible</span>'}
                </td>
                ${can('admin', 'coach') ? `
                  <td data-label="Actions">
                    <div style="display:flex; gap:0.35rem;">
                      <button type="button" class="btn btn-secondary btn-sm" data-action="open-edit-athlete" data-athlete-id="${esc(a.id)}">Edit</button>
                      ${can('admin') ? `<button type="button" class="btn btn-danger btn-sm" data-action="delete-athlete" data-athlete-id="${esc(a.id)}">Del</button>` : ''}
                    </div>
                  </td>
                ` : ''}
              </tr>
            `;
          }).join('') : '<tr><td colspan="7" class="muted">No athletes found.</td></tr>'}
        </tbody>
      </table>
    </div>
  `;

  document.getElementById('athletes-search').addEventListener('input', (e) => {
    state.filters.athletesSearch = e.target.value;
    renderAthletesView();
  });
  document.getElementById('athletes-sport-filter').addEventListener('change', (e) => {
    state.filters.athletesSportId = e.target.value;
    renderAthletesView();
  });
}

function openAthleteModal(existing = null) {
  const isEdit = Boolean(existing);
  openModal(isEdit ? `Edit Athlete: ${existing.full_name}` : 'Register New Athlete', `
    <form id="athlete-form">
      <div class="form-grid-2">
        <div class="field">
          <label for="ath-name">Full Name *</label>
          <input type="text" id="ath-name" name="full_name" required value="${esc(existing?.full_name || '')}">
        </div>
        <div class="field">
          <label for="ath-email">Email</label>
          <input type="email" id="ath-email" name="email" value="${esc(existing?.email || '')}">
        </div>
        <div class="field">
          <label for="ath-jersey">Jersey Number</label>
          <input type="number" id="ath-jersey" name="jersey_number" min="0" max="999" value="${existing?.jersey_number ?? ''}">
        </div>
        <div class="field">
          <label for="ath-pos">Position / Specialty</label>
          <input type="text" id="ath-pos" name="position" placeholder="e.g. Point Guard, Sprinter" value="${esc(existing?.position || '')}">
        </div>
        <div class="field">
          <label for="ath-sport">Primary Sport</label>
          <select id="ath-sport" name="primary_sport_id">
            <option value="">Select sport...</option>
            ${state.sports.map((s) => `<option value="${esc(s.id)}" ${existing?.primary_sport_id === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label for="ath-div">Division</label>
          <input type="text" id="ath-div" name="division" list="ath-div-list" value="${esc(existing?.division || '')}">
          <datalist id="ath-div-list"></datalist>
        </div>
      </div>

      <div class="form-grid-2">
        <div class="field">
          <label for="ath-photo-url">Photo URL (Optional)</label>
          <input type="url" id="ath-photo-url" name="photo_url" placeholder="https://..." value="${esc(existing?.photo_url || '')}">
        </div>
        <div class="field">
          <label for="ath-photo-file">Or Upload Player Photo</label>
          <input type="file" id="ath-photo-file" accept="image/*">
        </div>
      </div>

      <div class="form-grid-2">
        <div class="checkbox-row">
          <input type="checkbox" id="ath-med" name="medical_clearance" ${existing?.medical_clearance ? 'checked' : ''}>
          <label for="ath-med">Medical Clearance Verified</label>
        </div>
        <div class="checkbox-row">
          <input type="checkbox" id="ath-elig" name="is_eligible" ${existing?.is_eligible ?? true ? 'checked' : ''}>
          <label for="ath-elig">Tournament Eligible</label>
        </div>
      </div>

      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" data-action="close-modal">Cancel</button>
        <button type="submit" class="btn btn-primary">${isEdit ? 'Save Changes' : 'Register Athlete'}</button>
      </div>
    </form>
  `);

  const spSelect = document.getElementById('ath-sport');
  const dl = document.getElementById('ath-div-list');
  const syncDivDatalist = () => {
    const sp = getSport(spSelect.value);
    dl.innerHTML = (sp?.divisions || []).map((d) => `<option value="${esc(d)}"></option>`).join('');
  };
  spSelect.addEventListener('change', syncDivDatalist);
  syncDivDatalist();

  document.getElementById('athlete-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    let photoUrl = f.photo_url.value.trim() || null;
    const fileInput = document.getElementById('ath-photo-file');
    try {
      if (fileInput.files?.[0]) {
        photoUrl = await state.api.uploadMedia(fileInput.files[0], 'athlete-photos');
      }
      const payload = {
        full_name: f.full_name.value.trim(),
        email: f.email.value.trim() || null,
        jersey_number: f.jersey_number.value !== '' ? Number(f.jersey_number.value) : null,
        position: f.position.value.trim() || null,
        primary_sport_id: f.primary_sport_id.value || null,
        division: f.division.value.trim() || null,
        photo_url: photoUrl,
        medical_clearance: f.medical_clearance.checked,
        is_eligible: f.is_eligible.checked,
      };
      if (isEdit) {
        await state.api.updateAthlete(existing.id, payload);
        toast('Athlete updated.', 'success');
      } else {
        await state.api.createAthlete(payload);
        toast('Athlete registered!', 'success');
      }
      closeModal();
      await loadAllData();
      renderAthletesView();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

// ----------------------------------------------------------------------------
// 5. Venues View
// ----------------------------------------------------------------------------
function renderVenuesView() {
  viewContainer.innerHTML = `
    <div class="view-header">
      <div>
        <h1>Venues &amp; Facility Bookings</h1>
        <p class="muted">Courts, ovals, pools, combat pavilions, and arenas protected against double-booking.</p>
      </div>
      ${can('admin') ? '<button type="button" class="btn btn-primary" data-action="open-add-venue">+ Add Venue</button>' : ''}
    </div>

    <div class="card-grid">
      ${state.venues.map((v) => {
        const bookedCount = state.matches.filter((m) => m.venue_id === v.id && m.status !== 'cancelled').length;
        return `
          <article class="card">
            <div class="card-header-row">
              <div>
                <h2 style="margin:0; font-size:1.05rem;">${esc(v.name)}</h2>
                <span class="hint">${esc(v.venue_type)} · ${esc(v.location)}</span>
              </div>
              ${statusBadgeHtml(v.status)}
            </div>
            <div class="small">
              <strong>Capacity:</strong> <span class="tabular-nums">${esc(v.capacity)}</span> ·
              <strong>Scheduled Events:</strong> <span class="tabular-nums">${bookedCount}</span>
            </div>
            <div style="display:flex; gap:0.35rem; flex-wrap:wrap;">
              ${(v.supported_sports || []).map((s) => `<span class="badge badge-neutral">${esc(s)}</span>`).join('')}
            </div>
            ${can('admin') ? `
              <div class="card-actions">
                <button type="button" class="btn btn-secondary btn-sm" data-action="toggle-venue-status" data-venue-id="${esc(v.id)}">
                  Set ${v.status === 'available' ? 'Maintenance' : 'Available'}
                </button>
              </div>
            ` : ''}
          </article>
        `;
      }).join('')}
    </div>
  `;
}

function openAddVenueModal() {
  openModal('Add Sports Venue / Facility', `
    <form id="add-venue-form">
      <div class="form-grid-2">
        <div class="field">
          <label for="vn-name">Venue Name *</label>
          <input type="text" id="vn-name" name="name" required placeholder="e.g. Court B Annex">
        </div>
        <div class="field">
          <label for="vn-type">Facility Type *</label>
          <input type="text" id="vn-type" name="venue_type" required placeholder="e.g. Indoor Court">
        </div>
        <div class="field">
          <label for="vn-loc">Location *</label>
          <input type="text" id="vn-loc" name="location" required placeholder="West Athletic Complex">
        </div>
        <div class="field">
          <label for="vn-cap">Spectator Capacity</label>
          <input type="number" id="vn-cap" name="capacity" min="0" value="500">
        </div>
      </div>
      <div class="field">
        <label for="vn-sports">Supported Sports (comma-separated)</label>
        <input type="text" id="vn-sports" name="supported_sports" placeholder="Basketball, Volleyball, Badminton">
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" data-action="close-modal">Cancel</button>
        <button type="submit" class="btn btn-primary">Save Venue</button>
      </div>
    </form>
  `);

  document.getElementById('add-venue-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    try {
      await state.api.createVenue({
        name: f.name.value.trim(),
        venue_type: f.venue_type.value.trim(),
        location: f.location.value.trim(),
        capacity: Number(f.capacity.value || 100),
        supported_sports: f.supported_sports.value.split(',').map((s) => s.trim()).filter(Boolean),
        status: 'available',
      });
      toast('Venue added!', 'success');
      closeModal();
      await loadAllData();
      renderVenuesView();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

// ----------------------------------------------------------------------------
// 6. Schedule, Brackets & Heat Sheets
// ----------------------------------------------------------------------------
function renderScheduleView() {
  const spFilter = state.filters.scheduleSportId;
  const stFilter = state.filters.scheduleStatus;
  const display = state.filters.scheduleDisplay;

  const filtered = state.matches.filter((m) => {
    const okSp = !spFilter || m.sport_id === spFilter;
    const okSt = !stFilter || m.status === stFilter;
    return okSp && okSt;
  });

  let contentHtml = '';
  if (display === 'bracket') {
    contentHtml = renderBracketTree(filtered);
  } else if (display === 'heats') {
    contentHtml = renderHeatSheets(filtered);
  } else {
    contentHtml = renderScheduleTable(filtered);
  }

  viewContainer.innerHTML = `
    <div class="view-header">
      <div>
        <h1>Schedule, Brackets &amp; Heats</h1>
        <p class="muted">Manual scheduling with venue/team conflict detection plus automated Round-Robin, Elimination &amp; Heat generators.</p>
      </div>
      ${can('admin') ? `
        <div class="toolbar">
          <button type="button" class="btn btn-secondary" data-action="open-schedule-match">+ Schedule Match</button>
          <button type="button" class="btn btn-primary" data-action="open-generate-modal">Auto-Generate Fixtures</button>
        </div>
      ` : ''}
    </div>

    <div class="toolbar">
      <div class="theme-switcher" role="group" aria-label="Schedule display mode">
        <button type="button" data-sched-mode="list" aria-pressed="${display === 'list'}">Schedule Table</button>
        <button type="button" data-sched-mode="bracket" aria-pressed="${display === 'bracket'}">Bracket Tree</button>
        <button type="button" data-sched-mode="heats" aria-pressed="${display === 'heats'}">Heat Sheets</button>
      </div>

      <select id="sched-sport-filter" aria-label="Filter matches by sport" style="max-inline-size:240px;">
        <option value="">All Sports</option>
        ${state.sports.map((s) => `<option value="${esc(s.id)}" ${spFilter === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
      </select>

      <select id="sched-status-filter" aria-label="Filter matches by status" style="max-inline-size:180px;">
        <option value="">All Statuses</option>
        <option value="scheduled" ${stFilter === 'scheduled' ? 'selected' : ''}>Scheduled</option>
        <option value="live" ${stFilter === 'live' ? 'selected' : ''}>Live</option>
        <option value="completed" ${stFilter === 'completed' ? 'selected' : ''}>Completed</option>
      </select>
    </div>

    ${contentHtml}
  `;

  document.getElementById('sched-sport-filter').addEventListener('change', (e) => {
    state.filters.scheduleSportId = e.target.value;
    renderScheduleView();
  });
  document.getElementById('sched-status-filter').addEventListener('change', (e) => {
    state.filters.scheduleStatus = e.target.value;
    renderScheduleView();
  });
}

function renderScheduleTable(matches) {
  return `
    <div tabindex="0" role="region" aria-labelledby="sched-cap" class="table-wrapper">
      <table class="responsive-stack">
        <caption id="sched-cap">Tournament Fixtures (${matches.length})</caption>
        <thead>
          <tr>
            <th>Slot</th>
            <th>Sport &amp; Division</th>
            <th>Matchup / Heat</th>
            <th>Venue</th>
            <th>Start Time</th>
            <th>Result / Summary</th>
            <th>Status</th>
            ${can('admin', 'scorekeeper') ? '<th>Actions</th>' : ''}
          </tr>
        </thead>
        <tbody>
          ${matches.length ? matches.map((m) => {
            const sp = getSport(m.sport_id);
            const vn = getVenue(m.venue_id);
            const tA = getTeam(m.team_a_id);
            const tB = getTeam(m.team_b_id);
            const matchup = m.match_format === 'heat_race'
              ? `Multi-Lane Heat (${m.participants?.length || m.score_details?.entries?.length || 0} lanes)`
              : `${esc(tA?.name || 'TBD')} vs ${esc(tB?.name || 'TBD')}`;
            return `
              <tr>
                <th>${esc(m.bracket_slot || `R${m.round_number}-M${m.match_number}`)}</th>
                <td data-label="Sport">${esc(sp?.name || '')}<br><span class="hint">${esc(m.division)}</span></td>
                <td data-label="Matchup">${matchup}</td>
                <td data-label="Venue">${esc(vn?.name || 'Unassigned')}</td>
                <td data-label="Start" class="tabular-nums">${fmtDateTime(m.scheduled_start)}</td>
                <td data-label="Score" class="tabular-nums">${esc(formatScoreSummary(m, sp))}</td>
                <td data-label="Status">${statusBadgeHtml(m.status)}</td>
                ${can('admin', 'scorekeeper') ? `
                  <td data-label="Actions">
                    <button type="button" class="btn btn-secondary btn-sm" data-action="open-score-modal" data-match-id="${esc(m.id)}">Score</button>
                  </td>
                ` : ''}
              </tr>
            `;
          }).join('') : '<tr><td colspan="8" class="muted">No fixtures match these filters.</td></tr>'}
        </tbody>
      </table>
    </div>
  `;
}

function renderBracketTree(matches) {
  const elimMatches = matches.filter((m) => m.match_format === 'single_elimination');
  if (!elimMatches.length) {
    return '<div class="card"><p class="muted">No Single-Elimination bracket matches found for the selected filter. Use "Auto-Generate Fixtures" to build a bracket tree.</p></div>';
  }

  const byRound = new Map();
  elimMatches.forEach((m) => {
    const r = Number(m.round_number || 1);
    if (!byRound.has(r)) byRound.set(r, []);
    byRound.get(r).push(m);
  });
  const sortedRounds = Array.from(byRound.keys()).sort((a, b) => a - b);

  return `
    <div class="card">
      <div class="bracket-scroll">
        <div class="bracket-grid">
          ${sortedRounds.map((rNum) => {
            const list = byRound.get(rNum).sort((a, b) => a.match_number - b.match_number);
            return `
              <section class="bracket-round" aria-label="Round ${rNum}">
                <div class="bracket-round-title">Round ${rNum}</div>
                <div class="bracket-matches">
                  ${list.map((m) => {
                    const sp = getSport(m.sport_id);
                    const tA = getTeam(m.team_a_id);
                    const tB = getTeam(m.team_b_id);
                    const winA = m.winner_team_id && m.winner_team_id === m.team_a_id;
                    const winB = m.winner_team_id && m.winner_team_id === m.team_b_id;
                    return `
                      <article class="bracket-card">
                        <div class="bracket-slot-header">
                          <span>${esc(sp?.name || '')} · ${esc(m.bracket_slot || `R${rNum}`)}</span>
                          ${statusBadgeHtml(m.status)}
                        </div>
                        <div class="bracket-team ${winA ? 'winner' : ''}">
                          <span>${esc(tA?.name || 'BYE / TBD')}</span>
                          <span class="tabular-nums">${esc(m.score_details?.team_a_total ?? m.score_details?.sets_won_a ?? m.score_details?.a_maps_won ?? '')}</span>
                        </div>
                        <div class="bracket-team ${winB ? 'winner' : ''}">
                          <span>${esc(tB?.name || 'BYE / TBD')}</span>
                          <span class="tabular-nums">${esc(m.score_details?.team_b_total ?? m.score_details?.sets_won_b ?? m.score_details?.b_maps_won ?? '')}</span>
                        </div>
                      </article>
                    `;
                  }).join('')}
                </div>
              </section>
            `;
          }).join('')}
        </div>
      </div>
    </div>
  `;
}

function renderHeatSheets(matches) {
  const heats = matches.filter((m) => m.match_format === 'heat_race' || (m.score_details?.entries?.length > 0));
  if (!heats.length) {
    return '<div class="card"><p class="muted">No multi-lane heats found. Use "Auto-Generate Fixtures -> Multi-Lane Heats" for Track, Swimming, or Cycling.</p></div>';
  }

  return `
    <div class="card-grid">
      ${heats.map((m) => {
        const sp = getSport(m.sport_id);
        const vn = getVenue(m.venue_id);
        const entries = (m.score_details?.entries?.length ? m.score_details.entries : m.participants || [])
          .map((e) => {
            const ath = e.athlete_id ? getAthlete(e.athlete_id) : null;
            const tm = e.team_id ? getTeam(e.team_id) : null;
            return {
              ...e,
              displayName: e.name || ath?.full_name || tm?.name || 'Competitor',
              lane: e.lane || e.lane_or_order || '-',
            };
          });

        return `
          <article class="card">
            <div class="card-header-row">
              <div>
                <h2 style="margin:0; font-size:1.05rem;">${esc(sp?.name || '')} · ${esc(m.division)}</h2>
                <span class="hint">${esc(m.bracket_slot || 'Heat')} · ${esc(vn?.name || '')} · ${fmtDateTime(m.scheduled_start)}</span>
              </div>
              ${statusBadgeHtml(m.status)}
            </div>
            <div tabindex="0" role="region" aria-label="Heat lanes" class="table-wrapper" style="max-block-size:280px;">
              <table>
                <thead><tr><th>Lane</th><th>Competitor</th><th>Mark</th><th>Rank</th></tr></thead>
                <tbody>
                  ${entries.map((e) => `
                    <tr>
                      <td class="tabular-nums">${esc(e.lane)}</td>
                      <th>${esc(e.displayName)}</th>
                      <td class="tabular-nums">${esc(e.result_display || e.status || '-')}</td>
                      <td class="tabular-nums">${e.placement ? `#${e.placement}` : '-'}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
            ${can('admin', 'scorekeeper') ? `
              <div class="card-actions">
                <button type="button" class="btn btn-primary btn-sm" data-action="open-score-modal" data-match-id="${esc(m.id)}">Record Heat Results</button>
              </div>
            ` : ''}
          </article>
        `;
      }).join('')}
    </div>
  `;
}

function openScheduleMatchModal() {
  const defaultStart = new Date(Date.now() + 3600000);
  const defaultEnd = new Date(Date.now() + 7200000);

  openModal('Schedule Match / Event (Conflict-Checked)', `
    <form id="schedule-match-form">
      <div class="form-grid-2">
        <div class="field">
          <label for="sm-sport">Sport *</label>
          <select id="sm-sport" name="sport_id" required>
            ${state.sports.map((s) => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label for="sm-div">Division *</label>
          <select id="sm-div" name="division" required></select>
        </div>
        <div class="field">
          <label for="sm-venue">Venue *</label>
          <select id="sm-venue" name="venue_id" required>
            ${state.venues.filter((v) => v.status !== 'maintenance').map((v) => `<option value="${esc(v.id)}">${esc(v.name)} (${esc(v.venue_type)})</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label for="sm-format">Match Format *</label>
          <select id="sm-format" name="match_format" required>
            <option value="head_to_head">Head-to-Head</option>
            <option value="round_robin">Round-Robin</option>
            <option value="single_elimination">Single Elimination</option>
            <option value="heat_race">Heat / Multi-Lane</option>
          </select>
        </div>
        <div class="field">
          <label for="sm-start">Start Date &amp; Time *</label>
          <input type="datetime-local" id="sm-start" name="scheduled_start" value="${toLocalInputValue(defaultStart)}" required>
        </div>
        <div class="field">
          <label for="sm-end">End Date &amp; Time *</label>
          <input type="datetime-local" id="sm-end" name="scheduled_end" value="${toLocalInputValue(defaultEnd)}" required>
        </div>
      </div>

      <div id="sm-h2h-fields" class="form-grid-2">
        <div class="field">
          <label for="sm-team-a">Team / Competitor A</label>
          <select id="sm-team-a" name="team_a_id"></select>
        </div>
        <div class="field">
          <label for="sm-team-b">Team / Competitor B</label>
          <select id="sm-team-b" name="team_b_id"></select>
        </div>
      </div>

      <div id="sm-heat-fields" class="field" hidden>
        <label for="sm-heat-athletes">Heat Athletes (Ctrl/Cmd to select multiple lanes)</label>
        <select id="sm-heat-athletes" multiple size="5">
          ${state.athletes.filter((a) => a.is_eligible).map((a) => `<option value="${esc(a.id)}">${esc(a.full_name)}</option>`).join('')}
        </select>
      </div>

      <div id="sm-conflict-box" class="status-banner" hidden></div>

      <div class="modal-footer">
        <button type="button" id="sm-check-btn" class="btn btn-secondary">Check Conflicts</button>
        <button type="submit" class="btn btn-primary">Schedule Match</button>
      </div>
    </form>
  `);

  const spSel = document.getElementById('sm-sport');
  const divSel = document.getElementById('sm-div');
  const fmtSel = document.getElementById('sm-format');
  const tASel = document.getElementById('sm-team-a');
  const tBSel = document.getElementById('sm-team-b');
  const h2hBox = document.getElementById('sm-h2h-fields');
  const heatBox = document.getElementById('sm-heat-fields');
  const conflictBox = document.getElementById('sm-conflict-box');

  const syncForm = () => {
    const sp = getSport(spSel.value);
    const divs = sp?.divisions?.length ? sp.divisions : ['Open'];
    divSel.innerHTML = divs.map((d) => `<option value="${esc(d)}">${esc(d)}</option>`).join('');
    const sportTeams = state.teams.filter((t) => t.sport_id === spSel.value);
    const opts = sportTeams.map((t) => `<option value="${esc(t.id)}">${esc(t.name)} (${esc(t.division)})</option>`).join('');
    tASel.innerHTML = `<option value="">Select Team A...</option>${opts}`;
    tBSel.innerHTML = `<option value="">Select Team B...</option>${opts}`;
    const isHeat = fmtSel.value === 'heat_race' || ['time_asc', 'distance_desc'].includes(sp?.scoring_type);
    h2hBox.hidden = isHeat;
    heatBox.hidden = !isHeat;
  };
  spSel.addEventListener('change', syncForm);
  fmtSel.addEventListener('change', syncForm);
  syncForm();

  const buildPayload = () => {
    const f = document.getElementById('schedule-match-form');
    const isHeat = !heatBox.hidden;
    const athletes = isHeat
      ? Array.from(document.getElementById('sm-heat-athletes').selectedOptions).map((o, idx) => ({
          athlete_id: o.value,
          lane_or_order: idx + 1,
        }))
      : [];
    return {
      tournament_id: state.tournaments[0]?.id,
      sport_id: f.sport_id.value,
      venue_id: f.venue_id.value,
      division: f.division.value,
      match_format: f.match_format.value,
      team_a_id: isHeat ? null : (f.team_a_id.value || null),
      team_b_id: isHeat ? null : (f.team_b_id.value || null),
      participants: athletes,
      scheduled_start: new Date(f.scheduled_start.value).toISOString(),
      scheduled_end: new Date(f.scheduled_end.value).toISOString(),
    };
  };

  document.getElementById('sm-check-btn').addEventListener('click', async () => {
    try {
      const p = buildPayload();
      const res = await state.api.checkConflicts({
        venue_id: p.venue_id,
        scheduled_start: p.scheduled_start,
        scheduled_end: p.scheduled_end,
        team_ids: [p.team_a_id, p.team_b_id].filter(Boolean),
        athlete_ids: p.participants.map((x) => x.athlete_id).filter(Boolean),
      });
      conflictBox.hidden = false;
      if (res.has_conflicts) {
        conflictBox.className = 'status-banner error';
        conflictBox.textContent = `Conflict detected (${res.conflicts.map((c) => c.reasons.join(', ')).join('; ')}). Choose another time or venue.`;
      } else {
        conflictBox.className = 'status-banner success';
        conflictBox.textContent = 'No conflicts found. Slot is open for booking!';
      }
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  document.getElementById('schedule-match-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await state.api.createMatch(buildPayload());
      toast('Match scheduled!', 'success');
      closeModal();
      await loadAllData();
      renderScheduleView();
    } catch (err) {
      conflictBox.hidden = false;
      conflictBox.className = 'status-banner error';
      conflictBox.textContent = err.message;
      toast(err.message, 'error');
    }
  });
}

function openAutoGenerateModal() {
  const startDefault = new Date(Date.now() + 86400000);
  openModal('Auto-Generate Fixtures, Brackets or Heats', `
    <form id="autogen-form">
      <div class="form-grid-2">
        <div class="field">
          <label for="ag-mode">Generator Mode *</label>
          <select id="ag-mode" name="mode" required>
            <option value="round_robin">Round-Robin Schedule</option>
            <option value="single_elimination">Single-Elimination Bracket</option>
            <option value="heats">Multi-Lane Race / Heat Sheets</option>
          </select>
        </div>
        <div class="field">
          <label for="ag-sport">Sport *</label>
          <select id="ag-sport" name="sport_id" required>
            ${state.sports.map((s) => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label for="ag-div">Division *</label>
          <select id="ag-div" name="division" required></select>
        </div>
        <div class="field">
          <label for="ag-venue">Primary Venue *</label>
          <select id="ag-venue" name="venue_id" required>
            ${state.venues.filter((v) => v.status !== 'maintenance').map((v) => `<option value="${esc(v.id)}">${esc(v.name)}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label for="ag-start">First Match Start *</label>
          <input type="datetime-local" id="ag-start" name="start_time" value="${toLocalInputValue(startDefault)}" required>
        </div>
        <div class="field">
          <label for="ag-dur">Duration / Buffer (minutes)</label>
          <div style="display:flex; gap:0.5rem;">
            <input type="number" id="ag-dur" name="duration" value="60" min="5" max="360" aria-label="Match duration minutes">
            <input type="number" id="ag-buf" name="buffer" value="15" min="0" max="120" aria-label="Buffer minutes">
          </div>
        </div>
      </div>

      <div id="ag-lanes-wrap" class="field" hidden>
        <label for="ag-lanes">Lanes per Heat</label>
        <input type="number" id="ag-lanes" name="lanes_per_heat" value="8" min="2" max="24">
      </div>

      <div class="field">
        <label id="ag-comp-label" for="ag-competitors">Select Competitors (Teams or Athletes) *</label>
        <select id="ag-competitors" multiple size="6" required></select>
        <span class="hint">Hold Ctrl / Cmd to select at least 2 competitors.</span>
      </div>

      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" data-action="close-modal">Cancel</button>
        <button type="submit" class="btn btn-primary">Generate Schedule</button>
      </div>
    </form>
  `);

  const modeSel = document.getElementById('ag-mode');
  const spSel = document.getElementById('ag-sport');
  const divSel = document.getElementById('ag-div');
  const compSel = document.getElementById('ag-competitors');
  const lanesWrap = document.getElementById('ag-lanes-wrap');

  const syncGenOptions = () => {
    const sp = getSport(spSel.value);
    const divs = sp?.divisions?.length ? sp.divisions : ['Open'];
    divSel.innerHTML = divs.map((d) => `<option value="${esc(d)}">${esc(d)}</option>`).join('');
    const isHeat = modeSel.value === 'heats';
    lanesWrap.hidden = !isHeat;
    if (isHeat) {
      const aths = state.athletes.filter((a) => a.is_eligible);
      compSel.innerHTML = aths.map((a) => `<option value="${esc(a.id)}" selected>${esc(a.full_name)}</option>`).join('');
    } else {
      const tms = state.teams.filter((t) => t.sport_id === spSel.value);
      compSel.innerHTML = tms.map((t) => `<option value="${esc(t.id)}" selected>${esc(t.name)} (${esc(t.division)})</option>`).join('');
    }
  };
  modeSel.addEventListener('change', syncGenOptions);
  spSel.addEventListener('change', syncGenOptions);
  syncGenOptions();

  document.getElementById('autogen-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    const ids = Array.from(compSel.selectedOptions).map((o) => o.value);
    if (ids.length < 2) {
      toast('Select at least 2 competitors.', 'error');
      return;
    }
    const base = {
      tournament_id: state.tournaments[0]?.id,
      sport_id: f.sport_id.value,
      division: f.division.value,
      start_time: new Date(f.start_time.value).toISOString(),
    };
    try {
      if (modeSel.value === 'round_robin') {
        await state.api.generateRoundRobin({
          ...base,
          team_ids: ids,
          venue_ids: [f.venue_id.value],
          match_duration_minutes: Number(f.duration.value || 60),
          buffer_minutes: Number(f.buffer.value || 15),
        });
      } else if (modeSel.value === 'single_elimination') {
        await state.api.generateElimination({
          ...base,
          team_ids: ids,
          venue_ids: [f.venue_id.value],
          match_duration_minutes: Number(f.duration.value || 60),
          buffer_minutes: Number(f.buffer.value || 15),
        });
      } else {
        await state.api.generateHeats({
          ...base,
          venue_id: f.venue_id.value,
          heat_duration_minutes: Number(f.duration.value || 30),
          buffer_minutes: Number(f.buffer.value || 10),
          lanes_per_heat: Number(f.lanes_per_heat.value || 8),
          athlete_ids: ids,
        });
      }
      toast('Fixtures generated with conflict checks!', 'success');
      closeModal();
      await loadAllData();
      state.filters.scheduleDisplay = modeSel.value === 'single_elimination' ? 'bracket' : modeSel.value === 'heats' ? 'heats' : 'list';
      renderScheduleView();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

// ----------------------------------------------------------------------------
// 7. Live Scoring View & Dynamic Multi-Sport Score Entry Modal
// ----------------------------------------------------------------------------
function renderScoringView() {
  const spFilter = state.filters.scoringSportId;
  const sorted = [...state.matches]
    .filter((m) => !spFilter || m.sport_id === spFilter)
    .sort((a, b) => {
      const rank = { live: 0, scheduled: 1, completed: 2, postponed: 3, cancelled: 4 };
      return (rank[a.status] ?? 9) - (rank[b.status] ?? 9);
    });

  viewContainer.innerHTML = `
    <div class="view-header">
      <div>
        <h1>Dynamic Live Scoring Console</h1>
        <p class="muted">Adapts score input controls to each sport's scoring model and saves breakdowns to PostgreSQL JSONB.</p>
      </div>
      <select id="scoring-sport-filter" aria-label="Filter scoring console by sport" style="max-inline-size:260px;">
        <option value="">All Sports</option>
        ${state.sports.map((s) => `<option value="${esc(s.id)}" ${spFilter === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
      </select>
    </div>

    <div class="card-grid">
      ${sorted.map((m) => {
        const sp = getSport(m.sport_id);
        const vn = getVenue(m.venue_id);
        const tA = getTeam(m.team_a_id);
        const tB = getTeam(m.team_b_id);
        return `
          <article class="card">
            <div class="card-header-row">
              <div>
                <h2 style="margin:0; font-size:1rem;">${esc(sp?.name || '')} · ${esc(m.division)}</h2>
                <span class="hint">${esc(m.bracket_slot || '')} · ${esc(vn?.name || 'TBD')}</span>
              </div>
              ${statusBadgeHtml(m.status)}
            </div>
            <div style="font-weight:700; font-size:1.05rem;">
              ${m.match_format === 'heat_race'
                ? `Multi-Participant Heat / Event`
                : `${esc(tA?.name || 'TBD')} vs ${esc(tB?.name || 'TBD')}`}
            </div>
            <div class="small tabular-nums" style="padding:0.5rem 0.7rem; background:var(--surface-alt); border-radius:var(--radius-sm);">
              ${esc(formatScoreSummary(m, sp))}
            </div>
            <div class="card-actions">
              <span class="badge badge-neutral">${esc(sp?.scoring_type || '')}</span>
              ${can('admin', 'scorekeeper')
                ? `<button type="button" class="btn btn-primary btn-sm" style="margin-inline-start:auto;" data-action="open-score-modal" data-match-id="${esc(m.id)}">Enter Score</button>`
                : ''}
            </div>
          </article>
        `;
      }).join('')}
    </div>
  `;

  document.getElementById('scoring-sport-filter').addEventListener('change', (e) => {
    state.filters.scoringSportId = e.target.value;
    renderScoringView();
  });
}

function openDynamicScoreModal(matchId) {
  const match = state.matches.find((m) => m.id === matchId);
  if (!match) return;
  const sport = getSport(match.sport_id);
  if (!sport) return;

  const tA = getTeam(match.team_a_id)?.name || 'Side A';
  const tB = getTeam(match.team_b_id)?.name || 'Side B';
  const sd = match.score_details || {};
  const rules = sport.rules_config || {};
  const st = sport.scoring_type;

  let bodyInner = '';
  if (st === 'points') {
    const defaultPeriods = Math.max(Number(rules.periods || 4), (sd.team_a_periods || []).length || 1);
    const aArr = sd.team_a_periods || Array(defaultPeriods).fill(0);
    const bArr = sd.team_b_periods || Array(defaultPeriods).fill(0);
    const pLabel = rules.period_label || 'Period';

    bodyInner = `
      <div class="card-header-row" style="margin-block-end:0.75rem;">
        <strong>${esc(tA)} vs ${esc(tB)}</strong>
        <strong id="live-points-total" class="tabular-nums">Total: 0 - 0</strong>
      </div>
      <div id="periods-list">
        ${aArr.map((av, i) => `
          <div class="score-row">
            <span>${esc(pLabel)} ${i + 1}</span>
            <input type="number" min="0" class="period-a" value="${Number(av || 0)}" aria-label="${esc(tA)} ${esc(pLabel)} ${i + 1}">
            <input type="number" min="0" class="period-b" value="${Number(bArr[i] || 0)}" aria-label="${esc(tB)} ${esc(pLabel)} ${i + 1}">
            <span class="hint">pts</span>
          </div>
        `).join('')}
      </div>
      <button type="button" id="add-period-btn" class="btn btn-secondary btn-sm">+ Add Overtime / Extra ${esc(pLabel)}</button>
    `;
  } else if (st === 'sets') {
    const sets = sd.sets?.length ? sd.sets : [{ set_number: 1, a: 0, b: 0 }];
    bodyInner = `
      <div class="card-header-row" style="margin-block-end:0.75rem;">
        <strong>${esc(tA)} vs ${esc(tB)}</strong>
        <span class="hint">Best of ${rules.best_of_sets || 3} · Target ${rules.points_per_set || 21}</span>
      </div>
      <div id="sets-list">
        ${sets.map((s, idx) => `
          <div class="score-row">
            <span>Set ${idx + 1}</span>
            <input type="number" min="0" class="set-a" value="${Number(s.a || 0)}" aria-label="${esc(tA)} Set ${idx + 1}">
            <input type="number" min="0" class="set-b" value="${Number(s.b || 0)}" aria-label="${esc(tB)} Set ${idx + 1}">
            <button type="button" class="btn btn-ghost btn-sm remove-row-btn">X</button>
          </div>
        `).join('')}
      </div>
      <button type="button" id="add-set-btn" class="btn btn-secondary btn-sm">+ Add Set</button>
    `;
  } else if (st === 'rounds') {
    const rndCount = Number(rules.rounds || 3);
    const rounds = sd.rounds?.length ? sd.rounds : Array.from({ length: rndCount }, (_, i) => ({ round: i + 1, a: 0, b: 0 }));
    const decisions = rules.decisions || ['PTS', 'KO', 'TKO', 'RSC', 'DQ', 'WD'];
    bodyInner = `
      <p><strong>${esc(tA)} vs ${esc(tB)}</strong></p>
      <div id="rounds-list">
        ${rounds.map((r, i) => `
          <div class="score-row">
            <span>Round ${i + 1}</span>
            <input type="number" min="0" step="0.5" class="rnd-a" value="${Number(r.a || 0)}" aria-label="${esc(tA)} Round ${i + 1}">
            <input type="number" min="0" step="0.5" class="rnd-b" value="${Number(r.b || 0)}" aria-label="${esc(tB)} Round ${i + 1}">
            <span class="hint">pts</span>
          </div>
        `).join('')}
      </div>
      <div class="form-grid-2">
        <div class="field">
          <label for="combat-decision">Decision Method</label>
          <select id="combat-decision">
            ${decisions.map((d) => `<option value="${esc(d)}" ${sd.decision === d ? 'selected' : ''}>${esc(d)}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label for="combat-winner">Explicit / Stoppage Winner (Optional)</label>
          <select id="combat-winner">
            <option value="">Auto from Round Totals</option>
            <option value="team_a" ${sd.winner_side === 'team_a' ? 'selected' : ''}>${esc(tA)}</option>
            <option value="team_b" ${sd.winner_side === 'team_b' ? 'selected' : ''}>${esc(tB)}</option>
          </select>
        </div>
      </div>
    `;
  } else if (st === 'match_points') {
    if (rules.format === 'series_maps') {
      const maps = sd.maps?.length ? sd.maps : [{ map_number: 1, a: 0, b: 0, notes: '' }];
      const label = rules.map_label || 'Game';
      bodyInner = `
        <p><strong>${esc(tA)} vs ${esc(tB)}</strong> · Best of ${rules.best_of || 3} ${esc(label)}s</p>
        <div id="maps-list">
          ${maps.map((m, idx) => `
            <div class="score-row">
              <span>${esc(label)} ${idx + 1}</span>
              <input type="number" min="0" class="map-a" value="${Number(m.a || 0)}" aria-label="${esc(tA)} ${esc(label)} ${idx + 1}">
              <input type="number" min="0" class="map-b" value="${Number(m.b || 0)}" aria-label="${esc(tB)} ${esc(label)} ${idx + 1}">
              <button type="button" class="btn btn-ghost btn-sm remove-row-btn">X</button>
            </div>
          `).join('')}
        </div>
        <button type="button" id="add-map-btn" class="btn btn-secondary btn-sm">+ Add ${esc(label)}</button>
      `;
    } else {
      const cur = sd.result || '';
      bodyInner = `
        <p><strong>${esc(tA)} (White / A) vs ${esc(tB)} (Black / B)</strong></p>
        <fieldset>
          <legend>Chess Match Outcome (1 / 0.5 / 0)</legend>
          <label class="checkbox-row"><input type="radio" name="chess_result" value="1-0" ${cur === '1-0' ? 'checked' : ''}> 1 - 0 (${esc(tA)} Wins)</label>
          <label class="checkbox-row"><input type="radio" name="chess_result" value="0.5-0.5" ${cur === '0.5-0.5' ? 'checked' : ''}> 0.5 - 0.5 (Draw)</label>
          <label class="checkbox-row"><input type="radio" name="chess_result" value="0-1" ${cur === '0-1' ? 'checked' : ''}> 0 - 1 (${esc(tB)} Wins)</label>
        </fieldset>
      `;
    }
  } else {
    // time_asc, distance_desc, or judged_score
    const sourceEntries = sd.entries?.length
      ? sd.entries
      : (match.participants || []).map((p, idx) => ({
          participant_id: p.id,
          athlete_id: p.athlete_id,
          team_id: p.team_id,
          name: getAthlete(p.athlete_id)?.full_name || getTeam(p.team_id)?.name || `Lane ${idx + 1}`,
          lane: p.lane_or_order || idx + 1,
          time_seconds: p.result_value || '',
          distance_meters: p.result_value || '',
          raw_score: p.result_value || '',
          deductions: 0,
          status: p.status === 'registered' ? 'finished' : p.status,
        }));

    const sportAthletes = state.athletes.filter((a) => a.primary_sport_id === sport.id);
    const fallbackAthletes = sportAthletes.length ? sportAthletes : state.athletes.slice(0, 4);
    const rowsData = sourceEntries.length
      ? sourceEntries
      : fallbackAthletes.map((a, idx) => ({
          athlete_id: a.id,
          name: a.full_name,
          lane: idx + 1,
          status: 'finished',
        }));

    const criteriaList = st === 'judged_score' && Array.isArray(rules.criteria) ? rules.criteria : [];
    const valueLabel = st === 'time_asc' ? 'Time (sec or mm:ss.ms)' : st === 'distance_desc' ? 'Best Distance (m)' : 'Total Score';
    bodyInner = `
      <p class="hint">
        ${criteriaList.length
          ? `Judged criteria (${criteriaList.map(esc).join(', ')}) — max ${rules.max_score || 10} per criterion.`
          : 'Enter results per lane/competitor. Python auto-ranks 1st, 2nd, 3rd and assigns medal points.'}
      </p>
      <div id="heat-entries-list">
        ${rowsData.map((e, idx) => {
          const val = st === 'time_asc'
            ? (e.time_seconds ?? '')
            : st === 'distance_desc'
              ? (e.distance_meters ?? '')
              : (e.net_score ?? e.raw_score ?? '');
          return `
            <div style="padding:0.5rem 0; border-block-end:1px solid var(--border);" data-entry-row data-athlete-id="${esc(e.athlete_id || '')}" data-team-id="${esc(e.team_id || '')}" data-participant-id="${esc(e.participant_id || '')}" data-name="${esc(e.name || '')}">
              <div class="score-row" style="grid-template-columns: 56px 1fr 130px 110px; margin-block-end: ${criteriaList.length ? '0.4rem' : '0'};">
                <input type="number" min="1" class="ent-lane" value="${Number(e.lane || idx + 1)}" aria-label="Lane">
                <strong>${esc(e.name || `Competitor ${idx + 1}`)}</strong>
                ${criteriaList.length
                  ? `<input type="number" min="0" step="0.1" class="ent-deductions" placeholder="Deductions" value="${Number(e.deductions || 0)}" aria-label="Deductions">`
                  : `<input type="text" class="ent-val" placeholder="${esc(valueLabel)}" value="${esc(val)}" aria-label="${esc(valueLabel)}">`}
                <select class="ent-status" aria-label="Entry status">
                  <option value="finished" ${e.status === 'finished' ? 'selected' : ''}>Finished</option>
                  <option value="dns" ${e.status === 'dns' ? 'selected' : ''}>DNS</option>
                  <option value="dnf" ${e.status === 'dnf' ? 'selected' : ''}>DNF</option>
                  <option value="dq" ${e.status === 'dq' ? 'selected' : ''}>DQ</option>
                </select>
              </div>
              ${criteriaList.length ? `
                <div class="form-grid-2">
                  ${criteriaList.map((crit) => `
                    <label class="small" style="display:flex; justify-content:space-between; align-items:center; gap:0.5rem;">
                      <span>${esc(crit)}</span>
                      <input type="number" min="0" max="${rules.max_score || 100}" step="0.1" class="ent-crit" data-crit="${esc(crit)}" value="${Number(e.criteria_scores?.[crit] ?? 0)}" style="max-inline-size:90px; min-block-size:36px;">
                    </label>
                  `).join('')}
                </div>
              ` : ''}
            </div>
          `;
        }).join('')}
      </div>
    `;
  }

  openModal(`Live Scoring · ${sport.name}`, `
    <form id="dynamic-score-form">
      ${bodyInner}
      <div class="field" style="margin-block-start:0.75rem;">
        <label for="score-notes">Official Scorekeeper Notes</label>
        <input type="text" id="score-notes" value="${esc(sd.notes || '')}" placeholder="Optional match remarks or overtime notes">
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" data-action="close-modal">Cancel</button>
        <button type="button" id="save-live-btn" class="btn btn-secondary">Save Live Progress</button>
        <button type="submit" class="btn btn-primary">Finalize &amp; Publish Result</button>
      </div>
    </form>
  `, true);

  // Dynamic row handlers
  if (st === 'points') {
    const updateSum = () => {
      const aSum = Array.from(modalBodyEl.querySelectorAll('.period-a')).reduce((s, el) => s + Number(el.value || 0), 0);
      const bSum = Array.from(modalBodyEl.querySelectorAll('.period-b')).reduce((s, el) => s + Number(el.value || 0), 0);
      document.getElementById('live-points-total').textContent = `Total: ${aSum} - ${bSum}`;
    };
    modalBodyEl.addEventListener('input', updateSum);
    updateSum();
    document.getElementById('add-period-btn').addEventListener('click', () => {
      const list = document.getElementById('periods-list');
      const idx = list.children.length + 1;
      const div = document.createElement('div');
      div.className = 'score-row';
      div.innerHTML = `<span>Extra ${idx}</span><input type="number" min="0" class="period-a" value="0"><input type="number" min="0" class="period-b" value="0"><span class="hint">pts</span>`;
      list.append(div);
      updateSum();
    });
  }

  if (st === 'sets') {
    document.getElementById('add-set-btn').addEventListener('click', () => {
      const list = document.getElementById('sets-list');
      const idx = list.children.length + 1;
      const div = document.createElement('div');
      div.className = 'score-row';
      div.innerHTML = `<span>Set ${idx}</span><input type="number" min="0" class="set-a" value="0"><input type="number" min="0" class="set-b" value="0"><button type="button" class="btn btn-ghost btn-sm remove-row-btn">X</button>`;
      list.append(div);
    });
  }

  if (st === 'match_points' && rules.format === 'series_maps') {
    document.getElementById('add-map-btn').addEventListener('click', () => {
      const list = document.getElementById('maps-list');
      const idx = list.children.length + 1;
      const div = document.createElement('div');
      div.className = 'score-row';
      div.innerHTML = `<span>${esc(rules.map_label || 'Game')} ${idx}</span><input type="number" min="0" class="map-a" value="0"><input type="number" min="0" class="map-b" value="0"><button type="button" class="btn btn-ghost btn-sm remove-row-btn">X</button>`;
      list.append(div);
    });
  }

  modalBodyEl.addEventListener('click', (e) => {
    if (e.target.classList.contains('remove-row-btn')) {
      e.target.closest('.score-row')?.remove();
    }
  });

  const collectAndSubmit = async (finalize) => {
    const payload = { notes: document.getElementById('score-notes').value.trim() || null };
    if (st === 'points') {
      payload.team_a_periods = Array.from(modalBodyEl.querySelectorAll('.period-a')).map((el) => Number(el.value || 0));
      payload.team_b_periods = Array.from(modalBodyEl.querySelectorAll('.period-b')).map((el) => Number(el.value || 0));
    } else if (st === 'sets') {
      payload.sets = Array.from(modalBodyEl.querySelectorAll('#sets-list .score-row')).map((row, idx) => ({
        set_number: idx + 1,
        a: Number(row.querySelector('.set-a').value || 0),
        b: Number(row.querySelector('.set-b').value || 0),
      }));
    } else if (st === 'rounds') {
      payload.rounds = Array.from(modalBodyEl.querySelectorAll('#rounds-list .score-row')).map((row, idx) => ({
        round: idx + 1,
        a: Number(row.querySelector('.rnd-a').value || 0),
        b: Number(row.querySelector('.rnd-b').value || 0),
      }));
      payload.decision = document.getElementById('combat-decision').value;
      const w = document.getElementById('combat-winner').value;
      if (w) payload.winner_side = w;
    } else if (st === 'match_points') {
      if (rules.format === 'series_maps') {
        payload.maps = Array.from(modalBodyEl.querySelectorAll('#maps-list .score-row')).map((row, idx) => ({
          map_number: idx + 1,
          a: Number(row.querySelector('.map-a').value || 0),
          b: Number(row.querySelector('.map-b').value || 0),
        }));
      } else {
        const checked = modalBodyEl.querySelector('input[name="chess_result"]:checked');
        if (checked) payload.result = checked.value;
      }
    } else {
      payload.entries = Array.from(modalBodyEl.querySelectorAll('[data-entry-row]')).map((row) => {
        const valInput = row.querySelector('.ent-val');
        const valStr = valInput ? valInput.value.trim() : '';
        const critInputs = row.querySelectorAll('.ent-crit');
        const entry = {
          participant_id: row.dataset.participantId || null,
          athlete_id: row.dataset.athleteId || null,
          team_id: row.dataset.teamId || null,
          name: row.dataset.name,
          lane: Number(row.querySelector('.ent-lane').value || 1),
          status: row.querySelector('.ent-status').value,
        };
        if (st === 'time_asc' && valStr) entry.time_str = valStr;
        if (st === 'distance_desc' && valStr) entry.distance_meters = Number(valStr);
        if (st === 'judged_score') {
          const dedInput = row.querySelector('.ent-deductions');
          if (dedInput) entry.deductions = Number(dedInput.value || 0);
          if (critInputs.length) {
            entry.criteria_scores = {};
            critInputs.forEach((ci) => {
              entry.criteria_scores[ci.dataset.crit] = Number(ci.value || 0);
            });
          } else if (valStr) {
            entry.raw_score = Number(valStr);
          }
        }
        return entry;
      });
    }

    try {
      await state.api.submitScore(matchId, { finalize, payload });
      toast(finalize ? 'Match finalized and standings updated!' : 'Live score saved.', 'success');
      closeModal();
      await loadAllData();
      await renderCurrentView();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  document.getElementById('save-live-btn').addEventListener('click', () => collectAndSubmit(false));
  document.getElementById('dynamic-score-form').addEventListener('submit', (e) => {
    e.preventDefault();
    collectAndSubmit(true);
  });
}

// ----------------------------------------------------------------------------
// 8. Automated Standings & Medal Leaderboards
// ----------------------------------------------------------------------------
async function renderStandingsView() {
  const sportId = state.filters.standingsSportId || state.sports[0]?.id;
  const sport = getSport(sportId);
  const divisions = sport?.divisions || [];

  let standings = { mode: 'standings', rows: [] };
  if (sportId) {
    try {
      standings = await state.api.getStandings(sportId, state.filters.standingsDivision);
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  const tableHtml = standings.mode === 'leaderboard'
    ? `
      <div tabindex="0" role="region" aria-labelledby="std-cap" class="table-wrapper">
        <table class="responsive-stack">
          <caption id="std-cap">${esc(sport?.name || '')} · Medal &amp; Best Mark Leaderboard</caption>
          <thead>
            <tr><th>Rank</th><th>Competitor</th><th>Events</th><th>Gold</th><th>Silver</th><th>Bronze</th><th>Best Mark</th><th>Points</th></tr>
          </thead>
          <tbody>
            ${standings.rows.length ? standings.rows.map((r) => `
              <tr>
                <th class="tabular-nums">#${r.rank}</th>
                <td data-label="Competitor"><strong>${esc(r.name)}</strong></td>
                <td data-label="Events" class="tabular-nums">${r.events_competed}</td>
                <td data-label="Gold" class="tabular-nums">${r.gold}</td>
                <td data-label="Silver" class="tabular-nums">${r.silver}</td>
                <td data-label="Bronze" class="tabular-nums">${r.bronze}</td>
                <td data-label="Best Mark" class="tabular-nums"><strong>${esc(r.best_display)}</strong></td>
                <td data-label="Points" class="tabular-nums"><strong>${r.total_points}</strong></td>
              </tr>
            `).join('') : '<tr><td colspan="8" class="muted">No completed heat/judged events yet.</td></tr>'}
          </tbody>
        </table>
      </div>
    `
    : `
      <div tabindex="0" role="region" aria-labelledby="std-cap" class="table-wrapper">
        <table class="responsive-stack">
          <caption id="std-cap">${esc(sport?.name || '')} · Automated Standings</caption>
          <thead>
            <tr><th>Rank</th><th>Team / Competitor</th><th>Division</th><th>GP</th><th>W</th><th>D</th><th>L</th><th>PF</th><th>PA</th><th>Diff</th><th>Pts</th></tr>
          </thead>
          <tbody>
            ${standings.rows.length ? standings.rows.map((r) => `
              <tr>
                <th class="tabular-nums">#${r.rank}</th>
                <td data-label="Team"><strong>${esc(r.team_name)}</strong> <span class="hint">${esc(r.short_code)}</span></td>
                <td data-label="Division">${esc(r.division)}</td>
                <td data-label="GP" class="tabular-nums">${r.played}</td>
                <td data-label="W" class="tabular-nums">${r.wins}</td>
                <td data-label="D" class="tabular-nums">${r.draws}</td>
                <td data-label="L" class="tabular-nums">${r.losses}</td>
                <td data-label="PF" class="tabular-nums">${r.points_for}</td>
                <td data-label="PA" class="tabular-nums">${r.points_against}</td>
                <td data-label="Diff" class="tabular-nums">${r.diff > 0 ? `+${r.diff}` : r.diff}</td>
                <td data-label="Pts" class="tabular-nums"><strong>${r.standings_points}</strong></td>
              </tr>
            `).join('') : '<tr><td colspan="11" class="muted">No teams or completed matches for this sport/division yet.</td></tr>'}
          </tbody>
        </table>
      </div>
    `;

  viewContainer.innerHTML = `
    <div class="view-header">
      <div>
        <h1>Automated Standings &amp; Leaderboards</h1>
        <p class="muted">Calculated dynamically from finalized matches, set/point differentials, and heat medals.</p>
      </div>
      <button type="button" class="btn btn-primary" data-action="export-standings-csv">Download Standings CSV</button>
    </div>

    <div class="toolbar">
      <select id="std-sport-select" aria-label="Select sport" style="max-inline-size:260px;">
        ${state.sports.map((s) => `<option value="${esc(s.id)}" ${sportId === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
      </select>
      <select id="std-div-select" aria-label="Filter by division" style="max-inline-size:220px;">
        <option value="">All Divisions</option>
        ${divisions.map((d) => `<option value="${esc(d)}" ${state.filters.standingsDivision === d ? 'selected' : ''}>${esc(d)}</option>`).join('')}
      </select>
    </div>

    ${tableHtml}
  `;

  document.getElementById('std-sport-select').addEventListener('change', (e) => {
    state.filters.standingsSportId = e.target.value;
    state.filters.standingsDivision = '';
    renderStandingsView();
  });
  document.getElementById('std-div-select').addEventListener('change', (e) => {
    state.filters.standingsDivision = e.target.value;
    renderStandingsView();
  });
}

// ----------------------------------------------------------------------------
// 9. Equipment Inventory View
// ----------------------------------------------------------------------------
function renderEquipmentView() {
  viewContainer.innerHTML = `
    <div class="view-header">
      <div>
        <h1>Equipment Inventory &amp; Check-Out</h1>
        <p class="muted">Track sports gear availability, condition, check-outs, and return audit history.</p>
      </div>
      ${can('admin') ? '<button type="button" class="btn btn-primary" data-action="open-add-equipment">+ Add Equipment</button>' : ''}
    </div>

    <div tabindex="0" role="region" aria-labelledby="eq-cap" class="table-wrapper">
      <table class="responsive-stack">
        <caption id="eq-cap">Sports Gear Inventory (${state.equipment.length})</caption>
        <thead>
          <tr><th>Item</th><th>Sport</th><th>Available / Total</th><th>Condition</th><th>Status</th>${can('admin', 'coach', 'scorekeeper') ? '<th>Actions</th>' : ''}</tr>
        </thead>
        <tbody>
          ${state.equipment.map((eq) => {
            const sp = getSport(eq.sport_id);
            return `
              <tr>
                <th>${esc(eq.name)}<br><span class="hint">${esc(eq.notes || eq.category)}</span></th>
                <td data-label="Sport">${esc(sp?.name || 'General')}</td>
                <td data-label="Qty" class="tabular-nums"><strong>${eq.available_quantity}</strong> / ${eq.total_quantity}</td>
                <td data-label="Condition"><span class="badge badge-neutral">${esc(eq.condition)}</span></td>
                <td data-label="Status">${statusBadgeHtml(eq.status)}</td>
                ${can('admin', 'coach', 'scorekeeper') ? `
                  <td data-label="Actions">
                    <div style="display:flex; gap:0.35rem;">
                      <button type="button" class="btn btn-secondary btn-sm" data-action="eq-checkout" data-eq-id="${esc(eq.id)}" ${eq.available_quantity <= 0 ? 'disabled' : ''}>Check Out</button>
                      <button type="button" class="btn btn-accent btn-sm" data-action="eq-checkin" data-eq-id="${esc(eq.id)}" ${eq.available_quantity >= eq.total_quantity ? 'disabled' : ''}>Check In</button>
                    </div>
                  </td>
                ` : ''}
              </tr>
            `;
          }).join('')}
        </tbody>
      </table>
    </div>

    ${state.equipmentLogs.length ? `
      <div tabindex="0" role="region" aria-labelledby="eq-log-cap" class="table-wrapper">
        <table class="responsive-stack">
          <caption id="eq-log-cap">Recent Check-Out / Check-In Log</caption>
          <thead><tr><th>Action</th><th>Item</th><th>Qty</th><th>Borrower</th><th>Time</th></tr></thead>
          <tbody>
            ${state.equipmentLogs.slice(0, 15).map((l) => {
              const item = state.equipment.find((e) => e.id === l.equipment_id);
              return `
                <tr>
                  <th>${esc(l.action.replace('_', ' '))}</th>
                  <td data-label="Item">${esc(item?.name || l.equipment_id)}</td>
                  <td data-label="Qty" class="tabular-nums">${l.quantity}</td>
                  <td data-label="Borrower">${esc(l.borrower_name || '-')}</td>
                  <td data-label="Time">${fmtDateTime(l.created_at)}</td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    ` : ''}
  `;
}

function openEquipmentActionModal(eqId, action) {
  const eq = state.equipment.find((e) => e.id === eqId);
  if (!eq) return;
  const isOut = action === 'checkout';
  const maxQty = isOut ? eq.available_quantity : (eq.total_quantity - eq.available_quantity);

  openModal(`${isOut ? 'Check Out' : 'Check In'}: ${eq.name}`, `
    <form id="eq-action-form">
      <div class="field">
        <label for="eq-qty">Quantity (Max ${maxQty}) *</label>
        <input type="number" id="eq-qty" name="quantity" min="1" max="${Math.max(1, maxQty)}" value="1" required>
      </div>
      <div class="field">
        <label for="eq-borrower">Borrower / Custodian Name</label>
        <input type="text" id="eq-borrower" name="borrower_name" value="${esc(state.auth?.user?.full_name || '')}">
      </div>
      <div class="field">
        <label for="eq-notes">Notes</label>
        <input type="text" id="eq-notes" name="notes" placeholder="e.g. Court A warmups">
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" data-action="close-modal">Cancel</button>
        <button type="submit" class="btn btn-primary">${isOut ? 'Confirm Check Out' : 'Confirm Check In'}</button>
      </div>
    </form>
  `);

  document.getElementById('eq-action-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    const payload = {
      quantity: Number(f.quantity.value),
      borrower_name: f.borrower_name.value.trim() || null,
      notes: f.notes.value.trim() || null,
    };
    try {
      if (isOut) await state.api.checkoutEquipment(eqId, payload);
      else await state.api.checkinEquipment(eqId, payload);
      toast(`Equipment ${isOut ? 'checked out' : 'checked in'}.`, 'success');
      closeModal();
      await loadAllData();
      renderEquipmentView();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

function openAddEquipmentModal() {
  openModal('Add Inventory Equipment', `
    <form id="add-eq-form">
      <div class="form-grid-2">
        <div class="field">
          <label for="neq-name">Equipment Name *</label>
          <input type="text" id="neq-name" name="name" required>
        </div>
        <div class="field">
          <label for="neq-sport">Sport</label>
          <select id="neq-sport" name="sport_id">
            <option value="">General</option>
            ${state.sports.map((s) => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label for="neq-qty">Total Quantity *</label>
          <input type="number" id="neq-qty" name="total_quantity" min="1" value="10" required>
        </div>
        <div class="field">
          <label for="neq-cond">Condition</label>
          <select id="neq-cond" name="condition">
            <option value="new">New</option>
            <option value="good" selected>Good</option>
            <option value="fair">Fair</option>
          </select>
        </div>
      </div>
      <div class="field">
        <label for="neq-notes">Storage / Notes</label>
        <input type="text" id="neq-notes" name="notes">
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" data-action="close-modal">Cancel</button>
        <button type="submit" class="btn btn-primary">Add Gear</button>
      </div>
    </form>
  `);

  document.getElementById('add-eq-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    try {
      await state.api.createEquipment({
        name: f.name.value.trim(),
        sport_id: f.sport_id.value || null,
        total_quantity: Number(f.total_quantity.value),
        condition: f.condition.value,
        notes: f.notes.value.trim() || null,
      });
      toast('Equipment added!', 'success');
      closeModal();
      await loadAllData();
      renderEquipmentView();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

// ----------------------------------------------------------------------------
// 10. Announcements View
// ----------------------------------------------------------------------------
function renderAnnouncementsView() {
  viewContainer.innerHTML = `
    <div class="view-header">
      <div>
        <h1>Tournament Bulletins &amp; Announcements</h1>
        <p class="muted">Official schedule updates, medical notices, and role-specific operational alerts.</p>
      </div>
      ${can('admin') ? '<button type="button" class="btn btn-primary" data-action="open-add-ann">+ Post Announcement</button>' : ''}
    </div>

    <div class="card-grid">
      ${state.announcements.length ? state.announcements.map((a) => `
        <article class="card">
          <div class="card-header-row">
            <h2 style="margin:0; font-size:1.05rem;">${a.is_pinned ? '&#128204; ' : ''}${esc(a.title)}</h2>
            ${statusBadgeHtml(a.priority)}
          </div>
          <p style="margin:0;">${esc(a.body)}</p>
          <div class="card-actions">
            <span class="badge badge-neutral">Audience: ${esc(a.target_role)}</span>
            <span class="hint">${fmtDateTime(a.published_at)}</span>
            ${can('admin') ? `<button type="button" class="btn btn-danger btn-sm" style="margin-inline-start:auto;" data-action="delete-ann" data-ann-id="${esc(a.id)}">Delete</button>` : ''}
          </div>
        </article>
      `).join('') : '<div class="card"><p class="muted">No announcements posted yet.</p></div>'}
    </div>
  `;
}

function openAddAnnouncementModal() {
  openModal('Post Tournament Announcement', `
    <form id="add-ann-form">
      <div class="field">
        <label for="ann-title">Title *</label>
        <input type="text" id="ann-title" name="title" required>
      </div>
      <div class="field">
        <label for="ann-body">Message *</label>
        <textarea id="ann-body" name="body" required></textarea>
      </div>
      <div class="form-grid-2">
        <div class="field">
          <label for="ann-prio">Priority</label>
          <select id="ann-prio" name="priority">
            <option value="normal">Normal</option>
            <option value="important">Important</option>
            <option value="urgent">Urgent</option>
          </select>
        </div>
        <div class="field">
          <label for="ann-target">Target Audience</label>
          <select id="ann-target" name="target_role">
            <option value="all">All Roles</option>
            <option value="coach">Coaches</option>
            <option value="scorekeeper">Scorekeepers</option>
            <option value="athlete">Athletes</option>
            <option value="admin">Admins Only</option>
          </select>
        </div>
      </div>
      <div class="checkbox-row">
        <input type="checkbox" id="ann-pin" name="is_pinned">
        <label for="ann-pin">Pin bulletin to top</label>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" data-action="close-modal">Cancel</button>
        <button type="submit" class="btn btn-primary">Publish Bulletin</button>
      </div>
    </form>
  `);

  document.getElementById('add-ann-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    try {
      await state.api.createAnnouncement({
        tournament_id: state.tournaments[0]?.id || null,
        title: f.title.value.trim(),
        body: f.body.value.trim(),
        priority: f.priority.value,
        target_role: f.target_role.value,
        is_pinned: f.is_pinned.checked,
      });
      toast('Announcement published!', 'success');
      closeModal();
      await loadAllData();
      renderAnnouncementsView();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

// ----------------------------------------------------------------------------
// 11. Reports & CSV Exports View
// ----------------------------------------------------------------------------
function renderReportsView() {
  const defaultSportId = state.filters.standingsSportId || state.sports[0]?.id || '';
  viewContainer.innerHTML = `
    <div class="view-header">
      <div>
        <h1>Reports &amp; CSV Exports</h1>
        <p class="muted">Download clean CSV spreadsheets generated directly by the FastAPI reporting engine.</p>
      </div>
    </div>

    <div class="card-grid">
      <article class="card">
        <h2 style="margin:0; font-size:1.1rem;">Standings &amp; Medal Tally CSV</h2>
        <p class="small muted">Exports Wins, Losses, Draws, Points Differential, or Track/Aquatics Medal Rankings for a sport.</p>
        <div class="field">
          <label for="rep-standings-sport">Select Sport</label>
          <select id="rep-standings-sport">
            ${state.sports.map((s) => `<option value="${esc(s.id)}" ${s.id === defaultSportId ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
          </select>
        </div>
        <div class="card-actions">
          <button type="button" id="rep-dl-standings" class="btn btn-primary">Download Standings CSV</button>
        </div>
      </article>

      <article class="card">
        <h2 style="margin:0; font-size:1.1rem;">Tournament Match Schedule CSV</h2>
        <p class="small muted">Exports every scheduled, live, and completed match including venue, timestamps, and winners.</p>
        <div class="field">
          <label for="rep-sched-sport">Filter Sport (Optional)</label>
          <select id="rep-sched-sport">
            <option value="">All Sports</option>
            ${state.sports.map((s) => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('')}
          </select>
        </div>
        <div class="card-actions">
          <button type="button" id="rep-dl-schedule" class="btn btn-primary">Download Schedule CSV</button>
        </div>
      </article>

      <article class="card">
        <h2 style="margin:0; font-size:1.1rem;">Athletes &amp; Medical Clearance CSV</h2>
        <p class="small muted">Exports complete athlete roster, jersey numbers, positions, medical verification, and eligibility.</p>
        <div class="card-actions">
          <button type="button" id="rep-dl-athletes" class="btn btn-primary">Download Athletes CSV</button>
        </div>
      </article>
    </div>
  `;

  document.getElementById('rep-dl-standings').addEventListener('click', () =>
    state.api.downloadCsv('standings', { sport_id: document.getElementById('rep-standings-sport').value })
      .catch((err) => toast(err.message, 'error'))
  );
  document.getElementById('rep-dl-schedule').addEventListener('click', () =>
    state.api.downloadCsv('schedule', { sport_id: document.getElementById('rep-sched-sport').value })
      .catch((err) => toast(err.message, 'error'))
  );
  document.getElementById('rep-dl-athletes').addEventListener('click', () =>
    state.api.downloadCsv('athletes', {}).catch((err) => toast(err.message, 'error'))
  );
}

// ----------------------------------------------------------------------------
// Global Event Delegation & Bootstrap
// ----------------------------------------------------------------------------
document.addEventListener('click', async (e) => {
  const navBtn = e.target.closest('.nav-item-btn[data-view]');
  if (navBtn) {
    await navigateTo(navBtn.dataset.view);
    return;
  }

  const gotoBtn = e.target.closest('[data-goto]');
  if (gotoBtn) {
    await navigateTo(gotoBtn.dataset.goto);
    return;
  }

  const catBtn = e.target.closest('[data-sport-cat]');
  if (catBtn) {
    state.filters.sportCategory = catBtn.dataset.sportCat;
    renderSportsView();
    return;
  }

  const schedModeBtn = e.target.closest('[data-sched-mode]');
  if (schedModeBtn) {
    state.filters.scheduleDisplay = schedModeBtn.dataset.schedMode;
    renderScheduleView();
    return;
  }

  const actionEl = e.target.closest('[data-action]');
  if (!actionEl) return;

  const action = actionEl.dataset.action;
  if (action === 'close-modal') closeModal();
  else if (action === 'open-add-sport') openAddSportModal();
  else if (action === 'open-add-team') openCreateTeamModal();
  else if (action === 'open-roster-modal') openRosterModal(actionEl.dataset.teamId);
  else if (action === 'open-add-athlete') openAthleteModal(null);
  else if (action === 'open-edit-athlete') openAthleteModal(getAthlete(actionEl.dataset.athleteId));
  else if (action === 'open-add-venue') openAddVenueModal();
  else if (action === 'open-schedule-match') openScheduleMatchModal();
  else if (action === 'open-generate-modal') openAutoGenerateModal();
  else if (action === 'open-score-modal') openDynamicScoreModal(actionEl.dataset.matchId);
  else if (action === 'open-add-equipment') openAddEquipmentModal();
  else if (action === 'eq-checkout') openEquipmentActionModal(actionEl.dataset.eqId, 'checkout');
  else if (action === 'eq-checkin') openEquipmentActionModal(actionEl.dataset.eqId, 'checkin');
  else if (action === 'open-add-ann') openAddAnnouncementModal();
  else if (action === 'export-standings-csv') {
    state.api.downloadCsv('standings', {
      sport_id: state.filters.standingsSportId,
      division: state.filters.standingsDivision,
    }).catch((err) => toast(err.message, 'error'));
  } else if (action === 'export-athletes-csv') {
    state.api.downloadCsv('athletes', { sport_id: state.filters.athletesSportId })
      .catch((err) => toast(err.message, 'error'));
  } else if (action === 'toggle-medical') {
    const ath = getAthlete(actionEl.dataset.athleteId);
    if (!ath) return;
    try {
      await state.api.updateAthlete(ath.id, { medical_clearance: !ath.medical_clearance });
      toast(`Medical clearance marked ${!ath.medical_clearance ? 'Cleared' : 'Pending'}.`, 'success');
      await loadAllData();
      renderAthletesView();
    } catch (err) {
      toast(err.message, 'error');
    }
  } else if (action === 'delete-athlete') {
    try {
      await state.api.deleteAthlete(actionEl.dataset.athleteId);
      toast('Athlete deleted.', 'info');
      await loadAllData();
      renderAthletesView();
    } catch (err) {
      toast(err.message, 'error');
    }
  } else if (action === 'toggle-venue-status') {
    const vn = getVenue(actionEl.dataset.venueId);
    if (!vn) return;
    const next = vn.status === 'available' ? 'maintenance' : 'available';
    try {
      await state.api.updateVenue(vn.id, { status: next });
      toast(`Venue marked ${next}.`, 'success');
      await loadAllData();
      renderVenuesView();
    } catch (err) {
      toast(err.message, 'error');
    }
  } else if (action === 'delete-ann') {
    try {
      await state.api.deleteAnnouncement(actionEl.dataset.annId);
      toast('Announcement removed.', 'info');
      await loadAllData();
      renderAnnouncementsView();
    } catch (err) {
      toast(err.message, 'error');
    }
  }
});

async function bootstrap() {
  initColorSchemeController();
  initModalDismissFallback();
  document.getElementById('dynamic-modal-close').addEventListener('click', closeModal);

  const auth = await getActiveAuthContext();
  if (!auth.isAuthenticated) {
    window.location.href = './index.html';
    return;
  }

  state.auth = auth;
  state.api = createApiClient(auth);

  const roleMeta = ROLE_META[auth.user.role] || ROLE_META.athlete;
  document.getElementById('user-name-label').textContent = auth.user.full_name;
  const badge = document.getElementById('user-role-badge');
  badge.textContent = roleMeta.label;
  badge.className = `badge ${roleMeta.badgeClass}`;

  if (auth.isDemo) {
    document.getElementById('demo-banner').hidden = false;
    const roleBox = document.getElementById('demo-role-switcher-box');
    const roleSelect = document.getElementById('quick-demo-role');
    roleBox.hidden = false;
    roleSelect.value = auth.user.role;
    roleSelect.addEventListener('change', async (e) => {
      enterDemoSession(e.target.value);
      window.location.reload();
    });
    document.getElementById('reset-demo-btn').addEventListener('click', async () => {
      resetDemoStore();
      toast('Demo data reset to clean seed state.', 'info');
      await loadAllData();
      renderCurrentView();
    });
  }

  // Mobile sidebar toggle
  const sidebar = document.getElementById('app-sidebar');
  const backdrop = document.getElementById('sidebar-backdrop');
  const menuBtn = document.getElementById('mobile-menu-btn');
  const closeDrawer = () => {
    sidebar.classList.remove('open');
    backdrop.classList.remove('open');
    backdrop.hidden = true;
    menuBtn.setAttribute('aria-expanded', 'false');
  };
  menuBtn.addEventListener('click', () => {
    const opening = !sidebar.classList.contains('open');
    sidebar.classList.toggle('open', opening);
    backdrop.classList.toggle('open', opening);
    backdrop.hidden = !opening;
    menuBtn.setAttribute('aria-expanded', String(opening));
  });
  backdrop.addEventListener('click', closeDrawer);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && sidebar.classList.contains('open')) closeDrawer();
  });

  document.getElementById('signout-btn').addEventListener('click', async () => {
    await signOutAll();
    window.location.href = './index.html';
  });

  try {
    await loadAllData();
    await renderCurrentView();
  } catch (err) {
    viewContainer.innerHTML = `<div class="status-banner error">Failed to load backend data: ${esc(err.message)}</div>`;
    toast(err.message, 'error');
  }
}

bootstrap();
