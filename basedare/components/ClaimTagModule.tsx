'use client';

import React, { useState, useEffect, useId } from 'react';
import { useAccount, useSignMessage } from 'wagmi';
import { useSession } from 'next-auth/react';
import { useSearchParams } from 'next/navigation';
import { motion } from 'framer-motion';
import {
  Wallet,
  CheckCircle,
  XCircle,
  Loader2,
  Tag,
  Shield,
  Gift,
  Clock,
} from 'lucide-react';
import { LiquidMetalButton } from '@/components/ui/LiquidMetalButton';
import { useToast } from '@/components/ui/use-toast';
import {
  buildWalletActionAuthHeaders,
  clearWalletActionAuth,
  clearWalletSessionAuth,
} from '@/lib/wallet-action-auth';
import { IdentityButton } from '@/components/IdentityButton';

interface InviteData {
  streamerHandle: string;
  totalBounty: number;
  dareCount: number;
  claimDeadline: string | null;
  pendingDares: Array<{
    id: string;
    shortId: string | null;
    title: string;
    bounty: number;
    createdAt: string;
  }>;
}

interface ExistingTag {
  tag: string;
  status: string;
  walletAddress: string;
  isPrimary?: boolean;
  verificationMethod?: string | null;
  identityPlatform?: string | null;
}

const raisedPanelClass =
  "relative overflow-hidden rounded-[28px] border border-white/[0.09] bg-[linear-gradient(180deg,rgba(255,255,255,0.07)_0%,rgba(255,255,255,0.025)_14%,rgba(10,9,18,0.9)_58%,rgba(7,6,14,0.96)_100%)] shadow-[0_28px_90px_rgba(0,0,0,0.38),0_0_28px_rgba(168,85,247,0.08),inset_0_1px_0_rgba(255,255,255,0.1),inset_0_-18px_24px_rgba(0,0,0,0.24)]";

const raisedTileClass =
  "relative overflow-hidden rounded-[22px] border border-white/[0.08] bg-[linear-gradient(160deg,rgba(34,32,56,0.92)_0%,rgba(18,18,30,0.98)_38%,rgba(10,10,18,1)_100%)] shadow-[0_18px_34px_rgba(0,0,0,0.3),0_0_20px_rgba(168,85,247,0.08),inset_0_1px_0_rgba(255,255,255,0.1),inset_0_-14px_18px_rgba(0,0,0,0.24)]";

const insetWellClass =
  "bd-dent-surface bd-dent-surface--soft rounded-[20px] border border-white/[0.08] bg-[linear-gradient(180deg,rgba(8,8,14,0.94)_0%,rgba(16,14,28,0.86)_100%)]";

// The claim endpoint counts the @ prefix in its 20-character validation.
const TAG_MAX = 19;
type TagCheck = { wallet: string; tag: string; state: 'available' | 'owned' | 'taken' | 'unavailable' };

function sanitizeTagCandidate(value: string | null | undefined): string {
  if (!value) return '';
  return value.replace(/^@+/, '').replace(/[^a-zA-Z0-9_]/g, '');
}

function formatAddress(addr: string) {
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
}

function getTagStatusMeta(status: string) {
  switch (status.toUpperCase()) {
    case 'ACTIVE':
      return {
        label: 'Ready',
        className: 'border-emerald-300/18 bg-emerald-500/15 text-emerald-200',
      };
    case 'VERIFIED':
      return {
        label: 'Verified',
        className: 'border-yellow-300/20 bg-yellow-500/15 text-yellow-200',
      };
    case 'REVOKED':
      return {
        label: 'Removed',
        className: 'border-red-300/18 bg-red-500/15 text-red-200',
      };
    case 'REJECTED':
      return {
        label: 'Needs fix',
        className: 'border-orange-300/18 bg-orange-500/15 text-orange-200',
      };
    case 'PENDING':
    case 'PENDING_REVIEW':
      return {
        label: 'In review',
        className: 'border-cyan-300/18 bg-cyan-500/15 text-cyan-100',
      };
    default:
      return {
        label: status.replace(/_/g, ' ').toLowerCase(),
        className: 'border-white/10 bg-white/[0.06] text-white/60',
      };
  }
}

