import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { BEAR_MOUTH_SHAPES, type BearMouth, type BearMouthShape } from './map-peebear-voice';

export type BearPhase = 'peek' | 'summoning' | 'active' | 'dismissing';
export type BearGesture = 'WaveRight' | 'Hop' | 'Shadowbox';
export type BearScene = ReturnType<typeof createBearScene>;

// The selected Night Atlas pin uses engraved ticks, bright 47° arcs and a 16s turn.
// This is a separate object, never a pin, map layer, camera or map WebGL context.
function makeTurntable() {
  const base = new THREE.Group();
  const disk = new THREE.Mesh(
    new THREE.CylinderGeometry(2.74, 2.6, 0.35, 64),
    new THREE.MeshStandardMaterial({ color: 0x30213e, roughness: 0.34, metalness: 0.35 }),
  );
  disk.position.y = -0.2;
  base.add(disk);

  const face = document.createElement('canvas');
  face.width = face.height = 256;
  const ctx = face.getContext('2d')!;
  ctx.translate(128, 128);
  const glow = ctx.createRadialGradient(0, 0, 18, 0, 0, 127);
  glow.addColorStop(0, '#110b20');
  glow.addColorStop(0.71, '#482c62');
  glow.addColorStop(1, '#251830');
  ctx.fillStyle = glow;
  ctx.fillRect(-128, -128, 256, 256);
  const ring = (r: number, width: number, color: string, dash: number[] = []) => {
    ctx.beginPath();
    ctx.lineWidth = width;
    ctx.strokeStyle = color;
    ctx.setLineDash(dash);
    ctx.arc(0, 0, r, 0, 2 * Math.PI);
    ctx.stroke();
  };
  ring(122, 10, '#ddbd78', [4, Math.PI * 122 / 24 - 4]);
  ring(101, 10, '#ffe399', [101 * 47 * Math.PI / 180, 101 * 73 * Math.PI / 180]);
  ring(83, 3, '#c69d50');
  ring(73, 4, '#ffe089');
  const texture = new THREE.CanvasTexture(face);
  texture.colorSpace = THREE.SRGBColorSpace;
  const top = new THREE.Mesh(new THREE.CircleGeometry(2.74, 64), new THREE.MeshBasicMaterial({ map: texture }));
  top.rotation.x = -Math.PI / 2;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(2.68, 0.065, 6, 64),
    new THREE.MeshBasicMaterial({ color: 0xe7ad55 }));
  rim.position.y = -0.23;
  rim.rotation.x = -Math.PI / 2;
  base.add(top, rim);
  return base;
}

export async function loadBear(canvas: HTMLCanvasElement, signal: AbortSignal) {
  const response = await fetch('/assets/map/peebear-homepage-body-v2.glb', { signal });
  if (!response.ok) throw Error('PeeBear unavailable');
  const asset = await new GLTFLoader().parseAsync(await response.arrayBuffer(), '');
  signal.throwIfAborted();
  return createBearScene(canvas, asset.scene, asset.animations);
}

