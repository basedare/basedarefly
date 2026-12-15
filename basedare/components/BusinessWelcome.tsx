import Link from "next/link";
import { ArrowRight, ExternalLink, MapPin } from "lucide-react";
import styles from "./BusinessWelcome.module.css";
import BusinessAtmosphere from './BusinessAtmosphere';
import BusinessGoalPicker from "./BusinessGoalPicker";
import ActivationIntakeForm from "@/app/activations/ActivationIntakeForm";
import {
  BUSINESS_GOAL_ORDER,
  BUSINESS_REQUESTS,
  BUSINESS_STEPS,
  PROMOTION_INTRO,
  PROMOTION_STARTERS,
  businessRequestHref,
  type BusinessRequestKind,
} from "@/lib/business-request";
type Context = {
  kind?: BusinessRequestKind;
  city?: string | null;
  venue?: string | null;
  venueId?: string | null;
  venueSlug?: string | null;
  creator?: string | null;
  source?: string | null;
};
export default function BusinessWelcome({
  kind,
  city,
  venue,
  venueId,
  venueSlug,
  creator,
  source,
}: Context) {
  const request = kind ? BUSINESS_REQUESTS[kind] : null;
  const allGoalsHref = city
    ? `/brands/portal?${new URLSearchParams({ city })}`
    : "/brands/portal";
  return (
    <main className="bd-page-top relative min-h-screen px-4 pb-24 text-white sm:px-6">
      <BusinessAtmosphere />
      <div
        className="bd-page-wash pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_25%_0%,rgba(139,92,246,0.10),transparent_50%)]"
        aria-hidden="true"
      />
      <div className="relative mx-auto max-w-5xl">
        <nav
          aria-label="Business navigation"
          className="mb-5 flex flex-wrap items-center justify-between gap-3 text-sm font-bold"
        >
          <Link
            className="inline-flex min-h-11 items-center text-white/60"
            href={kind ? allGoalsHref : "/?from=control"}
          >
            {kind ? "← For businesses" : "← Community"}
          </Link>
          <Link
            href="/brands/portal?workspace=1"
            className="inline-flex min-h-11 items-center text-cyan-100"
          >
            Existing workspace →
          </Link>
        </nav>
        {request && kind !== "visibility-brief" ? (
          <section className={styles.briefIntro} aria-labelledby="business-heading">
            <p className={styles.kicker}>BaseDare for businesses</p>
            <h1 id="business-heading">{request.title}</h1>
            <p>{request.outcome}</p>
          </section>
        ) : null}
        {!request ? (
          <section className={styles.hero} aria-labelledby="business-heading">
            <div className={styles.copy}>
              <p className={styles.kicker}>BaseDare for venues</p>
              <h1 id="business-heading">{PROMOTION_INTRO.title}</h1>
              <p className={styles.summary}>{PROMOTION_INTRO.summary}</p>
              <Link
                className={styles.primary}
                href={businessRequestHref("visibility-brief", source === "home-business" ? source : "buyer-workspace", city)}
              >
                {PROMOTION_INTRO.action} <ArrowRight aria-hidden="true" />
              </Link>
              <p className={styles.trust}>{PROMOTION_INTRO.trust}</p>
            </div>
            <div className={styles.examples}>
              <div className={styles.emblem} aria-hidden="true">
                <span className={styles.ring} />
                <span className={styles.seal}><MapPin /></span>
              </div>
              <div>
                <p className={styles.examplesLabel}>A few ideas to start with</p>
                <ul>
                  {PROMOTION_STARTERS.map(({ label }) => <li key={label}>{label}</li>)}
                </ul>
              </div>
              <a className={styles.portfolio} href={PROMOTION_INTRO.portfolioHref} target="_blank" rel="noopener noreferrer" aria-label="See a BaseClips sample edit (opens in a new tab)">
                See a BaseClips sample edit <ExternalLink aria-hidden="true" />
              </a>
              <p className={styles.portfolioNote}>Portfolio example, not BaseDare client work.</p>
            </div>
          </section>
        ) : null}
        {request && kind ? (
          <section
            className={kind === "visibility-brief" ? styles.promotionForm : "bd-surface mt-6 p-5 sm:p-7"}
            aria-labelledby="business-enquiry"
          >
            {kind === "visibility-brief" ? (
              <header className="mb-5">
                <p className={styles.kicker}>Your promotion brief</p>
                <h1 id="business-enquiry">Tell us what you’re promoting.</h1>
                <p>We’ll reply about this request. You can review the venue, permissions and costs before deciding.</p>
              </header>
            ) : (
              <>
                <h2 id="business-enquiry" className="text-2xl font-black">Tell us what you have in mind.</h2>
                <p className="mt-2 mb-6 text-sm leading-6 text-white/65">
                  Just the essentials. We’ll use your contact details to reply about this enquiry.
                </p>
              </>
            )}
            <ActivationIntakeForm
              key={kind}
              routedMissionType={kind}
              routedGoal={request.goal}
              routedBudgetRange="discuss"
              routedPackageId="pilot-drop"
              routedBuyerType="other"
              routedCity={city}
              routedVenue={venue}
              routedVenueId={venueId}
              routedVenueSlug={venueSlug}
              routedCreator={creator}
              routedSource={source || "buyer-workspace"}
            />
          </section>
        ) : null}
        <section className="mt-6" aria-labelledby="business-next">
          <h2 id="business-next" className="text-xl font-black">
            How it works
          </h2>
          <ol className="mt-3 grid gap-3 sm:grid-cols-3">
            {BUSINESS_STEPS.map((step, i) => (
              <li key={step} className="bd-well flex items-start gap-3 p-4">
                <span className="flex size-7 shrink-0 items-center justify-center rounded-full border border-white/15 text-sm font-black text-amber-100">
                  {i + 1}
                </span>
                <span className="text-sm leading-6 text-white/80">{step}</span>
              </li>
            ))}
          </ol>
          <p className="mt-3 text-sm leading-6 text-white/55">
            We’ll agree on the scope, venue permission, any media usage, and costs before work starts.
            An enquiry doesn’t fund a dare or guarantee turnout. Paid dare funding requires verified payment setup.
          </p>
        </section>
        {!request ? (
          <details className="bd-surface mt-6 p-5">
            <summary className="min-h-11 cursor-pointer py-3 text-sm font-bold text-violet-100">
              Looking for something else?
            </summary>
            <div className="mt-3">
              <BusinessGoalPicker city={city} source={source === "home-business" ? source : "buyer-workspace"} />
            </div>
          </details>
        ) : null}
        <details className="bd-surface mt-6 p-5">
          <summary className="min-h-11 cursor-pointer py-2 text-base font-bold">
            What could this look like for your business?
          </summary>
          <p className="mt-2 text-sm text-white/55">
            Illustrative ideas, not client results or available offers.
          </p>
          <div className="mt-4 grid gap-4 md:grid-cols-3">
            {(kind ? [kind] : BUSINESS_GOAL_ORDER).map((id) => (
              <article key={id}>
                <h3 className="font-bold text-violet-100">
                  {BUSINESS_REQUESTS[id].title}
                </h3>
                <p className="mt-2 text-sm leading-6 text-white/70">
                  {BUSINESS_REQUESTS[id].example}
                </p>
              </article>
            ))}
          </div>
          <p className="mt-4 text-xs leading-5 text-white/50">
            No guaranteed visitors, views, sales or partnerships. Any paid work
            or venue offer needs its own approval and genuine funding.
          </p>
        </details>
        <details className="mt-5 text-sm text-white/65">
          <summary className="min-h-11 cursor-pointer py-3 font-bold">
            Already working with BaseDare?
          </summary>
          <div className="flex flex-wrap gap-x-6 gap-y-2">
            <Link
              className="min-h-11 py-3 text-cyan-100"
              href="/brands/portal?workspace=1"
            >
              Open buyer workspace →
            </Link>
            <Link className="min-h-11 py-3 text-cyan-100" href="/map">
              Find or manage your venue →
            </Link>
            <Link
              className="min-h-11 py-3 text-cyan-100"
              href="/activations?missionType=field-mission"
            >
              Request independent on-site checks →
            </Link>
          </div>
        </details>
      </div>
    </main>
  );
}
