/**
 * Module 5: Venues & Facility Bookings
 */

import { can, getVenue, loadAllData, refreshCurrentView, state } from '../state.js';
import { closeModal, esc, getViewContainer, openModal, statusBadgeHtml, toast } from '../ui.js';

export function renderVenuesView() {
  const viewContainer = getViewContainer();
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

export function openAddVenueModal() {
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
      await refreshCurrentView();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

export async function toggleVenueStatus(venueId) {
  const vn = getVenue(venueId);
  if (!vn) return;
  const next = vn.status === 'available' ? 'maintenance' : 'available';
  try {
    await state.api.updateVenue(vn.id, { status: next });
    toast(`Venue marked ${next}.`, 'success');
    await loadAllData();
    await refreshCurrentView();
  } catch (err) {
    toast(err.message, 'error');
  }
}
