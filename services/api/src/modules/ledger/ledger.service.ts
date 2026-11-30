import crypto from 'node:crypto';
import type { DbClient, DbExecutor } from '../../db/types.js';
import { formatMoneyFixed4, parseMoney } from '../../utils/money.js';
import { InsufficientFundsError, NotFoundError, UnprocessableError } from '../../utils/errors.js';

export type AccountType = 'ASSET' | 'LIABILITY' | 'EQUITY' | 'REVENUE' | 'EXPENSE';

export interface AccountRow {
  id: string;
  account_number: string;
  user_id: string | null;
  account_type: AccountType;
  category: string;
  currency: string;
  status: string;
  balance: string;
  held_balance: string;
  version: number;
  is_simulated: boolean;
}

export interface LedgerLegInput {
  accountId: string;
  entryType: 'DEBIT' | 'CREDIT';
  amountScaled: bigint;
  currency?: string;
  description: string;
}

export function isNormalCreditAccount(accountType: AccountType): boolean {
  return accountType === 'LIABILITY' || accountType === 'EQUITY' || accountType === 'REVENUE';
}

export function applyLedgerDelta(
  currentBalanceScaled: bigint,
  accountType: AccountType,
  entryType: 'DEBIT' | 'CREDIT',
  amountScaled: bigint
): bigint {
  const normalCredit = isNormalCreditAccount(accountType);
  if (normalCredit) {
    return entryType === 'CREDIT'
      ? currentBalanceScaled + amountScaled
      : currentBalanceScaled - amountScaled;
  }
  return entryType === 'DEBIT'
    ? currentBalanceScaled + amountScaled
    : currentBalanceScaled - amountScaled;
}

export class LedgerService {
  constructor(private db: DbClient) {}

  /**
   * Acquires pessimistic row-level locks (`FOR UPDATE`) in deterministic sorted UUID order
   * to eliminate deadlocks when concurrent transfers lock overlapping account pairs.
   */
  async lockAccountsOrdered(tx: DbExecutor, accountIds: string[]): Promise<Map<string, AccountRow>> {
    const uniqueSorted = [...new Set(accountIds)].sort();
    const map = new Map<string, AccountRow>();
    for (const id of uniqueSorted) {
      const res = await tx.query<AccountRow>(
        `SELECT id, account_number, user_id, account_type, category, currency, status, balance::text, held_balance::text, version, is_simulated
         FROM accounts WHERE id = $1 FOR UPDATE`,
        [id]
      );
      const row = res.rows[0];
      if (!row) {
        throw new NotFoundError(`Ledger account ${id} not found`);
      }
      map.set(id, row);
    }
    return map;
  }

