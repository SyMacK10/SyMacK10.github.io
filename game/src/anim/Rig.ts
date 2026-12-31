import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Clip, Pack } from '../assets/Pack';

/** A skeleton's state: one rotation per bone (x, y, z, w) and where the hips are. */
export interface Pose {
  rotation: Float32Array;
  hips: Float32Array;
}

export interface Placement {
  position: Vector3;
  rotation: Quaternion;
}

/** Bones, clips and the arithmetic on them. Has no scene, so the ragdoll can use it headless. */
export class Rig {
  readonly count: number;
  private readonly names: Map<string, number>;

  constructor(readonly pack: Pack) {
    this.count = pack.skeleton.length;
    this.names = new Map(pack.skeleton.map((b, i) => [b.name, i]));
  }

  bone(name: string): number {
    const i = this.names.get(name);
    if (i === undefined) throw new Error(`Unknown bone "${name}"`);
    return i;
  }

  /** The pose the models were made in. */
  rest(): Pose {
    const pose = this.createPose();
    this.pack.skeleton.forEach((b, i) => pose.rotation.set(b.rotation, i * 4));
    pose.hips.set(this.pack.skeleton[0].position);
    return pose;
  }

  createPose(): Pose {
    return { rotation: new Float32Array(this.count * 4), hips: new Float32Array(3) };
  }

  sample(clip: Clip, time: number, loop: boolean, out: Pose): void {
    const last = clip.frames - 1;
    let f = time * this.pack.fps;
    f = loop ? f % last : Math.min(f, last);
    const a = Math.floor(f);
    const b = Math.min(a + 1, last);
    const t = f - a;
    const n = this.count * 4;
    nlerp(clip.rotation, a * n, clip.rotation, b * n, t, out.rotation, n);
    for (let i = 0; i < 3; i++) {
      out.hips[i] = clip.hips[a * 3 + i] + (clip.hips[b * 3 + i] - clip.hips[a * 3 + i]) * t;
    }
  }

  /** `out` moves towards `to` by `t`. A mask limits this to some bones and leaves the hips alone. */
  blend(out: Pose, to: Pose, t: number, mask?: readonly boolean[]): void {
    if (mask) {
      for (let b = 0; b < this.count; b++) {
        if (mask[b]) nlerp(out.rotation, b * 4, to.rotation, b * 4, t, out.rotation, 4, b * 4);
      }
      return;
    }
    nlerp(out.rotation, 0, to.rotation, 0, t, out.rotation, this.count * 4);
    for (let i = 0; i < 3; i++) out.hips[i] += (to.hips[i] - out.hips[i]) * t;
  }

  /**
   * Rewrite the hips so the figure stays where it is in the world while the node it hangs on moves.
   * `feet` is how far the soles are below the node.
   */
  rebase(pose: Pose, from: Placement, to: Placement, scale: number, feet: number): void {
    const undo = Quaternion.Inverse(to.rotation);
    Vector3.FromArray(pose.hips)
      .scaleInPlace(scale)
      .addInPlaceFromFloats(0, -feet, 0)
      .applyRotationQuaternionInPlace(from.rotation)
      .addInPlace(from.position)
      .subtractInPlace(to.position)
      .applyRotationQuaternionInPlace(undo)
      .addInPlaceFromFloats(0, feet, 0)
      .scaleInPlace(1 / scale)
      .toArray(pose.hips);
    undo.multiply(from.rotation).multiply(Quaternion.FromArray(pose.rotation)).toArray(pose.rotation);
  }

  /** Bones from `root` down. */
  below(root: string): boolean[] {
    const top = this.bone(root);
    const mask: boolean[] = [];
    this.pack.skeleton.forEach((b, i) => mask.push(i === top || (b.parent >= 0 && mask[b.parent])));
    return mask;
  }

  /** Where each bone sits in character space, with the feet at the origin. */
  solve(pose: Pose): { position: Vector3; rotation: Quaternion }[] {
    const out: { position: Vector3; rotation: Quaternion }[] = [];
    this.pack.skeleton.forEach((bone, i) => {
      const local = Quaternion.FromArray(pose.rotation, i * 4);
      if (bone.parent < 0) {
        out.push({ position: Vector3.FromArray(pose.hips), rotation: local });
        return;
      }
      const parent = out[bone.parent];
      out.push({
        position: Vector3.FromArray(bone.position).applyRotationQuaternion(parent.rotation).add(parent.position),
        rotation: parent.rotation.multiply(local),
      });
    });
    return out;
  }
}

/** Normalised lerp of `count` numbers, four at a time, taking the short way round. */
function nlerp(
  a: Float32Array,
  ai: number,
  b: Float32Array,
  bi: number,
  t: number,
  out: Float32Array,
  count: number,
  oi = 0,
): void {
  for (let k = 0; k < count; k += 4) {
    const i = ai + k;
    const j = bi + k;
    const dot = a[i] * b[j] + a[i + 1] * b[j + 1] + a[i + 2] * b[j + 2] + a[i + 3] * b[j + 3];
    const s = dot < 0 ? -t : t;
    const u = 1 - t;
    const x = a[i] * u + b[j] * s;
    const y = a[i + 1] * u + b[j + 1] * s;
    const z = a[i + 2] * u + b[j + 2] * s;
    const w = a[i + 3] * u + b[j + 3] * s;
    const n = 1 / Math.hypot(x, y, z, w);
    out[oi + k] = x * n;
    out[oi + k + 1] = y * n;
    out[oi + k + 2] = z * n;
    out[oi + k + 3] = w * n;
  }
}
