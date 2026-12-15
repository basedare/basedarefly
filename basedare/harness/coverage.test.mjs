import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { planChangedChecks, changedSourcePlan, sourceFingerprint } from './coverage.mjs';
const suites = JSON.parse(fs.readFileSync(new URL('./scenarios.json', import.meta.url)));
test('exact home horizon stylesheet and orb changes run discovery regressions', () => {
  for (const file of ['app/home-horizon.css', 'components/PeeBearOrb.tsx']) {
    const p = planChangedChecks([file], suites);
    assert.deepEqual(p.suites, ['discovery']);
    assert.deepEqual(p.uncovered, []);
    assert.equal(p.passed, true);
    assert.ok(p.scripts.includes('test:discovery'));
  }
  const unrelated = ['app/home-horizon-extra.css', 'components/PeeBearOrbExtra.tsx'];
  assert.deepEqual(planChangedChecks(unrelated, suites).uncovered, unrelated);
});
test('only the tag claim route and form pick identity usability and safety checks', () => {
  const files = ['app/claim-tag/page.tsx', 'components/ClaimTagModule.tsx'];
  for (const file of files) {
    const plan = planChangedChecks([file], suites);
    assert.equal(plan.passed, true, file);
    assert.deepEqual(plan.suites, ['discovery', 'safety'], file);
    assert.ok(plan.scripts.includes('test:community-identity'), file);
    assert.ok(plan.requiredManualChecks.some(check => check.includes('390px')), file);
  }
  assert.deepEqual(planChangedChecks(['app/claim-tag/extra.tsx'], suites).uncovered, ['app/claim-tag/extra.tsx']);
});
test('homepage trust copy runs discovery, payment language and public sharing regressions', () => {
  const plan = planChangedChecks(['components/TruthProtocol.tsx'], suites);
  assert.equal(plan.passed, true);
  assert.deepEqual(plan.suites, ['dare-loop', 'discovery', 'safety', 'social']);
  for (const script of ['test:dare-loop', 'test:discovery', 'test:adventure-sharing:db', 'safety:static']) {
    assert.ok(plan.scripts.includes(script), script);
  }
  assert.deepEqual(planChangedChecks(['components/TruthProtocolExtra.tsx'], suites).uncovered, ['components/TruthProtocolExtra.tsx']);
});
test('exact public place Atlas paths select discovery, social and business regressions', () => {
  const exact = ['page.tsx', 'venue-atlas.module.css', 'venue-atlas.ts'].map(file => 'app/venues/[slug]/' + file);
  for (const file of exact) {
    const plan = planChangedChecks([file], suites);
    assert.equal(plan.passed, true, file);
    assert.deepEqual(plan.suites, ['business', 'discovery', 'social'], file);
    for (const script of ['test:discovery', 'test:adventure-sharing:db', 'test:revenue:db']) {
      assert.ok(plan.scripts.includes(script), file);
    }
  }
  const neighbors = [
    'app/venues/[slug]/report/page.tsx',
    'app/venues/[slug]/venue-atlas-extra.ts',
    'app/venues/[slug]/venue-atlas.css',
  ];
  const plan = planChangedChecks(neighbors, suites);
  assert.equal(plan.passed, false);
  assert.deepEqual(plan.uncovered, [...neighbors].sort());
});
test('buyer privacy and shared wallet changes select real DB checks and deduplicate commands', () => {
  const p = planChangedChecks(['app/api/brands/route.ts', 'lib/wallet-action-auth-server.ts', 'app/brands/portal/ResponseRail.tsx'], suites);
  assert.equal(p.passed, true); assert.ok(p.scripts.includes('test:buyer-workspace:db'));
  assert.ok(p.suites.includes('social')); assert.equal(new Set(p.scripts).size, p.scripts.length);
  assert.ok(p.requiredManualChecks.some(x => x.includes('320px')));
});
test('unknown runtime code cannot quietly become a passing test plan', () => {
  const p = planChangedChecks(['app/unknown-feature/route.ts'], suites);
  assert.equal(p.passed, false); assert.deepEqual(p.uncovered, ['app/unknown-feature/route.ts']);
  assert.throws(() => planChangedChecks(['app/api/brands/route.ts'], {}), /missing or empty/);
});
test('documentation and graph generation never pretend to exercise a user journey', () => {
  const p = planChangedChecks(['docs/plan.md', 'graphify-out/graph.json'], suites);
  assert.deepEqual(p.scripts, []); assert.equal(p.passed, true);
});
test('actual Git comparison includes tracked edits, deletions and new code; content edits invalidate receipts', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'basedare-quality-'));
  const git = (...args) => { const r=spawnSync('git',args,{cwd:root,encoding:'utf8'}); assert.equal(r.status,0,r.stderr); return r.stdout.trim(); };
  try {
    git('init','-q'); git('config','user.name','Fixture'); git('config','user.email','fixture@example.test');
    fs.mkdirSync(path.join(root,'lib'));fs.writeFileSync(path.join(root,'lib/buyer-workspace.ts'),'first');
    git('add','.');git('commit','-qm','fixture');
    fs.writeFileSync(path.join(root,'lib/buyer-workspace.ts'),'changed');fs.writeFileSync(path.join(root,'lib/new-feature.ts'),'new');
    const unusual = ['lib/é.ts', 'lib/line\nbreak.ts', 'lib/ space.ts'];
    for (const file of unusual) fs.writeFileSync(path.join(root,file),'unusual source');
    const p=changedSourcePlan(root,'HEAD',suites);
    assert.ok(p.changed.includes('lib/new-feature.ts'));assert.equal(p.passed,false);
    for (const file of unusual) { assert.ok(p.changed.includes(file)); assert.ok(p.uncovered.includes(file)); }
    const unusualBefore=sourceFingerprint(root,p.changed);fs.writeFileSync(path.join(root,'lib/é.ts'),'changed Unicode file');
    assert.notEqual(sourceFingerprint(root,p.changed),unusualBefore);
    const first=sourceFingerprint(root,p.changed);fs.writeFileSync(path.join(root,'lib/buyer-workspace.ts'),'changed again');
    assert.notEqual(sourceFingerprint(root,p.changed),first);
    fs.unlinkSync(path.join(root,'lib/buyer-workspace.ts'));
    assert.ok(changedSourcePlan(root,'HEAD',suites).changed.includes('lib/buyer-workspace.ts'));
    assert.throws(()=>changedSourcePlan(root,'--help',suites),/explicit Git/);
    assert.throws(()=>sourceFingerprint(root,['../secret.ts']),/outside/);
  } finally { fs.rmSync(root,{recursive:true,force:true}); }
});
test('only exact settlement source paths select payout and refund safety regressions', () => {
  const payoutPaths = [
    'app/api/cron/retry-payouts/route.ts',
    'app/api/refund/expired/route.ts',
    'app/api/verify-proof/route.ts',
    'lib/dare-approval.ts',
    'lib/payment-readiness-server.ts',
    'lib/payment-readiness.ts',
    'lib/settlement-evidence.ts',
    'scripts/settlement-fixture.ts',
  ];
  for (const file of payoutPaths) {
    const plan = planChangedChecks([file], suites);
    assert.equal(plan.passed, true, file);
    assert.deepEqual(plan.suites, ['payout-safety'], file);
    assert.deepEqual(plan.scripts, ['test:payout-safety', 'test:refund-safety'], file);
    assert.throws(() => planChangedChecks([file], {}), /missing or empty/);
  }
  const unmapped = ['app/api/verify-proof/extra/route.ts', 'lib/payment-readiness-extra.ts', 'scripts/settlement-fixture-extra.ts'];
  const plan = planChangedChecks(unmapped, suites);
  assert.equal(plan.passed, false);
  assert.deepEqual(plan.uncovered, [...unmapped].sort());
  assert.deepEqual(plan.scripts, []);
});
test('the buyer revenue DB integration test selects its registered disposable regression', () => {
  const plan = planChangedChecks(['scripts/revenue-readiness-db.ts'], suites);
  assert.equal(plan.passed, true);
  assert.deepEqual(plan.suites, ['business']);
  assert.ok(plan.scripts.includes('test:revenue:db'));
  const unmatched = planChangedChecks(['scripts/revenue-readiness-db-extra.ts'], suites);
  assert.equal(unmatched.passed, false);
});

