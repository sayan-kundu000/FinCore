import crypto from 'node:crypto';
import type { DbClient } from './types.js';
import { hashSecret } from '../utils/crypto.js';
import { formatMoneyFixed4, parseMoney } from '../utils/money.js';
import { LedgerService } from '../modules/ledger/ledger.service.js';
import { logger } from '../config/logger.js';

// Fixed deterministic UUIDs for idempotent sandbox seed fixtures
export const SEED_IDS = {
  SYS_TREASURY: '00000000-0000-4000-8000-000000000001',
  SYS_CLEARING: '00000000-0000-4000-8000-000000000002',
  SYS_FEE_REV: '00000000-0000-4000-8000-000000000003',
  SYS_SETTLEMENT_POOL: '00000000-0000-4000-8000-000000000004',

  USER_ALICE: '11111111-1111-4000-8000-000000000001',
  USER_BOB: '11111111-1111-4000-8000-000000000002',
  USER_SUPPORT: '11111111-1111-4000-8000-000000000003',
  USER_OPS: '11111111-1111-4000-8000-000000000004',
  USER_FINANCE: '11111111-1111-4000-8000-000000000005',
  USER_ADMIN: '11111111-1111-4000-8000-000000000006',

  ACC_ALICE_USD: '22222222-2222-4000-8000-000000000001',
  ACC_ALICE_SAVINGS: '22222222-2222-4000-8000-000000000002',
  ACC_BOB_USD: '22222222-2222-4000-8000-000000000003',
};

