import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { getVenueArtwork, venueDirectionsHref, venueMapHref } from './[slug]/venue-atlas';

const bravo = {
  name: 'Bravo Restaurant Siargao',
  slug: 'bravo-restaurant-siargao',
  categories: ['restaurant', 'beachfront', 'bar'],
  commandCenter: { claimState: 'unclaimed' as const },
  profile: { profileImageUrl: null, coverImageUrl: null },
};

test('venue identity uses the same local pin art as the map when a venue has no photo', () => {
  const restaurant = getVenueArtwork(bravo);
  const cafe = getVenueArtwork({
    ...bravo,
    name: 'Nalu Cafe Bistro Siargao',
    slug: 'nalu-cafe-bistro-siargao',
    categories: ['cafe', 'bistro'],
  });
  assert.equal(restaurant.pin, '/assets/map/graffiti-v1/beer.webp');
  assert.equal(cafe.pin, '/assets/map/graffiti-v1/cafe.webp');
  for (const art of [restaurant, cafe]) {
    assert.ok(existsSync(join(process.cwd(), 'public', art.pin)));
    assert.equal(art.cover, null);
    assert.equal(art.profile, null);
  }
});

test('only a claimed profile can supply a first-party static cover', () => {
  const cover = (coverImageUrl: string, claimState: 'unclaimed' | 'claimed' | 'pending' = 'claimed') =>
    getVenueArtwork({
      ...bravo,
      commandCenter: { claimState },
      profile: { ...bravo.profile, coverImageUrl },
    }).cover;
  const valid = 'https://basedare.xyz/assets/venues/bravo.webp';
  assert.equal(cover(valid), valid);
  assert.equal(cover(valid, 'pending'), null);
  assert.equal(cover(valid, 'unclaimed'), null);
  for (const unsupported of [
    'https://example.com/photo.jpg',
    'https://www.google.com/maps/dir/?api=1',
    'http://basedare.xyz/assets/places/bravo.jpg',
    'https://basedare.xyz/api/photo.png',
    'https://basedare.xyz/assets/photo.jpg?source=external',
    '/assets/places/profile.html',
    'not an image',
  ]) assert.equal(cover(unsupported), null);
});

test('the existing public profile image is not promoted to a banner', () => {
  const profileImageUrl = 'https://example.com/bravo-avatar.png';
  const art = getVenueArtwork({ ...bravo, profile: { ...bravo.profile, profileImageUrl } });
  assert.equal(art.profile, profileImageUrl);
  assert.equal(art.cover, null);
  assert.equal(getVenueArtwork({
    ...bravo,
    profile: { ...bravo.profile, profileImageUrl: 'file:///foo.png' },
  }).profile, null);
});

test('returning to the map preserves the selected venue and creator context only if present', () => {
  assert.equal(venueMapHref(bravo.slug, false, 'discard'), '/map?place=bravo-restaurant-siargao');
  assert.equal(venueMapHref('Nalu & Co', true), '/map?place=Nalu%20%26%20Co&source=creator&matches=1');
  assert.equal(
    venueMapHref('one', true, 'two/three?'),
    '/map?place=one&source=creator&matches=1&dare=two%2Fthree%3F'
  );
});

test('venue actions and live status remain connected rather than replaced by empty-state mockups', () => {
  const page = readFileSync(join(__dirname, '[slug]', 'page.tsx'), 'utf8');
  assert.match(page, /<VenuePageShell mapHref=\{mapHref\}>/);
  assert.match(page, /venue\.activePerk \? \(\s*<VenueCheckInButton/);
  assert.match(page, /venue\.liveSession\?\.status === 'LIVE'/);
  assert.match(page, /<SocialActions kind="VENUE" targetKey=\{venue\.slug\}/);
  assert.match(page, /<details className=\{atlas\.fold\} id="venue-management">/);
  assert.match(page, /<ClaimVenueButton/);
  assert.match(page, /<RelatedDiscovery kind="VENUE" targetKey=\{venue\.slug\}/);
  assert.match(page, /venue\.timelineMoments\.map/);
  assert.match(page, /venue\.tagSummary\.approvedCount/);
  assert.match(page, /<VenueMarkButton/);
  assert.match(page, /<MeetHereButton/);
});

test('the map beacon is motion-optional and touch/keyboard controls retain affordances', () => {
  const css = readFileSync(join(__dirname, '[slug]', 'venue-atlas.module.css'), 'utf8');
  assert.match(css, /@media \(prefers-reduced-motion: no-preference\) \{\s*\.ring::after \{ animation: dial/);
  assert.match(css, /:focus-visible/);
  assert.match(css, /\.fold > summary, [^{]+\{[^}]*min-height: 3\.2rem/);
});

test('directions are user-initiated only and cannot bypass the map eligibility decision', () => {
  const point = { latitude: 9.79, longitude: 126.16 };
  const navigation = { eligible: true, reason: null };
  assert.equal(
    venueDirectionsHref({ ...point, navigation }),
    'https://www.google.com/maps/dir/?api=1&destination=9.79%2C126.16'
  );
  assert.equal(venueDirectionsHref({ ...point, latitude: NaN, navigation }), null);
  for (const reason of ['SENSITIVE_PLACE', 'PRIVATE_PLACE', 'APPROXIMATE_PLACE'] as const) {
    assert.equal(venueDirectionsHref({ ...point, navigation: { eligible: false, reason } }), null);
  }
  const page = readFileSync(join(__dirname, '[slug]', 'page.tsx'), 'utf8');
  assert.match(page, /<a\s+className=\{atlas\.directions\}\s+href=\{directions\}\s+target="_blank"\s+rel="noopener noreferrer"/);
});