  async postBalancedEntries(
    tx: DbExecutor,
    params: {
      transactionId: string;
      currency: string;
      legs: LedgerLegInput[];
      lockedAccounts?: Map<string, AccountRow>;
    }
  ): Promise<void> {
    if (params.legs.length < 2) {
      throw new UnprocessableError(
        'ERR_LEDGER_UNBALANCED',
        'Double-entry ledger transaction requires at least 2 entries'
      );
    }

    let debitTotal = 0n;
    let creditTotal = 0n;
    for (const leg of params.legs) {
      if (leg.amountScaled <= 0n) {
        throw new UnprocessableError('ERR_INVALID_AMOUNT', 'Ledger entry amount must be strictly positive');
      }
      if (leg.entryType === 'DEBIT') debitTotal += leg.amountScaled;
      else creditTotal += leg.amountScaled;
    }

    if (debitTotal !== creditTotal) {
      throw new UnprocessableError(
        'ERR_LEDGER_UNBALANCED',
        `Unbalanced double-entry transaction rejected: debits (${formatMoneyFixed4(debitTotal)}) != credits (${formatMoneyFixed4(creditTotal)})`
      );
    }

    const accountMap =
      params.lockedAccounts ??
      (await this.lockAccountsOrdered(
        tx,
        params.legs.map((l) => l.accountId)
      ));

    // Track cumulative balance per account across multiple legs within the same transaction
    const workingBalances = new Map<string, bigint>();
    for (const [id, acc] of accountMap.entries()) {
      workingBalances.set(id, parseMoney(acc.balance));
    }

    for (const leg of params.legs) {
      const acc = accountMap.get(leg.accountId);
      if (!acc) throw new NotFoundError(`Account ${leg.accountId} missing from lock set`);
      if (acc.status === 'CLOSED') {
        throw new UnprocessableError('ERR_ACCOUNT_CLOSED', `Account ${acc.account_number} is closed`);
      }

      const prevBal = workingBalances.get(leg.accountId)!;
      const nextBal = applyLedgerDelta(prevBal, acc.account_type, leg.entryType, leg.amountScaled);

      if (acc.category === 'CUSTOMER_WALLET') {
        const held = parseMoney(acc.held_balance);
        if (nextBal < 0n || nextBal < held) {
          throw new InsufficientFundsError(
            `Insufficient available funds in account ${acc.account_number}`
          );
        }
      }

      workingBalances.set(leg.accountId, nextBal);
      const runningBalStr = formatMoneyFixed4(nextBal);

      await tx.query(
        `INSERT INTO ledger_entries (id, transaction_id, account_id, entry_type, amount, currency, running_balance, description)
         VALUES ($1, $2, $3, $4, $5::numeric, $6, $7::numeric, $8)`,
        [
          crypto.randomUUID(),
          params.transactionId,
          leg.accountId,
          leg.entryType,
          formatMoneyFixed4(leg.amountScaled),
          leg.currency ?? params.currency,
          runningBalStr,
          leg.description,
        ]
      );
    }

    // Persist final account balances and bump optimistic concurrency version counter
    for (const [id, newBal] of workingBalances.entries()) {
      const original = accountMap.get(id)!;
      if (newBal !== parseMoney(original.balance)) {
        const upd = await tx.query(
          `UPDATE accounts
           SET balance = $1::numeric, version = version + 1, updated_at = NOW()
           WHERE id = $2 AND version = $3`,
          [formatMoneyFixed4(newBal), id, original.version]
        );
        if (upd.rowCount !== 1) {
          throw new UnprocessableError('ERR_CONCURRENCY_CONFLICT', 'Optimistic version conflict on account update');
        }
      }
    }
  }

  async placeHold(
    tx: DbExecutor,
    params: { accountId: string; amountScaled: bigint; reason: string; transactionId?: string }
  ): Promise<string> {
    const locked = await this.lockAccountsOrdered(tx, [params.accountId]);
    const acc = locked.get(params.accountId)!;
    if (acc.status !== 'ACTIVE') {
      throw new UnprocessableError('ERR_ACCOUNT_NOT_ACTIVE', `Account ${acc.account_number} is ${acc.status}`);
    }
    const bal = parseMoney(acc.balance);
    const held = parseMoney(acc.held_balance);
    const available = bal - held;
    if (available < params.amountScaled) {
      throw new InsufficientFundsError('Insufficient available balance to place hold');
    }
    const newHeld = held + params.amountScaled;
    await tx.query(
      `UPDATE accounts SET held_balance = $1::numeric, version = version + 1, updated_at = NOW() WHERE id = $2`,
      [formatMoneyFixed4(newHeld), params.accountId]
    );
    const holdId = crypto.randomUUID();
    await tx.query(
      `INSERT INTO holds (id, account_id, transaction_id, amount, reason, status, expires_at)
       VALUES ($1, $2, $3, $4::numeric, $5, 'ACTIVE', NOW() + INTERVAL '24 hours')`,
      [holdId, params.accountId, params.transactionId ?? null, formatMoneyFixed4(params.amountScaled), params.reason]
    );
    return holdId;
  }

