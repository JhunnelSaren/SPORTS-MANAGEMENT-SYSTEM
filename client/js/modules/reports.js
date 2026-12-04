/**
 * Module 11: CSV Reports & Exports
 */

import { state } from '../state.js';
import { esc, getViewContainer, toast } from '../ui.js';

export function renderReportsView() {
  const viewContainer = getViewContainer();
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
