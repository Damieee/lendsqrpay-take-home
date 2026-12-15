export const CURRENCY = 'NGN';

export function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

export function toKobo(amount: number): number {
  return Math.round(amount * 100);
}

export function fromKobo(kobo: number): number {
  return kobo / 100;
}

export function isValidAmount(value: number): boolean {
  return Number.isFinite(value) && value > 0 && roundMoney(value) === value;
}

export function sumMoney(values: number[]): number {
  return roundMoney(values.reduce((total, value) => total + value, 0));
}
