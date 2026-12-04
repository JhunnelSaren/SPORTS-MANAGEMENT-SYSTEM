/**
 * Module 9: Equipment Inventory & Check-Out / Check-In Tracking
 */

import { can, getSport, loadAllData, refreshCurrentView, state } from '../state.js';
import {
  closeModal,
  esc,
  fmtDateTime,
  getViewContainer,
  openModal,
  statusBadgeHtml,
  toast,
} from '../ui.js';

export function renderEquipmentView() {
  const viewContainer = getViewContainer();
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

export function openEquipmentActionModal(eqId, action) {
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
      await refreshCurrentView();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

export function openAddEquipmentModal() {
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
      await refreshCurrentView();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}
