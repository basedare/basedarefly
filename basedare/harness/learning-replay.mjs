import { planImprovements, validateObservation } from "./evaluate.mjs";

const record = (value, keys) =>
  value && typeof value === "object" && !Array.isArray(value) &&
  Object.keys(value).length === keys.length &&
  keys.every((key) => Object.hasOwn(value, key));
const slug = /^[a-z][a-z0-9-]{0,63}$/;
const ref = /^review-[A-Za-z0-9_-]{1,64}$/;
const guardrailKeys = ["safety", "consent", "verification", "moderation"];
const outputGates = Object.freeze({
  collect: false,
  publish: false,
  changeRanking: false,
  deploy: false,
  fund: false,
  trade: false,
});
function result(status, details = {}) {
  return { contract: "basedare.learning-replay-v2", status, ...details, gates: outputGates, measuredImprovement: false };
}

/**
 * Offline only. Evaluate the existing V1 aggregate export, never a user history.
 * A review receipt is an operator reference, not independent verification or
 * automatic authority. This contract can propose review, not adopt a change.
 */
export function evaluateLearningReplay(input) {
  if (!record(input, ["baseline", "candidate", "proposalId", "asOf", "review"]) ||
    typeof input.proposalId !== "string" || !slug.test(input.proposalId) ||
    typeof input.asOf !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(input.asOf) ||
    !Number.isFinite(Date.parse(input.asOf))) throw Error("Invalid bounded replay input.");
  const { review } = input;
  if (!record(review, ["receipt", "comparable", "guardrails"]) ||
    !(review.receipt === null || typeof review.receipt === "string" && ref.test(review.receipt)) ||
    ![null, false, true].includes(review.comparable) ||
    !record(review.guardrails, guardrailKeys) ||
    guardrailKeys.some((key) => ![null, false, true].includes(review.guardrails[key]))) {
    throw Error("Invalid human review record.");
  }

  const baseline = validateObservation(input.baseline);
  const candidate = validateObservation(input.candidate);
  if ([baseline, candidate].some((row) => Date.parse(row.windowEnd) > Date.parse(input.asOf)))
    throw Error("Replay observation ends after asOf.");
  const meta = { proposalId: input.proposalId, asOf: input.asOf };
  if ([baseline, candidate].some((row) => row.source === "fixture"))
    return result("FIXTURE_ONLY", meta);
  if (guardrailKeys.some((key) => review.guardrails[key] === false))
    return result("STOP_GUARDRAIL_REVIEW", meta);
  if ([baseline, candidate].some((row) => !row.complete))
    return result("HOLD_INCOMPLETE_EVIDENCE", meta);

  const duration = (row) => Date.parse(row.windowEnd) - Date.parse(row.windowStart);
  if (!review.receipt || review.comparable !== true || guardrailKeys.some((key) => review.guardrails[key] !== true) ||
    duration(baseline) !== duration(candidate) ||
    Date.parse(baseline.windowEnd) > Date.parse(candidate.windowStart) ||
    [baseline, candidate].some(({ counts: c }) => c.starts > c.landings || c.verifiedCompletions > c.starts)) {
    return result("HOLD_COMPARABILITY_OR_REVIEW", meta);
  }
  const a = baseline.counts, b = candidate.counts;
  if (Math.min(a.landings, b.landings) < 10 || Math.min(a.starts, b.starts) < 1)
    return result("HOLD_TOO_LITTLE_EVIDENCE", meta);
  const proposals = planImprovements(candidate).proposals.map(({ id }) => id);
  return result("READY_FOR_MANUAL_REVIEW", {
    ...meta,
    baseline: { observedLandings: a.landings, observedStarts: a.starts, recordedVerifiedCompletions: a.verifiedCompletions },
    candidate: { observedLandings: b.landings, observedStarts: b.starts, recordedVerifiedCompletions: b.verifiedCompletions },
    proposals,
    limitation: "Descriptive replay only. No causal effect, auto-promotion or financial result inferred.",
  });
}
