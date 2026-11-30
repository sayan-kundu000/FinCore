/**
 * Fixed-point monetary math using BigInt at scale 10^4 (matches PostgreSQL NUMERIC(19, 4)).
 * Binary floating-point (IEEE 754) arithmetic is strictly avoided for ledger balances and fees.
 */

const SCALE = 10000n;
const MONEY_RE = /^(-)?(\d+)(?:\.(\d{1,4}))?$/;

export function parseMoney(input: string | number): bigint {
  const str = typeof input === 'number' ? input.toFixed(4) : String(input).trim();
  const match = MONEY_RE.exec(str);
  if (!match) {
    throw new Error(`Invalid monetary format: "${input}"`);
  }
  const sign = match[1] ? -1n : 1n;
  const whole = BigInt(match[2]);
  const fracStr = (match[3] ?? '').padEnd(4, '0');
  const frac = BigInt(fracStr);
  return sign * (whole * SCALE + frac);
}

export function formatMoneyFixed4(scaled: bigint): string {
  const sign = scaled < 0n ? '-' : '';
  const abs = scaled < 0n ? -scaled : scaled;
  const whole = abs / SCALE;
  const frac = abs % SCALE;
  return `${sign}${whole}.${String(frac).padStart(4, '0')}`;
}

export function formatMoney2(scaled: bigint): string {
  // Round to 2 decimal places using ROUND_HALF_EVEN (banker's rounding)
  const sign = scaled < 0n ? -1n : 1n;
  const abs = scaled < 0n ? -scaled : scaled;
  const cents = abs / 100n;
  const rem = abs % 100n;
  let roundedCents = cents;
  if (rem > 50n || (rem === 50n && cents % 2n === 1n)) {
    roundedCents += 1n;
  }
  const finalVal = sign * roundedCents;
  const absFinal = finalVal < 0n ? -finalVal : finalVal;
  const whole = absFinal / 100n;
  const frac = absFinal % 100n;
  return `${finalVal < 0n ? '-' : ''}${whole}.${String(frac).padStart(2, '0')}`;
}

export function calculateTransferFee(amountScaled: bigint): bigint {
  if (amountScaled <= 0n) return 0n;
  // Standard FinCore simulated transfer fee: 0.50% (50 bps) capped at $25.00, minimum $0.25 for transfers >= $10.00, $0 below $10.00
  if (amountScaled < 10n * SCALE) {
    return 0n;
  }
  // Compute (amount * 50) / 10000 with ROUND_HALF_EVEN to nearest cent (100 scaled units)
  const raw = (amountScaled * 50n) / 10000n;
  const cents = raw / 100n;
  const rem = raw % 100n;
  let rounded = cents;
  if (rem > 50n || (rem === 50n && cents % 2n === 1n)) {
    rounded += 1n;
  }
  let fee = rounded * 100n;
  const minFee = 2500n; // $0.2500
  const maxFee = 250000n; // $25.0000
  if (fee < minFee) fee = minFee;
  if (fee > maxFee) fee = maxFee;
  return fee;
}
