import type { Color3 } from '@babylonjs/core/Maths/math.color';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';

export type OutlineState = 'none' | 'ready' | 'heavy' | 'held';

/** What an entity needs from its looks. `mesh` is the node physics moves. */
export interface BodyView {
  /** Something stands between it and the eye, so it need not be drawn. */
  covered?: boolean;
  readonly mesh: TransformNode;
  /** Blend from the usual colour towards `tint`. */
  setTint(tint: Color3, amount: number): void;
  setOutline(state: OutlineState): void;
  setAlpha(alpha: number): void;
  dispose(): void;
}
