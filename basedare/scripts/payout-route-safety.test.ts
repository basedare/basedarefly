/* eslint-disable @typescript-eslint/no-require-imports -- Fixture replaces all external chain, database, and notification boundaries. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NextRequest } from 'next/server';

const Module = require('node:module');
const originalLoad = Module._load;
const h = `0x${'1'.repeat(64)}`;
const wallet = `0x${'2'.repeat(40)}`;
function fixture() {
  return { row: { id: 'fixture-dare', title: 'Fixture', status: 'PENDING_REVIEW', bounty: 5, isSimulated: false,
    txHash: h, verifyTxHash: null as string | null, onChainDareId: '7', targetWalletAddress: wallet, claimedBy: wallet,
    stakerAddress: `0x${'3'.repeat(40)}`, streamerHandle: null, claimRequestTag: null, venueId: null, requireSentinel: false,
    orchestrationDecision: { source: 'dare-approval' } as Record<string, unknown> },
    readiness: false, confirmAllowed: false, preflights: 0, confirmations: 0, transactions: 0,
    signerRequests: 0, allowSigner: false, writes: 0, notices: [] as Array<{ title: string; message: string }>, pushes: [] as Array<{ title: string; body: string }>, paidAlerts: 0, ledger: [] as string[] };
}
let state = fixture();
const readDare = async () => ({ ...state.row });
const model = { findUnique: readDare, findUniqueOrThrow: readDare, findMany: async ({ where }: { where: { id?: string } }) => !where.id || where.id === state.row.id ? [{ ...state.row }] : [],
  updateMany: async ({ where, data }: { where: { status: string | { in: string[] } }; data: Record<string, unknown> }) => {
    const allowed = typeof where.status === 'string' ? where.status === state.row.status : where.status.in.includes(state.row.status);
    if (!allowed) return { count: 0 };
    Object.assign(state.row, data);
    return { count: 1 };
  } };
const db = { dare: model, notification: { create: async ({ data }: { data: { title: string; message: string } }) => { state.notices.push(data); } },
  $transaction: async (fn: (tx: unknown) => Promise<unknown>) => { state.transactions++; return fn(db); } };

Object.assign(process.env, { CRON_SECRET: 'fixture-only-payout-secret', SIMULATE_BOUNTIES: 'true', NEXT_PUBLIC_SIMULATE_BOUNTIES: 'true', NEXT_PUBLIC_NETWORK: 'mainnet' });
Module._load = function(this: unknown, name: string, ...args: unknown[]) {
  if (name === '@/lib/prisma') return { prisma: db };
  if (name === '@/lib/content-rights-server') return { hasContentRightsAcceptance: async () => true, contentSubmissionProblem: () => null };
  if (name === '@/lib/payout-safety-server') return {
    assertLivePayoutReady: async () => { state.preflights++; if (!state.readiness) throw Error('Live payout unavailable: LIVE_MODE_NOT_CONFIRMED'); },
    confirmLivePayout: async (_: unknown, hash: unknown) => { state.confirmations++; if (!state.confirmAllowed || !hash) throw Error('Live payout has no confirmed settlement transaction'); return hash; },
  };
  if (name === '@/lib/payment-readiness-server') return { getPaymentReadiness: async () => ({ ready: state.readiness, reason: 'LIVE_MODE_NOT_CONFIRMED' }) };
  if (name === '@/lib/referee-wallet') return { getRefereeAccount: () => { state.signerRequests++; if (!state.allowSigner) throw Error('Fixture must not sign'); return { address: wallet }; } };
  if (name === 'viem') return { ...originalLoad.call(this, name, ...args), http: () => 'fixture-only', createPublicClient: () => ({ getBalance: async () => BigInt(1), readContract: async () => [BigInt(5_000_000), wallet, wallet, wallet, false] }), createWalletClient: () => ({ writeContract: async () => { state.writes++; throw Error('Fixture lost broadcast response'); } }) };
  if (name === '@/lib/founder-events') return { recordDareFounderEventSafe: async ({ eventType }: { eventType: string }) => { state.ledger.push(eventType); } };
  if (name === '@/lib/telegram') return { alertError: async () => {}, alertVerification: async () => {}, alertPayout: async () => { state.paidAlerts++; } };
  if (name === '@/lib/web-push') return { sendWalletPush: async (notice: { title: string; body: string }) => { state.pushes.push(notice); } };
  if (name === '@/lib/creator-attribution-server') return { finalizeAttributionForVerifiedDare: async () => {} };
  if (name === '@/lib/venue-room') return { publishVenueRoomReceipt: async () => {} };
  return originalLoad.call(this, name, ...args);
};
const { approveDareWithPayout, finalizeVerifiedDare } = require('../lib/dare-approval');
const { POST: retryPayouts } = require('../app/api/cron/retry-payouts/route');
const request = (id?: string) => new NextRequest(`https://fixture.invalid/api/cron/retry-payouts${id ? `?dareId=${id}` : ''}`, { method: 'POST', headers: { Authorization: 'Bearer fixture-only-payout-secret' } });

test('real approval and cron cannot reinterpret an unfunded/paused live payout as simulation', async t => {
  await t.test('admin approval keeps accepted proof queued when preflight is blocked', async () => {
    state = fixture();
    const result = await approveDareWithPayout({ dareId: state.row.id, sourceContext: 'FIXTURE' });
    assert.equal(result.status, 'PENDING_PAYOUT'); assert.equal(state.row.status, 'PENDING_PAYOUT');
    assert.equal(state.preflights, 1); assert.equal(state.signerRequests, 0); assert.equal(state.transactions, 0);
    assert.equal(state.notices.length, 0); assert.equal(state.paidAlerts, 0); assert.ok(!state.ledger.includes('dare_settled'));
  });
  await t.test('direct finalizer cannot mark a live dare paid without validated settlement', async () => {
    state = fixture(); state.row.status = 'PENDING_PAYOUT';
    await assert.rejects(finalizeVerifiedDare({ dareId: state.row.id, sourceContext: 'FIXTURE' }), /confirmed settlement/);
    assert.equal(state.row.status, 'PENDING_PAYOUT'); assert.equal(state.transactions, 0); assert.equal(state.notices.length, 0);
    await assert.rejects(finalizeVerifiedDare({ dareId: state.row.id, sourceContext: 'FIXTURE', verifyTxHash: h }), /confirmed settlement/);
    assert.equal(state.confirmations, 2); assert.equal(state.transactions, 0);
  });
  await t.test('legacy false-paid terminal record is not treated as an idempotent success', async () => {
    state = fixture(); state.row.status = 'VERIFIED';
    await assert.rejects(approveDareWithPayout({ dareId: state.row.id, sourceContext: 'FIXTURE' }), /confirmed settlement/);
    assert.equal(state.transactions, 0); assert.equal(state.notices.length, 0);
  });
  await t.test('retry worker blocks a live reward before acquiring a signer while simulation is on', async () => {
    state = fixture(); state.row.status = 'PENDING_PAYOUT';
    const response = await retryPayouts(request());
    assert.equal(response.status, 503); assert.equal(state.row.status, 'PENDING_PAYOUT');
    assert.equal(state.signerRequests, 0); assert.equal(state.transactions, 0); assert.equal(state.paidAlerts, 0);
  });
  await t.test('scheduled retry does not broadcast; one exact human retry consumes its permit before sending', async () => {
    state = fixture(); state.row.status = 'PENDING_PAYOUT'; state.readiness = true; state.allowSigner = true;
    await retryPayouts(request()); assert.equal(state.writes, 0);
    await retryPayouts(request('unrelated')); assert.equal(state.writes, 0);
    await retryPayouts(request(state.row.id)); assert.equal(state.writes, 1);
    assert.equal(typeof state.row.orchestrationDecision.launchRetryAttemptedAt, 'string');
    await retryPayouts(request(state.row.id)); assert.equal(state.writes, 1);
    assert.equal(state.row.status, 'PENDING_PAYOUT'); assert.equal(state.paidAlerts, 0);
  });
  await t.test('explicit simulation and free completion are not money events', async () => {
    for (const kind of ['simulation', 'free']) {
      state = fixture();
      state.row.isSimulated = kind === 'simulation';
      if (kind === 'free') state.row.bounty = 0;
      const result = await approveDareWithPayout({ dareId: state.row.id, sourceContext: 'FIXTURE' });
      assert.equal(result.status, 'VERIFIED'); assert.equal(result.txHash, null);
      assert.equal(result.payout.streamer, 0); assert.equal(state.confirmations, 0); assert.equal(state.signerRequests, 0);
      assert.equal(state.notices.length, 1); assert.equal(state.paidAlerts, 0); assert.ok(!state.ledger.includes('dare_settled'));
      assert.doesNotMatch(state.notices[0].title, /Paid/);
      assert.doesNotMatch(state.pushes[0].title, /Paid/);
    }
  });
});
