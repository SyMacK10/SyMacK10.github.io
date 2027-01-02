import { describe, expect, it } from 'vitest';
import { browserName } from '../src/bench/benchmark';
import { GpuClock } from '../src/bench/GpuClock';
import { findings, isSoftware, ledgerEntry, prices, speedTable, summarise, verdict, type Machine, type Reading, type Sample } from '../src/bench/report';
import { BUSIEST, HEAVIEST, repeatably, Take, VIEWS } from '../src/bench/views';
import { DETAIL, EFFECT_IDS, without } from '../src/render/quality';
import { createGame, seedRandom } from './harness';

const sample = (frames: number[], gpu: number | null = null): Sample => ({
  frames,
  world: 1,
  draw: 2,
  gpu,
  draws: 100,
  triangles: 5000,
  shadowTriangles: 2000,
});
const load = (samples: Sample[], rest: Partial<Reading> = {}): Reading => ({ view: HEAVIEST, level: 'high', off: null, samples, ...rest });
const flat = (ms: number, n = 100) => Array.from({ length: n }, () => ms);
const machine: Machine = { card: 'Some Card', browser: 'Chrome 140', width: 1920, height: 1080 };

describe('benchmark views', () => {
  /** One after another in the same world, as the benchmark does it, in groups that take no longer than a test should. */
  const groups = [VIEWS.filter((v) => !v.downtown), VIEWS.filter((v) => v.downtown).slice(0, 2), VIEWS.filter((v) => v.downtown).slice(2)];
  it.each(groups.map((views) => [views.map((v) => v.id).join(', '), views] as const))('play out exactly the same in every fresh world: %s', async (_, views) => {
    const play = async () => {
      seedRandom(1);
      const { game: world } = await createGame({ seed: 1 });
      return views.map((view) => {
        const take = new Take(world, view);
        for (let i = 0; i < 90; i++) take.step();
        expect(world.player.alive).toBe(true);
        expect(world.run?.phase).toBe(view.downtown ? undefined : 'play');
        return [...world.entities.all].map((e) => e.position.asArray().join());
      });
    };
    const first = await play();
    expect(first.map((list) => list.length > 50)).toEqual(views.map(() => true));
    expect(first[views.findIndex((v) => v.crowd)].length).toBeGreaterThan(190);
    expect(await play()).toEqual(first);
  });

  it('load the dice only while the game throws them', () => {
    const before = Math.random;
    expect(repeatably(() => 0.25, () => Math.random())).toBe(0.25);
    expect(() => repeatably(() => 0.25, () => { throw new Error('x'); })).toThrow('x');
    expect(Math.random).toBe(before);
  });

  it('puts the heaviest one to the test the game was designed for', () => {
    for (const id of [HEAVIEST, BUSIEST]) expect(VIEWS.find((v) => v.id === id)?.crowd).toEqual([20, 150]);
  });
});

