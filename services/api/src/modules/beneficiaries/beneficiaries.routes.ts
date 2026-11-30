import crypto from 'node:crypto';
import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import type { DbClient } from '../../db/types.js';
import { AuditService } from '../audit/audit.service.js';
import { sendSuccess } from '../../middleware/errorHandler.js';
import { NotFoundError } from '../../utils/errors.js';

const CreateBeneficiarySchema = z.object({
  name: z.string().min(2).max(120),
  accountNumber: z.string().min(4).max(40),
  bankCode: z.string().min(2).max(30).default('FINCORE-SIM'),
  currency: z.enum(['USD', 'EUR', 'GBP']).default('USD'),
  nickname: z.string().max(60).optional(),
});

export function createBeneficiariesRouter(
  db: DbClient,
  audit: AuditService,
  authenticate: RequestHandler
): Router {
  const router = Router();

  router.get('/', authenticate, async (req, res, next) => {
    try {
      const resRows = await db.query(
        `SELECT id, name, account_number, bank_code, currency, nickname, status, created_at
         FROM beneficiaries WHERE user_id = $1 ORDER BY created_at DESC`,
        [req.auth!.userId]
      );
      sendSuccess(req, res, { beneficiaries: resRows.rows });
    } catch (err) {
      next(err);
    }
  });

  router.post('/', authenticate, async (req, res, next) => {
    try {
      const body = CreateBeneficiarySchema.parse(req.body);
      const id = crypto.randomUUID();
      const inserted = await db.query(
        `INSERT INTO beneficiaries (id, user_id, name, account_number, bank_code, currency, nickname, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'VERIFIED')
         RETURNING id, name, account_number, bank_code, currency, nickname, status, created_at`,
        [id, req.auth!.userId, body.name.trim(), body.accountNumber.trim(), body.bankCode.trim(), body.currency, body.nickname?.trim() ?? null]
      );

      await audit.record({
        actorUserId: req.auth!.userId,
        actorRole: req.auth!.role,
        action: 'BENEFICIARY_ADDED',
        resourceType: 'beneficiary',
        resourceId: id,
        requestId: req.requestId,
        ipAddress: req.ip,
        outcome: 'SUCCESS',
        details: { accountNumber: body.accountNumber },
      });

      sendSuccess(req, res, { beneficiary: inserted.rows[0] }, 201);
    } catch (err) {
      next(err);
    }
  });

  router.delete('/:id', authenticate, async (req, res, next) => {
    try {
      const beneficiaryId = String(req.params.id);
      const del = await db.query(
        `DELETE FROM beneficiaries WHERE id = $1 AND user_id = $2 RETURNING id`,
        [beneficiaryId, req.auth!.userId]
      );
      if (!del.rows[0]) throw new NotFoundError('Beneficiary not found');

      await audit.record({
        actorUserId: req.auth!.userId,
        actorRole: req.auth!.role,
        action: 'BENEFICIARY_DELETED',
        resourceType: 'beneficiary',
        resourceId: beneficiaryId,
        requestId: req.requestId,
        ipAddress: req.ip,
        outcome: 'SUCCESS',
      });
      sendSuccess(req, res, { deleted: true });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
