import { NextRequest, NextResponse } from 'next/server';
import {
  createPublicClient,
  createWalletClient,
  http,
  parseEther,
  type Address,
} from 'viem';
import { BOUNTY_ABI } from '@/abis/BaseDareBounty';
import {
  findBountySettlementEvent,
  waitForSuccessfulReceipt,
  type BountySettlementEvent,
} from '@/lib/bounty-chain';
import { prisma } from '@/lib/prisma';
import { verifyCronSecret } from '@/lib/api-auth';
import { getPaymentReadiness } from '@/lib/payment-readiness-server';
import { assertLivePayoutReady, confirmLivePayout, confirmLiveRefund } from '@/lib/payout-safety-server';
import { hasRecordedRewardFunding } from '@/lib/reward-funding';
import { getBaseChain, getBaseRpcUrl } from '@/lib/base-chain';
import { syncLinkedCampaignForDareState } from '@/lib/dare-approval';
import { recordDareFounderEventSafe } from '@/lib/founder-events';
import { getRefereeAccount } from '@/lib/referee-wallet';
import { alertError } from '@/lib/telegram';
import { isDatabaseSchemaError } from '@/lib/database-errors';

// Network selection based on environment
const activeChain = getBaseChain();
const rpcUrl = getBaseRpcUrl();

const BOUNTY_CONTRACT_ADDRESS = process.env.NEXT_PUBLIC_BOUNTY_CONTRACT_ADDRESS as Address;

type RefundResultStatus = 'refunded' | 'verified' | 'failed' | 'simulated' | 'orphaned';

// Cron secret handled by verifyCronSecret (fail-closed)

// ============================================================================
// SERVER-SIDE VIEM CLIENTS
// ============================================================================

function getServerClients() {
  const account = getRefereeAccount(process.env.NEXT_PUBLIC_PLATFORM_WALLET_ADDRESS);

  const publicClient = createPublicClient({
    chain: activeChain,
    transport: http(rpcUrl),
  });

  const walletClient = createWalletClient({
    account,
    chain: activeChain,
    transport: http(rpcUrl),
  });

  return { publicClient, walletClient, account };
}

function isBountyDoesNotExistError(message: string) {
  return message.includes('Bounty: Does not exist') || message.includes('Bounty not found on-chain');
}

