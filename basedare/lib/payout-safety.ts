import { decodeEventLog, isAddress, parseAbi, parseUnits, zeroAddress, type Address, type Hash, type TransactionReceipt } from 'viem';
import { hasRecordedRewardFunding } from './reward-funding';

export type PayoutDare = {
  bounty: number;
  isSimulated: boolean;
  onChainDareId?: string | null;
  txHash?: string | null;
  stakerAddress?: string | null;
  targetWalletAddress?: string | null;
  claimedBy?: string | null;
};

export type SettlementKind = 'LIVE' | 'SIMULATED' | 'FREE';

/** Runtime simulation is never allowed to reclassify already-funded money. */
export function settlementKind(dare: Pick<PayoutDare, 'bounty' | 'isSimulated'>): SettlementKind {
  if (!Number.isFinite(dare.bounty) || dare.bounty < 0) throw Error('Invalid dare reward.');
  if (dare.bounty === 0) return 'FREE';
  return dare.isSimulated ? 'SIMULATED' : 'LIVE';
}

export function isTransactionHash(value: unknown): value is Hash {
  return typeof value === 'string' && /^0x[0-9a-f]{64}$/i.test(value);
}

const same = (left: unknown, right: string) => typeof left === 'string' && left.toLowerCase() === right.toLowerCase();
function address(value: unknown): Address {
  if (typeof value !== 'string' || !isAddress(value) || same(value, zeroAddress)) throw Error('Invalid payout address.');
  return value as Address;
}

export function livePayoutExpectation(dare: PayoutDare, config: { bounty: string; usdc: string; platform: string }) {
  if (settlementKind(dare) !== 'LIVE' || !hasRecordedRewardFunding(dare)) throw Error('Live escrow funding evidence is missing.');
  const beneficiary = address(dare.targetWalletAddress);
  if (dare.claimedBy && !same(dare.claimedBy, beneficiary)) throw Error('Claimant does not match escrow beneficiary.');
  const backer = address(dare.stakerAddress);
  const contract = address(config.bounty);
  const token = address(config.usdc);
  const platform = address(config.platform);
  if (same(beneficiary, platform) || same(beneficiary, contract) || same(platform, contract)) throw Error('Payout roles overlap.');
  const gross = parseUnits(dare.bounty.toFixed(6), 6);
  if (gross <= BigInt(0)) throw Error('Invalid escrow amount.');
  const fee = gross * BigInt(4) / BigInt(100);
  return { dareId: BigInt(dare.onChainDareId!), fundingHash: dare.txHash as Hash, beneficiary, backer, contract, token, platform, gross, fee, net: gross - fee };
}

export type PayoutExpectation = ReturnType<typeof livePayoutExpectation>;

export function assertActivePayoutEscrow(expected: PayoutExpectation, escrow: readonly [bigint, string, string, string, boolean]) {
  const [amount, recipient, , backer, settled] = escrow;
  if (settled || amount !== expected.gross || !same(recipient, expected.beneficiary) || !same(backer, expected.backer)) {
    throw Error('Active escrow does not match this dare and beneficiary.');
  }
}

const events = parseAbi([
  'event BountyFunded(uint256 indexed dareId, address indexed backer, uint256 amount)',
  'event BountyPayout(uint256 indexed dareId, uint256 streamerAmount, uint256 platformFee, uint256 referrerFee)',
  'event BountyRefund(uint256 indexed dareId, address indexed refundRecipient, uint256 amount)',
  'event Transfer(address indexed from, address indexed to, uint256 value)',
]);
type Receipt = Pick<TransactionReceipt, 'status' | 'transactionHash' | 'blockNumber' | 'logs'>;

function decoded(receipt: Receipt, emitter: Address) {
  return receipt.logs.flatMap(log => {
    if (!same(log.address, emitter)) return [];
    try { return [decodeEventLog({ abi: events, data: log.data, topics: log.topics })]; }
    catch { return []; }
  });
}

