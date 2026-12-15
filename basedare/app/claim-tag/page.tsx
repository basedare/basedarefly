'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import GradualBlurOverlay from '@/components/GradualBlurOverlay';
import LiquidBackground from '@/components/LiquidBackground';
import { ClaimTagModule } from '@/components/ClaimTagModule';

function ClaimTagContent() {
  const candidate = useSearchParams().get('returnTo');
  const returnTo = candidate && /^\/venues\/[a-zA-Z0-9_.-]+(?:#venue-management)?$/.test(candidate) ? candidate : null;
  return (
    <main className="relative min-h-screen overflow-hidden bg-transparent text-white">
      <LiquidBackground />
      <div className="pointer-events-none fixed inset-0 z-10 hidden md:block">
        <GradualBlurOverlay />
      </div>

      <div className="relative z-10 mx-auto w-full max-w-xl pt-2 pr-[max(1rem,env(safe-area-inset-right))] pb-[calc(6rem+env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] sm:px-6 sm:pt-6">
        <Link
          href={returnTo ?? "/dashboard"}
          className="inline-flex min-h-11 max-w-full items-center gap-2 rounded-full px-1 text-sm font-semibold text-white/75 transition-colors hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-200 motion-reduce:transition-none"
        >
          <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
          {returnTo ? "Back to venue" : "Back to your activity"}
        </Link>

        <header className="mt-1 sm:mt-3">
          <h1 className="text-[2rem] font-black leading-[1.08] tracking-[-0.05em] text-white sm:text-5xl">
            Claim your @tag
          </h1>
          <p className="mt-1.5 text-sm leading-5 text-white/72 sm:mt-2 sm:text-base">
            Pick a public handle and send it for review.
          </p>
        </header>

        <div className="mt-4 sm:mt-5">
          <ClaimTagModule compact />
        </div>

        <p className="mt-4 text-xs leading-5 text-white/65 sm:text-sm">
          {returnTo ? "Once your handle is ready, return to the venue to request management access." : "You can explore BaseDare without a public handle."}
        </p>
      </div>
    </main>
  );
}

export default function ClaimTagPage() { return <Suspense fallback={null}><ClaimTagContent /></Suspense>; }
