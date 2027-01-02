import type { Node } from '@babylonjs/core/node';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { ENEMIES } from '../data';
import type { Game } from '../Game';
import type { Effects } from './Effects';

const nothing = () => undefined;

/**
 * Draws everything that may show up later, before play begins. The graphics card's driver builds what it needs for a kind
 * of thing when it first draws one, however long that takes, which in the middle of a fight is a stutter.
 *
 * Twice: once to order the shaders, which are built in the background, and again once they are there.
 */
export class Rehearsal {
  private left = 0;

  constructor(
    private readonly game: Game,
    private readonly effects: Effects,
  ) {}

  /** Another place or another quality. */
  again(): void {
    this.left = 2;
  }

  /** Call before each picture until it says true. Whatever it draws has to be drawn over before anyone looks. */
  step(): boolean {
    if (this.left === 0) return true;
    const { scene } = this.game;
    if (this.left === 1 && !scene.getEngine().areAllEffectsReady()) return false;
    const putBack = this.bringOut();
    scene.render();
    putBack();
    this.left--;
    return this.left === 0;
  }

  /** Everything on stage at once, near the eye. A change of quality can come in the middle of a fight, which goes on as before. */
  private bringOut(): () => void {
    const { scene, views, player, camera, beams, telegraphs, fields, lulls, bolts, projectiles } = this.game;
    const crowd = this.game.life?.crowd;
    const at = camera.position.add(camera.forward.scale(4));
    const aside = at.add(new Vector3(1, 0, 0));
    views.rehearse(ENEMIES, at);
    player.look.view.rehearse('held');
    this.effects.rehearse();
    crowd?.rehearse();
    const { onFire } = projectiles;
    const { onAdd } = telegraphs;
    projectiles.onFire = telegraphs.onAdd = undefined;
    projectiles.fire(at, Vector3.Zero(), 0);
    telegraphs.add(at, 1, 1, nothing);
    beams.show(at, aside, 0.05, 'aim');
    fields.set(this, at, at.y, 1);
    lulls.set(this, at, at.y, 1);
    bolts.throw('fire', at, Vector3.Zero());
    bolts.throw('water', at, Vector3.Zero());

    this.game.life?.cover(true);

    const hidden: Node[] = [...scene.transformNodes, ...scene.meshes.filter((m) => m.material)].filter((n) => !n.isEnabled(false));
    const ignored: AbstractMesh[] = scene.meshes.filter((m) => !m.alwaysSelectAsActiveMesh);
    for (const node of hidden) node.setEnabled(true);
    for (const mesh of ignored) mesh.alwaysSelectAsActiveMesh = true;
    return () => {
      for (const node of hidden) node.setEnabled(false);
      for (const mesh of ignored) mesh.alwaysSelectAsActiveMesh = false;
      projectiles.takeBack();
      telegraphs.takeBack();
      beams.clear();
      fields.drop(this);
      lulls.drop(this);
      bolts.takeBack(2);
      crowd?.hide();
      this.game.life?.show();
      projectiles.onFire = onFire;
      telegraphs.onAdd = onAdd;
    };
  }
}
