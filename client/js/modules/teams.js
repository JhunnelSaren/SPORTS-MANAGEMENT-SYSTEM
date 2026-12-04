/**
 * Module 3: Teams & Roster Management
 */

import { can, getSport, loadAllData, refreshCurrentView, state } from '../state.js';
import {
  closeModal,
  esc,
  getModalBodyEl,
  getViewContainer,
  openModal,
  statusBadgeHtml,
  toast,
} from '../ui.js';

function renderTeamsGrid() {
  const resultsEl = document.getElementById('teams-results');
  if (!resultsEl) return;

  const sportFilter = state.filters.teamsSportId;
  const q = state.filters.teamsSearch.toLowerCase();
  const filtered = state.teams.filter((t) => {
    const okSport = !sportFilter || t.sport_id === sportFilter;
    const okSearch = !q || t.name.toLowerCase().includes(q) || (t.division || '').toLowerCase().includes(q);
    return okSport && okSearch;
  });

  resultsEl.innerHTML = filtered.length
    ? filtered.map((t) => {
      const sp = getSport(t.sport_id);
      const house = (state.tabulation?.delegations || []).find((d) => d.id === t.delegation_id);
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
                <span class="hint">${esc(sp?.name || 'Sport')} · ${esc(t.division)}${house ? ` · ${esc(house.name)}` : ''}</span>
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
    }).join('')
    : '<div class="card"><p class="muted">No teams match the current filters.</p></div>';
}

export function renderTeamsView() {
  const viewContainer = getViewContainer();
  const sportFilter = state.filters.teamsSportId;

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

    <div id="teams-results" class="card-grid"></div>
  `;

  document.getElementById('teams-search').addEventListener('input', (e) => {
    state.filters.teamsSearch = e.target.value;
    renderTeamsGrid();
  });
  document.getElementById('teams-sport-filter').addEventListener('change', (e) => {
    state.filters.teamsSportId = e.target.value;
    renderTeamsGrid();
  });

  renderTeamsGrid();
}

export function openCreateTeamModal() {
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
        <div class="field">
          <label for="tm-delegation">School House / Delegation</label>
          <select id="tm-delegation" name="delegation_id">
            <option value="">Independent / No House</option>
            ${(state.tabulation?.delegations || []).map((d) => `<option value="${esc(d.id)}">${esc(d.name)}</option>`).join('')}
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
        delegation_id: f.delegation_id?.value || null,
        logo_url: logoUrl,
        athlete_ids: selectedAthletes,
      });
      toast('Team created successfully!', 'success');
      closeModal();
      await loadAllData();
      await refreshCurrentView();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

export async function openRosterModal(teamId) {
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
          if (state.currentView === 'teams') renderTeamsGrid();
        } catch (err) {
          toast(err.message, 'error');
        }
      });
    }

    getModalBodyEl().querySelectorAll('[data-remove-athlete]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await state.api.removeRosterMember(teamId, btn.dataset.removeAthlete);
          toast('Athlete removed from roster.', 'info');
          await loadAllData();
          await openRosterModal(teamId);
          if (state.currentView === 'teams') renderTeamsGrid();
        } catch (err) {
          toast(err.message, 'error');
        }
      });
    });
  } catch (err) {
    toast(err.message, 'error');
  }
}
