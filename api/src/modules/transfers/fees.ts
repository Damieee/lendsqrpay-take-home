import { config } from '../../config';

export function calculateTransferFee(amount: number): number {
  const { feeRate, feeMin, feeCap } = config.transfers;
  return Math.min(Math.max(amount * feeRate, feeMin), feeCap);
}