// Single-ID operator recovery for a fixed-recipient dare that genuinely expired
// before acceptance. The scheduled legacy batch never enters this branch.
// EXPIRED is the existing non-playable, not-yet-refunded state; the row lease
// excludes another operator while receipt confirmation is in progress.
async function refundExpiredTarget(dareId: string) {
  const now = new Date();
  const dare = await prisma.dare.findUnique({ where: { id: dareId } });
  if (!dare || !['PENDING_ACCEPTANCE', 'DECLINED', 'EXPIRED'].includes(dare.status) ||
      !dare.expiresAt || dare.expiresAt > now || dare.claimedBy || dare.claimedAt ||
      dare.videoUrl || dare.proofCid || dare.proofHash || dare.verifyTxHash ||
      !dare.targetWalletAddress || !hasRecordedRewardFunding(dare) || dare.bounty <= 0) {
    return NextResponse.json({ success: false, error: 'Not an eligible expired, unaccepted fixed-recipient funded dare.' }, { status: 409 });
  }
  const readiness = await getPaymentReadiness();
  if (!readiness.ready) return NextResponse.json({ success: false, error: `Live refund unavailable: ${readiness.reason}` }, { status: 503 });
  const acquired = await prisma.dare.updateMany({
    where: { id: dare.id, status: dare.status, expiresAt: { lte: now }, claimedBy: null, claimedAt: null,
      videoUrl: null, proofCid: null, proofHash: null, verifyTxHash: null,
      OR: [{ payoutLeaseAt: null }, { payoutLeaseAt: { lt: new Date(now.getTime() - 5 * 60 * 1000) } }] },
    data: { status: 'EXPIRED', payoutLeaseAt: now },
  });
  if (acquired.count !== 1) return NextResponse.json({ success: false, error: 'Dare changed or another settlement is in progress.' }, { status: 409 });

  const { publicClient, walletClient, account } = getServerClients();
  const bountyId = BigInt(dare.onChainDareId!);
  const escrow = await publicClient.readContract({ address: BOUNTY_CONTRACT_ADDRESS, abi: BOUNTY_ABI, functionName: 'bounties', args: [bountyId] });
  let hash: `0x${string}`;
  if (escrow[0] === BigInt(0) || escrow[4]) {
    const settlement = await findBountySettlementEvent({ publicClient, contractAddress: BOUNTY_CONTRACT_ADDRESS, dareId: bountyId, fundingTxHash: dare.txHash });
    if (settlement.type !== 'REFUND') return NextResponse.json({ success: false, error: 'Escrow is absent or settled; operator reconciliation required. No refund attempted.' }, { status: 409 });
    hash = settlement.txHash;
  } else {
    await assertLivePayoutReady(dare); // Exact active funding, backer, recipient, amount, chain and roles.
    if (await publicClient.getBalance({ address: account.address }) > parseEther('0.05')) throw Error('Referee balance cap exceeded.');
    hash = await walletClient.writeContract({ address: BOUNTY_CONTRACT_ADDRESS, abi: BOUNTY_ABI, functionName: 'refundBacker', args: [bountyId] });
    await waitForSuccessfulReceipt({ publicClient, hash, context: `targetedRefund:${dare.id}` });
  }
  await confirmLiveRefund(dare, hash);
  const finalized = await prisma.dare.updateMany({ where: { id: dare.id, status: 'EXPIRED', payoutLeaseAt: now }, data: { status: 'REFUNDED', payoutLeaseAt: null } });
  if (finalized.count !== 1) return NextResponse.json({ success: false, error: 'Confirmed refund requires DB reconciliation.', txHash: hash }, { status: 409 });
  const refunded = await prisma.dare.findUniqueOrThrow({ where: { id: dare.id } });
  await syncLinkedCampaignForDareState({ dareId: dare.id, status: 'REFUNDED' });
  await recordDareFounderEventSafe({ eventType: 'dare_refunded', source: 'targeted-expired-refund', dare: refunded, status: 'REFUNDED', metadata: { simulated: false, txHash: hash, onChainDareId: dare.onChainDareId } });
  return NextResponse.json({ success: true, dareId, status: 'REFUNDED', txHash: hash });
}

// ============================================================================
// POST /api/refund/expired - Process expired AWAITING_CLAIM dares
// Designed to be called by Vercel Cron or manually by admin
// ============================================================================