function createBearScene(canvas: HTMLCanvasElement, model: THREE.Group, clips: THREE.AnimationClip[]) {
  const scene = new THREE.Scene();
  const base = makeTurntable();
  scene.add(base, model, new THREE.HemisphereLight(0xfff5ed, 0xc1a5e4, 1.65));
  const key = new THREE.DirectionalLight(0xfff0d9, 2.2);
  key.position.set(-4, 7, 5);
  const edge = new THREE.DirectionalLight(0xd6b5ff, 3.4);
  edge.position.set(4, 4, -3);
  scene.add(key, edge);
  const camera = new THREE.OrthographicCamera(-3.85, 11.55, 3.85, -3.85, 0.1, 40);
  camera.position.set(0, 7.8, 19);
  camera.lookAt(0, 2.88, 0);
  model.rotation.y = -0.16;

  const mixer = new THREE.AnimationMixer(model);
  const mouthParts: { weights: number[]; shapeIndices: [BearMouthShape, number][] }[] = [];
  model.traverse(object => {
    if (!(object instanceof THREE.Mesh) || !object.morphTargetDictionary || !object.morphTargetInfluences) return;
    const shapeIndices: [BearMouthShape, number][] = [];
    for (const shape of BEAR_MOUTH_SHAPES) {
      const index = object.morphTargetDictionary[shape];
      if (Number.isInteger(index)) shapeIndices.push([shape, index]);
    }
    if (shapeIndices.length) mouthParts.push({ weights: object.morphTargetInfluences, shapeIndices });
  });
  let readMouth: (() => BearMouth | null) | null = null;
  const applyMouth = (mouth: BearMouth | null, dt: number, snap = false) => {
    for (const { weights, shapeIndices } of mouthParts) {
      for (const [shape, index] of shapeIndices) {
        const target = !mouth ? 0 : shape === mouth.shape ? mouth.weight : shape === 'MBP' ? 1 - mouth.weight : 0;
        const weight = snap ? target : THREE.MathUtils.damp(weights[index], target, 28, dt || 0.04);
        weights[index] = weight < 0.009 ? 0 : weight;
      }
    }
  };
  const actions = new Map(clips.map(clip => [clip.name, mixer.clipAction(clip)]));
  const idle = actions.get('Idle')!;
  idle.play();
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
  const pixels = Math.round(80 * Math.min(3, Math.max(2, window.devicePixelRatio)));
  renderer.setSize(pixels * 2, pixels, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  let disposed = false;
  let frame = 0;
  let last = 0;
  let leavingAt = 0;
  let phase: BearPhase = 'peek';
  let reduced = false;
  let paused = true;
  let previous: THREE.AnimationAction | undefined;
  let nextGesture = 0;
  let nextIdle = 0;
  let cycle = 0;
  const gestures: BearGesture[] = ['Hop', 'Shadowbox', 'WaveRight'];

  const gesture = (name: string, force = false) => {
    const clip = actions.get(name);
    if (!clip || reduced || paused || (!force && mixer.time < nextGesture)) return;
    previous?.stop();
    previous = clip;
    clip.reset().setLoop(THREE.LoopOnce, 1).fadeIn(0.12).play();
    nextGesture = mixer.time + Math.max(3, clip.getClip().duration);
    nextIdle = mixer.time + 19 + cycle % 4 * 2;
  };

  const draw = (at: number) => {
    if (paused || disposed) return;
    if (!reduced) frame = requestAnimationFrame(draw);
    const elapsed = at - last;
    if (last && elapsed < (phase === 'peek' ? 90 : 39)) return;
    const dt = last && !reduced ? Math.min(elapsed / 1000, 0.14) : 0;
    last = at;
    base.visible = phase !== 'peek';
    if (base.visible) base.rotation.y -= dt * Math.PI / 8;
    const mouth = !reduced && (phase === 'active' || phase === 'summoning') ? readMouth?.() ?? null : null;
    if (!mouth && phase === 'active' && mixer.time >= nextIdle) gesture(gestures[cycle++ % gestures.length]);
    mixer.update(dt);
    applyMouth(mouth, dt);
    // The root stays in-place in the rig. Walk toward the right edge with
    // the two alternating steps; leave the turntable behind.
    const exit = phase === 'dismissing' && !reduced ? Math.min(1, mixer.time - leavingAt) : 0;
    // Keep the sculpted face front-readable through the edge of the stage.
    model.rotation.y = -0.11 + 0.43 * THREE.MathUtils.smoothstep(exit, 0, 0.22);
    model.position.x = 10 * THREE.MathUtils.smoothstep(exit, 0.08, 1);
    base.scale.setScalar(1 - 0.999 * THREE.MathUtils.smoothstep(exit, 0.32, 0.82));
    renderer.render(scene, camera);
    canvas.style.opacity = '1';
  };

  return {
    update(next: BearPhase, freeze: boolean, reduce: boolean) {
      const changed = phase !== next;
      const stopMotion = !reduced && reduce;
      phase = next;
      paused = freeze;
      reduced = reduce;
      if (paused || reduced || phase === 'peek' || phase === 'dismissing') applyMouth(null, 0, true);
      cancelAnimationFrame(frame);
      last = 0;
      if (stopMotion || (changed && phase === 'peek')) {
        previous?.stop();
        idle.reset().play();
        nextIdle = mixer.time + 20;
      }
      if (paused || disposed) return;
      if (changed && (phase === 'summoning' || (phase === 'active' && nextIdle === 0))) gesture('WaveRight', true);
      if (changed && phase === 'dismissing') { leavingAt = mixer.time; gesture('WalkAway', true); }
      draw(performance.now());
    },
    react(name?: BearGesture, forSpeech = false) {
      if (phase === 'active' || (forSpeech && phase === 'summoning'))
        gesture(name ?? gestures[cycle++ % gestures.length], forSpeech);
    },
    setMouthReader(reader: (() => BearMouth | null) | null) {
      readMouth = reader;
      if (!reader) applyMouth(null, 0, true);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      paused = true;
      cancelAnimationFrame(frame);
      mixer.stopAllAction();
      mixer.uncacheRoot(model);
      scene.traverse(obj => {
        if (!(obj instanceof THREE.Mesh)) return;
        if (obj instanceof THREE.SkinnedMesh) obj.skeleton.dispose();
        obj.geometry.dispose();
        for (const mat of [obj.material].flat()) {
          mat.map?.dispose();
          mat.dispose();
        }
      });
      renderer.dispose();
      if (!renderer.getContext().isContextLost()) renderer.forceContextLoss();
    },
  };
}
