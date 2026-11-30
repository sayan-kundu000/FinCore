import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import type { DbClient } from '../../db/types.js';
import type { AppConfig } from '../../config/env.js';
import { LedgerService } from '../ledger/ledger.service.js';
import { AuditService } from '../audit/audit.service.js';
import { NotificationService } from '../notifications/notifications.service.js';
import {
  generateSimulatedTotp,
  hashSecret,
  sha256Hex,
  verifySecret,
  verifySimulatedTotp,
} from '../../utils/crypto.js';
import { formatMoneyFixed4, parseMoney } from '../../utils/money.js';
import { ConflictError, ForbiddenError, NotFoundError, UnauthorizedError } from '../../utils/errors.js';
import type { UserRole } from '../../middleware/auth.js';

export class AuthService {
  constructor(
    private db: DbClient,
    private cfg: AppConfig,
    private ledger: LedgerService,
    private audit: AuditService,
    private notifications: NotificationService
  ) {}

  async registerCustomer(input: {
    email: string;
    fullName: string;
    password: string;
    phone: string;
    transactionPin?: string;
    requestId?: string;
    ipAddress?: string;
  }) {
    const email = input.email.toLowerCase().trim();
    const existing = await this.db.query('SELECT id FROM users WHERE email = $1', [email]);
    if (existing.rows[0]) {
      throw new ConflictError('ERR_EMAIL_EXISTS', 'An account with this email already exists');
    }

    const passwordHash = await hashSecret(input.password);
    const pinHash = await hashSecret(input.transactionPin ?? '1234');
    const userId = crypto.randomUUID();
    const mfaSecret = crypto.randomBytes(16).toString('hex');

    await this.db.withTransaction(async (tx) => {
      await tx.query(
        `INSERT INTO users (id, email, full_name, password_hash, role, status, mfa_enabled, mfa_secret, transaction_pin_hash)
         VALUES ($1, $2, $3, $4, 'customer', 'ACTIVE', FALSE, $5, $6)`,
        [userId, email, input.fullName.trim(), passwordHash, mfaSecret, pinHash]
      );

      await tx.query(
        `INSERT INTO customer_profiles (id, user_id, phone, kyc_tier, country_code, daily_transfer_limit)
         VALUES ($1, $2, $3, 'SIMULATED_VERIFIED', 'US', 10000.0000)`,
        [crypto.randomUUID(), userId, input.phone.trim()]
      );

      const accountId = crypto.randomUUID();
      const accountNumber = `FC-USD-${Math.floor(10000000 + Math.random() * 89999999)}`;
      await tx.query(
        `INSERT INTO accounts (id, account_number, user_id, account_type, category, currency, status, balance, held_balance, is_simulated)
         VALUES ($1, $2, $3, 'LIABILITY', 'CUSTOMER_WALLET', 'USD', 'ACTIVE', 0.0000, 0.0000, TRUE)`,
        [accountId, accountNumber, userId]
      );

      await tx.query(
        `INSERT INTO wallets (id, account_id, user_id, label, currency, is_default, is_simulated)
         VALUES ($1, $2, $3, 'Primary USD Wallet (Simulated)', 'USD', TRUE, TRUE)`,
        [crypto.randomUUID(), accountId, userId]
      );

      // Fund new simulated customer wallet with $1,000.00 via balanced double-entry from SYS_TREASURY_USD
      const treasury = await this.ledger.getSystemAccount(tx, 'SYS_TREASURY_USD');
      const bonusScaled = parseMoney('1000.0000');
      const txId = crypto.randomUUID();
      await tx.query(
        `INSERT INTO transactions (id, reference_code, type, status, source_account_id, destination_account_id, amount, fee_amount, currency, description, initiated_by, settled_at)
         VALUES ($1, $2, 'DEPOSIT', 'SETTLED', $3, $4, $5::numeric, 0, 'USD', 'Simulated welcome funding', $6, NOW())`,
        [txId, `FUND-${Date.now()}-${txId.slice(0, 6).toUpperCase()}`, treasury.id, accountId, formatMoneyFixed4(bonusScaled), userId]
      );
      await this.ledger.postBalancedEntries(tx, {
        transactionId: txId,
        currency: 'USD',
        legs: [
          {
            accountId: treasury.id,
            entryType: 'DEBIT',
            amountScaled: bonusScaled,
            description: 'Treasury simulated welcome funding',
          },
          {
            accountId,
            entryType: 'CREDIT',
            amountScaled: bonusScaled,
            description: 'Simulated welcome balance credit',
          },
        ],
      });

      await this.audit.record(
        {
          actorUserId: userId,
          actorRole: 'customer',
          action: 'USER_REGISTERED',
          resourceType: 'user',
          resourceId: userId,
          requestId: input.requestId,
          ipAddress: input.ipAddress,
          outcome: 'SUCCESS',
          details: { accountNumber, initialSimulatedFunds: '1000.00' },
        },
        tx
      );
    });

    return this.login({
      email,
      password: input.password,
      requestId: input.requestId,
      ipAddress: input.ipAddress,
      userAgent: 'registration-flow',
    });
  }

