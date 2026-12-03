/** Operator-only, bounded read-only report. Never retries, repairs or sends money. */
import { prisma } from '@/lib/prisma';
import { hasRecordedRewardPayout } from '@/lib/reward-funding';
import { confirmLivePayout } from '@/lib/payout-safety-server';

async function main() {
  if (!process.argv.includes('--read-only') || !process.env.DATABASE_URL) throw Error('Provide --read-only and an authorized DATABASE_URL. No changes will be made.');
  const after = process.argv.find(value => value.startsWith('--after='))?.slice('--after='.length);
  if (after && !/^[a-zA-Z0-9_-]{1,191}$/.test(after)) throw Error('Invalid audit cursor.');
  const verifyChain = process.argv.includes('--verify-chain');
  // Count the real-money queue independently of the paginated VERIFIED audit.
  // The operator must reconcile legacy/expired rows before opening the new rail.
  const liveStatusCounts = await prisma.dare.groupBy({ by: ['status'], where: { isSimulated: false, bounty: { gt: 0 } }, _count: { _all: true } });
  const rows = await prisma.dare.findMany({ where: { status: 'VERIFIED', isSimulated: false, bounty: { gt: 0 }, ...(after ? { id: { gt: after } } : {}) }, orderBy: { id: 'asc' }, take: 100,
    select: { id: true, status: true, bounty: true, isSimulated: true, onChainDareId: true, txHash: true, verifyTxHash: true, stakerAddress: true, claimedBy: true, targetWalletAddress: true } });
  const discrepancies: Array<{ id: string; reason: string }> = [];
  let recorded = 0, chainConfirmed = 0;
  for (const dare of rows) {
    if (!hasRecordedRewardPayout(dare)) { discrepancies.push({ id: dare.id, reason: 'MISSING_OR_INVALID_SETTLEMENT_REFERENCE' }); continue; }
    recorded++;
    if (verifyChain) {
      try { await confirmLivePayout(dare, dare.verifyTxHash); chainConfirmed++; }
      catch { discrepancies.push({ id: dare.id, reason: 'SETTLEMENT_NOT_CONFIRMED_BY_CURRENT_CHAIN_READ' }); }
    }
  }
  console.log(JSON.stringify({ readOnly: true, liveStatusCounts: liveStatusCounts.map(row => ({ status: row.status, count: row._count._all })), inspected: rows.length, recordedReferences: recorded, chainConfirmed: verifyChain ? chainConfirmed : null, discrepancies, nextCursor: rows.length === 100 ? rows.at(-1)?.id : null }, null, 2));
}

main().catch(() => { console.error('Payout audit blocked. Check authorized configuration and read-only arguments; no records were changed.'); process.exitCode = 1; }).finally(() => prisma.$disconnect());
