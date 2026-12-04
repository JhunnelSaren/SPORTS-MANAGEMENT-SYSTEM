/**
 * Module 2: Dynamic Sports Catalog & "+ Add New Sport" Rule Builder
 */

import { SCORING_TYPE_LABELS, SPORT_CATEGORY_LABELS } from '../config.js';
import { can, loadAllData, refreshCurrentView, state } from '../state.js';
import { closeModal, esc, getViewContainer, openModal, toast } from '../ui.js';

export function renderSportsGrid() {
  const resultsEl = document.getElementById('sports-results');
  if (!resultsEl) return;

  const q = state.filters.sportsSearch.toLowerCase();
  const cat = state.filters.sportCategory;
  const filtered = state.sports.filter((s) => {
    const matchCat = cat === 'all' || s.category === cat;
    const matchText = !q || s.name.toLowerCase().includes(q) || s.scoring_type.toLowerCase().includes(q);
    return matchCat && matchText;
  });

  document.querySelectorAll('[data-sport-cat]').forEach((btn) => {
    const active = btn.dataset.sportCat === cat;
    btn.classList.toggle('btn-primary', active);
    btn.classList.toggle('btn-secondary', !active);
  });

  resultsEl.innerHTML = filtered.length
    ? filtered.map((s) => `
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
    `).join('')
    : '<div class="card"><p class="muted">No sports match your search or category filter.</p></div>';
}

export function renderSportsView() {
  const viewContainer = getViewContainer();
  const cat = state.filters.sportCategory;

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

    <div id="sports-results" class="card-grid"></div>
  `;

  document.getElementById('sports-search').addEventListener('input', (e) => {
    state.filters.sportsSearch = e.target.value;
    renderSportsGrid();
  });

  renderSportsGrid();
}

export function openAddSportModal() {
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
    if (scoring === 'sets') {
      rules.best_of_sets = ruleCount;
      rules.points_per_set = 11;
      rules.win_by = 2;
    }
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
      await refreshCurrentView();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}
