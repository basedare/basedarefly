import 'server-only';
import { createPublicClient, http, type Hash } from 'viem';
import { BOUNTY_ABI } from '@/abis/BaseDareBounty';
import { getBaseChain, getBaseRpcUrl } from '@/lib/base-chain';
import { getPaymentReadiness } from '@/lib/payment-readiness-server';
import { assertActivePayoutEscrow, assertFundingReceipt, assertPayoutReceipts, assertRefundReceipts, isTransactionHash, livePayoutExpectation, type PayoutDare } from '@/lib/payout-safety';

function configuredExpectation(dare: PayoutDare) {
  const chain = getBaseChain();
  const token = process.env.NEXT_PUBLIC_USDC_ADDRESS || '';
  const expectedToken = chain.id === 8453 ? '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' : '0x036CbD53842c5426634e7929541eC2318f3dCF7e';
  if (token.toLowerCase() !== expectedToken.toLowerCase()) throw Error('Payout USDC does not match the configured chain.');
  const expectation = livePayoutExpectation(dare, { bounty: process.env.NEXT_PUBLIC_BOUNTY_CONTRACT_ADDRESS || '', usdc: token, platform: process.env.NEXT_PUBLIC_PLATFORM_WALLET_ADDRESS || '' });
  const client = createPublicClient({ chain, transport: http(getBaseRpcUrl(), { timeout: 8_000, retryCount: 1 }) });
  return { chain, client, expectation };
}

/** Run immediately before any live write, never create a signer on a failed preflight. */
export async function assertLivePayoutReady(dare: PayoutDare) {
  const readiness = await getPaymentReadiness();
  if (!readiness.ready) throw Error(`Live payout unavailable: ${readiness.reason}`);
  const { chain, client, expectation } = configuredExpectation(dare);
  if (await client.getChainId() !== chain.id) throw Error('Payout RPC chain mismatch.');
  const [escrow, funding] = await Promise.all([
    client.readContract({ address: expectation.contract, abi: BOUNTY_ABI, functionName: 'bounties', args: [expectation.dareId] }),
    client.getTransactionReceipt({ hash: expectation.fundingHash }),
  ]);
  assertFundingReceipt(expectation, funding);
  assertActivePayoutEscrow(expectation, escrow);
}

/** Read-only confirmation works even if signing is subsequently paused. */
export async function confirmLivePayout(dare: PayoutDare, hash: unknown): Promise<Hash> {
  if (!isTransactionHash(hash)) throw Error('Live payout has no confirmed settlement transaction.');
  const { chain, client, expectation } = configuredExpectation(dare);
  if (await client.getChainId() !== chain.id) throw Error('Payout RPC chain mismatch.');
  const [funding, payout] = await Promise.all([client.getTransactionReceipt({ hash: expectation.fundingHash }), client.getTransactionReceipt({ hash })]);
  assertPayoutReceipts(expectation, funding, payout, hash);
  return hash;
}

export async function confirmLiveRefund(dare: PayoutDare, hash: unknown): Promise<Hash> {
  if (!isTransactionHash(hash)) throw Error('Live refund has no confirmed settlement transaction.');
  const { chain, client, expectation } = configuredExpectation(dare);
  if (await client.getChainId() !== chain.id) throw Error('Refund RPC chain mismatch.');
  const [funding, refund] = await Promise.all([client.getTransactionReceipt({ hash: expectation.fundingHash }), client.getTransactionReceipt({ hash })]);
  assertRefundReceipts(expectation, funding, refund, hash);
  return hash;
}
