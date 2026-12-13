import type { SupabaseClient } from '@supabase/supabase-js';
import { AppError } from '../middleware/errorHandler.js';

export type EquipmentTxType = 'borrow' | 'return' | 'damage' | 'missing' | 'restock' | 'repair';

export function computeUpdatedStock(
  current: {
    total_quantity: number;
    available_quantity: number;
    damaged_quantity: number;
    missing_quantity: number;
  },
  txType: EquipmentTxType,
  qty: number
) {
  let total = Number(current.total_quantity || 0);
  let avail = Number(current.available_quantity || 0);
  let damaged = Number(current.damaged_quantity || 0);
  let missing = Number(current.missing_quantity || 0);
  const borrowed = Math.max(0, total - avail - damaged - missing);

  switch (txType) {
    case 'borrow': {
      if (qty > avail) throw new AppError(400, `Only ${avail} unit(s) available to borrow.`);
      avail -= qty;
      break;
    }
    case 'return': {
      if (qty > borrowed) throw new AppError(400, `Only ${borrowed} borrowed unit(s) currently out.`);
      avail += qty;
      break;
    }
    case 'damage': {
      if (qty > avail) throw new AppError(400, `Only ${avail} available unit(s) can be marked damaged.`);
      avail -= qty;
      damaged += qty;
      break;
    }
    case 'missing': {
      const pool = avail + borrowed;
      if (qty > pool) throw new AppError(400, `Cannot mark ${qty} missing; only ${pool} unaccounted/available.`);
      const fromAvail = Math.min(avail, qty);
      avail -= fromAvail;
      missing += qty;
      break;
    }
    case 'restock': {
      total += qty;
      avail += qty;
      break;
    }
    case 'repair': {
      if (qty > damaged) throw new AppError(400, `Only ${damaged} damaged unit(s) awaiting repair.`);
      damaged -= qty;
      avail += qty;
      break;
    }
  }

  const nextStatus =
    avail === 0 && damaged === total
      ? 'damaged'
      : avail === 0
        ? 'checked_out'
        : avail <= Math.max(1, Math.floor(total * 0.2))
          ? 'low_stock'
          : 'available';

  return {
    total_quantity: total,
    available_quantity: avail,
    damaged_quantity: damaged,
    missing_quantity: missing,
    status: nextStatus,
  };
}

export async function recordEquipmentTransaction(
  db: SupabaseClient,
  equipmentId: string,
  payload: {
    transaction_type: EquipmentTxType;
    quantity: number;
    borrower_name?: string | null;
    borrower_profile_id?: string | null;
    team_id?: string | null;
    coach_id?: string | null;
    expected_return_date?: string | null;
    condition_notes?: string | null;
    recorded_by: string;
  }
) {
  const { data: eq, error: fetchErr } = await db
    .from('equipment')
    .select('*')
    .eq('id', equipmentId)
    .single();
  if (fetchErr || !eq) throw new AppError(404, 'Equipment item not found.');

  const nextStock = computeUpdatedStock(eq, payload.transaction_type, payload.quantity);

  const { data: txRow, error: txErr } = await db
    .from('equipment_transactions')
    .insert({
      equipment_id: equipmentId,
      transaction_type: payload.transaction_type,
      quantity: payload.quantity,
      borrower_name: payload.borrower_name || null,
      borrower_profile_id: payload.borrower_profile_id || null,
      team_id: payload.team_id || null,
      coach_id: payload.coach_id || null,
      expected_return_date: payload.expected_return_date || null,
      returned_at: payload.transaction_type === 'return' ? new Date().toISOString() : null,
      condition_notes: payload.condition_notes || null,
      recorded_by: payload.recorded_by,
    })
    .select()
    .single();
  if (txErr) throw txErr;

  const { data: updatedEq, error: updErr } = await db
    .from('equipment')
    .update({
      ...nextStock,
      checked_out_to_team_id: payload.transaction_type === 'borrow' ? payload.team_id || eq.checked_out_to_team_id : eq.checked_out_to_team_id,
      checked_out_at: payload.transaction_type === 'borrow' ? new Date().toISOString() : eq.checked_out_at,
    })
    .eq('id', equipmentId)
    .select()
    .single();
  if (updErr) throw updErr;

  return { equipment: updatedEq, transaction: txRow };
}
