import { beforeEach, describe, expect, it } from 'vitest';
import { FIRST, PLACES } from '../src/city/places';
import { PLATFORM } from '../src/city/ways';
import { visit } from './place';
import { seedRandom } from './harness';

beforeEach(() => seedRandom(5));

/** Away from here by the right way, whatever it takes. */
type Visit = Awaited<ReturnType<typeof visit>>;
function getAway({ game, day, quiet, open, put, toMark }: Visit): void {
  // Its boss may hit as hard as it likes.
  const unharmed = () => void (game.player.health = game.player.maxHealth);
  const { ways, away } = day().where;
  const right = ways.find((w) => !w.pays);
  if (away.by === 'train') put(130, PLATFORM.top + 0.95, -5.9);
  else put(right!.guards[0][1], 1, right!.guards[0][2]);
  open(right!.id);
  quiet(right!.takes + 1, unharmed);
  if (away.by === 'foot') toMark();
  quiet(70, () => unharmed() ?? (day().phase === 'tier' || day().outcome !== null));
  // Out on the street of the last place, and time to read.
  quiet(1);
}

describe('a day in the city', () => {
  it('leads from place to place and out of the city, and keeps what was gathered', async () => {
    const t = await visit(FIRST);
    const { game, day, confirm } = t;
    const seen: string[] = [];
    game.modifiers.add('siphon');
    let before = { time: 0, fragments: 0 };
    for (let i = 0; i < 8 && !day().outcome; i++) {
      const { id, next } = day().where;
      seen.push(id);
      expect(day().time).toBeGreaterThanOrEqual(before.time);
      expect(day().fragments).toBeGreaterThanOrEqual(before.fragments);
      getAway(t);
      if (!next) break;
      expect(day().phase).toBe('tier');
      expect(day().outcome).toBeNull();
      before = { time: day().time, fragments: day().fragments };
      confirm('tier');
      expect(day().where.id).toBe(next);
      expect(day().phase).toBe('play');
      expect(game.tier).toBe(4);
      expect(game.modifiers.has('siphon')).toBe(true);
      expect(game.player.health).toBe(game.player.maxHealth);
    }
    expect(seen).toEqual(Object.keys(PLACES));
    expect(day().outcome).toBe('escaped');
    expect(game.profile.runs).toBe(1);
    expect(game.profile.escapes).toBe(1);
    game.reset();
    expect(day().where.id).toBe(FIRST);
    expect(day().time).toBe(0);
    expect(game.modifiers.list).toHaveLength(0);
  }, 60_000);

  it('starts over downtown, wherever it ended', async () => {
    const t = await visit(FIRST);
    const { game, day, quiet, confirm } = t;
    getAway(t);
    confirm('tier');
    expect(day().where.id).toBe('underground');
    game.player.hurt(10_000, game.player.position.clone());
    quiet(6, () => day().phase === 'over');
    expect(day().outcome).toBe('captured');
    game.reset();
    expect(day().where.id).toBe(FIRST);
    expect(day().known(day().where.ways.find((w) => !w.pays)!)).toBe('right');
  }, 60_000);
});
