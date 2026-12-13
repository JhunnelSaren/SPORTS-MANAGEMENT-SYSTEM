import type { SupabaseClient } from '@supabase/supabase-js';
import type { AuthUserContext } from '../types/auth.js';

export interface AuditInput {
  db: SupabaseClient;
  user?: AuthUserContext;
  moduleName: string;
  actionType: string;
  entityTable: string;
  entityId?: string | null;
  summary: string;
  beforeData?: unknown;
  afterData?: unknown;
}

export async function writeAuditLog(input: AuditInput): Promise<void> {
  try {
    await input.db.from('audit_logs').insert({
      actor_id: input.user?.id || null,
      actor_name: input.user?.fullName || null,
      actor_role: input.user?.role || null,
      module_name: input.moduleName,
      action_type: input.actionType,
      entity_table: input.entityTable,
      entity_id: input.entityId || null,
      summary: input.summary,
      before_data: input.beforeData ?? null,
      after_data: input.afterData ?? null,
    });
  } catch {
    // Non-blocking audit insertion fallback
  }
}
