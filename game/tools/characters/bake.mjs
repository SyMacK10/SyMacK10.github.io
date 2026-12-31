#!/usr/bin/env node
/**
 * Downloads the game's characters and cuts them down to size:
 *
 *     npm run characters
 *
 * They come from the OpenGame Game Character Database, https://opengame.io/gcd. They are free to use in a game,
 * but must not be redistributed, so neither the downloads nor what this writes to src/cast belong in a public
 * repository. Both are in .gitignore. Without them the game falls back to the people in src/assets.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { CAST, CLIPS } from './cast.mjs';
import { Glb } from './gltf.mjs';
import { bleed, paint, readModel, settle, simplify, STRIP, unwrap } from './mesh.mjs';
import { bone, BONES, readClip, readRig, restOf, solve } from './skeleton.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const CACHE = join(ROOT, '.cache', 'characters');
const OUT = join(ROOT, 'src', 'cast');
const API = 'https://characters.opengame.io/v1';
const FPS = 30;

async function download(file, find) {
  const path = join(CACHE, file);
  if (!existsSync(path)) {
    const url = await find();
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url} answered ${response.status}`);
    writeFileSync(path, Buffer.from(await response.arrayBuffer()));
    console.log(`downloaded ${file}`);
  }
  return new Glb(path);
}

async function ask(path) {
  const response = await fetch(`${API}/${path}`);
  if (!response.ok) throw new Error(`${API}/${path} answered ${response.status}`);
  return response.json();
}

class Blob {
  parts = [];
  length = 0;

  add(array) {
    const at = this.length;
    const bytes = Buffer.from(array.buffer, array.byteOffset, array.byteLength);
    const pad = Buffer.alloc((4 - (bytes.length % 4)) % 4);
    this.parts.push(bytes, pad);
    this.length += bytes.length + pad.length;
    return at;
  }
}

const round = (v, places = 5) => Number(v.toFixed(places));

/** Flat colours along the bottom of the trooper's texture, for the rifle. */
const SWATCHES = ['#23262c', '#0f1114', '#c9d0d8', '#ff3b30'];

/** A rifle made of boxes, pointing along +z with the grip at the origin. */
function rifle(size) {
  const boxes = [
    [[0.07, 0.11, 0.5], [0, 0.07, 0.16], 0], [[0.075, 0.05, 0.34], [0, 0.135, 0.14], 2], [[0.055, 0.16, 0.07], [0, -0.03, 0], 1],
    [[0.055, 0.15, 0.09], [0, -0.03, 0.2], 1], [[0.035, 0.035, 0.26], [0, 0.085, 0.52], 1], [[0.045, 0.045, 0.05], [0, 0.085, 0.65], 3],
    [[0.055, 0.1, 0.2], [0, 0.05, -0.18], 0],
  ];
  const out = { position: [], normal: [], uv: [], index: [] };
  for (const [dims, at, swatch] of boxes) {
    for (let axis = 0; axis < 3; axis++) {
      for (const sign of [-1, 1]) {
        const start = out.position.length / 3;
        for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          const p = [0, 0, 0];
          p[axis] = sign;
          p[(axis + 1) % 3] = a;
          p[(axis + 2) % 3] = b;
          out.position.push(...p.map((v, i) => ((v * dims[i]) / 2 + at[i]) * size));
          out.normal.push(...[0, 1, 2].map((i) => (i === axis ? sign : 0)));
          out.uv.push((swatch + 0.5) / SWATCHES.length, 1 - STRIP / 2);
        }
        const order = sign > 0 ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3];
        out.index.push(...order.map((i) => start + i));
      }
    }
  }
  return out;
}

