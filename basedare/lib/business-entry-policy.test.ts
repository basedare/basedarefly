import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import {
  businessWorkspaceRequested,
  isGeneralBusinessEntry,
} from "./business-entry-policy.ts";
import {
  BUSINESS_GOAL_ORDER,
  PROMOTION_INTRO,
  PROMOTION_STARTERS,
  businessRequestHref,
  confirmedBusinessEnquiry,
  promotionStarterNotes,
  updatePromotionVenue,
} from "./business-request.ts";
test("the public entry stays guest-friendly while existing targeted workspace routes remain intact", () => {
  for (const query of [
    {},
    { from: "home" },
    { mode: "control" },
    { city: "Cebu" },
  ])
    assert.equal(businessWorkspaceRequested(query), false);
  for (const key of [
    "venue",
    "campaign",
    "compose",
    "creator",
    "tier",
    "payout",
    "title",
    "objective",
    "syncTime",
    "reportSource",
    "reportAudience",
    "reportSessionKey",
    "reportIntent",
  ])
    assert.equal(
      businessWorkspaceRequested({ [key]: "existing-context" }),
      true,
      key,
    );
  assert.equal(businessWorkspaceRequested({ workspace: "1" }), true);
  assert.equal(businessWorkspaceRequested({ workspace: ["1", "0"] }), false);
  assert.equal(
    isGeneralBusinessEntry({ source: "home-business", city: "Cebu" }),
    true,
  );
  for (const key of [
    "missionType",
    "offer",
    "packageId",
    "budgetRange",
    "goal",
    "creatorSlots",
    "payout",
    "proofRequired",
    "venueSlug",
    "auditBrief",
  ])
    assert.equal(
      isGeneralBusinessEntry({ [key]: "legacy-context" }),
      false,
      key,
    );
});
test("all three goals preserve the business request/city without price, auth or a live publication instruction", () => {
  assert.equal(BUSINESS_GOAL_ORDER.length, 3);
  for (const kind of BUSINESS_GOAL_ORDER) {
    const url = new URL(
      businessRequestHref(kind, "home-business", "General Luna, Siargao"),
      "https://www.basedare.xyz",
    );
    assert.equal(url.pathname, "/activations");
    assert.equal(url.searchParams.get("missionType"), kind);
    assert.equal(url.searchParams.get("budgetRange"), "discuss");
    assert.equal(url.searchParams.get("city"), "General Luna, Siargao");
    for (const key of [
      "wallet",
      "account",
      "publish",
      "fund",
      "price",
      "payout",
      "rightsAccepted",
    ])
      assert.equal(url.searchParams.has(key), false);
  }
});
test("truthful confirmation requires an actual saved enquiry ID, not an empty success or spam acknowledgement", () => {
  for (const value of [
    null,
    {},
    { success: true },
    { success: true, data: { received: true } },
    { success: true, data: { id: "received" } },
    { success: false, data: { id: "saved-enquiry-001" } },
  ])
    assert.equal(confirmedBusinessEnquiry(value), null);
  assert.deepEqual(
    confirmedBusinessEnquiry({
      success: true,
      data: {
        id: "saved-enquiry-001",
        closeRoomHref: "/activations/close/signed-token.v1",
      },
    }),
    {
      id: "saved-enquiry-001",
      closeRoomHref: "/activations/close/signed-token.v1",
    },
  );
  for (const href of [
    "https://evil.invalid/",
    "//evil.invalid/",
    "javascript:alert(1)",
    "/activations/close/../admin",
  ])
    assert.equal(
      confirmedBusinessEnquiry({
        success: true,
        data: { id: "saved-enquiry-001", closeRoomHref: href },
      })?.closeRoomHref,
      null,
    );
});


test("venue promotions lead to the existing proposal-only visibility brief", () => {
  assert.equal(PROMOTION_INTRO.action, "Plan my promotion");
  assert.match(PROMOTION_INTRO.trust, /No account or payment/);
  assert.equal(PROMOTION_INTRO.portfolioHref, "https://baseclips-studio.bossxbonk.chatgpt.site/");
  const home = new URL(businessRequestHref('visibility-brief', 'home-business', 'General Luna'), 'https://www.basedare.xyz');
  assert.equal(home.pathname, '/activations');
  assert.deepEqual(Object.fromEntries(home.searchParams), {
    source: 'home-business',
    missionType: 'visibility-brief',
    goal: 'launch',
    budgetRange: 'discuss',
    packageId: 'pilot-drop',
    buyerType: 'other',
    city: 'General Luna',
  });
  const view = readFileSync(new URL('../components/BusinessWelcome.tsx', import.meta.url), 'utf8');
  assert.match(view, /businessRequestHref\("visibility-brief",/);
  assert.match(view, /href="\/brands\/portal\?workspace=1"/);
  assert.match(view, /Portfolio example, not BaseDare client work/);
  assert.match(view, /<BusinessGoalPicker/);
});

test("promotion starters help writing without replacing, duplicating, or truncating an existing brief", () => {
  assert.deepEqual(PROMOTION_STARTERS.map(({ label }) => label), ['Happy hour', 'Signature drink', 'New menu']);
  for (const { text } of PROMOTION_STARTERS) {
    assert.equal(promotionStarterNotes('', text), text);
    const draft = 'Use a close-up of our rim lighting and new cups.';
    const combined = promotionStarterNotes(draft, text);
    assert.equal(combined, draft + '\n\n' + text);
    assert.equal(promotionStarterNotes(combined, text), combined);
    assert.equal(promotionStarterNotes(draft.repeat(25), text), draft.repeat(25));
  }
});

test("editing a promotional venue cannot carry the previous canonical venue identity", () => {
  const current = { venue: 'Nalu Cafe Bistro Siargao', routedVenueId: 'original', routedVenueSlug: 'nalu-cafe-bistro-siargao' };
  assert.deepEqual(updatePromotionVenue(current, 'Bravo Restaurant Siargao'), {
    venue: 'Bravo Restaurant Siargao',
    routedVenueId: '',
    routedVenueSlug: '',
  });
  assert.deepEqual(updatePromotionVenue(current, current.venue), current);
  assert.deepEqual(updatePromotionVenue(current, '').routedVenueId, '');
});
