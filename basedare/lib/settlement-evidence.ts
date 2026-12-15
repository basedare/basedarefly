import 'server-only';
import {
  createPublicClient, http, isAddress, isHash, parseAbi, parseEventLogs, parseUnits,
  zeroAddress, type Hash, type TransactionReceipt,
} from 'viem';
import { BOUNTY_ABI } from '@/abis/BaseDareBounty';
import { getBaseChain, getBaseRpcUrl } from '@/lib/base-chain';
import { getPaymentReadiness } from '@/lib/payment-readiness-server';
import type { PaymentConfig } from '@/lib/payment-readiness';

type Reward = {
  bounty: number; tag: string | null; isSimulated: boolean; txHash: string | null;
  onChainDareId: string | null; stakerAddress: string | null;
  claimedBy: string | null; targetWalletAddress: string | null;
};
type Reader = { getChainId(): Promise<number>; getTransactionReceipt(p: { hash: Hash }): Promise<TransactionReceipt> };
const transfers = parseAbi(['event Transfer(address indexed from, address indexed to, uint256 value)']);
const same = (a: string | null, b: string) => a?.toLowerCase() === b.toLowerCase();
function check(ok: unknown): asserts ok {
  if (!ok) throw new Error('Settlement evidence unavailable or inconsistent');
}

// A global simulation flag can STOP live settlement, never reclassify a real reward.
export function needsLivePayout(dare: Reward) {
  const free = dare.tag === 'community' && dare.bounty === 0 && !dare.onChainDareId && !dare.txHash;
  return dare.isSimulated !== true && !free;
}

export async function requireSettlementConfig(address: string, chainId: number) {
  const { ready, config } = await getPaymentReadiness();
  check(ready && config.chainId === chainId && same(config.bounty, address));
  return config;
}

function identity(dare: Reward) {
  check(dare.isSimulated === false && dare.onChainDareId && /^[0-9]{1,78}$/.test(dare.onChainDareId));
  const id = BigInt(dare.onChainDareId);
  check(id > BigInt(0) && id < (BigInt(1) << BigInt(256)));
  check(Number.isFinite(dare.bounty) && dare.bounty > 0 && Number(dare.bounty.toFixed(6)) === dare.bounty);
  const gross = parseUnits(dare.bounty.toFixed(6), 6);
  const backer = dare.stakerAddress;
  check(backer && isAddress(backer, { strict: false }) && !same(backer, zeroAddress));
  return { id, gross, backer };
}

function beneficiary(dare: Reward) {
  if (dare.claimedBy && dare.targetWalletAddress) check(same(dare.claimedBy, dare.targetWalletAddress));
  const recipient = dare.claimedBy ?? dare.targetWalletAddress;
  check(recipient && isAddress(recipient, { strict: false }) && !same(recipient, zeroAddress));
  return recipient;
}

function events(receipt: TransactionReceipt, hash: Hash, config: PaymentConfig) {
  check(receipt.status === 'success' && same(receipt.transactionHash, hash));
  const logs = receipt.logs.filter(log => !log.removed && same(log.transactionHash, hash));
  const escrow = parseEventLogs({ abi: BOUNTY_ABI, logs: logs.filter(log => same(log.address, config.bounty)), strict: true });
  const token = parseEventLogs({ abi: transfers, logs: logs.filter(log => same(log.address, config.usdc)), strict: true });
  return { escrow, token };
}

// A chain-local dare ID is not enough after a network or escrow change.
export async function requireFunding(client: Reader, dare: Reward, config: PaymentConfig) {
  const { id, gross, backer } = identity(dare);
  const hash = dare.txHash;
  check(hash && isHash(hash) && await client.getChainId() === config.chainId);
  const { escrow, token } = events(await client.getTransactionReceipt({ hash }), hash, config);
  check(escrow.filter(e => e.eventName === 'BountyFunded' && e.args.dareId === id &&
    same(e.args.backer, backer) && e.args.amount === gross).length === 1);
  check(token.some(e => same(e.args.from, backer) && same(e.args.to, config.bounty) && e.args.value === gross));
}

export function requireActiveReward(
  dare: Reward, data: readonly [bigint, string, string, string, boolean], action: 'PAYOUT' | 'REFUND'
) {
  const { gross, backer } = identity(dare);
  check(data[0] === gross && same(data[3], backer) && data[4] === false);
  if (action === 'PAYOUT') check(same(data[1], beneficiary(dare)));
}

// A successful RPC call, a hash alone or an empty escrow is not a settlement.
// Verify the actual same-transaction V2 event AND native USDC transfers.
export async function requireSettlementReceipt(
  client: Reader, dare: Reward, config: PaymentConfig, action: 'PAYOUT' | 'REFUND', hash: string | null | undefined
) {
  const { id, gross, backer } = identity(dare);
  check(hash && isHash(hash) && await client.getChainId() === config.chainId);
  const receipt = await client.getTransactionReceipt({ hash });
  check(same(receipt.to, config.bounty) && same(receipt.from, config.referee));
  const { escrow, token } = events(receipt, hash, config);
  const [event] = escrow;
  check(escrow.length === 1 && event && event.args.dareId === id);
  const outgoing = token.filter(e => same(e.args.from, config.bounty));
  if (action === 'REFUND') {
    check(event.eventName === 'BountyRefund' && same(event.args.refundRecipient, backer) && event.args.amount === gross);
    check(outgoing.length === 1 && same(outgoing[0].args.to, backer) && outgoing[0].args.value === gross);
    return;
  }
  const fee = gross * BigInt(4) / BigInt(100);
  check(event.eventName === 'BountyPayout' && event.args.platformFee === fee &&
    event.args.referrerFee === BigInt(0) && event.args.streamerAmount === gross - fee);
  // V2 transfers the platform share before the creator share.
  check(outgoing.length === 2 && same(outgoing[0].args.to, config.platform) && outgoing[0].args.value === fee &&
    same(outgoing[1].args.to, beneficiary(dare)) && outgoing[1].args.value === gross - fee);
}

export async function confirmLivePayout(dare: Reward, hash: string | null | undefined, address: string) {
  check(hash && isHash(hash));
  const chain = getBaseChain();
  const config = await requireSettlementConfig(address, chain.id);
  const client = createPublicClient({ chain, transport: http(getBaseRpcUrl(), { timeout: 8000, retryCount: 1 }) });
  await requireFunding(client, dare, config);
  await requireSettlementReceipt(client, dare, config, 'PAYOUT', hash);
}