  async login(input: {
    email: string;
    password: string;
    ipAddress?: string;
    userAgent?: string;
    requestId?: string;
  }) {
    const email = input.email.toLowerCase().trim();
    const res = await this.db.query<{
      id: string;
      email: string;
      full_name: string;
      password_hash: string;
      role: UserRole;
      status: string;
      mfa_enabled: boolean;
      mfa_secret: string | null;
    }>(
      `SELECT id, email, full_name, password_hash, role, status, mfa_enabled, mfa_secret
       FROM users WHERE email = $1`,
      [email]
    );
    const user = res.rows[0];
    if (!user) {
      await this.audit.record({
        action: 'LOGIN_FAILED',
        resourceType: 'user',
        requestId: input.requestId,
        ipAddress: input.ipAddress,
        outcome: 'DENIED',
        details: { email },
      });
      throw new UnauthorizedError('Invalid email or password');
    }
    if (user.status !== 'ACTIVE') {
      throw new ForbiddenError('Account is locked or suspended');
    }

    const ok = await verifySecret(input.password, user.password_hash);
    if (!ok) {
      await this.audit.record({
        actorUserId: user.id,
        actorRole: user.role,
        action: 'LOGIN_FAILED',
        resourceType: 'user',
        resourceId: user.id,
        requestId: input.requestId,
        ipAddress: input.ipAddress,
        outcome: 'DENIED',
      });
      throw new UnauthorizedError('Invalid email or password');
    }

    const sessionId = crypto.randomUUID();
    const rawRefresh = crypto.randomBytes(40).toString('hex');
    const refreshHash = sha256Hex(rawRefresh);
    const expiresAt = new Date(Date.now() + this.cfg.JWT_REFRESH_TTL_SECONDS * 1000);

    await this.db.query(
      `INSERT INTO sessions (id, user_id, refresh_token_hash, ip_address, user_agent, mfa_verified, last_reauth_at, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, NOW(), $7)`,
      [sessionId, user.id, refreshHash, input.ipAddress ?? null, input.userAgent ?? null, !user.mfa_enabled, expiresAt]
    );

    const accessToken = jwt.sign(
      { sub: user.id, sessionId, role: user.role, email: user.email },
      this.cfg.JWT_ACCESS_SECRET,
      { expiresIn: this.cfg.JWT_ACCESS_TTL_SECONDS }
    );

    let simulatedMfaPreview: string | undefined;
    if (user.mfa_enabled && user.mfa_secret) {
      simulatedMfaPreview = generateSimulatedTotp(user.mfa_secret);
      await this.notifications.sendSandbox({
        userId: user.id,
        channel: 'SMS_SANDBOX',
        recipient: email,
        subject: 'FinCore MFA Verification Code',
        body: `Your simulated MFA verification code is ${simulatedMfaPreview} (or sandbox code 654321).`,
      });
    }

    await this.audit.record({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'LOGIN_SUCCESS',
      resourceType: 'session',
      resourceId: sessionId,
      requestId: input.requestId,
      ipAddress: input.ipAddress,
      outcome: 'SUCCESS',
      details: { mfaRequired: user.mfa_enabled },
    });

    return {
      accessToken,
      refreshToken: rawRefresh,
      expiresIn: this.cfg.JWT_ACCESS_TTL_SECONDS,
      mfaRequired: user.mfa_enabled,
      ...(this.cfg.APP_ENV !== 'production' && simulatedMfaPreview ? { simulatedMfaCodeHint: simulatedMfaPreview } : {}),
      user: {
        id: user.id,
        email: user.email,
        fullName: user.full_name,
        role: user.role,
        mfaEnabled: user.mfa_enabled,
      },
    };
  }