export function assertFundingReceipt(expected: PayoutExpectation, funding: Receipt) {
  if (funding.status !== 'success' || !same(funding.transactionHash, expected.fundingHash)) throw Error('Funding receipt is not confirmed.');
  const funded = decoded(funding, expected.contract).filter(log => log.eventName === 'BountyFunded' &&
    log.args.dareId === expected.dareId && same(log.args.backer, expected.backer) && log.args.amount === expected.gross);
  if (funded.length !== 1) throw Error('Funding receipt does not match this dare.');
}

/** A hash alone, a successful unrelated transaction, or a DB flag is not settlement. */
export function assertPayoutReceipts(expected: PayoutExpectation, funding: Receipt, payout: Receipt, payoutHash: Hash) {
  assertFundingReceipt(expected, funding);
  if (payout.status !== 'success' || !same(payout.transactionHash, payoutHash) || same(payoutHash, expected.fundingHash) || payout.blockNumber < funding.blockNumber) {
    throw Error('Payout receipt is not confirmed.');
  }
  const paid = decoded(payout, expected.contract).filter(log => log.eventName === 'BountyPayout' && log.args.dareId === expected.dareId);
  if (paid.length !== 1 || paid[0].eventName !== 'BountyPayout' || paid[0].args.streamerAmount !== expected.net ||
      paid[0].args.platformFee !== expected.fee || paid[0].args.referrerFee !== BigInt(0)) throw Error('Payout event does not match the expected settlement.');
  const outgoing = decoded(payout, expected.token).filter(log => log.eventName === 'Transfer' && same(log.args.from, expected.contract));
  // Other payouts in a batched transaction must not accidentally satisfy this claim.
  // V2 sends exactly one platform and one beneficiary transfer from this escrow.
  const amountTo = (recipient: Address) => outgoing.reduce((sum, log) => sum + (log.eventName === 'Transfer' && same(log.args.to, recipient) ? log.args.value : BigInt(0)), BigInt(0));
  if (outgoing.length !== 2 || amountTo(expected.beneficiary) !== expected.net || amountTo(expected.platform) !== expected.fee) {
    throw Error('USDC transfers do not match the beneficiary and platform settlement.');
  }
}

/** Refund evidence must bind the original funding to a full transfer to its backer. */
export function assertRefundReceipts(expected: PayoutExpectation, funding: Receipt, refund: Receipt, refundHash: Hash) {
  assertFundingReceipt(expected, funding);
  if (refund.status !== 'success' || !same(refund.transactionHash, refundHash) || same(refundHash, expected.fundingHash) || refund.blockNumber < funding.blockNumber) throw Error('Refund receipt is not confirmed.');
  const events = decoded(refund, expected.contract).filter(log => log.eventName === 'BountyRefund' && log.args.dareId === expected.dareId);
  if (events.length !== 1 || events[0].eventName !== 'BountyRefund' || !same(events[0].args.refundRecipient, expected.backer) || events[0].args.amount !== expected.gross) throw Error('Refund event does not match the original backer and amount.');
  const transfers = decoded(refund, expected.token).filter(log => log.eventName === 'Transfer' && same(log.args.from, expected.contract));
  if (transfers.length !== 1 || transfers[0].eventName !== 'Transfer' || !same(transfers[0].args.to, expected.backer) || transfers[0].args.value !== expected.gross) throw Error('Refund USDC transfer does not match the original backer and amount.');
}

export function settlementNotice(kind: SettlementKind, title: string, net: number) {
  if (kind === 'LIVE') return { title: 'Dare Verified & Paid!', body: `Your proof for "${title}" was approved. ${net.toFixed(2)} USDC has been sent to your wallet.` };
  if (kind === 'SIMULATED') return { title: 'Proof verified — simulation', body: `Your proof for "${title}" was approved in a simulation. No money was sent.` };
  return { title: 'Dare verified', body: `Your proof for "${title}" was approved. This free activity has no cash payout.` };
}