export function ClaimTagModule({ compact = false }: { compact?: boolean } = {}) {
  const { address } = useAccount();
  const { signMessageAsync } = useSignMessage();
  const { data: session, status: sessionStatus } = useSession();
  const searchParams = useSearchParams();
  const { toast } = useToast();
  const sessionToken = (session as { token?: string | null } | null)?.token ?? null;
  const sessionWallet =
    (session as { walletAddress?: string | null; user?: { walletAddress?: string | null } | null } | null)?.walletAddress?.toLowerCase() ??
    (session as { walletAddress?: string | null; user?: { walletAddress?: string | null } | null } | null)?.user?.walletAddress?.toLowerCase() ??
    null;
  const activeWallet = address?.toLowerCase() ?? sessionWallet;
  const walletReady = Boolean(activeWallet);

  const [tag, setTag] = useState('');
  const inputId = useId();
  const [tagCheck, setTagCheck] = useState<TagCheck | null>(null);
  const [checkAttempt, setCheckAttempt] = useState(0);
  const [claiming, setClaiming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [walletTags, setWalletTags] = useState<{ wallet: string; tags: ExistingTag[] } | null>(null);
  const existingTags = walletTags?.wallet === activeWallet ? walletTags.tags : [];

  // Invite flow state
  const [inviteData, setInviteData] = useState<InviteData | null>(null);
  const [inviteLoading, setInviteLoading] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const orderedExistingTags = [...existingTags].sort((left, right) => {
    if (left.isPrimary && !right.isPrimary) return -1;
    if (!left.isPrimary && right.isPrimary) return 1;
    return left.tag.localeCompare(right.tag);
  });
  const validTag = /^[a-zA-Z0-9_]+$/.test(tag) && tag.length <= TAG_MAX;
  const status = tagCheck?.tag === tag && tagCheck.wallet === activeWallet ? tagCheck.state : null;
  const checking = walletReady && validTag && status === null;
  const walletStepDone = walletReady;
  const tagStepDone = status === 'available' || status === 'owned';

  // Fetch invite data from URL params
  useEffect(() => {
    const invite = searchParams.get('invite');
    const handle = searchParams.get('handle');

    if (invite) {
      setInviteLoading(true);

      fetch(`/api/invite/${invite}`)
        .then((res) => res.json())
        .then((data) => {
          if (data.success && data.data.pendingDares) {
            setInviteData(data.data);
            // Pre-fill tag from invite data
            const streamerHandle = data.data.streamerHandle?.replace('@', '') || handle || '';
            if (streamerHandle && !tag) {
              setTag(sanitizeTagCandidate(streamerHandle));
            }
          } else if (data.data?.alreadyClaimed) {
            setInviteError('This invite has already been claimed!');
          } else {
            setInviteError(data.error || 'Invite not found');
          }
        })
        .catch((err) => {
          console.error('Failed to fetch invite:', err);
          setInviteError('Failed to load invite data');
        })
        .finally(() => setInviteLoading(false));
    }
  }, [searchParams, tag]);

  // Pre-fill the tag from ?tag= or ?handle= links
  useEffect(() => {
    const prefill = searchParams.get('tag') || searchParams.get('handle');
    if (prefill && !tag) {
      const suggestedTag = sanitizeTagCandidate(prefill);
      if (suggestedTag) {
        setTag(suggestedTag);
      }
    }
  }, [searchParams, tag]);

  // Draw only the current wallet's response; a late one must not label the next wallet.
  useEffect(() => {
    if (!activeWallet) return;
    const controller = new AbortController();
    fetch(`/api/tags?wallet=${activeWallet}`, { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok || controller.signal.aborted) return;
        const data = await res.json();
        if (!controller.signal.aborted && Array.isArray(data.tags)) {
          setWalletTags({ wallet: activeWallet, tags: data.tags });
        }
      })
      .catch((err) => { if (!controller.signal.aborted) console.error(err); });
    return () => controller.abort();
  }, [activeWallet, success]);

  useEffect(() => {
    if (!activeWallet || !validTag) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      const params = new URLSearchParams({ tag, wallet: activeWallet });
      try {
        const res = await fetch(`/api/tags?${params.toString()}`, { signal: controller.signal });
        if (!res.ok) throw new Error('Tag availability could not be checked');
        const data = await res.json();
        if (typeof data.available !== 'boolean') throw new Error('Invalid availability result');
        if (!controller.signal.aborted) {
          setTagCheck({ wallet: activeWallet, tag, state: data.ownedByCurrentWallet === true ? 'owned' : data.available ? 'available' : 'taken' });
        }
      } catch {
        if (!controller.signal.aborted) setTagCheck({ wallet: activeWallet, tag, state: 'unavailable' });
      }
    }, 300);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [activeWallet, tag, validTag, checkAttempt]);

  // Claim the tag
  const handleClaimTag = async () => {
    if (!activeWallet) {
      const message = 'Connect your wallet first, then claim your tag.';
      setError(message);
      toast({
        variant: 'destructive',
        title: 'Wallet Required',
        description: message,
        duration: 7000,
      });
      return;
    }

    if (!tag) return;

    setClaiming(true);
    setError(null);
    setSuccess(null);

    try {
      const normalizedTag = tag.startsWith('@') ? tag : `@${tag}`;
      const cleanTag = normalizedTag.replace(/^@+/, '');
      // The review rail still expects a handle + proof code; the tag itself is
      // the handle now, and the code is generated silently.
      const manualCode = `BASEDARE-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;
      const endpoint = '/api/tags';

      const runClaimRequest = async (forceFreshSignature = false) => {
        const body: Record<string, string> = {
          walletAddress: activeWallet,
          tag: normalizedTag,
          identityPlatform: 'other',
          manualUsername: cleanTag,
          manualCode,
        };

        const authHeaders = await buildWalletActionAuthHeaders({
          walletAddress: activeWallet,
          sessionToken,
          sessionWallet,
          action: 'tag:claim',
          resource: normalizedTag.toLowerCase(),
          forceFreshSignature,
          signatureScope: forceFreshSignature ? 'action' : 'session',
          signMessageAsync: address ? signMessageAsync : undefined,
        });
        const hasMatchingBearer = Boolean(authHeaders.Authorization && sessionWallet === activeWallet);
        const hasWalletSignature = Boolean(authHeaders['x-basedare-wallet']);
        if (!hasMatchingBearer && !hasWalletSignature) {
          throw new Error('Wallet authorization missing. Reconnect your wallet and try again.');
        }

        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...authHeaders },
          body: JSON.stringify(body),
        });

        let data: Record<string, unknown> = {};
        try {
          data = (await res.json()) as Record<string, unknown>;
        } catch {
          data = {};
        }

        return { res, data };
      };

      let { res, data } = await runClaimRequest(false);
      const firstError = typeof data.error === 'string' ? data.error : '';
      const shouldRetryWithFreshSignature =
        res.status === 401 &&
        Boolean(address) &&
        /wallet|authorization|session/i.test(firstError);

      if (shouldRetryWithFreshSignature) {
        clearWalletSessionAuth(activeWallet);
        clearWalletActionAuth(activeWallet, 'tag:claim', normalizedTag.toLowerCase());
        ({ res, data } = await runClaimRequest(true));
      }

      if (res.ok && data.success === true) {
        const payload = data.data as { message?: string; status?: string } | undefined;
        const confirmed = payload?.status === 'ACTIVE' || payload?.status === 'VERIFIED';
        const message = payload?.message || (confirmed ? 'Your tag is ready.' : 'Tag submission received. Check Your tags for status.');
        setSuccess(message);
        setTag('');
        setTagCheck(null);
        toast({
          title: confirmed ? 'Tag Ready' : 'Tag Submitted',
          description: message,
          duration: 7000,
        });
      } else {
        const message = typeof data.error === 'string' ? data.error : 'Failed to claim tag';
        setError(message);
        toast({
          variant: 'destructive',
          title: 'Claim Failed',
          description: message,
          duration: 7000,
        });
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to claim tag';
      setError(message);
      toast({
        variant: 'destructive',
        title: 'Claim Failed',
        description: message,
        duration: 7000,
      });
    } finally {
      setClaiming(false);
    }
  };

  const canSubmitClaim = walletReady && validTag && tagStepDone && !claiming;
  const feedback = !walletReady
    ? sessionStatus === 'loading' ? 'Checking sign-in…' : 'Sign in to choose your tag.'
    : !tag ? 'Up to 19 letters, numbers or underscores.'
      : !validTag ? 'Use up to 19 letters, numbers or underscores.'
        : checking ? 'Checking availability…'
          : status === 'owned' ? 'This tag is already yours.'
            : status === 'taken' ? 'That tag is already taken.'
              : status === 'unavailable' ? 'Couldn’t check availability.' : 'Tag available.';
  const WalletIcon = walletReady ? CheckCircle : Wallet;
  const cta = claiming ? 'Submitting…' : status === 'owned' ? 'Resubmit for review' : 'Send tag for review';
  const inviteCards = (
    <>
      {/* Invite Banner - Show pending bounties */}
      {inviteLoading && (
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          className={`${raisedTileClass} border-yellow-500/30 bg-[linear-gradient(180deg,rgba(250,204,21,0.10)_0%,rgba(14,10,5,0.96)_100%)] p-4`}
        >
          <div className="flex items-center gap-3">
            <Loader2 className="w-5 h-5 text-yellow-400 animate-spin" />
            <span className="text-sm text-yellow-400">Loading invite data...</span>
          </div>
        </motion.div>
      )}

      {inviteError && (
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          className={`${raisedTileClass} border-red-500/30 bg-[linear-gradient(180deg,rgba(239,68,68,0.08)_0%,rgba(20,8,8,0.96)_100%)] p-4`}
        >
          <div className="flex items-center gap-3">
            <XCircle className="w-5 h-5 text-red-400" />
            <span className="text-sm text-red-400">{inviteError}</span>
          </div>
        </motion.div>
      )}

      {inviteData && (
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          className={`${raisedPanelClass} border-yellow-500/30 bg-[linear-gradient(180deg,rgba(250,204,21,0.12)_0%,rgba(34,197,94,0.08)_24%,rgba(10,9,18,0.92)_62%,rgba(7,6,14,0.98)_100%)] p-5 sm:p-6`}
        >
          <div className="flex items-center gap-3 mb-4">
            <div className="w-12 h-12 bg-yellow-500/20 border border-yellow-500/40 rounded-xl flex items-center justify-center">
              <Gift className="w-6 h-6 text-yellow-400" />
            </div>
            <div>
              <h3 className="text-lg font-black text-white">Bounties Waiting For You!</h3>
              <p className="text-xs text-gray-400 font-mono">
                {inviteData.dareCount} dare{inviteData.dareCount > 1 ? 's' : ''} pending
              </p>
            </div>
          </div>

          {/* Total Bounty */}
          <div className={`${insetWellClass} mb-4 p-4`}>
            <div className="text-xs text-gray-500 uppercase tracking-wider mb-1">Total Available</div>
            <div className="flex items-baseline gap-2">
              <span className="text-3xl font-black text-yellow-400">
                ${inviteData.totalBounty.toLocaleString()}
              </span>
              <span className="text-sm text-yellow-400/70 font-mono">USDC</span>
            </div>
          </div>

          {/* Pending Dares List */}
          <div className="space-y-2 mb-4">
            {inviteData.pendingDares.slice(0, 3).map((dare) => (
              <div key={dare.id} className={`flex items-center justify-between border border-white/8 p-3 ${insetWellClass}`}>
                <span className="text-sm text-white truncate flex-1 mr-2">{dare.title}</span>
                <span className="text-sm font-bold text-yellow-400 shrink-0">
                  ${dare.bounty.toLocaleString()}
                </span>
              </div>
            ))}
            {inviteData.pendingDares.length > 3 && (
              <p className="text-xs text-gray-500 text-center">
                +{inviteData.pendingDares.length - 3} more dare{inviteData.pendingDares.length - 3 > 1 ? 's' : ''}
              </p>
            )}
          </div>

          {/* Claim Deadline */}
          {inviteData.claimDeadline && (
            <div className="flex items-center gap-2 text-xs text-gray-400">
              <Clock className="w-3.5 h-3.5" />
              <span>
                Claim by{' '}
                {new Date(inviteData.claimDeadline).toLocaleDateString('en-US', {
                  month: 'short',
                  day: 'numeric',
                  year: 'numeric',
                })}
              </span>
            </div>
          )}
        </motion.div>
      )}

    </>
  );

  return (
    <div id="claim-tag-section" className="relative z-20 mx-auto w-full max-w-xl">
      <div className={compact ? "space-y-3" : "space-y-3 sm:space-y-4"}>
        {!compact && (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            className={`${raisedPanelClass} p-4 sm:p-5`}
          >
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <p className="text-[10px] font-mono uppercase tracking-[0.24em] text-[#f5c518]">
                  Claim in one pass
                </p>
                <h2 className="mt-2 text-xl font-black tracking-[-0.03em] text-white sm:text-2xl">
                  Make your public @tag usable.
                </h2>
                <p className="mt-2 text-xs leading-5 text-white/52">
                  Connect your wallet, pick your tag, send it for review. Done.
                </p>
              </div>
              <div className="grid min-w-[13rem] gap-2">
                {[
                  { label: 'Wallet', done: walletStepDone },
                  { label: 'Tag', done: tagStepDone },
                ].map((step, index) => (
                  <div
                    key={step.label}
                    className={`flex min-h-9 items-center justify-between rounded-full border px-3 text-[10px] font-black uppercase tracking-[0.16em] ${
                      step.done
                        ? 'border-emerald-300/18 bg-emerald-400/[0.08] text-emerald-100'
                        : 'border-white/10 bg-black/20 text-white/36'
                    }`}
                  >
                    <span>{index + 1}. {step.label}</span>
                    {step.done ? <CheckCircle className="h-3.5 w-3.5" /> : <span className="h-1.5 w-1.5 rounded-full bg-white/22" />}
                  </div>
                ))}
              </div>
            </div>
          </motion.div>

        )}
        {!compact && inviteCards}

        {compact ? (
          <div className="flex min-w-0 items-center justify-between gap-2 rounded-2xl border border-white/12 bg-[#141725] px-3 py-1.5">
            <div className="flex min-w-0 items-center gap-2">
              <WalletIcon aria-hidden="true" className={`size-4 shrink-0 ${walletReady ? 'text-emerald-300' : 'text-white/60'}`} />
              <div className="min-w-0">
                <p className="text-xs font-semibold leading-4 text-white/90">
                  {walletReady ? (address ? 'Wallet connected' : 'Wallet linked') : (sessionStatus === 'loading' ? 'Checking sign-in…' : 'Wallet not connected')}
                </p>
                {activeWallet && <p className="truncate font-mono text-[11px] leading-4 text-white/63">{formatAddress(activeWallet)}</p>}
              </div>
            </div>
            <div className="min-w-0 max-w-[48%] shrink-0 [&_button]:min-h-11">
              <IdentityButton />
            </div>
          </div>
        ) : (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1 }}
            className={`${raisedTileClass} p-4 transition-all ${walletReady
              ? 'border-green-500/25 bg-[linear-gradient(180deg,rgba(34,197,94,0.08)_0%,rgba(10,18,11,0.96)_100%)]'
              : ''
              }`}
          >
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex min-w-0 items-center gap-3 sm:gap-4">
                <div
                  className={`w-10 h-10 sm:w-11 sm:h-11 rounded-xl flex items-center justify-center shrink-0 ${walletReady ? 'bg-green-500/20 border border-green-500/30' : 'bg-white/5 border border-white/10'
                    }`}
                >
                  <Wallet className={`w-5 h-5 ${walletReady ? 'text-green-400' : 'text-gray-400'}`} />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-white">{walletReady ? 'Wallet connected' : 'Connect wallet'}</h3>
                  <p className="text-xs text-gray-500 font-mono truncate">
                    {activeWallet ? formatAddress(activeWallet) : 'This tag will belong to your wallet'}
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 items-center justify-between gap-3 sm:justify-end">
                {walletReady ? (
                  <CheckCircle className="w-5 h-5 text-green-400 shrink-0" />
                ) : null}
                <IdentityButton />
              </div>
            </div>
          </motion.div>

        )}

        <motion.div
          initial={compact ? false : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={compact ? { duration: 0 } : { delay: 0.2 }}
          className={`${raisedPanelClass} ${compact ? 'border-violet-200/20 p-3.5 sm:p-5' : 'p-4 sm:p-5'}`}
        >
          <form onSubmit={(event) => { event.preventDefault(); if (canSubmitClaim) void handleClaimTag(); }} aria-busy={claiming}>
            <label htmlFor={inputId} className="flex items-center gap-2 text-sm font-extrabold text-white">
              {!compact && <Tag aria-hidden="true" className="size-4 text-violet-300" />}
              Choose your tag
            </label>

            <div className="relative mt-2">
              <span aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 font-mono text-sm text-violet-200/80">@</span>
              <input
                id={inputId}
                type="text"
                value={tag}
                onChange={(event) => {
                  setTag(sanitizeTagCandidate(event.target.value));
                  setTagCheck(null);
                  if (error) setError(null);
                }}
                placeholder="your_tag"
                disabled={!walletReady}
                readOnly={claiming}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                maxLength={TAG_MAX}
                aria-describedby={`${inputId}-feedback`}
                aria-invalid={Boolean((tag && !validTag) || status === 'taken')}
                className="bd-field w-full rounded-xl py-2.5 pl-8 pr-10 font-mono text-base text-white placeholder:text-white/50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-violet-200 disabled:opacity-60"
              />
              <span aria-hidden="true" className="pointer-events-none absolute top-1/2 right-3 flex size-4 -translate-y-1/2 items-center justify-center">
                {checking && <Loader2 className="size-4 animate-spin text-white/60 motion-reduce:animate-none" />}
                {tagStepDone && <CheckCircle className="size-4 text-emerald-300" />}
                {status === 'taken' && <XCircle className="size-4 text-red-300" />}
              </span>
            </div>

            <div className="mt-1.5">
              <p id={`${inputId}-feedback`} role="status" className={`min-h-5 text-xs leading-5 ${status === 'taken' ? 'text-red-300' : tagStepDone ? 'text-emerald-200' : 'text-white/68'}`}>
                {feedback}
              </p>
              {status === 'unavailable' && (
                <button
                  type="button"
                  className="inline-flex min-h-11 items-center text-sm font-semibold text-cyan-200 underline underline-offset-4"
                  onClick={() => { setTagCheck(null); setCheckAttempt((value) => value + 1); }}
                >
                  Retry availability check
                </button>
              )}
            </div>

            {compact ? (
              <button type="submit" disabled={!canSubmitClaim} className="bd-action bd-action--gold mt-2.5 w-full">
                {claiming ? <Loader2 aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" /> : <Shield aria-hidden="true" className="size-4" />}
                {cta}
              </button>
            ) : (
              <LiquidMetalButton type="submit" disabled={!canSubmitClaim} className="mt-3 w-full" size="md">
                {cta}
              </LiquidMetalButton>
            )}

            {error && <p role="alert" className="mt-2 text-xs leading-5 text-red-300">{error}</p>}
            {success && <p role="status" className="mt-2 text-xs leading-5 text-emerald-200">{success}</p>}
            {!compact && <p className="mt-2 text-xs leading-5 text-white/62">Your tag appears publicly after approval.</p>}
          </form>
        </motion.div>

        {compact && inviteCards}

          {/* Existing Tags */}
          {existingTags.length > 0 && (
            <motion.div
              initial={compact ? false : { opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={compact ? { duration: 0 } : { delay: 0.25 }}
              className={`${raisedTileClass} p-4`}
            >
              <div className="mb-3 flex items-end justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-white">Your tags</h3>
                  <p className="mt-1 text-xs text-white/42">Review and approval status for this wallet.</p>
                </div>
                <span className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[10px] font-mono text-white/42">
                  {existingTags.length}
                </span>
              </div>
              <div className="max-h-[23rem] space-y-2 overflow-y-auto pr-1">
                {orderedExistingTags.map((t) => {
                  const statusMeta = getTagStatusMeta(t.status);

                  return (
                    <div
                      key={t.tag}
                      className={`grid gap-2 p-2.5 sm:grid-cols-[1fr_auto] sm:items-center sm:p-3 ${insetWellClass}`}
                    >
                      <div className="min-w-0">
                        <div className="flex min-w-0 flex-wrap items-center gap-2">
                          <span className="truncate font-mono text-sm font-bold text-purple-300">{t.tag}</span>
                          {t.isPrimary ? (
                            <span className="rounded-full border border-cyan-300/20 bg-cyan-300/[0.08] px-2 py-0.5 text-[9px] font-black uppercase tracking-[0.14em] text-cyan-200">
                              Primary
                            </span>
                          ) : null}
                        </div>
                      </div>
                      <span
                        className={`justify-self-start rounded-full border px-2.5 py-1 text-[10px] font-mono uppercase tracking-[0.12em] sm:justify-self-end ${statusMeta.className}`}
                      >
                        {statusMeta.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            </motion.div>
          )}

        </div>
    </div>
  );
}