function clips(moves, rest, root, blob) {
  const scratch = new Quaternion();
  const out = {};
  const turnBy = (axis, degrees) => Quaternion.RotationAxis(axis, (degrees * Math.PI) / 180);
  const up = Vector3.Up();
  for (const [name, def] of Object.entries(CLIPS)) {
    const clip = readClip(moves, def.of, root);
    const from = def.from ?? 0;
    const length = Math.min(def.to ?? clip.duration, clip.duration) - from;
    const frames = Math.max(2, Math.round((def.seconds ?? length) * FPS) + 1);
    const rotation = new Int16Array(frames * BONES.length * 4);
    const hips = new Float32Array(frames * 3);
    const start = clip.at(from).hips;
    let before = null;
    let lowest = Infinity;
    const contact = [];
    for (let f = 0; f < frames; f++) {
      const pose = clip.at(from + (length * f) / (frames - 1));
      if (def.loop) {
        pose.hips.x -= start.x;
        pose.hips.z -= start.z;
      }
      if (def.turn) {
        // The legs turn, and the spine turns back in two steps.
        pose.rotation[0] = turnBy(up, def.turn).multiply(pose.rotation[0]);
        for (const [b, share] of [['spine', 0.4], ['belly', 0.3], ['chest', 0.25]]) {
          const parents = solve(rest, pose)[rest[bone(b)].parent].rotation;
          const undo = Quaternion.Inverse(parents).multiply(turnBy(up, -def.turn * share)).multiply(parents);
          pose.rotation[bone(b)] = undo.multiply(pose.rotation[bone(b)]);
        }
      }
      if (def.upper) {
        const before = solve(rest, pose);
        const [spine, belly] = [before[bone('spine')].rotation, before[bone('belly')].rotation];
        const ahead = new Vector3(0, 0, 1).applyRotationQuaternion(before[0].rotation.multiply(Quaternion.Inverse(rest[0].rotation)));
        const half = turnBy(up, (Math.atan2(ahead.x, ahead.z) * -90) / Math.PI).multiply(spine);
        pose.rotation[0] = rest[0].rotation.clone();
        pose.rotation[bone('spine')] = Quaternion.Inverse(rest[0].rotation).multiply(half);
        pose.rotation[bone('belly')] = Quaternion.Inverse(half).multiply(belly);
      }
      if (def.lean) {
        const yaw = ((def.turn ?? 0) * Math.PI) / 180;
        const tip = turnBy(new Vector3(Math.cos(yaw), 0, -Math.sin(yaw)), def.lean);
        pose.rotation[0] = tip.multiply(pose.rotation[0]);
        pose.hips.applyRotationQuaternionInPlace(tip);
      }
      const at = solve(rest, pose);
      const feet = ['toes.l', 'toes.r'].map((b) => at[bone(b)].position);
      lowest = Math.min(lowest, feet[0].y, feet[1].y);
      contact.push(feet);
      pose.rotation.forEach((q, b) => {
        if (before && Quaternion.Dot(q, before[b]) < 0) q.scaleToRef(-1, (pose.rotation[b] = scratch.clone()));
        const r = pose.rotation[b];
        rotation.set([r.x, r.y, r.z, r.w].map((v) => Math.round(v * 32767)), (f * BONES.length + b) * 4);
      });
      before = pose.rotation;
      pose.hips.toArray(hips, f * 3);
    }
    out[name] = { frames, rotation: blob.add(rotation), hips: blob.add(hips) };
    // How fast the ground passes under whichever foot is on it.
    if (def.loop) {
      const speeds = [];
      for (let f = 1; f < frames; f++) {
        for (const k of [0, 1]) {
          const [a, b] = [contact[f - 1][k], contact[f][k]];
          if (Math.max(a.y, b.y) < lowest + 0.03) speeds.push(Math.hypot(b.x - a.x, b.z - a.z) * FPS);
        }
      }
      speeds.sort((a, b) => a - b);
      out[name].stride = round(speeds[Math.floor(speeds.length / 2)] ?? 0, 2);
    }
  }
  return out;
}

/** Physics proportions: where limbs start and end, along each bone. */
function proportions(rest, meshes) {
  const reach = (b) => rest[bone(b)].position.length();
  const solved = solve(rest, { rotation: rest.map((r) => r.rotation), hips: rest[0].position });
  const top = meshes.hero.size[1];
  const y = (b) => solved[bone(b)].position.y;
  return {
    torso: [round(y('hips') - 0.02), round(y('shoulder.l') + 0.02), 0.17],
    limbs: {
      head: [round(top - y('head')), 0.13],
      upperarm: [round(reach('lowerarm.l')), 0.06],
      lowerarm: [round(reach('hand.l') + 0.12), 0.055],
      upperleg: [round(reach('lowerleg.l')), 0.09],
      lowerleg: [round(reach('foot.l') + 0.06), 0.07],
    },
  };
}

