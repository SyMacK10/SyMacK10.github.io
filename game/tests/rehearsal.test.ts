import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { describe, expect, it } from 'vitest';
import { layOutCrossing } from '../src/city/plan';
import type { Game } from '../src/Game';
import { Effects } from '../src/render/Effects';
import { Rehearsal } from '../src/render/Rehearsal';
import { createGame } from './harness';

const shown = (game: Game) => game.scene.meshes.filter((m) => m.isEnabled() && m.isVisible).map((m) => `${m.name} ${m.alwaysSelectAsActiveMesh}`);

function rehearse(game: Game, effects = new Effects(game)): { pictures: number; most: number } {
  const rehearsal = new Rehearsal(game, effects);
  let pictures = 0;
  let most = 0;
  const watch = game.scene.onBeforeRenderObservable.add(() => {
    pictures++;
    most = Math.max(most, shown(game).length);
  });
  expect(rehearsal.step()).toBe(true);
  rehearsal.again();
  for (let i = 0; i < 5; i++) rehearsal.step();
  game.scene.onBeforeRenderObservable.remove(watch);
  return { pictures, most };
}

describe('rehearsal', () => {
  it.each(['a district', 'downtown'])('draws everything twice and leaves %s as it was', async (place) => {
    const { game } = await createGame({ seed: 1 });
    if (place === 'downtown') game.visit(layOutCrossing());
    game.frame(1 / 60);
    const effects = new Effects(game);
    const before = shown(game);
    const bodies = game.entities.all.size;
    const { pictures, most } = rehearse(game, effects);
    expect(pictures).toBe(2);
    expect(most).toBeGreaterThan(before.length + 20);
    expect(shown(game)).toEqual(before);
    expect(game.entities.all.size).toBe(bodies);
  });

  it('does not touch the fight that is going on', async () => {
    const { game } = await createGame({ seed: 1 });
    let landed = 0;
    let heard = 0;
    game.telegraphs.add(new Vector3(0, 0, 5), 2, 0.5, () => landed++);
    game.projectiles.fire(new Vector3(0, 30, 0), new Vector3(0, 1, 0), 1);
    game.events.on('shot', () => heard++);
    game.events.on('warning', () => heard++);
    rehearse(game);
    expect([game.telegraphs.count, game.projectiles.count, heard]).toEqual([1, 1, 0]);
    game.telegraphs.update(1);
    expect(landed).toBe(1);
  });
});
