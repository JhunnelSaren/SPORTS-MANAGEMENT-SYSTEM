/**
 * Module 2: Sports Catalog & Palaro Point Tier Guide (client/sports.html)
 */

import {
  PALARO_TIER_META,
  SCORING_TYPE_LABELS,
  SPORT_CATEGORY_LABELS,
} from '../config.js';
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
    ? filtered.map((s) => {
      const tier = s.event_tier || 'minor';
      const tierMeta = PALARO_TIER_META[tier] || PALARO_TIER_META.minor;
      const scale = s.point_scale || tierMeta;
      return `
        <article class="card">
          <div class="card-header-row">
            <div>
              <h2 style="margin:0; font-size:1.05rem;">${esc(s.name)}</h2>
              <span class="hint">${esc(SPORT_CATEGORY_LABELS[s.category] || s.category)}</span>
            </div>
            <span class="badge ${tierMeta.badgeClass}">${esc(tierMeta.label)}</span>
          </div>
          <div class="small">
            <strong>Team Size:</strong> <span class="tabular-nums">${esc(s.min_players)}–${esc(s.max_players)}</span> player(s) ·
            <strong>Palaro Points:</strong> ${scale.champion}/${scale.first}/${scale.second}/${scale.third}
          </div>
          <div class="small muted">
            <strong>Scoring Format:</strong> ${esc(SCORING_TYPE_LABELS[s.scoring_type] || s.scoring_type)}
          </div>
          <div style="display:flex; gap:0.35rem; flex-wrap:wrap;">
            ${(s.divisions || []).slice(0, 5).map((d) => `<span class="badge badge-neutral">${esc(d)}</span>`).join('')}
            ${(s.divisions || []).length > 5 ? `<span class="badge badge-neutral">+${s.divisions.length - 5} more</span>` : ''}
          </div>
        </article>
      `;
    }).join('')
    : '<div class="card"><p class="muted">No sports match your search or category filter.</p></div>';
}

export function renderSportsView() {
  const viewContainer = getViewContainer();
  const cat = state.filters.sportCategory;

  viewContainer.innerHTML = `
    <div class="view-header">
      <div>
        <h1>Sports &amp; Point Tiers</h1>
        <p class="muted">Browse every sport's roster limits, scoring rules, and Palaro point category.</p>
      </div>
      ${can('admin') ? '<button type="button" class="btn btn-primary" data-action="open-add-sport">+ Add New Sport</button>' : ''}
    </div>

    <div class="toolbar">
      <search>
        <label for="sports-search" class="visually-hidden">Search sports</label>
        <input type="search" id="sports-search" placeholder="Search sport name..." value="${esc(state.filters.sportsSearch)}">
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

  document.querySelectorAll('[data-sport-cat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.filters.sportCategory = btn.dataset.sportCat;
      renderSportsGrid();
    });
  });

  renderSportsGrid();
}

export function openAddSportModal() {
  openModal('Add New Sport', `
    <form id="add-sport-form">
      <div class="form-grid-2">
        <div class="field">
          <label for="sp-name">Sport Name *</label>
          <input type="text" id="sp-name" name="name" placeholder="e.g. Dodgeball" required>
        </div>
        <div class="field">
          <label for="sp-tier">Palaro Point Tier *</label>
          <select id="sp-tier" name="event_tier" required>
            <option value="major">Major Event (100 / 75 / 50 / 25)</option>
            <option value="minor" selected>Minor Event (50 / 35 / 25 / 15)</option>
            <option value="swimming">Swimming Event (30 / 20 / 10 / 5)</option>
          </select>
        </div>
        <div class="field">
          <label for="sp-cat">Category *</label>
          <select id="sp-cat" name="category" required>
            ${Object.entries(SPORT_CATEGORY_LABELS).map(([k, v]) => `<option value="${esc(k)}">${esc(v)}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label for="sp-part">Who Plays? *</label>
          <select id="sp-part" name="participant_type" required>
            <option value="team">Team</option>
            <option value="individual">Single Player (1v1)</option>
            <option value="doubles">Doubles / Pair</option>
          </select>
        </div>
        <div class="field">
          <label for="sp-score">How is it Scored? *</label>
          <select id="sp-score" name="scoring_type" required>
            ${Object.entries(SCORING_TYPE_LABELS).map(([k, v]) => `<option value="${esc(k)}">${esc(v)}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label for="sp-min">Min Players per Team *</label>
          <input type="number" id="sp-min" name="min_players" min="1" max="100" value="1" required>
        </div>
        <div class="field">
          <label for="sp-max">Max Players per Team *</label>
          <input type="number" id="sp-max" name="max_players" min="1" max="100" value="5" required>
        </div>
        <div class="field">
          <label for="sp-divs">Divisions (comma-separated)</label>
          <input type="text" id="sp-divs" name="divisions" value="Men's, Women's, Mixed">
        </div>
      </div>

      <div class="form-grid-2">
        <div class="field">
          <label for="sp-periods">Number of Quarters / Sets / Rounds</label>
          <input type="number" id="sp-periods" name="rule_count" min="1" max="20" value="3">
        </div>
        <div class="field">
          <label for="sp-winpts">League Points per Match Win</label>
          <input type="number" id="sp-winpts" name="win_points" min="0" step="0.5" value="2">
        </div>
      </div>

      <div class="checkbox-row">
        <input type="checkbox" id="sp-draw" name="allow_draw">
        <label for="sp-draw">Allow Ties / Draws</label>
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
        event_tier: f.event_tier.value,
        category: f.category.value,
        participant_type: f.participant_type.value,
        scoring_type: scoring,
        min_players: minP,
        max_players: maxP,
        divisions: f.divisions.value.split(',').map((d) => d.trim()).filter(Boolean),
        rules_config: rules,
      });
      toast('New sport added!', 'success');
      closeModal();
      await loadAllData();
      await refreshCurrentView();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}