async function main() {
  mkdirSync(CACHE, { recursive: true });
  mkdirSync(OUT, { recursive: true });
  const [moves, ...files] = await Promise.all([
    download('moves.glb', async () => (await ask('animations?limit=1')).all_in_one.glb),
    ...Object.values(CAST).map(({ id }) => download(`${id}.glb`, async () => (await ask(`characters/${id}`)).model.glb)),
  ]);
  const people = Object.entries(CAST).map(([name, def], i) => ({ name, def, glb: files[i], rig: readRig(files[i]) }));
  // Everyone uses the first character's skeleton.
  const shared = people[0].rig;
  const rest = restOf(shared);
  const root = people[0].glb.above(people[0].glb.byName.get(BONES[0].node));
  const blob = new Blob();
  const meshes = {};
  const looks = {};

  for (const { name, def, glb, rig } of people) {
    const model = readModel(glb, rig, shared);
    const neck = Vector3.TransformCoordinates(Vector3.Zero(), shared.bind[bone('neck')]);
    const fewer = await simplify(model, def.triangles, neck);
    const low = await unwrap(model, fewer, def.texture);
    const zoneOf = (r, g, b, at) => def.zones.indexOf(def.zoneOf(r, g, b, at));
    const { color, zones } = await paint(glb, model, low, def.texture, zoneOf);
    bleed(color, zones, def.texture, def.texture / 128);
    settle(zones, def.texture);
    if (def.gain) color.forEach((v, i) => (color[i] = Math.min(255, v * def.gain)));

    // Average colour of each zone, which is what a new colour replaces.
    const sums = def.zones.map(() => [0, 0, 0, 0]);
    for (let i = 0; i < zones.length; i++) {
      const s = sums[zones[i]];
      for (let c = 0; c < 3; c++) s[c] += color[i * 3 + c];
      s[3]++;
    }
    const strip = Math.round(def.texture * (1 - STRIP));
    SWATCHES.forEach((hex, i) => {
      const rgb = Buffer.from(hex.slice(1), 'hex');
      const wide = def.texture / SWATCHES.length;
      for (let y = strip + 2; y < def.texture; y++) for (let x = i * wide; x < (i + 1) * wide; x++) {
        rgb.copy(color, (y * def.texture + x) * 3);
        zones[y * def.texture + x] = 0;
      }
    });
    const shape = { width: def.texture, height: def.texture };
    await sharp(color, { raw: { ...shape, channels: 3 } }).webp({ quality: 88 }).toFile(join(OUT, `${name}.webp`));
    await sharp(zones, { raw: { ...shape, channels: 1 } }).png({ compressionLevel: 9 }).toFile(join(OUT, `${name}-zones.png`));
    looks[name] = Object.fromEntries(def.zones.map((z, i) => [z, sums[i].slice(0, 3).map((v) => Math.round(v / Math.max(1, sums[i][3])))]));

    const mesh = { position: [], normal: [], uv: [...low.uv], index: [...low.index], joints: [], weights: [] };
    for (const i of low.from) {
      mesh.position.push(...model.position.subarray(i * 3, i * 3 + 3));
      mesh.normal.push(...model.normal.subarray(i * 3, i * 3 + 3));
      mesh.joints.push(...model.joints.subarray(i * 4, i * 4 + 4));
      mesh.weights.push(...model.weights.subarray(i * 4, i * 4 + 4));
    }
    meshes[name] = store(blob, mesh);
    if (name === 'trooper') meshes.gunner = store(blob, armed(mesh, moves, rest, root));
    console.log(`${name}: ${low.index.length / 3} triangles, ${low.from.length} vertices`);
  }

  const manifest = {
    fps: FPS,
    meshes,
    skeleton: rest.map((b) => ({
      name: b.name, parent: b.parent,
      position: b.position.asArray().map((v) => round(v)), rotation: b.rotation.asArray().map((v) => round(v, 6)),
    })),
    clips: clips(moves, rest, root, blob),
    swatches: {},
    zones: looks,
    body: proportions(rest, meshes),
  };
  writeFileSync(join(OUT, 'cast.json'), JSON.stringify(manifest));
  writeFileSync(join(OUT, 'cast.bin'), Buffer.concat(blob.parts));
  console.log(`${Object.keys(manifest.clips).length} clips, ${Math.round(blob.length / 1024)} KB`);
}

/** Put a rifle in the right hand, so that it points ahead while aiming. */
function armed(mesh, moves, rest, root) {
  const pose = readClip(moves, CLIPS.aim.of, root).at(0);
  const at = solve(rest, pose);
  const hand = at[bone('hand.r')];
  const palm = new Vector3(0, 0.08, 0).applyRotationQuaternion(hand.rotation).add(hand.position);
  const barrel = Matrix.Translation(palm.x, palm.y, palm.z);
  const bindHand = Matrix.Compose(Vector3.One(), hand.rotation, hand.position);
  const solvedRest = solve(rest, { rotation: rest.map((r) => r.rotation), hips: rest[0].position })[bone('hand.r')];
  const toRest = barrel.multiply(Matrix.Invert(bindHand)).multiply(Matrix.Compose(Vector3.One(), solvedRest.rotation, solvedRest.position));
  const gun = rifle(1);
  const out = Object.fromEntries(Object.entries(mesh).map(([k, v]) => [k, [...v]]));
  const start = mesh.position.length / 3;
  for (let i = 0; i < gun.position.length; i += 3) {
    out.position.push(...Vector3.TransformCoordinates(Vector3.FromArray(gun.position, i), toRest).asArray());
    out.normal.push(...Vector3.TransformNormal(Vector3.FromArray(gun.normal, i), toRest).asArray());
    out.joints.push(bone('hand.r'), 0, 0, 0);
    out.weights.push(1, 0, 0, 0);
  }
  out.uv.push(...gun.uv);
  out.index.push(...gun.index.map((i) => i + start));
  return out;
}

function store(blob, mesh) {
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  mesh.position.forEach((v, i) => {
    low[i % 3] = Math.min(low[i % 3], v);
    high[i % 3] = Math.max(high[i % 3], v);
  });
  return {
    vertices: mesh.position.length / 3,
    indices: mesh.index.length,
    size: high.map((v, i) => round(v - low[i], 4)),
    position: blob.add(Float32Array.from(mesh.position)),
    normal: blob.add(Int8Array.from(mesh.normal, (v) => Math.round(v * 127))),
    uv: blob.add(Uint16Array.from(mesh.uv, (v) => Math.round(Math.min(1, Math.max(0, v)) * 65535))),
    index: blob.add(Uint16Array.from(mesh.index)),
    joints: blob.add(Uint8Array.from(mesh.joints)),
    weights: blob.add(Uint8Array.from(mesh.weights, (v) => Math.round(v * 255))),
  };
}

await main();
