import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import type { AppConfig } from '../config/env.js';
import type { DbClient } from '../db/types.js';
import { ForbiddenError, ReauthRequiredError, UnauthorizedError } from '../utils/errors.js';

export type UserRole =
  | 'customer'
  | 'support_agent'
  | 'operations_analyst'
  | 'finance_admin'
  | 'platform_admin';

export interface AuthUser {
  userId: string;
  sessionId: string;
  email: string;
  role: UserRole;
  mfaVerified: boolean;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthUser;
    }
  }
}

export function createAuthMiddleware(db: DbClient, cfg: AppConfig) {
  async function authenticate(req: Request, _res: Response, next: NextFunction): Promise<void> {
    try {
      const header = req.header('authorization');
      if (!header || !header.startsWith('Bearer ')) {
        throw new UnauthorizedError('Missing or malformed Bearer token');
      }
      const token = header.slice(7).trim();
      let decoded: jwt.JwtPayload;
      try {
        decoded = jwt.verify(token, cfg.JWT_ACCESS_SECRET) as jwt.JwtPayload;
      } catch {
        throw new UnauthorizedError('Access token is invalid or expired');
      }

      const sessionRes = await db.query<{
        id: string;
        user_id: string;
        mfa_verified: boolean;
        revoked_at: string | null;
        expires_at: string;
        role: UserRole;
        email: string;
        status: string;
      }>(
        `SELECT s.id, s.user_id, s.mfa_verified, s.revoked_at, s.expires_at, u.role, u.email, u.status
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.id = $1 AND s.user_id = $2`,
        [decoded.sessionId, decoded.sub]
      );

      const session = sessionRes.rows[0];
      if (!session) {
        throw new UnauthorizedError('Session does not exist');
      }
      if (session.revoked_at) {
        throw new UnauthorizedError('Session has been revoked');
      }
      if (new Date(session.expires_at).getTime() <= Date.now()) {
        throw new UnauthorizedError('Session has expired');
      }
      if (session.status !== 'ACTIVE') {
        throw new ForbiddenError('User account is locked or suspended');
      }

      req.auth = {
        userId: session.user_id,
        sessionId: session.id,
        email: session.email,
        role: session.role,
        mfaVerified: session.mfa_verified,
      };
      next();
    } catch (err) {
      next(err);
    }
  }

  function requireRole(...allowedRoles: UserRole[]) {
    return (req: Request, _res: Response, next: NextFunction): void => {
      if (!req.auth) {
        next(new UnauthorizedError());
        return;
      }
      if (!allowedRoles.includes(req.auth.role)) {
        next(new ForbiddenError(`Role '${req.auth.role}' is not authorized for this action`));
        return;
      }
      next();
    };
  }

  async function requireRecentReauth(req: Request, _res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.auth) throw new UnauthorizedError();
      const res = await db.query<{ last_reauth_at: string | null }>(
        'SELECT last_reauth_at FROM sessions WHERE id = $1',
        [req.auth.sessionId]
      );
      const lastReauth = res.rows[0]?.last_reauth_at;
      if (!lastReauth) {
        throw new ReauthRequiredError();
      }
      const ageSeconds = (Date.now() - new Date(lastReauth).getTime()) / 1000;
      if (ageSeconds > cfg.REAUTH_TTL_SECONDS) {
        throw new ReauthRequiredError();
      }
      next();
    } catch (err) {
      next(err);
    }
  }

  return { authenticate, requireRole, requireRecentReauth };
}
