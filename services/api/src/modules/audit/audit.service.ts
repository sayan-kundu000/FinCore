import crypto from 'node:crypto';
import type { DbClient, DbExecutor } from '../../db/types.js';
import { redactSensitive } from '../../config/logger.js';

export interface AuditInput {
  actorUserId?: string | null;
  actorRole?: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  requestId?: string | null;
  ipAddress?: string | null;
  outcome: 'SUCCESS' | 'DENIED' | 'FAILURE';
  details?: Record<string, unknown>;
}

export class AuditService {
  constructor(private db: DbClient) {}

  async record(input: AuditInput, executor?: DbExecutor): Promise<string> {
    const exec = executor ?? this.db;
    const id = crypto.randomUUID();
    const safeDetails = redactSensitive(input.details ?? {});
    await exec.query(
      `INSERT INTO audit_logs (id, actor_user_id, actor_role, action, resource_type, resource_id, request_id, ip_address, outcome, details)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb)`,
      [
        id,
        input.actorUserId ?? null,
        input.actorRole ?? null,
        input.action,
        input.resourceType,
        input.resourceId ?? null,
        input.requestId ?? null,
        input.ipAddress ?? null,
        input.outcome,
        JSON.stringify(safeDetails),
      ]
    );
    return id;
  }

  async list(params: {
    actorUserId?: string;
    resourceType?: string;
    action?: string;
    limit: number;
    offset: number;
  }) {
    const conditions: string[] = [];
    const values: unknown[] = [];
    let idx = 1;

    if (params.actorUserId) {
      conditions.push(`a.actor_user_id = $${idx++}`);
      values.push(params.actorUserId);
    }
    if (params.resourceType) {
      conditions.push(`a.resource_type = $${idx++}`);
      values.push(params.resourceType);
    }
    if (params.action) {
      conditions.push(`a.action = $${idx++}`);
      values.push(params.action);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const countRes = await this.db.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total FROM audit_logs a ${where}`,
      values
    );

    const rowsRes = await this.db.query(
      `SELECT a.id, a.actor_user_id, u.email AS actor_email, a.actor_role, a.action, a.resource_type,
              a.resource_id, a.request_id, a.ip_address, a.outcome, a.details, a.created_at
       FROM audit_logs a
       LEFT JOIN users u ON u.id = a.actor_user_id
       ${where}
       ORDER BY a.created_at DESC
       LIMIT $${idx++} OFFSET $${idx++}`,
      [...values, params.limit, params.offset]
    );

    return {
      items: rowsRes.rows,
      total: Number(countRes.rows[0]?.total ?? 0),
    };
  }
}
