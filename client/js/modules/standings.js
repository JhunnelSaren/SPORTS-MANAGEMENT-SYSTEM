/**
 * Module 8: Automated Standings & Medal Leaderboards
 */

import { getSport, state } from '../state.js';
import { esc, getViewContainer, toast } from '../ui.js';

export async function renderStandingsView() {
  const viewContainer = getViewContainer();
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
        <h1>Single-Sport Standings &amp; Medals</h1>
        <p class="muted">Automatically updated whenever matches are finalized. For overall House totals across all events, check the <a href="./tabulation.html">Palaro Points Sheet</a>.</p>
      </div>
      <div class="toolbar">
        <a href="./tabulation.html" class="btn btn-secondary">Palaro Points Sheet &rarr;</a>
        <button type="button" class="btn btn-primary" data-action="export-standings-csv">Download Standings CSV</button>
      </div>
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