test('Atlas deadline controls select Dare safety plus discovery; the guest picker stays discovery-only', () => {
  const root = 'components/maps/';
  const clocks = ['AtlasChallengeDeadline.tsx', 'AtlasPlaceChallenge.tsx', 'atlas-challenge-clock.ts', 'atlas-challenge-deadline.css'];
  for (const file of clocks) {
    const plan = planChangedChecks([root + file], suites);
    assert.deepEqual(plan.suites, ['dare-loop', 'discovery', 'safety'], file);
    for (const script of ['test:dare-loop', 'test:discovery', 'safety:static']) assert.ok(plan.scripts.includes(script), script);
  }
  for (const file of ['MapPeeBearPicker.tsx', 'map-peebear-pick.ts', 'AtlasChallengeDeadlineExtra.tsx']) {
    assert.deepEqual(planChangedChecks([root + file], suites).suites, ['discovery'], file);
  }
});

test('the exact place proof composer uses discovery and safety without covering neighboring components', () => {
  const file = 'components/place-tags/TagPlaceButton.tsx';
  const plan = planChangedChecks([file], suites);
  assert.equal(plan.passed, true);
  assert.deepEqual(plan.suites, ['discovery', 'safety']);
  assert.ok(plan.scripts.includes('test:discovery'));
  assert.ok(plan.scripts.includes('safety:static'));
  assert.equal(planChangedChecks(['components/place-tags/TagPlaceButtonExtra.tsx'], suites).passed, false);
});

