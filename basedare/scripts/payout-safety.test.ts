/* eslint-disable @typescript-eslint/no-require-imports -- Stub external boundaries before importing real handlers. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NextRequest } from 'next/server';
import { bounty, usdc, platform, referee, creator, backer, hash, fundingHash, receipt } from './settlement-fixture';

const Module = require('node:module');
const load = Module._load;
const done = async () => undefined;
const no = () => null;

function fixture() {
  return {
    row: {
      id: 'row', status: 'PENDING', tag: 'stream', bounty: 5, txHash: fundingHash as string | null,
      stakerAddress: backer as string, claimedBy: creator as string | null, targetWalletAddress: creator as string | null,
      onChainDareId: '7' as string | null, isSimulated: false, videoUrl: 'ipfs://fixture', title: 'Fixture',
      verifyTxHash: null as string | null, proofHash: 'proof', payoutLeaseAt: null as Date | null,
    },
    notices: [] as { title: string; message: string }[], attempts: 0, queries: 0,
    writes: 0, wallet: creator as string | null, consent: true, chain: 8453, code: '0x1234',
    offline: false, activeCreator: creator as string, empty: false, indexed: '', signedBy: referee as string,
    funding: receipt('FUNDING'), payment: receipt('PAYOUT'),
  };
}
let state = fixture();
function reset(status = 'PENDING') {
  Object.assign(process.env, {
    NEXT_PUBLIC_NETWORK: 'mainnet', NEXT_PUBLIC_BOUNTY_CONTRACT_ADDRESS: bounty,
    NEXT_PUBLIC_USDC_ADDRESS: usdc, NEXT_PUBLIC_PLATFORM_WALLET_ADDRESS: platform,
    SIMULATE_BOUNTIES: 'false', NEXT_PUBLIC_SIMULATE_BOUNTIES: 'false',
    INTERNAL_API_SECRET: 'fixture-only-internal', CRON_SECRET: 'fixture-only-cron',
    VERCEL_ENV: 'production', LIVEPEER_API_KEY: '',
  });
  state = fixture(); state.row.status = status;
}
reset();
type Row = typeof state.row;
type Status = string | { in: string[] };
const db = {
  dare: {
    findFirst: no, findUnique: async () => ({ ...state.row }),
    findUniqueOrThrow: async () => ({ ...state.row }),
    findMany: async () => { state.queries++; return [{ ...state.row }]; },
    updateMany: async ({ where, data }: { where: { status: Status; OR?: unknown }; data: Partial<Row> }) => {
      const statuses = typeof where.status === 'string' ? [where.status] : where.status.in;
      if (!statuses.includes(state.row.status) || (where.OR && state.row.payoutLeaseAt)) return { count: 0 };
      Object.assign(state.row, data); return { count: 1 };
    },
  },
  campaign: { findFirst: no },
  dareProofAttempt: { create: async () => { state.attempts++; } },
  notification: { create: async ({ data }: { data: { title: string; message: string } }) => { state.notices.push(data); } },
};
const client = {
  getChainId: async () => state.chain, getBytecode: async () => state.code,
  getBalance: async () => BigInt(1),
  getTransactionReceipt: async ({ hash: h }: { hash: string }) => {
    if (state.offline) throw Error('fixture-provider-detail');
    return h === fundingHash ? state.funding : state.payment;
  },
  waitForTransactionReceipt: async () => state.payment,
  getLogs: async ({ event }: { event: { name: string } }) =>
    event.name === state.indexed ? [{ transactionHash: hash, blockNumber: BigInt(99) }] : [],
  readContract: async ({ functionName }: { functionName: string }) => {
    const values: Record<string, unknown> = {
      owner: '0x6666666666666666666666666666666666666666', USDC: usdc, PLATFORM_WALLET: platform, AI_REFEREE_ADDRESS: referee,
      platformFeePercent: BigInt(4), referralFeePercent: BigInt(0), totalFeePercent: BigInt(4), decimals: 6,
      bounties: [BigInt(state.empty ? 0 : 5_000_000), state.activeCreator, platform, backer, false],
    };
    return values[functionName];
  },
};

const mocks: Record<string, unknown> = {
  '@prisma/client': { Prisma: { JsonNull: null, PrismaClientKnownRequestError: Error } },
  '@/lib/prisma': { prisma: { ...db, $transaction: (run: (db: unknown) => Promise<unknown>) => run(db) } },
  '@/lib/referee-wallet': { getRefereeAccount: () => ({ address: state.signedBy }) },
  '@/lib/content-rights-server': { hasContentRightsAcceptance: () => state.consent, contentSubmissionProblem: no },
  '@/lib/notifications': { createWalletNotification: done },
  '@/lib/mission-return-path': { missionReturnPath: () => '/' },
  '@/lib/creator-stats': { buildCreatorHandleVariants: () => [] },
  '@/lib/founder-events': { recordDareFounderEventSafe: done },
  '@/lib/creator-attribution-server': { finalizeAttributionForVerifiedDare: done },
  '@/lib/telegram': { alertPayout: done, alertError: done, alertVerification: done },
  '@/lib/web-push': { sendWalletPush: done },
  '@/lib/rate-limit': { getClientIp: () => 'fixture-ip', checkRateLimit: () => ({ allowed: true }), RateLimiters: {} },
  '@/lib/proof-submit-auth-server': { getAuthorizedProofSubmitterWallet: () => state.wallet },
  '@/lib/outcome-contracts': { parseOutcomeContractSnapshot: no },
  '@/lib/paid-mission': { isPaidMission: () => false },
  '@/lib/content-delivery': { readContentDelivery: no },
  '@/lib/proof-proximity-policy': {
    isProximityGatedDare: () => false, resolveRadiusKm: () => 1, applyProximityGate: no, deriveAttemptDecision: () => 'ACCEPTED',
  },
};
for (const key of ['place-tags', 'receipt-serial', 'server-analytics', 'sentinel', 'venue-room',
  'geo', 'livepeer-stream', 'proof-review-reason', 'sentinel-queue']) mocks['@/lib/' + key] = {};
Module._load = function(this: unknown, name: string, ...args: unknown[]) {
  if (name in mocks) return mocks[name];
  if (name === 'viem') return {
    ...load.call(this, name, ...args), http: () => 'offline', createPublicClient: () => client,
    createWalletClient: () => ({ writeContract: async () => { state.writes++; return hash; } }),
  };
  return load.call(this, name, ...args);
};
const { POST: retry } = require('../app/api/cron/retry-payouts/route');
const { POST: prove } = require('../app/api/verify-proof/route');
const { GET: readiness } = require('../app/api/config/payment-readiness/route');
const { approveDareWithPayout, finalizeVerifiedDare } = require('../lib/dare-approval');
const input = { dareId: 'row', sourceContext: 'OFFLINE_FIXTURE' };
const cron = (authorized = true) => retry(new NextRequest('https://fixture.invalid/api/cron/retry-payouts', {
  method: 'POST', headers: authorized ? { Authorization: 'Bearer fixture-only-cron' } : {},
}));
const proof = (timestamp?: number) => prove(new NextRequest('https://fixture.invalid/api/verify-proof', {
  method: 'POST', body: JSON.stringify({ dareId: 'row', proofData: { timestamp } }),
}));
function held(writes = 0) {
  assert.equal(state.writes, writes);
  assert.equal(state.row.status, 'PENDING_PAYOUT');
  assert.equal(state.row.verifyTxHash, null);
  assert.equal(state.notices.length, 0);
}

test('public readiness: mainnet with absent code, wrong network and unset config stay unavailable', async () => {
  reset(); state.code = '0x';
  const response = await readiness();
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  const body = await response.json();
  assert.equal(body.ready, false);
  assert.deepEqual(Object.keys(body).sort(), ['bounty', 'chainId', 'message', 'ready', 'usdc']);
  for (const network of ['sepolia', '', 'invalid']) {
    reset(); process.env.NEXT_PUBLIC_NETWORK = network;
    state.chain = 84532; process.env.NEXT_PUBLIC_USDC_ADDRESS = '0x036CbD53842c5426634e7929541eC2318f3dCF7e';
    assert.equal((await (await readiness()).json()).ready, false);
  }
  reset(); assert.equal((await (await readiness()).json()).ready, true);
});
test('proof requires authorization, assignment and consent; cron requires its own secret', async () => {
  reset(); assert.equal((await cron(false)).status, 401); assert.equal(state.queries, 0);
  state.wallet = null; assert.equal((await proof()).status, 401);
  state.wallet = referee; assert.equal((await proof()).status, 403);
  state.wallet = creator; state.consent = false; assert.equal((await proof()).status, 409);
  assert.equal(state.attempts, 0); assert.equal(state.writes, 0);
});
for (const flag of ['SIMULATE_BOUNTIES', 'NEXT_PUBLIC_SIMULATE_BOUNTIES']) {
  test(flag + ' cannot relabel a live proof, approval or retry', async () => {
    reset(); process.env[flag] = 'true';
    assert.equal((await (await proof()).json()).data?.status, 'PENDING_PAYOUT'); held();
    reset('PENDING_REVIEW'); process.env[flag] = 'true';
    assert.equal((await approveDareWithPayout(input)).status, 'PENDING_PAYOUT'); held();
    reset('PENDING_PAYOUT'); process.env[flag] = 'true';
    assert.equal((await (await cron()).json()).data?.paid, 0); held();
  });
}
test('out-of-window proof never signs or reports payment', async () => {
  for (const at of [0, Date.now() + 120_000]) {
    reset(); const data = (await (await proof(at)).json()).data;
    assert.equal(data.status, 'FAILED'); assert.equal(state.writes, 0);
    assert.equal(state.row.verifyTxHash, null);
  }
});
test('proof with confirmed settlement notifies the actual recipient once', async () => {
  reset(); const data = (await (await proof()).json()).data;
  assert.equal(data.status, 'VERIFIED'); assert.equal(data.payout.txHash, hash);
  assert.equal(state.row.verifyTxHash, hash); assert.equal(state.attempts, 1);
  assert.equal(state.notices.length, 1); assert.match(state.notices[0].message, /4\.80 USDC/);
  await finalizeVerifiedDare({ ...input, verifyTxHash: hash });
  assert.equal(state.notices.length, 1); assert.equal(state.writes, 1);
});
test('admin approval requires complete transfer evidence', async () => {
  reset('PENDING_REVIEW'); state.payment.logs.shift();
  assert.equal((await approveDareWithPayout(input)).status, 'PENDING_PAYOUT'); held(1);
  reset('PENDING_REVIEW'); assert.equal((await approveDareWithPayout(input)).status, 'VERIFIED');
  assert.equal(state.row.verifyTxHash, hash); assert.equal(state.writes, 1);
});
test('no direct live finalization without a claim and a matching receipt', async () => {
  reset(); await assert.rejects(finalizeVerifiedDare({ ...input, verifyTxHash: hash }));
  reset('PENDING_PAYOUT'); await assert.rejects(finalizeVerifiedDare(input)); held();
});
for (const [label, mutate] of [
  ['wrong RPC chain', () => { state.chain = 84532; }],
  ['no contract', () => { state.code = '0x'; }],
  ['wrong signer', () => { state.signedBy = creator; }],
  ['conflicting assignment', () => { state.row.targetWalletAddress = backer; }],
  ['wrong beneficiary', () => { state.activeCreator = backer; }],
  ['ambiguous funding', () => { state.funding.logs.pop(); }],
  ['wrong gross', () => { state.row.bounty = 6; }],
  ['sub-unit precision', () => { state.row.bounty = 5.0000001; }],
  ['absent mapping', () => { state.row.onChainDareId = null; }],
  ['missing funding receipt', () => { state.row.txHash = null; }],
  ['RPC unavailable', () => { state.offline = true; }],
] as const) {
  test('retry holds before signing: ' + label, async () => {
    reset('PENDING_PAYOUT'); mutate();
    const body = await (await cron()).json();
    assert.equal(body.data.paid, 0); assert.equal(body.data.failed, 1);
    assert.doesNotMatch(JSON.stringify(body), /fixture-provider-detail/); held();
  });
}
for (const [label, mutate] of [
  ['reverted receipt', () => { state.payment.status = 'reverted'; }],
  ['wrong settlement sender', () => { state.payment.from = backer; }],
  ['wrong contract', () => { state.payment.to = creator; }],
  ['wrong receipt hash', () => { state.payment.transactionHash = fundingHash; }],
  ['missing platform share', () => { state.payment.logs.shift(); }],
  ['other token', () => { state.payment.logs[1].address = platform; }],
  ['removed event', () => { state.payment.logs[2].removed = true; }],
  ['wrong creator', () => { state.payment.logs[1].topics[2] = state.payment.logs[0].topics[2]; }],
  ['wrong amount', () => { state.payment.logs[1].data = state.payment.logs[0].data; }],
] as const) {
  test('receipt remains pending: ' + label, async () => {
    reset('PENDING_PAYOUT'); mutate();
    assert.equal((await (await cron()).json()).data.paid, 0); held(1);
  });
}
test('lost-response retry repairs on a matching event only, without another write', async () => {
  reset('PENDING_PAYOUT'); state.empty = true;
  assert.equal((await (await cron()).json()).data.skipped, 1); held();
  reset('PENDING_PAYOUT'); state.empty = true; state.indexed = 'BountyPayout';
  assert.equal((await (await cron()).json()).data.paid, 1);
  assert.equal(state.row.verifyTxHash, hash); assert.equal(state.writes, 0);
});
test('free and simulated submissions never produce a paid result or payout notice', async () => {
  for (const simulated of [true, false]) {
    reset('PENDING_PAYOUT');
    Object.assign(state.row, { isSimulated: simulated, txHash: null, onChainDareId: null,
      ...(simulated ? {} : { tag: 'community', bounty: 0 }) });
    const data = (await (await cron()).json()).data;
    assert.equal(data.paid, 0); assert.equal(data.nonpaying, 1);
    assert.equal(state.writes, 0); assert.equal(state.notices.length, 1);
    assert.doesNotMatch(state.notices[0].title + state.notices[0].message, /paid|has been sent/i);
  }
});
