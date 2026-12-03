import assert from 'node:assert/strict';
import { test } from 'node:test';
import { encodeAbiParameters, encodeEventTopics, parseAbi, type Address, type Hash, type TransactionReceipt } from 'viem';
import { assertActivePayoutEscrow, assertPayoutReceipts, assertRefundReceipts, livePayoutExpectation, settlementKind, settlementNotice } from './payout-safety.ts';
import { hasRecordedRewardPayout, hasDisplayableRealReward, OPEN_PAID_ESCROW_SUPPORTED } from './reward-funding.ts';

const addr = (character: string) => `0x${character.repeat(40)}` as Address;
const hash = (character: string) => `0x${character.repeat(64)}` as Hash;
const config = { bounty: addr('1'), usdc: addr('2'), platform: addr('3') };
const dare = { bounty: 5, isSimulated: false, onChainDareId: '7', txHash: hash('1'), stakerAddress: addr('4'), targetWalletAddress: addr('5'), claimedBy: addr('5') };
const expectation = livePayoutExpectation(dare, config);
const abi = parseAbi([
  'event BountyFunded(uint256 indexed dareId, address indexed backer, uint256 amount)',
  'event BountyPayout(uint256 indexed dareId, uint256 streamerAmount, uint256 platformFee, uint256 referrerFee)',
  'event BountyRefund(uint256 indexed dareId, address indexed refundRecipient, uint256 amount)',
  'event Transfer(address indexed from, address indexed to, uint256 value)',
]);
type Log = TransactionReceipt['logs'][number];
const fundedLog = (id = 7n, amount = 5_000_000n, backer = dare.stakerAddress): Log => ({ address: config.bounty, topics: encodeEventTopics({ abi, eventName: 'BountyFunded', args: { dareId: id, backer } }), data: encodeAbiParameters([{ type: 'uint256' }], [amount]) } as Log);
const paidLog = (id = 7n, amount = 4_800_000n, fee = 200_000n, emitter = config.bounty): Log => ({ address: emitter, topics: encodeEventTopics({ abi, eventName: 'BountyPayout', args: { dareId: id } }), data: encodeAbiParameters([{ type: 'uint256' }, { type: 'uint256' }, { type: 'uint256' }], [amount, fee, 0n]) } as Log);
const transfer = (to: Address, amount: bigint, token = config.usdc): Log => ({ address: token, topics: encodeEventTopics({ abi, eventName: 'Transfer', args: { from: config.bounty, to } }), data: encodeAbiParameters([{ type: 'uint256' }], [amount]) } as Log);
const funding = () => ({ status: 'success' as const, transactionHash: dare.txHash, blockNumber: 1n, logs: [fundedLog()] });
const payout = () => ({ status: 'success' as const, transactionHash: hash('2'), blockNumber: 2n, logs: [transfer(config.platform, 200_000n), transfer(dare.targetWalletAddress, 4_800_000n), paidLog()] });

test('only explicit record simulation or a zero reward may bypass a real payout', () => {
  assert.equal(settlementKind(dare), 'LIVE');
  assert.equal(settlementKind({ ...dare, isSimulated: true }), 'SIMULATED');
  assert.equal(settlementKind({ ...dare, bounty: 0 }), 'FREE');
  assert.throws(() => settlementKind({ ...dare, bounty: NaN }));
  assert.throws(() => settlementKind({ ...dare, bounty: -1 }));
  assert.match(settlementNotice('SIMULATED', 'Test', 5).body, /No money was sent/);
  assert.match(settlementNotice('FREE', 'Test', 5).body, /no cash payout/);
  assert.match(settlementNotice('LIVE', 'Dare', 4.8).body, /4.80 USDC has been sent/);
});

test('a live payout needs a recorded escrow and its fixed target', () => {
  assert.equal(expectation.gross, 5_000_000n);
  assert.equal(expectation.net, 4_800_000n);
  assert.equal(expectation.fee, 200_000n);
  assert.throws(() => livePayoutExpectation({ ...dare, txHash: null }, config), /funding evidence/);
  assert.throws(() => livePayoutExpectation({ ...dare, onChainDareId: '0' }, config), /funding evidence/);
  assert.throws(() => livePayoutExpectation({ ...dare, targetWalletAddress: null }, config));
  assert.throws(() => livePayoutExpectation({ ...dare, claimedBy: addr('6') }, config), /Claimant/);
  assert.throws(() => livePayoutExpectation(dare, { ...config, platform: dare.targetWalletAddress }), /roles overlap/);
});

