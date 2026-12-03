/** Recorded escrow evidence, not a fresh on-chain solvency check. */
export function hasRecordedRewardFunding(dare: {
  isSimulated: boolean;
  txHash?: string | null;
  onChainDareId?: string | null;
}): boolean {
  return (
    !dare.isSimulated &&
    /^0x[0-9a-f]{64}$/i.test(dare.txHash ?? "") &&
    /^[1-9][0-9]*$/.test(dare.onChainDareId ?? "")
  );
}

/** Persisted settlement reference; not a fresh chain read for historical data. */
export function hasRecordedRewardPayout(dare: Parameters<typeof hasRecordedRewardFunding>[0] & {
  status: string; bounty: number; verifyTxHash?: string | null;
}): boolean {
  return dare.status === 'VERIFIED' && Number.isFinite(dare.bounty) && dare.bounty > 0 &&
    hasRecordedRewardFunding(dare) && /^0x[0-9a-f]{64}$/i.test(dare.verifyTxHash ?? '') &&
    dare.verifyTxHash?.toLowerCase() !== dare.txHash?.toLowerCase();
}

/** The current canonical V2 contract fixes the beneficiary when it is funded.
 * Do not advertise or accept public open claims until a reviewed recipient-binding
 * rail exists. Database assignment cannot change V2 escrow ownership. */
export const OPEN_PAID_ESCROW_SUPPORTED = false;

/** Legacy public discovery must not reintroduce simulated, unbound, or unfunded cash. */
export function hasDisplayableRealReward(dare: Parameters<typeof hasRecordedRewardFunding>[0] & { bounty: number; targetWalletAddress?: string | null }) {
  return dare.bounty === 0 || (dare.bounty > 0 && hasRecordedRewardFunding(dare) && (OPEN_PAID_ESCROW_SUPPORTED || (/^0x[0-9a-f]{40}$/i.test(dare.targetWalletAddress ?? '') && !/^0x0{40}$/i.test(dare.targetWalletAddress ?? ''))));
}
