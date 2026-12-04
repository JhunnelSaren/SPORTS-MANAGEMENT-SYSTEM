/**
 * Module 4: Athletes & Eligibility Directory
 */

import { can, getAthlete, getSport, loadAllData, refreshCurrentView, state } from '../state.js';
import { closeModal, esc, getViewContainer, openModal, toast } from '../ui.js';

function renderAthletesTable() {
  const resultsEl = document.getElementById('athletes-results');
  if (!resultsEl) return;

  const spFilter = state.filters.athletesSportId;
  const q = state.filters.athletesSearch.toLowerCase();
  const filtered = state.athletes.filter((a) => {
    const okSport = !spFilter || a.primary_sport_id === spFilter;
    const okSearch = !q || a.full_name.toLowerCase().includes(q) || (a.position || '').toLowerCase().includes(q);
    return okSport && okSearch;
  });

  resultsEl.innerHTML = `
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
}

export function renderAthletesView() {
  const viewContainer = getViewContainer();
  const spFilter = state.filters.athletesSportId;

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

    <div id="athletes-results"></div>
  `;

  document.getElementById('athletes-search').addEventListener('input', (e) => {
    state.filters.athletesSearch = e.target.value;
    renderAthletesTable();
  });
  document.getElementById('athletes-sport-filter').addEventListener('change', (e) => {
    state.filters.athletesSportId = e.target.value;
    renderAthletesTable();
  });

  renderAthletesTable();
}

export function openAthleteModal(existing = null) {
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
      await refreshCurrentView();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

export async function toggleAthleteMedical(athleteId) {
  const ath = getAthlete(athleteId);
  if (!ath) return;
  try {
    await state.api.updateAthlete(ath.id, { medical_clearance: !ath.medical_clearance });
    toast(`Medical clearance marked ${!ath.medical_clearance ? 'Cleared' : 'Pending'}.`, 'success');
    await loadAllData();
    await refreshCurrentView();
  } catch (err) {
    toast(err.message, 'error');
  }
}

export async function deleteAthleteRecord(athleteId) {
  try {
    await state.api.deleteAthlete(athleteId);
    toast('Athlete deleted.', 'info');
    await loadAllData();
    await refreshCurrentView();
  } catch (err) {
    toast(err.message, 'error');
  }
}