  async releaseHold(tx: DbExecutor, holdId: string, finalStatus: 'CAPTURED' | 'RELEASED' = 'RELEASED'): Promise<void> {
    const holdRes = await tx.query<{ id: string; account_id: string; amount: string; status: string }>(
      `SELECT id, account_id, amount::text, status FROM holds WHERE id = $1 FOR UPDATE`,
      [holdId]
    );
    const hold = holdRes.rows[0];
    if (!hold) throw new NotFoundError('Hold record not found');
    if (hold.status !== 'ACTIVE') return;

    const locked = await this.lockAccountsOrdered(tx, [hold.account_id]);
    const acc = locked.get(hold.account_id)!;
    const held = parseMoney(acc.held_balance);
    const holdAmt = parseMoney(hold.amount);
    const nextHeld = held >= holdAmt ? held - holdAmt : 0n;

    await tx.query(
      `UPDATE accounts SET held_balance = $1::numeric, version = version + 1, updated_at = NOW() WHERE id = $2`,
      [formatMoneyFixed4(nextHeld), hold.account_id]
    );
    await tx.query(`UPDATE holds SET status = $1, updated_at = NOW() WHERE id = $2`, [finalStatus, holdId]);
  }

  async getSystemAccount(tx: DbExecutor, accountNumber: string): Promise<AccountRow> {
    const res = await tx.query<AccountRow>(
      `SELECT id, account_number, user_id, account_type, category, currency, status, balance::text, held_balance::text, version, is_simulated
       FROM accounts WHERE account_number = $1`,
      [accountNumber]
    );
    if (!res.rows[0]) {
      throw new NotFoundError(`System account ${accountNumber} not configured`);
    }
    return res.rows[0];
  }

  async verifyGlobalInvariant(): Promise<{
    balanced: boolean;
    totalDebits: string;
    totalCredits: string;
    unbalancedTransactionCount: number;
    assetTotal: string;
    liabilityPlusRevenueTotal: string;
    negativeWalletCount: number;
  }> {
    const totalsRes = await this.db.query<{ debits: string; credits: string }>(
      `SELECT
         COALESCE(SUM(CASE WHEN entry_type = 'DEBIT' THEN amount ELSE 0 END), 0)::text AS debits,
         COALESCE(SUM(CASE WHEN entry_type = 'CREDIT' THEN amount ELSE 0 END), 0)::text AS credits
       FROM ledger_entries`
    );

    const unbalancedRes = await this.db.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM (
         SELECT transaction_id
         FROM ledger_entries
         GROUP BY transaction_id
         HAVING SUM(CASE WHEN entry_type = 'DEBIT' THEN amount ELSE 0 END)
             <> SUM(CASE WHEN entry_type = 'CREDIT' THEN amount ELSE 0 END)
       ) t`
    );

    const eqRes = await this.db.query<{ assets: string; liab_rev: string }>(
      `SELECT
         COALESCE(SUM(CASE WHEN account_type IN ('ASSET', 'EXPENSE') THEN balance ELSE 0 END), 0)::text AS assets,
         COALESCE(SUM(CASE WHEN account_type IN ('LIABILITY', 'EQUITY', 'REVENUE') THEN balance ELSE 0 END), 0)::text AS liab_rev
       FROM accounts`
    );

    const negRes = await this.db.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM accounts
       WHERE category = 'CUSTOMER_WALLET' AND (balance < 0 OR balance < held_balance)`
    );

    const debits = parseMoney(totalsRes.rows[0].debits);
    const credits = parseMoney(totalsRes.rows[0].credits);
    const assets = parseMoney(eqRes.rows[0].assets);
    const liabRev = parseMoney(eqRes.rows[0].liab_rev);
    const unbalancedTransactionCount = Number(unbalancedRes.rows[0].cnt);
    const negativeWalletCount = Number(negRes.rows[0].cnt);

    return {
      balanced:
        debits === credits &&
        assets === liabRev &&
        unbalancedTransactionCount === 0 &&
        negativeWalletCount === 0,
      totalDebits: formatMoneyFixed4(debits),
      totalCredits: formatMoneyFixed4(credits),
      unbalancedTransactionCount,
      assetTotal: formatMoneyFixed4(assets),
      liabilityPlusRevenueTotal: formatMoneyFixed4(liabRev),
      negativeWalletCount,
    };
  }
}
