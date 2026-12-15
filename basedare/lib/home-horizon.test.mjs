import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

// Use the CSS parser already present in the locked Tailwind toolchain.
const postcss = createRequire(import.meta.resolve('@tailwindcss/postcss'))('postcss');
const source = (file) => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const noOp = () => {};
const element = (type, props) => ({ type, props: props ?? {} });
const classed = (name) => (node) => node.props.className?.split(/\s+/).includes(name);
const children = (node, match) => {
  if (Array.isArray(node)) return node.flatMap((value) => children(value, match));
  if (!node || typeof node !== 'object') return [];
  return [...(match(node) ? [node] : []), ...children(node.props.children, match)];
};

// Run the checked-in components with controlled browser/hook boundaries. This
// exercises render decisions and effects; it is not a browser-layout test.
function mount(file, { active = true, jsxMocks = {}, browser = {}, state = [] } = {}) {
  let effects = [];
  let cursor = 0;
  const exports = {};
  const hooks = {
    useState(value) {
      const i = cursor++;
      if (!(i in state)) state[i] = value;
      return [state[i], (update) => { state[i] = typeof update === 'function' ? update(state[i]) : update; }];
    },
    useEffect(fn) { effects.push(fn); },
    useRef(current) { return { current }; },
  };
  const mocks = {
    react: hooks,
    'react/jsx-runtime': { jsx: element, jsxs: element },
    'next/dynamic': (factory) => String(factory).match(/(?:import|require)\(["'][^"']+\/([^/]+)["']\)/)?.[1],
    'next/link': 'Link',
    '@/components/DiscoveryLink': 'DiscoveryLink',
    '@/hooks/useVisualActivity': { useVisualActivity: () => ({ ref: null, active }) },
    ...jsxMocks,
  };
  const isPage = file === 'app/page.tsx';
  const input = source(file) + (isPage ? '\nexport { HomeIntro, HomeFallback };' : '');
  const js = ts.transpileModule(input, {
    fileName: file, compilerOptions: {
      target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
    },
  }).outputText;
  const compiled = runInNewContext('(function(exports, require) {\n' + js + '\n})', browser, { filename: file });
  compiled(exports, (id) => {
    if (Object.hasOwn(mocks, id)) return mocks[id];
    if (isPage) return {}; // Imports used only by HomeContent, outside this test.
    throw new Error('Unexpected browser dependency in ' + file + ': ' + id);
  });
  return {
    render(props, component = exports.default) {
      cursor = 0;
      effects = [];
      return component(props);
    },
    runEffects() { const cleanup = effects.map((effect) => effect()); return () => cleanup.reverse().forEach((fn) => fn?.()); },
    exports,
  };
}

test('first paint provides a poster and real map link, not an active orbit or pause button', () => {
  const home = mount('app/page.tsx');
  // Exercise the exported fallback path as well as its hero contract. Even
  // with the art visible, this not-ready state must never play.
  const fallback = home.render({}, home.exports.HomeFallback);
  const descriptor = children(fallback, (node) => node.type === home.exports.HomeIntro)[0];
  assert.equal(descriptor.props.ready, false);
  const scene = home.render(descriptor.props, home.exports.HomeIntro);
  assert.equal(scene.props['data-moving'], false);
  assert.equal(children(scene, classed('bd-horizon__poster')).length, 1);
  assert.equal(children(scene, classed('bd-orbit-pause')).length, 0);
  assert.equal(children(scene, classed('bd-horizon__map'))[0].props.href, '/map?source=home-intro');
});

test('hero pause toggles between Play and Pause; mobile uses the orb, desktop uses cards', () => {
  const home = mount('app/page.tsx');
  const render = (desktop) => home.render({ desktop }, home.exports.HomeIntro);
  const control = (scene) => children(scene, classed('bd-orbit-pause'))[0];
  let scene = render(false);
  assert.equal(scene.props['data-moving'], true);
  assert.equal(control(scene).props['aria-label'], 'Pause orbit animation');
  assert.equal(children(scene, (node) => node.type === 'HeroEllipticalStream').length, 0);
  control(scene).props.onClick();
  scene = render(false);
  assert.equal(scene.props['data-moving'], false);
  assert.equal(control(scene).props['aria-label'], 'Play orbit animation');
  assert.equal(children(scene, (node) => node.type === 'PeeBearOrb')[0].props.paused, true);
  control(scene).props.onClick();
  scene = render(true);
  assert.equal(scene.props['data-moving'], true);
  assert.equal(children(scene, (node) => node.type === 'HeroEllipticalStream')[0].props.paused, false);
  assert.equal(children(scene, (node) => node.type === 'PeeBearOrb').length, 0);
  const passive = mount('app/page.tsx', { active: false });
  scene = passive.render({}, passive.exports.HomeIntro);
  assert.equal(scene.props['data-moving'], false);
  assert.equal(control(scene), undefined);
});

