import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { describe, expect, it } from 'vitest';
import { seeded } from '../src/core/random';
import { DISTRICTS, ENEMIES, PROPS, SCENERY } from '../src/data';
import type { Entity } from '../src/entities/Entity';
import { FlowField } from '../src/world/FlowField';
import { layOutDistrict } from '../src/world/District';
import { createGame, pack } from './harness';

const at = (x: number, y: number, z: number) => new Vector3(x, y, z);

/** Seeds that between them show every block of every district. */
const SEEDS = [1, 2, 3, 4, 5, 6, 7];

describe.each(DISTRICTS.map((d, i) => [d.name, i] as const))('%s', (_, district) => {
  it('names only things that exist', () => {
    const def = DISTRICTS[district];
    for (const b of [...def.blocks, def.boss]) {
      for (const [type] of [...b.enemies, ...b.props, ...b.scenery] as [string][]) {
        expect(ENEMIES[type] ?? PROPS[type] ?? SCENERY[type] ?? (type === 'warden' ? {} : undefined), `${b.id}: ${type}`).toBeDefined();
      }
      for (const type of Object.keys(b.mix)) expect(ENEMIES[type], `${b.id}: ${type}`).toBeDefined();
    }
    const seen = new Set(SEEDS.flatMap((s) => layOutDistrict(def, pack, seeded(s)).segments.map((x) => x.block.id)));
    expect([...seen].sort()).toEqual([...def.blocks, def.boss].map((b) => b.id).sort());
  });

  it('can be walked from end to end, and everything in it stands where it was put', async () => {
    const checked = new Set<string>();
    const problems: string[] = [];
    for (const seed of SEEDS) {
      const { game, run } = await createGame({ seed, district });
      const { layout } = game.run!;
      if (layout.segments.every((s) => checked.has(s.block.id))) continue;
      const { solids, def } = game.level;
      const flow = new FlowField(solids, def.bounds, ENEMIES.agent.radius + 0.05, ENEMIES.agent.height);
      flow.compute(at(0, 0, layout.segments[3].startZ + 20));
      if (!flow.direction(game.player.position, new Vector3())) problems.push('no way through');
      for (const s of layout.segments) {
        const spots = [...s.block.enemies.map(([, x, z]) => [x, z]), ...s.block.spawns] as number[][];
        for (const [x, z] of spots) {
          const p = at(x, 0, s.startZ + z);
          if (!flow.isWalkable(p) || !flow.direction(p, new Vector3())) problems.push(`${s.block.id}: nobody can stand at ${x},${z}`);
        }
      }
      // Props that start inside something are pushed out of it.
      game.player.hurt = () => {};
      game.director.clear();
      const start = new Map<Entity, Vector3>([...game.entities.all].filter((e) => e.kind === 'prop').map((e) => [e, e.position.clone()]));
      run(1);
      for (const [e, p] of start) {
        const s = layout.segments.find((x) => p.z < x.gateZ)!;
        const where = `${s.block.id}: ${e.type} at ${p.x.toFixed(1)},${(p.z - s.startZ).toFixed(1)}`;
        if (e.disposed) problems.push(`${where} is gone`);
        else if (Vector3.Distance(e.position, p) > 0.35) problems.push(`${where} moved ${e.position.subtract(p).asArray().map((v) => v.toFixed(1))}`);
      }
      for (const s of layout.segments) checked.add(s.block.id);
    }
    expect([...new Set(problems)]).toEqual([]);
    expect(checked.size).toBe(DISTRICTS[district].blocks.length + 1);
  }, 60_000);
});
