import { nextSlot } from '../../src/modules/auto-repay/auto-repay.schedule';

const lagos = (local: string) => new Date(`${local}+01:00`);

describe('auto-repay slots for an instalment due on 10 June', () => {
  it.each([
    ['2025-05-01T12:00:00', '2025-06-10T08:00:00'],
    ['2025-06-10T07:59:59', '2025-06-10T08:00:00'],
    ['2025-06-10T08:00:00', '2025-06-10T14:00:00'],
    ['2025-06-10T14:00:01', '2025-06-10T20:00:00'],
    ['2025-06-10T20:00:00', '2025-06-11T08:00:00'],
    ['2025-06-10T23:59:59', '2025-06-11T08:00:00'],
    ['2025-06-11T00:00:00', '2025-06-11T08:00:00'],
    ['2025-06-11T08:00:00', '2025-06-12T08:00:00'], // three tries on the due date only
    ['2025-06-30T15:00:00', '2025-07-01T08:00:00'],
  ])('after %s comes %s', (after, expected) => {
    expect(nextSlot('2025-06-10', lagos(after))).toEqual(lagos(expected));
  });
});
