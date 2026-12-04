/**
 * Module 11: Reports & Spreadsheet Downloads (client/reports.html)
 */

import { state } from '../state.js';
import { esc, getViewContainer, toast } from '../ui.js';

export function renderReportsView() {
  const viewContainer = getViewContainer();
  const defaultSportId = state.filters.standingsSportId || state.sports[0]?.id || '';
  viewContainer.innerHTML = `
    <div class="view-header">
      <div>
        <h1>Download Reports (CSV)</h1>
        <p class="muted">Export ready-to-print spreadsheets that open directly in Excel or Google Sheets.</p>
      </div>
    </div>

    <div class="card-grid">
      <article class="card">
        <span class="badge badge-success" style="align-self:flex-start;">Overall Points Matrix</span>
        <h2 style="margin:0; font-size:1.1rem;">ACLC Palaro Overall Tabulation CSV</h2>
        <p class="small muted">Exports every Major, Minor, and Swimming event alongside total points &amp; rank per House.</p>
        <div class="card-actions">
          <button type="button" id="rep-dl-tabulation" class="btn btn-primary">Download Palaro Sheet CSV</button>
        </div>
      </article>

      <article class="card">
        <h2 style="margin:0; font-size:1.1rem;">Single-Sport Standings CSV</h2>
        <p class="small muted">Exports Wins, Losses, Draws, Point Differential, or Track/Aquatics Medal Rankings.</p>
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
        <h2 style="margin:0; font-size:1.1rem;">Game Schedule CSV</h2>
        <p class="small muted">Exports every scheduled, live, and finished match with venue, times, and winner.</p>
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
        <h2 style="margin:0; font-size:1.1rem;">Players &amp; Medical List CSV</h2>
        <p class="small muted">Exports registered players, jersey numbers, positions, and medical clearance status.</p>
        <div class="card-actions">
          <button type="button" id="rep-dl-athletes" class="btn btn-primary">Download Players CSV</button>
        </div>
      </article>
    </div>
  `;

  document.getElementById('rep-dl-tabulation').addEventListener('click', () =>
    state.api.downloadCsv('tabulation', {}).catch((err) => toast(err.message, 'error'))
  );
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
