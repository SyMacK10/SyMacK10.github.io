import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Ability, AbilityContext } from './Ability';
import type { Attunement } from './Attunement';
import { onFloor, unleash } from './CastAbility';

const SPEED = 17;
const TIME = 0.34;
const SIZE = 0.62;
/** Higher up than this nothing reaches the ground. */
const HIGH = 9;

/** Shares its button with jump: press it again in the air, and the element throws the player up and on, and everyone below off their feet. */
export class SurgeAbility implements Ability {
  readonly id = 'surge';
  ready = 1;

  constructor(
    private readonly ctx: AbilityContext,
    private readonly element: Attunement,
  ) {}

  get active(): boolean {
    return this.ctx.player.dashing;
  }

  press(): void {
    const { player, camera } = this.ctx;
    if (player.grounded || player.jumped || player.dashing || this.ready < 1) return;
    this.ready = 0;
    const way = player.wish.clone();
    if (way.length() < 0.1) way.set(camera.forward.x * 0.4, 0, camera.forward.z * 0.4);
    way.normalize().scaleInPlace(0.75).y = 1;
    const below = onFloor(this.ctx, player.position.clone(), player.position.add(new Vector3(0, 1, 0)));
    player.dash(way.normalize(), SPEED, TIME);
    if (below && player.position.y - below.y < HIGH) unleash(this.ctx, this.element.now, below, SIZE);
  }

  release(): void {}

  cancel(): void {}

  update(): void {
    if (this.ctx.player.grounded) this.ready = 1;
  }
}