describe('benchmark report', () => {
  it('averages both rounds, picks out the slowest hundredth, and says how far apart the rounds were', () => {
    const s = summarise(load([sample([...flat(9, 99), 30], 4), sample(flat(11), 6)]));
    expect(s.average).toBeCloseTo((99 * 9 + 30 + 1100) / 200);
    expect(s.slowest).toBeCloseTo((30 + 11) / 2);
    expect(s.gpu).toBe(5);
    // By their usual frames: one stall changes nothing.
    expect(s.gap).toBe(2);
    expect(s.apart).toBeCloseTo(0.2);
    // Half an answer from the card is none.
    expect(summarise(load([sample(flat(9), 4), sample(flat(9))])).gpu).toBeNull();
  });

  it('judges a level by its slowest frames in the load test', () => {
    expect(verdict([load([sample(flat(12))])], 'high')).toBe('holds');
    expect(verdict([load([sample([...flat(12, 98), 25, 25])])], 'high')).toBe('dips');
    expect(verdict([load([sample(flat(20))])], 'high')).toBe('misses');
    expect(verdict([load([sample(flat(12))])], 'low')).toBeNull();
    expect(verdict([load([sample(flat(12))], { off: 'shadows' })], 'high')).toBeNull();
  });

  it('prices effects by what goes away without them', () => {
    const list = prices([load([sample(flat(12), 8)]), load([sample(flat(11), 7)], { off: 'occlusion' }), load([sample(flat(8), 5)], { off: 'shadows' })]);
    expect(list).toEqual([
      { effect: 'shadows', frame: 4, gpu: 3 },
      { effect: 'occlusion', frame: 1, gpu: 1 },
    ]);
  });

  it('warns about rounds that do not agree and about computers without a graphics card', () => {
    const steady = [load([sample(flat(10)), sample(flat(10.2))])];
    const shaky = [load([sample(flat(10)), sample(flat(12))])];
    expect(findings(steady, machine)).toEqual(['High holds 60 fps in the load test.']);
    expect(findings(shaky, machine).join()).toContain('differ by up to 18%');
    // At two thousandths of a second a frame, a tenth is not worth a word.
    expect(findings([load([sample(flat(2)), sample(flat(2.3))])], machine)).toEqual(['High holds 60 fps in the load test.']);
    expect(findings([...steady, load([sample(flat(20))], { view: BUSIEST })], machine)[1]).toBe('High does not reach 60 fps downtown.');
    expect(isSoftware('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device), SwiftShader driver)')).toBe(true);
    expect(isSoftware('ANGLE (Intel, Intel(R) Iris(R) Xe Graphics Direct3D11)')).toBe(false);
    // Without one there is no verdict either.
    expect(findings(steady, { ...machine, card: 'llvmpipe' })).toEqual([expect.stringContaining('without the graphics card')]);
  });

  it('writes an entry for the ledger with every row as wide as its head', () => {
    const entry = ledgerEntry([load([sample(flat(10), 6)]), load([sample(flat(8), 5)], { off: 'shadows' })], machine, '2027-01-02');
    expect(entry).toContain('### 2027-01-02');
    expect(entry).toContain('| Load test | High | 10.0 | 10.0 | 1.0 | 2.0 | 6.0 | 100 | 5k | 2k | 0.0% |');
    expect(entry).toContain('| Shadows | 2.0 | 1.0 |');
    const { head, rows } = speedTable([load([sample(flat(10))])]);
    expect(rows[0]).toHaveLength(head.length);
  });

  it('knows its browsers', () => {
    const chrome = 'Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
    expect(browserName(chrome)).toBe('Chrome 140');
    expect(browserName(`${chrome} Edg/141.0`)).toBe('Edge 141');
    expect(browserName('Mozilla/5.0 (X11; rv:143.0) Gecko/20100101 Firefox/143.0')).toBe('Firefox 143');
    expect(browserName('Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15')).toBe('Safari 18');
  });
});

describe('the clock of the graphics card', () => {
  /** Answers each query after being asked a few times, in nanoseconds. */
  const card = (times: number[], { disjoint = false, silent = false } = {}) => {
    let asked = 0;
    const open: number[] = [];
    const gl = {
      QUERY_RESULT: 1,
      QUERY_RESULT_AVAILABLE: 2,
      getExtension: () => ({ TIME_ELAPSED_EXT: 3, GPU_DISJOINT_EXT: 4 }),
      createQuery: () => {
        open.push(open.length);
        return { id: open.length - 1 };
      },
      beginQuery: () => undefined,
      endQuery: () => undefined,
      deleteQuery: () => void open.pop(),
      getParameter: () => disjoint,
      getQueryParameter: (q: { id: number }, what: number) => (what === 2 ? !silent && ++asked > 3 : times[q.id]),
    };
    return { clock: GpuClock.create(gl as unknown as WebGL2RenderingContext) as GpuClock, open };
  };
  const pause = () => new Promise<void>((resolve) => setTimeout(resolve, 1));

  it('waits for the answers and averages them', async () => {
    const { clock, open } = card([4e6, 8e6]);
    let drawn = 0;
    for (let i = 0; i < 2; i++) clock.time(() => drawn++);
    expect(await clock.average(pause)).toBe(6);
    expect(drawn).toBe(2);
    expect(open).toHaveLength(0);
    expect(await clock.average(pause)).toBeNull();
  });

  it('would rather say nothing than something wrong', async () => {
    for (const { clock, open } of [card([4e6], { disjoint: true }), card([0]), card([4e6], { silent: true })]) {
      clock.time(() => undefined);
      expect(await clock.average(pause)).toBeNull();
      expect(open).toHaveLength(0);
    }
    expect(GpuClock.create({ getExtension: () => null } as unknown as WebGL2RenderingContext)).toBeNull();
  });
});

describe('effect switches', () => {
  it('change one thing each and leave the level itself alone', () => {
    const before = structuredClone(DETAIL.high);
    for (const effect of EFFECT_IDS) {
      const less = without(DETAIL.high, [effect]);
      const changed = Object.entries(less).filter(([k, v]) => v !== DETAIL.high[k as keyof typeof less]);
      expect(changed, effect).toHaveLength(1);
    }
    expect(without(DETAIL.high, EFFECT_IDS)).toMatchObject({ shadows: 0, soften: false, relief: false, occlusion: null, reflections: false });
    expect(DETAIL.high).toEqual(before);
  });
});