export async function seedDatabase(db: DbClient): Promise<void> {
  const existing = await db.query<{ cnt: string }>('SELECT COUNT(*)::text AS cnt FROM users');
  if (Number(existing.rows[0].cnt) > 0) {
    logger.info('Seed skipped: database already contains users');
    return;
  }

  const demoPasswordHash = await hashSecret('FinCoreDemo!2026');
  const demoPinHash = await hashSecret('1234');
  const ledger = new LedgerService(db);

  await db.withTransaction(async (tx) => {
    // 1. System double-entry chart of accounts
    const systemAccounts = [
      [SEED_IDS.SYS_TREASURY, 'SYS-TREASURY-USD', 'ASSET', 'SYSTEM_TREASURY'],
      [SEED_IDS.SYS_CLEARING, 'SYS-CLEARING-USD', 'LIABILITY', 'SYSTEM_CLEARING'],
      [SEED_IDS.SYS_FEE_REV, 'SYS-FEE-REVENUE-USD', 'REVENUE', 'FEE_REVENUE'],
      [SEED_IDS.SYS_SETTLEMENT_POOL, 'SYS-SETTLEMENT-USD', 'LIABILITY', 'SETTLEMENT_POOL'],
    ];
    for (const [id, accNum, accType, cat] of systemAccounts) {
      await tx.query(
        `INSERT INTO accounts (id, account_number, user_id, account_type, category, currency, status, balance, held_balance, is_simulated)
         VALUES ($1, $2, NULL, $3, $4, 'USD', 'ACTIVE', 0.0000, 0.0000, TRUE)`,
        [id, accNum, accType, cat]
      );
    }

    // Also map canonical lookup numbers used by services
    await tx.query(`UPDATE accounts SET account_number = 'SYS_TREASURY_USD' WHERE id = $1`, [SEED_IDS.SYS_TREASURY]);
    await tx.query(`UPDATE accounts SET account_number = 'SYS_CLEARING_USD' WHERE id = $1`, [SEED_IDS.SYS_CLEARING]);
    await tx.query(`UPDATE accounts SET account_number = 'SYS_FEE_REVENUE_USD' WHERE id = $1`, [SEED_IDS.SYS_FEE_REV]);
    await tx.query(`UPDATE accounts SET account_number = 'SYS_SETTLEMENT_POOL_USD' WHERE id = $1`, [SEED_IDS.SYS_SETTLEMENT_POOL]);

    // 2. Five synthetic RBAC roles (plus second customer Bob for peer transfers)
    const users = [
      { id: SEED_IDS.USER_ALICE, email: 'alice@fincore.sim', name: 'Alice Morgan (Customer)', role: 'customer', mfa: false },
      { id: SEED_IDS.USER_BOB, email: 'bob@fincore.sim', name: 'Bob Carter (Customer)', role: 'customer', mfa: false },
      { id: SEED_IDS.USER_SUPPORT, email: 'support@fincore.sim', name: 'Clara Support (Support Agent)', role: 'support_agent', mfa: true },
      { id: SEED_IDS.USER_OPS, email: 'ops@fincore.sim', name: 'David Analyst (Operations Analyst)', role: 'operations_analyst', mfa: false },
      { id: SEED_IDS.USER_FINANCE, email: 'finance@fincore.sim', name: 'Elena Finance (Finance Admin)', role: 'finance_admin', mfa: false },
      { id: SEED_IDS.USER_ADMIN, email: 'admin@fincore.sim', name: 'Frank Admin (Platform Admin)', role: 'platform_admin', mfa: false },
    ];

    for (const u of users) {
      await tx.query(
        `INSERT INTO users (id, email, full_name, password_hash, role, status, mfa_enabled, mfa_secret, transaction_pin_hash)
         VALUES ($1, $2, $3, $4, $5, 'ACTIVE', $6, $7, $8)`,
        [u.id, u.email, u.name, demoPasswordHash, u.role, u.mfa, crypto.randomBytes(16).toString('hex'), demoPinHash]
      );
      await tx.query(
        `INSERT INTO customer_profiles (id, user_id, phone, kyc_tier, country_code, daily_transfer_limit)
         VALUES ($1, $2, '+1-555-0100', 'SIMULATED_VERIFIED', 'US', 25000.0000)`,
        [crypto.randomUUID(), u.id]
      );
    }

    // 3. Customer Wallets
    const wallets = [
      { accId: SEED_IDS.ACC_ALICE_USD, accNum: 'FC-USD-10000001', userId: SEED_IDS.USER_ALICE, label: 'Primary Checking Wallet (Simulated)', def: true },
      { accId: SEED_IDS.ACC_ALICE_SAVINGS, accNum: 'FC-USD-10000002', userId: SEED_IDS.USER_ALICE, label: 'Reserve Savings Wallet (Simulated)', def: false },
      { accId: SEED_IDS.ACC_BOB_USD, accNum: 'FC-USD-10000003', userId: SEED_IDS.USER_BOB, label: 'Primary Checking Wallet (Simulated)', def: true },
    ];
    for (const w of wallets) {
      await tx.query(
        `INSERT INTO accounts (id, account_number, user_id, account_type, category, currency, status, balance, held_balance, is_simulated)
         VALUES ($1, $2, $3, 'LIABILITY', 'CUSTOMER_WALLET', 'USD', 'ACTIVE', 0.0000, 0.0000, TRUE)`,
        [w.accId, w.accNum, w.userId]
      );
      await tx.query(
        `INSERT INTO wallets (id, account_id, user_id, label, currency, is_default, is_simulated)
         VALUES ($1, $2, $3, $4, 'USD', $5, TRUE)`,
        [crypto.randomUUID(), w.accId, w.userId, w.label, w.def]
      );
    }

    // 4. Initial balanced funding transactions from SYS_TREASURY_USD
    const fundings: Array<[string, string, string]> = [
      [SEED_IDS.ACC_ALICE_USD, '25000.0000', 'Initial simulated checking balance'],
      [SEED_IDS.ACC_ALICE_SAVINGS, '10000.0000', 'Initial simulated reserve savings'],
      [SEED_IDS.ACC_BOB_USD, '15000.0000', 'Initial simulated checking balance'],
    ];

    for (const [accId, amtStr, desc] of fundings) {
      const txId = crypto.randomUUID();
      const amt = parseMoney(amtStr);
      await tx.query(
        `INSERT INTO transactions (id, reference_code, type, status, source_account_id, destination_account_id, amount, fee_amount, currency, description, initiated_by, settled_at)
         VALUES ($1, $2, 'DEPOSIT', 'SETTLED', $3, $4, $5::numeric, 0, 'USD', $6, $7, NOW())`,
        [txId, `INIT-${txId.slice(0, 8).toUpperCase()}`, SEED_IDS.SYS_TREASURY, accId, formatMoneyFixed4(amt), desc, SEED_IDS.USER_ADMIN]
      );
      await ledger.postBalancedEntries(tx, {
        transactionId: txId,
        currency: 'USD',
        legs: [
          { accountId: SEED_IDS.SYS_TREASURY, entryType: 'DEBIT', amountScaled: amt, description: desc },
          { accountId: accId, entryType: 'CREDIT', amountScaled: amt, description: desc },
        ],
      });
    }

    // 5. Beneficiaries for Alice & Bob
    const benBobId = crypto.randomUUID();
    await tx.query(
      `INSERT INTO beneficiaries (id, user_id, name, account_number, bank_code, currency, nickname, status)
       VALUES ($1, $2, 'Bob Carter', 'FC-USD-10000003', 'FINCORE-SIM', 'USD', 'Bob Checking', 'VERIFIED'),
              ($3, $2, 'Apex Cloud Vendor (Simulated)', 'EXT-SIM-884210', 'SIM-CLEARING', 'USD', 'Cloud Ops', 'VERIFIED')`,
      [benBobId, SEED_IDS.USER_ALICE, crypto.randomUUID()]
    );

    // 6. Sample Settled Peer Transfer Alice -> Bob ($450.00 + $2.25 fee) so reports, statements, disputes have live history!
    const sampleTxId = crypto.randomUUID();
    const transferAmt = parseMoney('450.0000');
    const feeAmt = parseMoney('2.2500');
    await tx.query(
      `INSERT INTO transactions (id, reference_code, type, status, source_account_id, destination_account_id, beneficiary_id, amount, fee_amount, currency, description, initiated_by, settled_at)
       VALUES ($1, 'TX-DEMO-1001', 'TRANSFER', 'SETTLED', $2, $3, $4, $5::numeric, $6::numeric, 'USD', 'Simulated invoice settlement to Bob', $7, NOW())`,
      [sampleTxId, SEED_IDS.ACC_ALICE_USD, SEED_IDS.ACC_BOB_USD, benBobId, formatMoneyFixed4(transferAmt), formatMoneyFixed4(feeAmt), SEED_IDS.USER_ALICE]
    );
    await ledger.postBalancedEntries(tx, {
      transactionId: sampleTxId,
      currency: 'USD',
      legs: [
        { accountId: SEED_IDS.ACC_ALICE_USD, entryType: 'DEBIT', amountScaled: transferAmt, description: 'Transfer debit TX-DEMO-1001' },
        { accountId: SEED_IDS.ACC_BOB_USD, entryType: 'CREDIT', amountScaled: transferAmt, description: 'Transfer credit TX-DEMO-1001' },
        { accountId: SEED_IDS.ACC_ALICE_USD, entryType: 'DEBIT', amountScaled: feeAmt, description: 'Transfer fee TX-DEMO-1001' },
        { accountId: SEED_IDS.SYS_FEE_REV, entryType: 'CREDIT', amountScaled: feeAmt, description: 'Fee revenue TX-DEMO-1001' },
      ],
    });

    // 7. Sample Open Risk Alert & Sample Payment Intent + Settlement
    await tx.query(
      `INSERT INTO risk_alerts (id, user_id, transaction_id, risk_score, severity, rule_codes, explanation, status)
       VALUES ($1, $2, $3, 52.00, 'MEDIUM', '["FIRST_TIME_LARGE_BENEFICIARY"]'::jsonb, 'Simulated sample alert: transfer exceeded baseline peer threshold.', 'OPEN')`,
      [crypto.randomUUID(), SEED_IDS.USER_ALICE, sampleTxId]
    );

    const samplePiId = crypto.randomUUID();
    await tx.query(
      `INSERT INTO payment_intents (id, provider, provider_intent_id, user_id, wallet_account_id, transaction_id, amount, currency, status, client_secret)
       VALUES ($1, 'SIMULATED_PAY', 'pi_sim_seed_0001', $2, $3, $4, 450.0000, 'USD', 'SUCCEEDED', 'cs_sim_seed_0001')`,
      [samplePiId, SEED_IDS.USER_ALICE, SEED_IDS.ACC_ALICE_USD, sampleTxId]
    );

    await tx.query(
      `INSERT INTO settlements (id, payment_intent_id, transaction_id, provider_event_id, gross_amount, provider_fee, net_amount, currency, status, settled_at)
       VALUES ($1, $2, $3, 'evt_sim_seed_0001', 450.0000, 0.0000, 450.0000, 'USD', 'SETTLED', NOW())`,
      [crypto.randomUUID(), samplePiId, sampleTxId]
    );

    await tx.query(
      `INSERT INTO provider_events (id, provider, provider_event_id, event_type, payload, signature_valid, processing_status, processed_at)
       VALUES ($1, 'SIMULATED_PAY', 'evt_sim_seed_0001', 'payment_intent.succeeded', '{"eventId":"evt_sim_seed_0001","amount":"450.00"}'::jsonb, TRUE, 'PROCESSED', NOW())`,
      [crypto.randomUUID()]
    );

    await tx.query(
      `INSERT INTO notifications (id, user_id, channel, recipient, subject, body, status)
       VALUES ($1, $2, 'EMAIL_SANDBOX', 'alice@fincore.sim', 'Welcome to FinCore Simulated Finance', 'Your simulated checking and savings wallets are funded with virtual test credits.', 'SENT_SANDBOX')`,
      [crypto.randomUUID(), SEED_IDS.USER_ALICE]
    );
  });

  logger.info('Seeded FinCore synthetic database successfully');
}