test('public payout projections cannot treat an approval or simulation as settled money', () => {
  const settled = { ...dare, status: 'VERIFIED', verifyTxHash: hash('2') };
  assert.equal(hasRecordedRewardPayout(settled), true);
  assert.equal(hasRecordedRewardPayout({ ...settled, verifyTxHash: null }), false);
  assert.equal(hasRecordedRewardPayout({ ...settled, verifyTxHash: settled.txHash }), false);
  assert.equal(hasRecordedRewardPayout({ ...settled, isSimulated: true }), false);
  assert.equal(hasRecordedRewardPayout({ ...settled, status: 'PENDING_PAYOUT' }), false);
  assert.equal(hasRecordedRewardPayout({ ...settled, onChainDareId: null }), false);
  assert.equal(OPEN_PAID_ESCROW_SUPPORTED, false, 'V2 cannot assign a future claimant');
  assert.equal(hasDisplayableRealReward(dare), true);
  assert.equal(hasDisplayableRealReward({ ...dare, targetWalletAddress: null }), false);
  assert.equal(hasDisplayableRealReward({ ...dare, isSimulated: true }), false);
  assert.equal(hasDisplayableRealReward({ ...dare, txHash: null }), false);
  assert.equal(hasDisplayableRealReward({ ...dare, bounty: 0, txHash: null }), true);
});

test('active on-chain escrow must bind value, beneficiary and funder before broadcast', () => {
  const state = [5_000_000n, dare.targetWalletAddress, config.platform, dare.stakerAddress, false] as const;
  assert.doesNotThrow(() => assertActivePayoutEscrow(expectation, state));
  assert.throws(() => assertActivePayoutEscrow(expectation, [1n, ...state.slice(1)] as unknown as typeof state));
  assert.throws(() => assertActivePayoutEscrow(expectation, [state[0], addr('6'), state[2], state[3], false]));
  assert.throws(() => assertActivePayoutEscrow(expectation, [state[0], state[1], state[2], addr('6'), false]));
  assert.throws(() => assertActivePayoutEscrow(expectation, [state[0], state[1], state[2], state[3], true]));
});

test('confirmation requires successful matching funding receipt, settlement event and real token transfers', () => {
  const tx = payout();
  assert.doesNotThrow(() => assertPayoutReceipts(expectation, funding(), tx, tx.transactionHash));
  for (const invalid of [
    { ...tx, status: 'reverted' as const },
    { ...tx, transactionHash: hash('3') },
    { ...tx, blockNumber: 0n },
    { ...tx, logs: [] },
    { ...tx, logs: [tx.logs[0], tx.logs[1], paidLog(9n)] },
    { ...tx, logs: [tx.logs[0], tx.logs[1], paidLog(7n, 4_800_000n, 200_000n, addr('6'))] },
    { ...tx, logs: [tx.logs[0], tx.logs[1], paidLog(7n, 4_700_000n)] },
    { ...tx, logs: [tx.logs[0], transfer(addr('6'), 4_800_000n), tx.logs[2]] },
    { ...tx, logs: [tx.logs[0], transfer(dare.targetWalletAddress, 4_800_000n, addr('6')), tx.logs[2]] },
    { ...tx, logs: [transfer(config.platform, 1n), tx.logs[1], tx.logs[2]] },
    { ...tx, logs: [...tx.logs, paidLog()] },
  ]) assert.throws(() => assertPayoutReceipts(expectation, funding(), invalid, tx.transactionHash));
  assert.throws(() => assertPayoutReceipts(expectation, { ...funding(), logs: [fundedLog(9n)] }, tx, tx.transactionHash));
  assert.throws(() => assertPayoutReceipts(expectation, { ...funding(), logs: [fundedLog(7n, 1n)] }, tx, tx.transactionHash));
  assert.throws(() => assertPayoutReceipts(expectation, { ...funding(), logs: [fundedLog(7n, 5_000_000n, addr('6'))] }, tx, tx.transactionHash));
});

test('refund confirmation requires exact full USDC transfer to the original backer', () => {
  const refundLog = { address: config.bounty, topics: encodeEventTopics({ abi, eventName: 'BountyRefund', args: { dareId: 7n, refundRecipient: dare.stakerAddress } }), data: encodeAbiParameters([{ type: 'uint256' }], [5_000_000n]) } as Log;
  const receipt = { ...payout(), logs: [transfer(dare.stakerAddress, 5_000_000n), refundLog] };
  assert.doesNotThrow(() => assertRefundReceipts(expectation, funding(), receipt, receipt.transactionHash));
  assert.throws(() => assertRefundReceipts(expectation, funding(), { ...receipt, logs: [refundLog] }, receipt.transactionHash));
  assert.throws(() => assertRefundReceipts(expectation, funding(), { ...receipt, logs: [transfer(dare.targetWalletAddress, 5_000_000n), refundLog] }, receipt.transactionHash));
  assert.throws(() => assertRefundReceipts(expectation, funding(), { ...receipt, logs: [transfer(dare.stakerAddress, 4_800_000n), refundLog] }, receipt.transactionHash));
});
