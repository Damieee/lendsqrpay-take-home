export const CURRENCY = 'NGN';

const RATE_SCALE = 1_000_000;

/**
 * Rounds half up to the kobo. `value * 100` is first cut to 15 significant digits so that
 * amounts such as 1.005, which floating point stores as 1.00499..., still round up.
 */
export function roundMoney(value: number): number {
  return Math.round(Number((value * 100).toPrecision(15))) / 100;
}

export function toKobo(amount: number): number {
  return Math.round(Number((amount * 100).toPrecision(15)));
}

export function fromKobo(kobo: number): number {
  return kobo / 100;
}

/** `amount * rate * times`, computed in whole kobo and rounded half up once, at the end. */
export function applyRate(amount: number, rate: number, times = 1): number {
  const scaled = BigInt(toKobo(amount)) * BigInt(Math.round(rate * RATE_SCALE)) * BigInt(times);
  const scale = BigInt(RATE_SCALE);
  return fromKobo(Number((scaled * 2n + scale) / (scale * 2n)));
}

export function isValidAmount(value: number): boolean {
  return Number.isFinite(value) && value > 0 && roundMoney(value) === value;
}

export function sumMoney(values: number[]): number {
  return roundMoney(values.reduce((total, value) => total + value, 0));
}