test('the mobile orb stops video and schedules no roar when user paused or motion disallowed', () => {
  for (const [paused, active, moves] of [[false, true, true], [true, true, false], [false, false, false]]) {
    let scheduled = 0, played = 0, stopped = 0, ended = 0;
    const mobile = mount('components/PeeBearOrb.tsx', {
      active, browser: {
        setTimeout: () => ++scheduled, setInterval: () => ++scheduled,
        clearTimeout: (id) => { if (id) ended++; }, clearInterval: (id) => { if (id) ended++; },
      },
    });
    const art = mobile.render({ paused });
    const video = children(art, (node) => node.type === 'video')[0];
    assert.equal(video.props.poster, '/assets/OrbLiquid.webp');
    assert.equal(video.props.muted, true);
    assert.equal(video.props.playsInline, true);
    assert.equal(Boolean(video.props.src), moves);
    video.props.ref.current = { play() { played++; return Promise.resolve(); }, pause() { stopped++; } };
    const cleanup = mobile.runEffects();
    assert.equal(art.props['data-moving'], moves);
    assert.equal(played, moves ? 1 : 0);
    assert.equal(stopped, moves ? 0 : 1);
    assert.equal(scheduled, moves ? 2 : 0);
    cleanup();
    assert.equal(ended, scheduled);
    assert.equal(stopped, moves ? 1 : 2);
  }
});

const css = postcss.parse(source('app/home-horizon.css'));
const declarations = (selector, media = null) => {
  const values = {};
  css.walkRules((rule) => {
    if (!rule.selectors.includes(selector)) return;
    const parent = rule.parent.type === 'atrule' ? rule.parent.params.replace(/\s/g, '') : null;
    if (parent !== media) return;
    rule.walkDecls(({ prop, value }) => { values[prop] = value; });
  });
  return values;
};

test('decorative orbit does not catch taps; the narrow map and pause controls remain usable', () => {
  for (const selector of ['.bd-horizon__sky', '.bd-horizon__light', '.bd-orbit-plane'])
    assert.equal(declarations(selector)['pointer-events'], 'none', selector);
  const pause = declarations('.bd-orbit-pause');
  assert.ok(parseFloat(pause.width) >= 44 && parseFloat(pause.height) >= 44);
  assert.equal(pause['touch-action'], 'manipulation');
  assert.ok(declarations('.bd-orbit-pause:focus-visible').outline);
  assert.ok(parseFloat(declarations('.bd-horizon__map')['min-height']) >= 44);
  assert.ok(parseFloat(declarations('.bd-horizon__map', '(max-height:720px)and(max-width:1023px)')['min-height']) >= 44);
  assert.match(declarations('.bd-horizon__map').width, /100%/);
});

test('CSS freezes the stage while not ready or paused and disables decorative motion on reduce', () => {
  for (const suffix of ['', '::before', '::after'])
    assert.equal(declarations('.bd-horizon[data-moving="false"] .bd-horizon__stage *' + suffix)['animation-play-state'], 'paused');
  for (const selector of ['.bd-horizon__light', '.bd-orbit-plane', '.bd-orbit-pause']) {
    const reduced = declarations(selector, '(prefers-reduced-motion:reduce)');
    assert.equal(reduced.display, 'none', selector);
    assert.equal(reduced.animation, 'none', selector);
  }
});

test('desktop cards cross the bear plane and stop advancing while focused, paused, or reduced', () => {
  const plane = Number(declarations('.bd-horizon__art .bd-orbit-layer')['z-index']);
  assert.ok(plane > 0);
  for (const [paused, reduce] of [[false, false], [true, false], [false, true]]) {
    let frame;
    let held = false, queued = 0, cancelled = 0;
    const desktop = mount('components/HeroEllipticalStream.tsx', {
      jsxMocks: { './ElectricCard': 'ElectricCard', './PortalVortex': 'PortalVortex', '@/lib/home-activity-examples': { HOME_ACTIVITY_EXAMPLES: [] } },
      browser: {
        window: { innerWidth: 1440, innerHeight: 920, addEventListener: noOp, removeEventListener: noOp, matchMedia: () => ({ matches: reduce }) },
        requestAnimationFrame: (fn) => { frame = fn; return ++queued; },
        cancelAnimationFrame: () => { cancelled++; },
      },
    });
    const tree = desktop.render({ paused, dares: Array.from({ length: 6 }, (_, i) => ({ id: 'test-' + i, title: 'Example ' + i, stake_amount: 0 })) });
    // A React commit assigns the refs before the layout and animation effects.
    const group = children(tree, (node) => node.props.ref && classed('w-0')(node))[0];
    group.props.ref.current = { matches: () => held };
    const cards = children(tree, classed('bd-orbit-slot')).map((node) => {
      const dom = { style: {} };
      node.props.ref(dom);
      return dom;
    });
    const cleanup = desktop.runEffects();
    if (paused || reduce) {
      assert.equal(queued, 0);
      assert.ok(cards.every(({ style }) => Number.isFinite(Number(style.zIndex))));
    } else {
      frame(0);
      assert.ok(cards.some(({ style }) => Number(style.zIndex) > plane));
      assert.ok(cards.some(({ style }) => Number(style.zIndex) < plane));
      const initial = cards.map(({ style }) => style.transform);
      held = true;
      frame(16);
      assert.deepEqual(cards.map(({ style }) => style.transform), initial);
      held = false;
      frame(32);
      assert.notDeepEqual(cards.map(({ style }) => style.transform), initial);
      const frontCrossings = new Set(), rearCrossings = new Set();
      for (let ms = 96; ms <= 60_032; ms += 64) {
        frame(ms);
        for (const [i, { style }] of cards.entries()) {
          if (Number(style.zIndex) > plane) frontCrossings.add(i);
          if (Number(style.zIndex) < plane) rearCrossings.add(i);
        }
      }
      assert.equal(frontCrossings.size, cards.length);
      assert.equal(rearCrossings.size, cards.length);
    }
    cleanup();
    assert.equal(cancelled, paused || reduce ? 0 : 1);
  }
});
