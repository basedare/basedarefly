import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import recordings from './peebear-recordings.json' with { type: 'json' };
import { BEAR_MOUTH_SHAPES, peeBearLocalVoice, peeBearRecording, peeBearSpokenLine, PEEBEAR_AUDIO_DIR } from './map-peebear-voice.ts';

test('map samples require the exact script and slot, and match their delivered bytes', () => {
  const keys = Object.entries(recordings);
  assert.ok(keys.length >= 8, 'one original sample for each fixed map fallback');
  const covered = new Set<number>();
  for (const [line, item] of keys) {
    covered.add(item.index);
    const recording = peeBearRecording(item.index, line);
    assert.ok(recording, line);
    assert.equal(peeBearRecording(item.index, line + ' '), undefined);
    for (let i = 0; i < 5; i++) if (i !== item.index) assert.equal(peeBearRecording(i, line), undefined);
    const audio = readFileSync(new URL('../../public' + PEEBEAR_AUDIO_DIR + item.file, import.meta.url));
    assert.equal(audio.length, item.bytes);
    assert.equal(createHash('sha256').update(audio).digest('hex'), item.sha256);
    const drive = Buffer.from(item.rmsU8, 'base64');
    assert.ok(drive.length > 10);
    assert.ok(Math.abs(drive.length / item.timebaseHz * 1000 - item.durationMs) < 95);
    assert.ok(drive.subarray(0, 4).every(value => value <= 4), 'lead-in is silent');
    assert.ok(drive.some(value => value > 30), 'nonzero jaw cue around speech');
  }
  assert.deepEqual([...covered].sort(), [0, 1, 2, 3, 4]);
});

test('current reports, names and counts are not replaced by a fixed clip or an adjusted figure', () => {
  const surf = 'Offshore model 5:45 PM: 0.8 m at 10s. Barrio predicted low 12:30 PM, high 7 PM.';
  const meet = 'Published meetup: First Friday 5 m at 1s · Thu 7 PM.';
  const area = 'You’re viewing Zone 4 Northbound. Plans follow this map view.';
  const count = '1 public meetup listed within 5 km of this map view.';
  [surf, meet, area, count].forEach((line, i) => assert.equal(peeBearRecording(i, line), undefined));
  assert.equal(peeBearSpokenLine(0, surf), 'Offshore model 5:45 PM: 0.8 metres at 10 seconds. Barrio predicted low 12:30 PM, high 7 PM.');
  assert.equal(peeBearSpokenLine(0, 'Offshore model 5 PM: 1 m at 1s. Tide unavailable.'),
    'Offshore model 5 PM: 1 metre at 1 second. Tide unavailable.');
  assert.equal(peeBearSpokenLine(3, count), '1 public meetup listed within 5 kilometres of this map view.');
  assert.equal(peeBearSpokenLine(1, meet), meet);
  assert.equal(peeBearSpokenLine(2, area), area);
});

test('native speech refuses cloud, unspecified-service and non-English voices', () => {
  const voice = (name: string, lang: string, isDefault: boolean, localService?: boolean) =>
    ({ name, lang, default: isDefault, localService, voiceURI: name } as SpeechSynthesisVoice);
  const remote = voice('Cloud', 'en-US', true, false);
  const unset = voice('Unknown provider', 'en-GB', true);
  const englishTag = voice('Non-English', 'eng-alt', false, true);
  const france = voice('Local French', 'fr-FR', true, true);
  assert.equal(peeBearLocalVoice([remote, unset, englishTag, france]), undefined);
  const ph = voice('Local Philippines', 'en-PH', false, true);
  const au = voice('Local Australia', 'en-AU', false, true);
  const us = voice('Default US local', 'en-US', true, true);
  assert.equal(peeBearLocalVoice([remote, au, ph]), ph);
  assert.equal(peeBearLocalVoice([remote, au, ph, us]), us);
});

test('homepage body retains the map motions and embeds the same-skeleton sculpt and mouth targets', () => {
  const file = readFileSync(new URL('../../public/assets/map/peebear-homepage-body-v2.glb', import.meta.url));
  assert.equal(file.toString('ascii', 0, 4), 'glTF');
  assert.equal(file.readUInt32LE(4), 2);
  assert.equal(file.readUInt32LE(8), file.length);
  assert.ok(file.length < 1_500_000);
  const document = JSON.parse(file.toString('utf8', 20, 20 + file.readUInt32LE(12)));
  assert.equal(document.skins.length, 1);
  assert.ok(document.nodes.filter(node => node.mesh !== undefined && node.skin === 0).length >= 2);
  assert.ok(document.images.every(image => Number.isInteger(image.bufferView) && !image.uri));
  assert.ok(document.buffers.every(buffer => !buffer.uri));
  assert.deepEqual(document.animations.map(clip => clip.name).sort(), ['Hop', 'Idle', 'Shadowbox', 'WalkAway', 'WaveRight']);
  assert.ok(document.animations.every(clip => clip.channels.every(ch => ch.target.path !== 'weights')));
  const head = document.meshes.find(mesh => mesh.name === 'PeebearFace');
  assert.deepEqual(head?.extras.targetNames, BEAR_MOUTH_SHAPES);
  assert.ok(head.primitives.every(primitive => primitive.targets.length === BEAR_MOUTH_SHAPES.length));
  const body = document.meshes.find(mesh => mesh !== head);
  const faceMaterial = head.primitives[0].material;
  assert.ok(head.primitives.every(primitive => primitive.material === faceMaterial), 'face, sides and back share the same finish');
  const bodyMaterials = body.primitives.map(primitive => primitive.material);
  assert.ok(bodyMaterials.includes(faceMaterial), 'body uses the same finish as head');
  assert.ok(bodyMaterials.every(index => index === faceMaterial || document.materials[index].name === 'Bandana'));
  const finish = document.materials[faceMaterial];
  assert.ok(finish.normalTexture);
  assert.ok(finish.pbrMetallicRoughness.metallicRoughnessTexture);
  assert.equal(finish.extensions?.KHR_materials_unlit, undefined, 'head is not a separately lit decal');
  const poster = readFileSync(new URL('../../public/assets/map/peebear-homepage-body-v2.webp', import.meta.url));
  assert.equal(poster.toString('ascii', 8, 12), 'WEBP');
});
