import crypto from 'node:crypto';
import type { DbClient, DbExecutor } from '../../db/types.js';
import { logger } from '../../config/logger.js';

export interface NotificationPayload {
  userId?: string | null;
  channel: 'EMAIL_SANDBOX' | 'SMS_SANDBOX' | 'IN_APP';
  recipient: string;
  subject: string;
  body: string;
  metadata?: Record<string, unknown>;
}

export class NotificationService {
  constructor(private db: DbClient) {}

  async sendSandbox(payload: NotificationPayload, executor?: DbExecutor): Promise<string> {
    const exec = executor ?? this.db;
    const id = crypto.randomUUID();
    await exec.query(
      `INSERT INTO notifications (id, user_id, channel, recipient, subject, body, status, metadata)
       VALUES ($1, $2, $3, $4, $5, $6, 'SENT_SANDBOX', $7::jsonb)`,
      [
        id,
        payload.userId ?? null,
        payload.channel,
        payload.recipient,
        payload.subject,
        payload.body,
        JSON.stringify(payload.metadata ?? {}),
      ]
    );
    logger.info('Dispatched sandbox notification', {
      notificationId: id,
      channel: payload.channel,
      subject: payload.subject,
    });
    return id;
  }

  async listForUser(userId: string, isStaff: boolean, limit = 30) {
    if (isStaff) {
      const res = await this.db.query(
        `SELECT id, user_id, channel, recipient, subject, body, status, metadata, created_at
         FROM notifications ORDER BY created_at DESC LIMIT $1`,
        [limit]
      );
      return res.rows;
    }
    const res = await this.db.query(
      `SELECT id, user_id, channel, recipient, subject, body, status, metadata, created_at
       FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT $2`,
      [userId, limit]
    );
    return res.rows;
  }
}