  async refreshSession(rawRefreshToken: string, requestId?: string, ipAddress?: string) {
    const hash = sha256Hex(rawRefreshToken);
    const res = await this.db.query<{
      id: string;
      user_id: string;
      expires_at: string;
      revoked_at: string | null;
      email: string;
      role: UserRole;
      full_name: string;
      mfa_enabled: boolean;
    }>(
      `SELECT s.id, s.user_id, s.expires_at, s.revoked_at, u.email, u.role, u.full_name, u.mfa_enabled
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.refresh_token_hash = $1`,
      [hash]
    );

    const session = res.rows[0];
    if (!session || session.revoked_at || new Date(session.expires_at).getTime() <= Date.now()) {
      throw new UnauthorizedError('Refresh token is invalid, expired, or revoked');
    }

    const nextRefresh = crypto.randomBytes(40).toString('hex');
    const nextHash = sha256Hex(nextRefresh);
    const nextExpiry = new Date(Date.now() + this.cfg.JWT_REFRESH_TTL_SECONDS * 1000);

    await this.db.query(
      `UPDATE sessions SET refresh_token_hash = $1, expires_at = $2 WHERE id = $3`,
      [nextHash, nextExpiry, session.id]
    );

    const accessToken = jwt.sign(
      { sub: session.user_id, sessionId: session.id, role: session.role, email: session.email },
      this.cfg.JWT_ACCESS_SECRET,
      { expiresIn: this.cfg.JWT_ACCESS_TTL_SECONDS }
    );

    await this.audit.record({
      actorUserId: session.user_id,
      actorRole: session.role,
      action: 'TOKEN_REFRESHED',
      resourceType: 'session',
      resourceId: session.id,
      requestId,
      ipAddress,
      outcome: 'SUCCESS',
    });

    return {
      accessToken,
      refreshToken: nextRefresh,
      expiresIn: this.cfg.JWT_ACCESS_TTL_SECONDS,
      user: {
        id: session.user_id,
        email: session.email,
        fullName: session.full_name,
        role: session.role,
        mfaEnabled: session.mfa_enabled,
      },
    };
  }

  async verifyMfa(userId: string, sessionId: string, code: string, requestId?: string) {
    const res = await this.db.query<{ mfa_secret: string | null; role: string }>(
      'SELECT mfa_secret, role FROM users WHERE id = $1',
      [userId]
    );
    const user = res.rows[0];
    if (!user || !user.mfa_secret) throw new NotFoundError('MFA secret not configured');
    if (!verifySimulatedTotp(user.mfa_secret, code)) {
      throw new UnauthorizedError('Invalid MFA verification code', 'ERR_INVALID_MFA_CODE');
    }
    await this.db.query('UPDATE sessions SET mfa_verified = TRUE WHERE id = $1', [sessionId]);
    await this.audit.record({
      actorUserId: userId,
      actorRole: user.role,
      action: 'MFA_VERIFIED',
      resourceType: 'session',
      resourceId: sessionId,
      requestId,
      outcome: 'SUCCESS',
    });
    return { mfaVerified: true };
  }

  async toggleMfa(userId: string, enable: boolean) {
    const secret = crypto.randomBytes(16).toString('hex');
    await this.db.query(
      `UPDATE users SET mfa_enabled = $1, mfa_secret = COALESCE(mfa_secret, $2), updated_at = NOW() WHERE id = $3`,
      [enable, secret, userId]
    );
    const res = await this.db.query<{ mfa_secret: string }>('SELECT mfa_secret FROM users WHERE id = $1', [userId]);
    return {
      mfaEnabled: enable,
      sampleCode: enable ? generateSimulatedTotp(res.rows[0].mfa_secret) : undefined,
    };
  }

  async reauthenticate(userId: string, sessionId: string, password: string, requestId?: string) {
    const res = await this.db.query<{ password_hash: string; role: string }>(
      'SELECT password_hash, role FROM users WHERE id = $1',
      [userId]
    );
    const user = res.rows[0];
    if (!user) throw new NotFoundError('User not found');
    const ok = await verifySecret(password, user.password_hash);
    if (!ok) {
      await this.audit.record({
        actorUserId: userId,
        actorRole: user.role,
        action: 'REAUTH_FAILED',
        resourceType: 'session',
        resourceId: sessionId,
        requestId,
        outcome: 'DENIED',
      });
      throw new UnauthorizedError('Password reauthentication failed');
    }
    await this.db.query('UPDATE sessions SET last_reauth_at = NOW() WHERE id = $1', [sessionId]);
    await this.audit.record({
      actorUserId: userId,
      actorRole: user.role,
      action: 'REAUTH_SUCCESS',
      resourceType: 'session',
      resourceId: sessionId,
      requestId,
      outcome: 'SUCCESS',
    });
    return { reauthenticated: true, validForSeconds: this.cfg.REAUTH_TTL_SECONDS };
  }

  async revokeSession(sessionId: string, userId: string, role: string, requestId?: string) {
    await this.db.query('UPDATE sessions SET revoked_at = NOW() WHERE id = $1 AND user_id = $2', [sessionId, userId]);
    await this.audit.record({
      actorUserId: userId,
      actorRole: role,
      action: 'SESSION_REVOKED',
      resourceType: 'session',
      resourceId: sessionId,
      requestId,
      outcome: 'SUCCESS',
    });
  }

  async revokeAllSessions(userId: string, role: string, requestId?: string) {
    await this.db.query('UPDATE sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL', [userId]);
    await this.audit.record({
      actorUserId: userId,
      actorRole: role,
      action: 'ALL_SESSIONS_REVOKED',
      resourceType: 'user',
      resourceId: userId,
      requestId,
      outcome: 'SUCCESS',
    });
  }
}
