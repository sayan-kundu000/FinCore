import { Router } from 'express';
import { z } from 'zod';
import { AuthService } from './auth.service.js';
import { sendSuccess } from '../../middleware/errorHandler.js';
import type { DbClient } from '../../db/types.js';
import type { RequestHandler } from 'express';

const RegisterSchema = z.object({
  email: z.string().email(),
  fullName: z.string().min(2).max(120),
  password: z.string().min(8).max(128),
  phone: z.string().min(6).max(30),
  transactionPin: z.string().regex(/^\d{4,6}$/).optional(),
});

const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const RefreshSchema = z.object({
  refreshToken: z.string().min(10),
});

const MfaVerifySchema = z.object({
  code: z.string().regex(/^\d{6}$/),
});

const ReauthSchema = z.object({
  password: z.string().min(1),
});

export function createAuthRouter(
  authService: AuthService,
  db: DbClient,
  authenticate: RequestHandler
): Router {
  const router = Router();

  router.post('/register', async (req, res, next) => {
    try {
      const body = RegisterSchema.parse(req.body);
      const result = await authService.registerCustomer({
        ...body,
        requestId: req.requestId,
        ipAddress: req.ip,
      });
      sendSuccess(req, res, result, 201);
    } catch (err) {
      next(err);
    }
  });

  router.post('/login', async (req, res, next) => {
    try {
      const body = LoginSchema.parse(req.body);
      const result = await authService.login({
        ...body,
        ipAddress: req.ip,
        userAgent: req.header('user-agent'),
        requestId: req.requestId,
      });
      sendSuccess(req, res, result, 200);
    } catch (err) {
      next(err);
    }
  });

  router.post('/refresh', async (req, res, next) => {
    try {
      const body = RefreshSchema.parse(req.body);
      const result = await authService.refreshSession(body.refreshToken, req.requestId, req.ip);
      sendSuccess(req, res, result, 200);
    } catch (err) {
      next(err);
    }
  });

  router.post('/mfa/verify', authenticate, async (req, res, next) => {
    try {
      const body = MfaVerifySchema.parse(req.body);
      const result = await authService.verifyMfa(req.auth!.userId, req.auth!.sessionId, body.code, req.requestId);
      sendSuccess(req, res, result, 200);
    } catch (err) {
      next(err);
    }
  });

  router.post('/mfa/toggle', authenticate, async (req, res, next) => {
    try {
      const enable = z.object({ enabled: z.boolean() }).parse(req.body).enabled;
      const result = await authService.toggleMfa(req.auth!.userId, enable);
      sendSuccess(req, res, result, 200);
    } catch (err) {
      next(err);
    }
  });

  router.post('/reauth', authenticate, async (req, res, next) => {
    try {
      const body = ReauthSchema.parse(req.body);
      const result = await authService.reauthenticate(req.auth!.userId, req.auth!.sessionId, body.password, req.requestId);
      sendSuccess(req, res, result, 200);
    } catch (err) {
      next(err);
    }
  });

  router.post('/logout', authenticate, async (req, res, next) => {
    try {
      await authService.revokeSession(req.auth!.sessionId, req.auth!.userId, req.auth!.role, req.requestId);
      sendSuccess(req, res, { loggedOut: true }, 200);
    } catch (err) {
      next(err);
    }
  });

  router.post('/logout-all', authenticate, async (req, res, next) => {
    try {
      await authService.revokeAllSessions(req.auth!.userId, req.auth!.role, req.requestId);
      sendSuccess(req, res, { allSessionsRevoked: true }, 200);
    } catch (err) {
      next(err);
    }
  });

  router.get('/me', authenticate, async (req, res, next) => {
    try {
      const userRes = await db.query(
        `SELECT u.id, u.email, u.full_name, u.role, u.status, u.mfa_enabled,
                cp.phone, cp.kyc_tier, cp.country_code, cp.daily_transfer_limit::text, cp.is_flagged
         FROM users u
         LEFT JOIN customer_profiles cp ON cp.user_id = u.id
         WHERE u.id = $1`,
        [req.auth!.userId]
      );
      sendSuccess(req, res, { user: userRes.rows[0], session: req.auth }, 200);
    } catch (err) {
      next(err);
    }
  });

  router.get('/sessions', authenticate, async (req, res, next) => {
    try {
      const sessionsRes = await db.query(
        `SELECT id, ip_address, user_agent, mfa_verified, last_reauth_at, expires_at, revoked_at, created_at
         FROM sessions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 20`,
        [req.auth!.userId]
      );
      sendSuccess(req, res, { sessions: sessionsRes.rows }, 200);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
