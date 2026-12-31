import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { flipMatrix, flipPosition, flipRotation } from './gltf.mjs';

const SIDES = [['l', 'Left'], ['r', 'Right']];

/** The game's bone names against Mixamo's. Fingers follow the hand. */
export const BONES = [
  ['hips', 'Hips'], ['spine', 'Spine'], ['belly', 'Spine1'], ['chest', 'Spine2'], ['neck', 'Neck'], ['head', 'Head'],
  ...SIDES.flatMap(([s, S]) => [
    [`shoulder.${s}`, `${S}Shoulder`], [`upperarm.${s}`, `${S}Arm`], [`lowerarm.${s}`, `${S}ForeArm`], [`hand.${s}`, `${S}Hand`],
  ]),
  ...SIDES.flatMap(([s, S]) => [
    [`upperleg.${s}`, `${S}UpLeg`], [`lowerleg.${s}`, `${S}Leg`], [`foot.${s}`, `${S}Foot`], [`toes.${s}`, `${S}ToeBase`],
  ]),
].map(([name, mixamo]) => ({ name, node: `mixamorig:${mixamo}` }));

const indexOf = new Map(BONES.map((b, i) => [b.name, i]));
export const bone = (name) => indexOf.get(name);

/** Bind pose, and which of the game's bones each of the file's joints belongs to. */
export function readRig(glb) {
  const skin = glb.doc.skins[0];
  const inverse = glb.accessor(skin.inverseBindMatrices);
  const jointOf = new Map(skin.joints.map((node, i) => [glb.nodes[node].name, i]));
  const bind = BONES.map((b) => rigid(Matrix.Invert(flipMatrix(inverse, jointOf.get(b.node) * 16))));
  const parents = BONES.map((b) => BONES.findIndex((p) => p.node === glb.nodes[glb.parent.get(glb.byName.get(b.node))]?.name));
  const remap = skin.joints.map((node) => {
    for (let n = node; n !== undefined; n = glb.parent.get(n)) {
      const i = BONES.findIndex((b) => b.node === glb.nodes[n].name);
      if (i >= 0) return i;
    }
    return 0;
  });
  return { bind, parents, remap };
}

function rigid(m) {
  const rotation = new Quaternion();
  const position = new Vector3();
  m.decompose(undefined, rotation, position);
  return Matrix.Compose(Vector3.One(), rotation, position);
}

/** Rest offsets and rotations, each relative to its parent. */
export function restOf({ bind, parents }) {
  return BONES.map((b, i) => {
    const local = parents[i] < 0 ? bind[i] : bind[i].multiply(Matrix.Invert(bind[parents[i]]));
    const rotation = new Quaternion();
    const position = new Vector3();
    local.decompose(undefined, rotation, position);
    return { name: b.name, parent: parents[i], position, rotation };
  });
}

/** One animation as functions of time, relative to the character the hips' parent belongs to. */
export function readClip(glb, name, root) {
  const animation = glb.doc.animations.find((a) => a.name === name);
  if (!animation) throw new Error(`No animation called "${name}"`);
  const rotations = new Map();
  let hips = null;
  let duration = 0;
  for (const { target, sampler } of animation.channels) {
    const s = animation.samplers[sampler];
    const times = glb.accessor(s.input);
    const track = { times, values: glb.accessor(s.output) };
    duration = Math.max(duration, times[times.length - 1]);
    const node = glb.nodes[target.node].name;
    if (target.path === 'rotation') rotations.set(node, track);
    else if (target.path === 'translation' && node === BONES[0].node) hips = track;
  }
  const rootRotation = new Quaternion();
  root.decompose(undefined, rootRotation);
  return {
    duration,
    at(time) {
      const rotation = BONES.map((b) => sampleRotation(rotations.get(b.node), time));
      rotation[0] = rootRotation.multiply(rotation[0]);
      return { rotation, hips: Vector3.TransformCoordinates(samplePosition(hips, time), root) };
    },
  };
}

function find(times, t) {
  let i = 0;
  while (i < times.length - 2 && times[i + 1] <= t) i++;
  const span = times[i + 1] - times[i];
  return [i, Math.min(i + 1, times.length - 1), span > 0 ? Math.min(1, Math.max(0, (t - times[i]) / span)) : 0];
}

function sampleRotation({ times, values }, t) {
  const [a, b, k] = find(times, t);
  const at = (i) => flipRotation(values.subarray(i * 4, i * 4 + 4));
  return Quaternion.Slerp(at(a), at(b), k);
}

function samplePosition({ times, values }, t) {
  const [a, b, k] = find(times, t);
  const at = (i) => flipPosition(values.subarray(i * 3, i * 3 + 3));
  return Vector3.Lerp(at(a), at(b), k);
}

/** Bone positions and rotations in character space for a set of local rotations. */
export function solve(rest, { rotation, hips }) {
  const out = [];
  rest.forEach((b, i) => {
    if (b.parent < 0) out.push({ position: hips.clone(), rotation: rotation[i].clone() });
    else {
      const p = out[b.parent];
      out.push({
        position: b.position.applyRotationQuaternion(p.rotation).add(p.position),
        rotation: p.rotation.multiply(rotation[i]),
      });
    }
  });
  return out;
}
