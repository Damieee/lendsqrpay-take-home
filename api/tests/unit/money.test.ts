import { applyRate, fromKobo, isValidAmount, roundMoney, sumMoney, toKobo } from '../../src/lib/money';

describe('money helpers', () => {
  it('converts between naira and kobo', () => {
    expect(toKobo(1234.56)).toBe(123456);
    expect(fromKobo(123456)).toBe(1234.56);
  });

  it('rounds to two decimal places', () => {
    expect(roundMoney(10.126)).toBe(10.13);
    expect(roundMoney(10.124)).toBe(10.12);
  });

  it('rounds exact half kobo up, even when floating point stores slightly less', () => {
    expect(roundMoney(1.005)).toBe(1.01);
    expect(roundMoney(8.575)).toBe(8.58);
  });

  it('applies a rate in whole kobo and rounds half up', () => {
    expect(applyRate(2_001, 0.005)).toBe(10.01); // 10.005
    expect(applyRate(33_333.33, 0.005)).toBe(166.67); // 166.66665
    expect(applyRate(0.99, 0.005)).toBe(0); // 0.00495
    expect(applyRate(1, 0.005)).toBe(0.01); // 0.005
    expect(applyRate(100_000.01, 0.05, 3)).toBe(15_000); // 15000.0015
  });

  it('sums a list of amounts', () => {
    expect(sumMoney([100, 250.5, 49.5])).toBe(400);
  });

  it('accepts only positive amounts with at most two decimals', () => {
    expect(isValidAmount(500)).toBe(true);
    expect(isValidAmount(12.5)).toBe(true);
    expect(isValidAmount(0)).toBe(false);
    expect(isValidAmount(-20)).toBe(false);
    expect(isValidAmount(1.234)).toBe(false);
  });
});