test('only the existing promotion enquiry form selects the exact new buyer coverage', () => {
  const plan = planChangedChecks(['app/activations/ActivationIntakeForm.tsx'], suites);
  assert.deepEqual(plan.suites, ['business', 'buyer']);
  assert.ok(plan.scripts.includes('test:revenue-focus'));
  assert.ok(plan.scripts.includes('test:revenue:db'));
  assert.equal(plan.passed, true);
  const extraPath = 'app/activations/ActivationIntakeFormExtra.tsx';
  assert.deepEqual(planChangedChecks([extraPath], suites).uncovered, [extraPath]);
});

test('Passport fixture and runner select the mandatory real disposable Passport database suite', () => {
  for (const file of ['scripts/passport-db-integration.ts', 'scripts/run-passport-db-integration.sh']) {
    const plan = planChangedChecks([file], suites);
    assert.equal(plan.passed, true, file);
    assert.deepEqual(plan.suites, ['passport'], file);
    assert.deepEqual(plan.scripts, ['test:passport:db'], file);
  }
  const unrelated = 'scripts/passport-db-integration-extra.ts';
  assert.deepEqual(planChangedChecks([unrelated], suites).uncovered, [unrelated]);
});

test('Map Compass selects discovery and safety for the exact optional public read', () => {
  for (const file of ['app/api/tonight/route.ts', 'lib/map-compass.ts', 'lib/map-compass-server.ts']) {
    const plan = planChangedChecks([file], suites);
    assert.deepEqual(plan.suites, ['discovery', 'safety'], file);
    assert.deepEqual(plan.uncovered, [], file);
  }
  for (const file of ['components/maps/MapCompass.tsx', 'components/maps/map-compass.module.css']) {
    assert.deepEqual(planChangedChecks([file], suites).suites, ['discovery'], file);
  }
  assert.deepEqual(planChangedChecks(['lib/map-compass-private.ts'], suites).uncovered, ['lib/map-compass-private.ts']);
});
