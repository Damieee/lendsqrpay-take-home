import { config } from '../../config';
import { applyRate } from '../../lib/money';

export function calculateTransferFee(amount: number): number {
  const { feeRate, feeMin, feeCap } = config.transfers;
  return Math.min(Math.max(applyRate(amount, feeRate), feeMin), feeCap);
}
