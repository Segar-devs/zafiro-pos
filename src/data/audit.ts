import type { SqliteDriver } from '@/data/driver';
import { newId, nowIso } from '@/data/ids';

/**
 * Registro de actividad: quién cambió qué y cuándo.
 *
 * Hoy hay un solo administrador, así que el actor es siempre el mismo. Se deja
 * el campo para cuando existan usuarios con rol.
 */
export const AUDIT_ACTOR = 'Administrador';

export interface AuditEntry {
  id: string;
  actor: string;
  action: string;
  entity: string;
  entityId: string | null;
  detail: string | null;
  createdAt: string;
}

export async function recordAudit(
  driver: SqliteDriver,
  input: {
    action: string;
    entity: string;
    entityId?: string | null;
    detail?: string | null;
    actor?: string;
  },
): Promise<void> {
  await driver.run(
    `INSERT INTO audit_log (id, actor, action, entity, entity_id, detail, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      newId('aud'),
      input.actor ?? AUDIT_ACTOR,
      input.action,
      input.entity,
      input.entityId ?? null,
      input.detail ?? null,
      nowIso(),
    ],
  );
}

export async function listAudit(driver: SqliteDriver, limit = 40): Promise<AuditEntry[]> {
  const rows = await driver.all<{
    id: string;
    actor: string;
    action: string;
    entity: string;
    entity_id: string | null;
    detail: string | null;
    created_at: string;
  }>(
    `SELECT * FROM audit_log ORDER BY created_at DESC LIMIT ?`,
    [limit],
  );
  return rows.map((row) => ({
    id: row.id,
    actor: row.actor,
    action: row.action,
    entity: row.entity,
    entityId: row.entity_id,
    detail: row.detail,
    createdAt: row.created_at,
  }));
}
