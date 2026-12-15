import { NextRequest, NextResponse } from 'next/server';
import {
  createPublicClient,
  createWalletClient,
  http,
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
import { getBaseChain, getBaseRpcUrl } from '@/lib/base-chain';
import { requireActiveReward, requireFunding, requireSettlementReceipt } from '@/lib/settlement-evidence';
import { syncLinkedCampaignForDareState } from '@/lib/dare-approval';
import { recordDareFounderEventSafe } from '@/lib/founder-events';
import { getRefereeAccount } from '@/lib/referee-wallet';
import { alertError } from '@/lib/telegram';
import { isDatabaseSchemaError } from '@/lib/database-errors';

// Network selection based on environment
const activeChain = getBaseChain();
const rpcUrl = getBaseRpcUrl();

const BOUNTY_CONTRACT_ADDRESS = process.env.NEXT_PUBLIC_BOUNTY_CONTRACT_ADDRESS as Address;

type RefundResultStatus = 'refunded' | 'verified' | 'failed' | 'simulated';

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


// ============================================================================
// POST /api/refund/expired - Process expired AWAITING_CLAIM dares
// Designed to be called by Vercel Cron or manually by admin
// ============================================================================

export async function POST(request: NextRequest) {
  // Fail-closed cron authentication
  const authError = verifyCronSecret(request);
  if (authError) return authError;

  try {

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
      // Recheck the exact record before requesting a refund and before every
      // status write. Never overwrite a concurrent claim or settlement.
      const eligible = {
        id: dare.id, status: 'AWAITING_CLAIM', claimDeadline: dare.claimDeadline, updatedAt: dare.updatedAt,
        isSimulated: dare.isSimulated, txHash: dare.txHash,
        // Prisma treats a nullable unique field as non-null outside logical filters.
        AND: [{ onChainDareId: dare.onChainDareId }],
      };
      let checkedConfig: Awaited<ReturnType<typeof getPaymentReadiness>>['config'] | undefined;
      try {
        // Only an explicitly simulated record may settle without a transfer.
        // Runtime/configuration failures must never turn live escrow into a fixture.
        if (dare.isSimulated === true) {
          const refundedDare = await prisma.dare.update({
            where: eligible,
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
        if (readiness.config.chainId !== activeChain.id || readiness.config.bounty.toLowerCase() !== BOUNTY_CONTRACT_ADDRESS.toLowerCase()) {
          throw new Error('Refund configuration has changed');
        }

        // Real contract mode - call refundBacker on contract
        const { publicClient, walletClient, account } = getServerClients();
        if (account.address.toLowerCase() !== readiness.config.referee.toLowerCase()) throw new Error('Refund signer unavailable');

        if (!dare.onChainDareId) {
          console.error(`[REFUND] Live dare ${dare.id} is missing onChainDareId — not marking refunded`);
          results.push({
            dareId: dare.id,
            status: 'failed',
            error: 'Live refund missing onChainDareId',
          });
          continue;
        }
        await requireFunding(publicClient, dare, readiness.config);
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

          if (settlement.type !== 'NONE') {
            await requireSettlementReceipt(publicClient, dare, readiness.config, settlement.type, settlement.txHash);
          }

          if (settlement.type === 'REFUND') {
            const refundedDare = await prisma.dare.update({
              where: eligible,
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
            const verifiedDare = await prisma.dare.update({
              where: eligible,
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

          // Missing escrow and no indexed settlement can be temporary. Do not
          // turn an inconclusive read into a terminal failure or cancellation.
          results.push({ dareId: dare.id, status: 'failed', error: 'Settlement not yet confirmed; retry later.' });
          continue;
        }

        requireActiveReward(dare, bountyData, 'REFUND');
        const current = await prisma.dare.findFirst({ where: eligible, select: { id: true } });
        if (!current) throw new Error('Refund eligibility changed');
        checkedConfig = readiness.config;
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

        await requireSettlementReceipt(publicClient, dare, readiness.config, 'REFUND', txHash);

        // Update database
        const refundedDare = await prisma.dare.update({
          where: eligible,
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
      } catch {
        const message = 'Live refund could not be confirmed; review required.';
        console.error(`[REFUND] Failed to refund dare ${dare.id}:`, message);

        if (dare.onChainDareId && checkedConfig && dare.isSimulated !== true) {
          const config = checkedConfig;
          try {
            const { publicClient } = getServerClients();
            const settlement = await findBountySettlementEvent({
              publicClient,
              contractAddress: BOUNTY_CONTRACT_ADDRESS,
              dareId: BigInt(dare.onChainDareId),
              fundingTxHash: dare.txHash,
            });

            if (settlement.type !== 'NONE') {
              await requireSettlementReceipt(publicClient, dare, config, settlement.type, settlement.txHash);
            }
            if (settlement.type === 'REFUND') {
              const refundedDare = await prisma.dare.update({
                where: eligible,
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
              const verifiedDare = await prisma.dare.update({
                where: eligible,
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
          } catch {
            console.error(`[REFUND] No confirmed reconciliation for dare ${dare.id}`);
          }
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
    const orphaned = 0; // Legacy response shape; unresolved records stay eligible for reconciliation.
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
    const message = 'Refund worker failed; review required';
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