export async function POST(request: NextRequest) {
  // Fail-closed cron authentication
  const authError = verifyCronSecret(request);
  if (authError) return authError;

  try {
    if (request.nextUrl.searchParams.has('dareId')) {
      const requested = request.nextUrl.searchParams.getAll('dareId');
      if (requested.length !== 1 || !requested[0]?.trim()) return NextResponse.json({ success: false, error: 'Provide exactly one dare ID.' }, { status: 400 });
      return await refundExpiredTarget(requested[0]);
    }

    // Find all AWAITING_CLAIM dares that have passed their claimDeadline
    const expiredDares = await prisma.dare.findMany({
      where: {
        status: 'AWAITING_CLAIM',
        claimDeadline: {
          lt: new Date(), // Past deadline
        },
      },
      take: 50, // Process in batches
    });

    if (expiredDares.length === 0) {
      return NextResponse.json({
        success: true,
        message: 'No expired dares to refund',
        processed: 0,
      });
    }

    console.log(`[REFUND] Processing ${expiredDares.length} expired dares`);

    const results: Array<{
      dareId: string;
      status: RefundResultStatus;
      txHash?: string;
      error?: string;
    }> = [];

    // Process each expired dare
    for (const dare of expiredDares) {
      let liveChecksPassed = false;
      try {
        // Only an explicitly simulated record may settle without a transfer.
        // Runtime/configuration failures must never turn live escrow into a fixture.
        if (dare.isSimulated === true) {
          const refundedDare = await prisma.dare.update({
            where: { id: dare.id },
            data: {
              status: 'REFUNDED',
            },
          });
          await syncLinkedCampaignForDareState({
            dareId: dare.id,
            status: 'REFUNDED',
          });
          await recordDareFounderEventSafe({
            eventType: 'dare_refunded',
            source: 'refund-expired',
            dare: refundedDare,
            status: 'REFUNDED',
            metadata: {
              simulated: true,
              claimDeadline: dare.claimDeadline?.toISOString() ?? null,
            },
          });

          results.push({
            dareId: dare.id,
            status: 'simulated',
          });

          console.log(`[REFUND] Simulated refund for dare ${dare.id}`);
          continue;
        }

        const readiness = await getPaymentReadiness();
        if (!readiness.ready) {
          results.push({
            dareId: dare.id,
            status: 'failed',
            error: `Live refund unavailable: ${readiness.reason}`,
          });
          continue;
        }
        liveChecksPassed = true;

        // Real contract mode - call refundBacker on contract
        const { publicClient, walletClient } = getServerClients();

        if (!dare.onChainDareId) {
          console.error(`[REFUND] Live dare ${dare.id} is missing onChainDareId — not marking refunded`);
          results.push({
            dareId: dare.id,
            status: 'failed',
            error: 'Live refund missing onChainDareId',
          });
          continue;
        }
        const bountyId = BigInt(dare.onChainDareId);

        const bountyData = await publicClient.readContract({
          address: BOUNTY_CONTRACT_ADDRESS,
          abi: BOUNTY_ABI,
          functionName: 'bounties',
          args: [bountyId],
        }) as [bigint, string, string, string, boolean];

        const [amount] = bountyData;

        if (amount === BigInt(0)) {
          const settlement: BountySettlementEvent = dare.txHash?.startsWith('0x')
            ? await findBountySettlementEvent({
                publicClient,
                contractAddress: BOUNTY_CONTRACT_ADDRESS,
                dareId: bountyId,
                fundingTxHash: dare.txHash,
              })
            : { type: 'NONE', txHash: null, blockNumber: null };

          if (settlement.type === 'REFUND') {
            const refundedDare = await prisma.dare.update({
              where: { id: dare.id },
              data: { status: 'REFUNDED' },
            });
            await syncLinkedCampaignForDareState({
              dareId: dare.id,
              status: 'REFUNDED',
            });
            await recordDareFounderEventSafe({
              eventType: 'dare_refunded',
              source: 'refund-expired-preflight-reconcile',
              dare: refundedDare,
              status: 'REFUNDED',
              metadata: {
                simulated: false,
                txHash: settlement.txHash,
                onChainDareId: dare.onChainDareId,
                reconciled: true,
              },
            });

            results.push({
              dareId: dare.id,
              status: 'refunded',
              txHash: settlement.txHash,
            });
            console.log(`[REFUND] Reconciled refunded dare ${dare.id} from on-chain event ${settlement.txHash}`);
            continue;
          }

          if (settlement.type === 'PAYOUT') {
            await confirmLivePayout(dare, settlement.txHash);
            const verifiedDare = await prisma.dare.update({
              where: { id: dare.id },
              data: {
                status: 'VERIFIED',
                verifiedAt: new Date(),
                verifyTxHash: settlement.txHash,
                appealStatus: 'NONE',
                appealReason: null,
              },
            });
            await syncLinkedCampaignForDareState({
              dareId: dare.id,
              status: 'VERIFIED',
            });
            await recordDareFounderEventSafe({
              eventType: 'dare_settled',
              source: 'refund-expired-preflight-reconcile',
              dare: verifiedDare,
              status: 'VERIFIED',
              metadata: {
                simulated: false,
                txHash: settlement.txHash,
                onChainDareId: dare.onChainDareId,
                reconciled: true,
              },
            });

            results.push({
              dareId: dare.id,
              status: 'verified',
              txHash: settlement.txHash,
            });
            console.log(`[REFUND] Reconciled paid dare ${dare.id} from on-chain event ${settlement.txHash}`);
            continue;
          }

          const failedDare = await prisma.dare.update({
            where: { id: dare.id },
            data: {
              status: 'FAILED',
              appealStatus: 'NONE',
              appealReason: 'Bounty not found on-chain during expired refund',
            },
          });
          await syncLinkedCampaignForDareState({
            dareId: dare.id,
            status: 'FAILED',
          });
          await recordDareFounderEventSafe({
            eventType: 'dare_failed',
            source: 'refund-expired-preflight',
            dare: failedDare,
            status: 'FAILED',
            metadata: {
              simulated: false,
              onChainDareId: dare.onChainDareId,
              txHash: dare.txHash,
              claimDeadline: dare.claimDeadline?.toISOString() ?? null,
              reason: 'Bounty not found on-chain',
            },
          });

          results.push({
            dareId: dare.id,
            status: 'orphaned',
            error: 'Bounty not found on-chain; marked FAILED and removed from refund queue',
          });
          console.log(`[REFUND] Dare ${dare.id} — bounty not found on-chain and no settlement logs found`);
          continue;
        }

        const txHash = await walletClient.writeContract({
          address: BOUNTY_CONTRACT_ADDRESS,
          abi: BOUNTY_ABI,
          functionName: 'refundBacker',
          args: [bountyId],
        });

        // Wait for confirmation and fail closed on reverted receipts
        await waitForSuccessfulReceipt({
          publicClient,
          hash: txHash,
          context: `refundBacker:${dare.id}`,
        });

        // Update database
        const refundedDare = await prisma.dare.update({
          where: { id: dare.id },
          data: {
            status: 'REFUNDED',
          },
        });
        await syncLinkedCampaignForDareState({
          dareId: dare.id,
          status: 'REFUNDED',
        });
        await recordDareFounderEventSafe({
          eventType: 'dare_refunded',
          source: 'refund-expired',
          dare: refundedDare,
          status: 'REFUNDED',
          metadata: {
            simulated: false,
            txHash,
            onChainDareId: dare.onChainDareId,
            claimDeadline: dare.claimDeadline?.toISOString() ?? null,
          },
        });

        results.push({
          dareId: dare.id,
          status: 'refunded',
          txHash,
        });

        console.log(`[REFUND] Refunded dare ${dare.id}, txHash: ${txHash}`);
      } catch (error: unknown) {
        const message = error instanceof Error ? error.message : 'Unknown error';
        console.error(`[REFUND] Failed to refund dare ${dare.id}:`, message);

        if (dare.onChainDareId && liveChecksPassed && dare.isSimulated !== true) {
          try {
            const { publicClient } = getServerClients();
            const settlement = await findBountySettlementEvent({
              publicClient,
              contractAddress: BOUNTY_CONTRACT_ADDRESS,
              dareId: BigInt(dare.onChainDareId),
              fundingTxHash: dare.txHash,
            });

            if (settlement.type === 'REFUND') {
              const refundedDare = await prisma.dare.update({
                where: { id: dare.id },
                data: { status: 'REFUNDED' },
              });
              await syncLinkedCampaignForDareState({
                dareId: dare.id,
                status: 'REFUNDED',
              });
              await recordDareFounderEventSafe({
                eventType: 'dare_refunded',
                source: 'refund-expired-reconcile',
                dare: refundedDare,
                status: 'REFUNDED',
                metadata: {
                  simulated: false,
                  txHash: settlement.txHash,
                  onChainDareId: dare.onChainDareId,
                  reconciled: true,
                },
              });

              results.push({
                dareId: dare.id,
                status: 'refunded',
                txHash: settlement.txHash,
              });
              console.log(`[REFUND] Reconciled refunded dare ${dare.id} from on-chain event ${settlement.txHash}`);
              continue;
            }

            if (settlement.type === 'PAYOUT') {
              await confirmLivePayout(dare, settlement.txHash);
              const verifiedDare = await prisma.dare.update({
                where: { id: dare.id },
                data: {
                  status: 'VERIFIED',
                  verifiedAt: new Date(),
                  verifyTxHash: settlement.txHash,
                  appealStatus: 'NONE',
                  appealReason: null,
                },
              });
              await syncLinkedCampaignForDareState({
                dareId: dare.id,
                status: 'VERIFIED',
              });
              await recordDareFounderEventSafe({
                eventType: 'dare_settled',
                source: 'refund-expired-reconcile',
                dare: verifiedDare,
                status: 'VERIFIED',
                metadata: {
                  simulated: false,
                  txHash: settlement.txHash,
                  onChainDareId: dare.onChainDareId,
                  reconciled: true,
                },
              });

              results.push({
                dareId: dare.id,
                status: 'verified',
                txHash: settlement.txHash,
              });
              console.log(`[REFUND] Reconciled paid dare ${dare.id} from on-chain event ${settlement.txHash}`);
              continue;
            }
          } catch (reconciliationError: unknown) {
            const reconcileMessage =
              reconciliationError instanceof Error ? reconciliationError.message : 'Unknown reconciliation error';
            console.error(`[REFUND] Settlement reconciliation failed for dare ${dare.id}:`, reconcileMessage);
          }
        }

        if (isBountyDoesNotExistError(message)) {
          const failedDare = await prisma.dare.update({
            where: { id: dare.id },
            data: {
              status: 'FAILED',
              appealStatus: 'NONE',
              appealReason: 'Bounty not found on-chain during expired refund',
            },
          });
          await syncLinkedCampaignForDareState({
            dareId: dare.id,
            status: 'FAILED',
          });
          await recordDareFounderEventSafe({
            eventType: 'dare_failed',
            source: 'refund-expired-revert-reconcile',
            dare: failedDare,
            status: 'FAILED',
            metadata: {
              simulated: false,
              onChainDareId: dare.onChainDareId,
              txHash: dare.txHash,
              claimDeadline: dare.claimDeadline?.toISOString() ?? null,
              reason: 'Bounty not found on-chain after refundBacker revert',
              originalError: message,
            },
          });

          results.push({
            dareId: dare.id,
            status: 'orphaned',
            error: 'Bounty not found on-chain; marked FAILED and removed from refund queue',
          });
          console.log(`[REFUND] Reconciled missing on-chain bounty for dare ${dare.id} after refundBacker revert`);
          continue;
        }

        results.push({
          dareId: dare.id,
          status: 'failed',
          error: message,
        });
      }
    }

    // Summary
    const refunded = results.filter((r) => r.status === 'refunded' || r.status === 'simulated').length;
    const repaired = results.filter((r) => r.status === 'verified').length;
    const orphaned = results.filter((r) => r.status === 'orphaned').length;
    const failed = results.filter((r) => r.status === 'failed').length;

    console.log(`[REFUND] Complete - Refunded: ${refunded}, Repaired: ${repaired}, Orphaned: ${orphaned}, Failed: ${failed}`);

    if (failed > 0) {
      const failedSummary = results
        .filter((result) => result.status === 'failed')
        .slice(0, 3)
        .map((result) => `${result.dareId}: ${result.error ?? 'Unknown error'}`)
        .join(' | ');

      await alertError({
        type: 'REFUND_FAILED',
        error: `${failed} expired refund item(s) failed`,
        context: `refund-expired cron completed with failures${failedSummary ? ` — ${failedSummary}` : ''}`,
      });
    }

    return NextResponse.json({
      success: true,
      message: `Processed ${expiredDares.length} expired dares`,
      processed: expiredDares.length,
      refunded,
      repaired,
      orphaned,
      failed,
      results,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('[REFUND] Error processing expired dares:', message);
    await alertError({
      type: isDatabaseSchemaError(error) ? 'DATABASE_SCHEMA_ERROR' : 'CRON_FAILED',
      error: message,
      context: 'refund-expired cron fatal error',
    });
    return NextResponse.json({ success: false, error: 'Failed to process expired dares' }, { status: 500 });
  }
}

// ============================================================================
// GET /api/refund/expired - Check for expired dares (read-only)
// ============================================================================

export async function GET(request: NextRequest) {
  const authError = verifyCronSecret(request);
  if (authError) return authError;

  try {
    const expiredCount = await prisma.dare.count({
      where: {
        status: 'AWAITING_CLAIM',
        claimDeadline: {
          lt: new Date(),
        },
      },
    });

    const upcomingExpiries = await prisma.dare.findMany({
      where: {
        status: 'AWAITING_CLAIM',
        claimDeadline: {
          gte: new Date(),
          lt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000), // Next 7 days
        },
      },
      select: {
        id: true,
        shortId: true,
        title: true,
        bounty: true,
        streamerHandle: true,
        claimDeadline: true,
      },
      orderBy: { claimDeadline: 'asc' },
      take: 20,
    });

    return NextResponse.json({
      success: true,
      data: {
        expiredCount,
        upcomingExpiries: upcomingExpiries.map((d) => ({
          id: d.id,
          shortId: d.shortId,
          title: d.title,
          bounty: d.bounty,
          streamerHandle: d.streamerHandle,
          claimDeadline: d.claimDeadline?.toISOString(),
        })),
      },
    });
  } catch {
    return NextResponse.json({ success: false, error: 'Failed to fetch expired dares' }, { status: 500 });
  }
}
