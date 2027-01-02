import type { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { Shape, type Point } from './Shape';

/** Measures of a car in metres. Its origin is the ground below its middle, and it faces along z. */
interface CarPlan {
  length: number;
  width: number;
  /** Top of the bonnet at the nose and at the windscreen, and of the boot. */
  nose: number;
  bonnet: number;
  boot: number;
  /** The cabin from back to front: where the rear window starts and where the roof does, where the roof ends and where the windscreen does. */
  cabin: [number, number, number, number];
  roof: number;
  wheel: number;
  /** Distance of the axles from the middle. */
  front: number;
  rear: number;
  /** How far the cabin leans in, as a share of the width. */
  lean: number;
  /** Where pillars stand between the side windows. */
  pillars: number[];
  /** Panels instead of glass behind this point. */
  closed?: number;
}

const SEDAN: CarPlan = {
  length: 4.75, width: 1.86, nose: 0.68, bonnet: 0.93, boot: 1.0, cabin: [-2.0, -1.12, 0.28, 1.12], roof: 1.46, wheel: 0.335, front: 1.44, rear: -1.38, lean: 0.14, pillars: [-0.36],
};
const SUV: CarPlan = {
  length: 4.85, width: 1.96, nose: 0.86, bonnet: 1.08, boot: 1.12, cabin: [-2.34, -2.05, 0.42, 1.12], roof: 1.76, wheel: 0.38, front: 1.48, rear: -1.42, lean: 0.11, pillars: [-0.28, -1.34],
};
const VAN: CarPlan = {
  length: 5.7, width: 2.04, nose: 0.94, bonnet: 1.14, boot: 1.16, cabin: [-2.82, -2.78, 1.12, 1.98], roof: 2.5, wheel: 0.37, front: 1.9, rear: -1.72, lean: 0.07, pillars: [0.2], closed: 0.2,
};

const GLASS = '#12171b';
const TRIM = '#15171a';
const RUBBER = '#1b1b1d';

function car(plan: CarPlan): Shape {
  const s = new Shape();
  const { length, width, nose, bonnet, boot, cabin, roof, wheel, front, rear, lean } = plan;
  const half = length / 2;
  const w = width / 2;
  const arch = wheel + 0.065;
  const sill = 0.24;
  const [rearBase, rearTop, screenTop, screenBase] = cabin;

  // Where the body is cut across: closer together around the wheels.
  const cuts = new Set<number>([-half, -half + 0.1, half - 0.12, half, rearBase, screenBase, 0]);
  for (const axle of [front, rear]) for (let i = -4; i <= 4; i++) cuts.add(axle + Math.sin((i / 8) * Math.PI) * arch);
  const stations = [...cuts].sort((a, b) => a - b);
  const low = (z: number) => {
    for (const axle of [front, rear]) {
      const d = Math.abs(z - axle);
      if (d < arch) return Math.max(sill, wheel + Math.sqrt(arch * arch - d * d));
    }
    return sill + Math.max(0, Math.abs(z) - half + 0.1) * 0.9;
  };
  const deck = (z: number) => {
    if (z > screenBase) return bonnet + ((nose - bonnet) * ((z - screenBase) / (half - screenBase)) ** 1.8);
    if (z < rearBase) return boot - 0.05 * ((rearBase - z) / Math.max(0.01, half + rearBase));
    return boot + ((bonnet - boot) * (z - rearBase)) / (screenBase - rearBase);
  };
  // Narrower towards both ends.
  const wide = (z: number) => w * (1 - 0.11 * Math.max(0, (Math.abs(z) - half * 0.62) / (half * 0.38)) ** 2);
  const section = (z: number): Point[] => {
    const [x, y0, y1] = [wide(z), low(z), deck(z)];
    const waist = Math.max(y0 + 0.01, y1 - 0.27);
    return [[x * 0.965, y0, z], [x, Math.max(y0 + 0.005, Math.min(waist, 0.56)), z], [x * 0.992, waist, z], [x * 0.94, y1 - 0.045, z], [x * 0.84, y1, z], [0, y1 + 0.025, z]];
  };
  s.paint('#ffffff', 'carpaint', 'painted');
  const rings = stations.map(section);
  for (let i = 0; i + 1 < rings.length; i++) {
    for (let k = 0; k + 1 < rings[i].length; k++) s.quad(rings[i][k], rings[i][k + 1], rings[i + 1][k + 1], rings[i + 1][k]);
  }
  const [back, face] = [rings[0], rings[rings.length - 1]];
  for (let k = 1; k + 1 < face.length; k++) {
    s.face([0, face[0][1], half], face[k], face[k + 1]).face([0, back[0][1], -half], back[k + 1], back[k]);
  }
  s.face([0, face[0][1], half], face[0], face[1]).face([0, back[0][1], -half], back[1], back[0]);

  // The cabin: a lower and an upper outline with glass between them.
  const inner = w * 0.93;
  const upper = w * (0.93 - lean * 1.15);
  const at = (z: number) => deck(z) - 0.02;
  const lo = (z: number): Point => [inner, at(z), z];
  const hi = (z: number): Point => [upper, roof - 0.05, z];
  const glass = () => s.paint(GLASS, 'carglass');
  const { closed } = plan;
  glass().quad([0, at(screenBase), screenBase], [0, roof - 0.02, screenTop], hi(screenTop), lo(screenBase));
  if (closed === undefined) s.quad(lo(rearBase), hi(rearTop), [0, roof - 0.02, rearTop], [0, at(rearBase), rearBase]);
  const split = closed ?? rearBase;
  const splitTop = closed ?? rearTop;
  s.quad(lo(split), lo(screenBase), hi(screenTop), hi(splitTop));
  s.paint('#ffffff', 'carpaint', 'painted');
  if (closed !== undefined) s.quad(lo(rearBase), lo(closed), hi(closed), hi(rearTop)).quad(lo(rearBase), hi(rearTop), [0, roof - 0.02, rearTop], [0, at(rearBase), rearBase]);
  // Roof, rounded at the sides.
  const crown = (z: number): Point[] => [hi(z), [upper * 0.86, roof - 0.005, z], [0, roof + 0.02, z]];
  const steps = [rearTop, (rearTop + screenTop) / 2, screenTop].map(crown);
  for (let i = 0; i < 2; i++) for (let k = 0; k < 2; k++) s.quad(steps[i][k], steps[i][k + 1], steps[i + 1][k + 1], steps[i + 1][k]);
  s.face(hi(screenTop), crown(screenTop)[1], [0, roof - 0.02, screenTop]).face(crown(screenTop)[1], crown(screenTop)[2], [0, roof - 0.02, screenTop]);
  s.face(hi(rearTop), [0, roof - 0.02, rearTop], crown(rearTop)[1]).face(crown(rearTop)[1], [0, roof - 0.02, rearTop], crown(rearTop)[2]);
  // Pillars are strips laid over the glass.
  const strip = (za: number, zb: number, wider: number) => {
    const out = 0.012;
    const a: Point = [inner + out, at(za), za - wider];
    const b: Point = [inner + out, at(za), za + wider];
    const c: Point = [upper + out, roof - 0.04, zb + wider];
    const d: Point = [upper + out, roof - 0.04, zb - wider];
    s.quad(a, b, c, d);
  };
  strip(screenBase - 0.07, screenTop - 0.04, 0.045);
  if (closed === undefined) strip(rearBase + 0.16, rearTop + 0.08, 0.11);
  s.paint(TRIM, 'plastic');
  for (const z of plan.pillars) strip(z, z, 0.045);

  // Trim: sill, door gaps, mirror, grille and bumpers.
  const doors = [screenBase - 0.3, ...plan.pillars];
  for (const z of doors) s.box([wide(z) * 0.985, 0.34, z - 0.006], [wide(z) * 1.003, deck(z) - 0.06, z + 0.006], 'xyY');
  s.box([w * 0.9, sill - 0.05, rear + arch], [w * 0.985, sill + 0.03, front - arch], 'x');
  s.box([0, 0.3, half - 0.05], [w * 0.62, 0.42, half + 0.02], 'xz');
  s.box([0, 0.3, -half - 0.02], [w * 0.8, 0.4, -half + 0.05], 'xZ');
  s.box([0, 0.5, half - 0.04], [w * 0.5, nose - 0.08, half + 0.012], 'xz');
  s.paint('#ffffff', 'carpaint', 'painted').box([inner, bonnet + 0.02, screenBase - 0.34], [inner + 0.2, bonnet + 0.15, screenBase - 0.22]);
  s.paint('#b9b4a4', 'plastic').box([0, 0.5, -half - 0.02], [0.26, 0.64, -half + 0.02], 'xZ');
  // Lamps.
  s.paint('#fff2d8', 'glassware', 'lamp').box([w * 0.55, nose - 0.17, half - 0.12], [w * 0.9, nose - 0.05, half + 0.016], 'xz');
  s.paint('#ff1a10', 'glassware', 'signal').box([w * 0.58, boot - 0.3, -half - 0.016], [w * 0.92, boot - 0.16, -half + 0.1], 'xZ');
  // Wheels, and the dark behind them.
  for (const z of [front, rear]) {
    s.paint('#08080a', 'rubber').box([w * 0.45, sill, z - arch], [w * 0.5, wheel + arch, z + arch], 'yYzZ');
    s.paint(RUBBER, 'rubber').tube([w * 0.7, wheel, z], [w * 0.975, wheel, z], wheel, wheel, 14);
    s.paint('#8d9196', 'chrome').tube([w * 0.9, wheel, z], [w * 0.985, wheel, z], wheel * 0.64, wheel * 0.58, 10);
    s.paint('#202226', 'plastic').tube([w * 0.97, wheel, z], [w * 0.99, wheel, z], wheel * 0.2, wheel * 0.2, 6);
  }
  s.mirror();
  s.paint('#0b0b0d', 'rubber').box([-w * 0.9, 0.2, -half + 0.2], [w * 0.9, 0.3, half - 0.2], 'Y');
  return s;
}

function cab(): Shape {
  const s = car(SEDAN);
  s.paint('#17181a', 'plastic').block([0, SEDAN.roof + 0.05, -0.4], [0.9, 0.08, 0.34]);
  s.paint('#ffe9b0', 'glassware', 'lamp').block([0, SEDAN.roof + 0.18, -0.4], [0.78, 0.2, 0.2], 'y');
  // A checkered belt along the doors.
  for (const side of [-1, 1]) {
    for (let i = 0; i < 12; i++) {
      for (const row of [0, 1]) {
        s.paint((i + row) % 2 ? '#141414' : '#f0ead8', 'paint');
        s.block([side * 0.93, 0.7 + row * 0.07, -0.78 + i * 0.15], [0.012, 0.07, 0.15], side > 0 ? 'xyYzZ' : 'XyYzZ');
      }
    }
  }
  return s;
}

/** A long vehicle with rows of windows: bus and railway carriage. */
function coach(size: Point, lift: number, colors: { body: string; finish: string; belt: string; roof: string }, windows: { from: number; to: number; low: number; high: number; every: number }): Shape {
  const s = new Shape();
  const [w, h, l] = [size[0] / 2, size[1], size[2] / 2];
  const round = 0.16;
  s.paint(colors.body, colors.finish);
  s.quad([w, lift, -l], [w, h - round, -l], [w, h - round, l], [w, lift, l]);
  s.paint(colors.roof, colors.finish);
  s.quad([w, h - round, -l], [w - round, h, -l], [w - round, h, l], [w, h - round, l]);
  s.quad([w - round, h, -l], [0, h + 0.04, -l], [0, h + 0.04, l], [w - round, h, l]);
  s.paint(colors.body, colors.finish);
  for (const z of [l, -l]) {
    const turn = (a: Point, b: Point, c: Point, d: Point) => (z > 0 ? s.quad(d, c, b, a) : s.quad(a, b, c, d));
    turn([0, lift, z], [0, h, z], [w - round, h, z], [w, lift, z]);
    if (z > 0) s.face([w, lift, z], [w, h - round, z], [w - round, h, z]);
    else s.face([w, lift, z], [w - round, h, z], [w, h - round, z]);
  }
  s.paint(colors.belt, 'carpaint').box([w - 0.01, windows.low - 0.34, -l + 0.02], [w + 0.012, windows.low - 0.14, l - 0.02], 'x');
  for (let z = windows.from; z < windows.to - 0.3; z += windows.every) {
    s.paint('#e9dcb6', 'carglass', 'lamp');
    // The light inside shows above the heads.
    s.box([w - 0.01, windows.high - 0.2, z + 0.06], [w + 0.014, windows.high - 0.02, z + windows.every - 0.06], 'x');
    s.paint('#1a1e20', 'carglass').box([w - 0.01, windows.low, z + 0.06], [w + 0.014, windows.high - 0.2, z + windows.every - 0.06], 'x');
  }
  return s;
}

function bus(): Shape {
  const size: Point = [2.55, 3.1, 11.8];
  const s = coach(size, 0.34, { body: '#c9ced2', finish: 'carpaint', belt: '#1d5fa8', roof: '#b7bdc2' }, { from: -5.5, to: 4.3, low: 1.32, high: 2.42, every: 1.22 });
  const [w, l] = [size[0] / 2, size[2] / 2];
  s.paint(GLASS, 'carglass').box([0, 1.1, l - 0.01], [w - 0.1, 2.5, l + 0.02], 'xz').box([0, 1.5, -l - 0.02], [w - 0.3, 2.4, -l + 0.01], 'xZ');
  s.box([w - 0.01, 0.5, 4.45], [w + 0.02, 2.5, 5.55], 'x');
  s.paint('#ffb43a', 'glassware', 'lamp').box([0, 2.62, l - 0.01], [w * 0.62, 2.84, l + 0.02], 'xz');
  s.paint('#fff2d8', 'glassware', 'lamp').box([w * 0.62, 0.66, l - 0.01], [w * 0.86, 0.84, l + 0.025], 'xz');
  s.paint('#ff1a10', 'glassware', 'signal').box([w * 0.72, 0.9, -l - 0.025], [w * 0.9, 1.25, -l + 0.01], 'xZ');
  for (const z of [3.6, -3.3]) {
    s.paint('#0a0a0c', 'rubber').box([w - 0.01, 0.3, z - 0.6], [w + 0.006, 1.06, z + 0.6], 'x');
    s.paint(RUBBER, 'rubber').tube([w - 0.3, 0.48, z], [w + 0.015, 0.48, z], 0.48, 0.48, 16);
    s.paint('#7d8186', 'chrome').tube([w - 0.1, 0.48, z], [w + 0.03, 0.48, z], 0.27, 0.24, 10);
  }
  s.mirror();
  s.paint('#101113', 'rubber').box([-w + 0.05, 0.28, -l + 0.2], [w - 0.05, 0.4, l - 0.2], 'Y');
  return s;
}

export const RAILCAR = { width: 2.84, height: 3.5, length: 14.6 };

/** Ribbed stainless steel, the way they rattle around the Loop. */
export function railcar(): Shape {
  const { width, height, length } = RAILCAR;
  const [w, l] = [width / 2, length / 2];
  const s = coach([width, height, length], 0.62, { body: '#a9adb0', finish: 'stainless', belt: '#8f9396', roof: '#85898c' }, { from: -6.9, to: 6.9, low: 1.72, high: 2.74, every: 1.38 });
  s.paint('#8b8f92', 'stainless');
  for (let i = 0; i < 4; i++) s.box([w, 0.72 + i * 0.16, -l + 0.1], [w + 0.014, 0.79 + i * 0.16, l - 0.1], 'x');
  for (const z of [-3.9, 3.9]) {
    s.paint('#777b7e', 'stainless').box([w, 0.66, z - 0.68], [w + 0.022, 2.86, z + 0.68], 'x');
    s.paint('#1a1e20', 'carglass').box([w + 0.01, 1.62, z - 0.56], [w + 0.03, 2.66, z - 0.06], 'x').box([w + 0.01, 1.62, z + 0.06], [w + 0.03, 2.66, z + 0.56], 'x');
  }
  for (const z of [l, -l]) {
    const near = Math.sign(z);
    const face = (x0: number, y0: number, x1: number, y1: number) => s.box([x0, y0, Math.min(z, z + near * 0.02)], [x1, y1, Math.max(z, z + near * 0.02)], 'x');
    s.paint('#15191b', 'carglass');
    face(0, 1.7, 0.36, 2.8);
    face(0.5, 1.7, w - 0.16, 2.7);
    s.paint('#fff2d8', 'glassware', near > 0 ? 'lamp' : 'plain');
    face(0.86, 0.86, 1.1, 1.06);
  }
  s.paint('#26282a', 'iron');
  for (const z of [-4.9, 4.9]) {
    s.box([0, 0.3, z - 1.2], [w - 0.3, 0.66, z + 1.2], 'x');
    for (const dz of [-0.8, 0.8]) s.tube([w - 0.72, 0.36, z + dz], [w - 0.58, 0.36, z + dz], 0.36, 0.36, 12);
  }
  return s.mirror();
}

function bin(): Shape {
  const s = new Shape();
  s.paint('#23272a', 'iron').tube([0, 0, 0], [0, 0.92, 0], 0.27, 0.32, 12);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    s.paint('#33393d', 'iron').tube([Math.cos(a) * 0.3, 0.06, Math.sin(a) * 0.3], [Math.cos(a) * 0.345, 0.9, Math.sin(a) * 0.345], 0.018, 0.018, 4);
  }
  return s.paint('#14171a', 'iron').tube([0, 0.9, 0], [0, 1.0, 0], 0.37, 0.3, 12);
}

function newsbox(): Shape {
  const s = new Shape();
  s.paint('#ffffff', 'paint', 'painted').box([-0.25, 0.34, -0.21], [0.25, 1.12, 0.21]);
  s.paint('#1b1e21', 'carglass').box([-0.2, 0.66, 0.2], [0.2, 1.04, 0.225], 'z');
  s.paint('#d8d5cc', 'paint').box([-0.2, 0.42, 0.2], [0.2, 0.6, 0.22], 'z');
  return s.paint('#3a3d40', 'iron').box([-0.07, 0.03, -0.07], [0.07, 0.36, 0.07], 'y').box([-0.24, 0, -0.2], [0.24, 0.04, 0.2], 'y');
}

function mailbox(): Shape {
  const s = new Shape();
  s.paint('#1f3f7a', 'paint').box([-0.28, 0.16, -0.27], [0.28, 1.0, 0.27]);
  const n = 8;
  const edge = (i: number): [number, number] => [Math.cos((i / n) * Math.PI) * 0.27, 1.0 + Math.sin((i / n) * Math.PI) * 0.27];
  for (let i = 0; i < n; i++) {
    const [[z0, y0], [z1, y1]] = [edge(i), edge(i + 1)];
    s.quad([-0.28, y1, z1], [0.28, y1, z1], [0.28, y0, z0], [-0.28, y0, z0]);
    s.face([0.28, 1, 0], [0.28, y0, z0], [0.28, y1, z1]).face([-0.28, 1, 0], [-0.28, y1, z1], [-0.28, y0, z0]);
  }
  s.paint('#c9ccd0', 'paint').box([-0.2, 0.88, 0.26], [0.2, 0.98, 0.285], 'z');
  for (const x of [-0.24, 0.24]) for (const z of [-0.23, 0.23]) s.paint('#23272a', 'iron').block([x, 0.08, z], [0.05, 0.16, 0.05], 'yY');
  return s;
}

/** An oil drum with two ribs around it. */
function drum(hex: string, band: string): Shape {
  const s = new Shape();
  s.paint(hex, 'paint').tube([0, 0, 0], [0, 0.9, 0], 0.295, 0.295, 14);
  for (const y of [0.02, 0.3, 0.6, 0.88]) s.tube([0, y - 0.02, 0], [0, y + 0.02, 0], 0.312, 0.312, 14);
  s.paint(band, 'paint').tube([0, 0.38, 0], [0, 0.52, 0], 0.299, 0.299, 14);
  return s.paint('#2a2c2e', 'iron').tube([0.14, 0.9, 0.05], [0.14, 0.925, 0.05], 0.045, 0.045, 8);
}

/** A chest of boards with a frame around it. */
function chest(): Shape {
  const s = new Shape();
  s.paint('#8a6c47', 'wood').box([-0.47, 0.03, -0.37], [0.47, 0.77, 0.37]);
  s.paint('#6f5435', 'wood');
  for (const z of [-0.38, 0.38]) for (const y of [0.06, 0.74]) s.block([0, y, z], [1, 0.12, 0.05]);
  for (const x of [-0.48, 0.48]) for (const y of [0.06, 0.74]) s.block([x, y, 0], [0.05, 0.12, 0.8]);
  for (const x of [-0.44, 0.44]) for (const z of [-0.38, 0.38]) s.block([x, 0.4, z], [0.12, 0.56, 0.05], 'yY');
  for (const x of [-0.25, 0.25]) s.block([x, 0.775, 0], [0.1, 0.05, 0.76], 'y');
  return s;
}

/** A spool for cable, lying on its side. */
function spool(): Shape {
  const s = new Shape();
  s.paint('#9a7b52', 'wood').tube([0, 0, 0], [0, 0.09, 0], 0.65, 0.65, 16).tube([0, 0.71, 0], [0, 0.8, 0], 0.65, 0.65, 16);
  s.paint('#1d2023', 'rubber').tube([0, 0.09, 0], [0, 0.71, 0], 0.46, 0.46, 14);
  return s.paint('#3a3d40', 'iron').tube([0, 0.8, 0], [0, 0.815, 0], 0.1, 0.1, 8);
}

/** A street lamp with its arm along x, over the road. */
function lamp(): Shape {
  const s = new Shape();
  s.paint('#2b3032', 'iron').tube([0, 0, 0], [0, 0.9, 0], 0.17, 0.13, 10).tube([0, 0.9, 0], [0, 7.6, 0], 0.085, 0.06, 8);
  const bend: Point[] = [[0, 7.5, 0], [0.25, 8.15, 0], [0.9, 8.5, 0], [2.2, 8.55, 0]];
  for (let i = 0; i < 3; i++) s.tube(bend[i], bend[i + 1], 0.05, 0.05, 6);
  s.block([2.35, 8.5, 0], [0.85, 0.13, 0.34]);
  return s.paint('#ffd9a0', 'glassware', 'lamp').block([2.35, 8.42, 0], [0.62, 0.04, 0.26], 'Y');
}

/** A post with two heads that face against z: one on the post, one on an arm out over the road on its left. */
/** What every wagon stands on: a frame and two bogies. It points along z. */
function chassis(s: Shape): void {
  const { length } = RAILCAR;
  s.paint('#232527', 'iron').box([-1.2, 0.72, -length / 2 + 0.15], [1.2, 0.98, length / 2 - 0.15]);
  for (const z of [-5, 5]) {
    for (const x of [-0.9, 0.9]) s.paint('#2c2e30', 'iron').block([x, 0.5, z], [0.16, 0.36, 2.5]);
    for (const dz of [-0.85, 0.85]) s.paint('#4a4441', 'steel').tube([-0.8, 0.42, z + dz], [0.8, 0.42, z + dz], 0.42, 0.42, 12);
  }
  for (const z of [-1, 1]) s.paint('#2c2e30', 'iron').block([0, 0.85, z * (length / 2)], [0.3, 0.26, 0.5]);
}

/** A closed freight wagon with a sliding door. */
export function boxcar(hex: string): Shape {
  const s = new Shape();
  chassis(s);
  const [w, l] = [RAILCAR.width / 2 - 0.1, RAILCAR.length / 2 - 0.3];
  s.paint(hex, 'paint').box([-w, 0.98, -l], [w, 3.5, l], 'Y');
  for (let i = 0; i <= 14; i++) {
    const z = -l + 0.05 + (i * (2 * l - 0.1)) / 14;
    if (Math.abs(z) > 1.5) for (const x of [-w, w]) s.block([x, 2.24, z], [0.1, 2.5, 0.09], 'yY');
  }
  for (const x of [-w, w]) {
    s.block([x, 2.2, 0], [0.16, 2.3, 2.7]);
    s.paint('#2c2e30', 'iron').block([x, 3.42, 0.7], [0.2, 0.08, 4.6]).block([x, 1.02, 0.7], [0.2, 0.08, 4.6]).block([x, 2.1, -1.1], [0.24, 1.2, 0.06]).paint(hex, 'paint');
  }
  const ridge = 3.78;
  s.paint('#5d5a55', 'iron').quad([-w - 0.04, 3.5, -l - 0.05], [-w - 0.04, 3.5, l + 0.05], [0, ridge, l + 0.05], [0, ridge, -l - 0.05]).quad([0, ridge, -l - 0.05], [0, ridge, l + 0.05], [w + 0.04, 3.5, l + 0.05], [w + 0.04, 3.5, -l - 0.05]);
  s.face([-w, 3.5, -l - 0.05], [0, ridge, -l - 0.05], [w, 3.5, -l - 0.05]).face([w, 3.5, l + 0.05], [0, ridge, l + 0.05], [-w, 3.5, l + 0.05]);
  return s;
}

/** A tank on wheels. */
export function tankcar(hex: string): Shape {
  const s = new Shape();
  chassis(s);
  const l = RAILCAR.length / 2 - 0.9;
  s.paint(hex, 'paint').tube([0, 2.2, -l], [0, 2.2, l], 1.22, 1.22, 18).tube([0, 2.2, l], [0, 2.2, l + 0.4], 1.22, 0.7, 18).tube([0, 2.2, -l], [0, 2.2, -l - 0.4], 1.22, 0.7, 18).tube([0, 3.3, 0], [0, 3.78, 0], 0.5, 0.46, 12);
  s.paint('#2c2e30', 'iron');
  for (const z of [-4.6, 0, 4.6]) s.tube([0, 2.2, z - 0.06], [0, 2.2, z + 0.06], 1.25, 1.25, 18);
  for (const z of [-5, 5]) s.block([0, 1.15, z], [1.9, 0.5, 0.5]);
  for (const x of [-0.62, 0.62]) s.block([x, 3.42, 0], [0.05, 0.05, 2.6]);
  return s;
}

/** Open at the top, with coal in it. */
export function hopper(hex: string): Shape {
  const s = new Shape();
  chassis(s);
  const [w, l] = [RAILCAR.width / 2 - 0.1, RAILCAR.length / 2 - 0.3];
  s.paint(hex, 'paint').box([-w, 1.3, -l], [w, 3.3, l], 'Y');
  for (let i = 0; i <= 10; i++) for (const x of [-w, w]) s.block([x, 2.3, -l + 0.05 + (i * (2 * l - 0.1)) / 10], [0.14, 2, 0.12], 'yY');
  for (const x of [-w, w]) s.block([x, 3.3, 0], [0.18, 0.14, 2 * l]);
  for (const z of [-l, l]) s.block([0, 3.3, z], [2 * w, 0.14, 0.18]);
  s.paint('#1b1b1d', 'earth');
  for (const z of [-4.6, 0, 4.6]) s.tube([0, 2.9, z], [0, 3.75, z], 1.5, 0.2, 9);
  return s.box([-w + 0.1, 2.9, -l + 0.1], [w - 0.1, 3.2, l - 0.1], 'y');
}

/** A deck of planks on wheels. */
export function flatcar(): Shape {
  const s = new Shape();
  chassis(s);
  const [w, l] = [RAILCAR.width / 2, RAILCAR.length / 2 - 0.2];
  s.paint('#5b3b2b', 'iron').box([-w, 0.82, -l], [w, 1.02, l]);
  s.paint('#7d6648', 'wood').box([-w + 0.06, 1.02, -l + 0.06], [w - 0.06, 1.1, l - 0.06], 'y');
  s.paint('#2c2e30', 'iron');
  for (let z = -6; z <= 6; z += 2) for (const x of [-w - 0.03, w + 0.03]) s.block([x, 0.95, z], [0.08, 0.34, 0.2]);
  return s;
}

/** A diesel engine, its long nose to the front. */
export function engine(): Shape {
  const s = new Shape();
  chassis(s);
  const l = RAILCAR.length / 2;
  s.paint('#22333d', 'paint').box([-1.4, 0.95, -l + 0.1], [1.4, 1.25, l - 0.1]);
  s.paint('#d8892a', 'paint').box([-0.95, 1.25, -2.2], [0.95, 3.05, l - 0.8]).box([-0.95, 1.25, -l + 0.5], [0.95, 2.5, -4.9]);
  s.box([-1.38, 1.25, -4.9], [1.38, 3.55, -2.2], 'y').paint('#22333d', 'paint').box([-1.46, 3.55, -5], [1.46, 3.72, -2.1]);
  s.paint('#1a2226', 'carglass');
  for (const z of [-4.92, -2.18]) s.block([-0.7, 2.95, z], [0.9, 0.7, 0.03]).block([0.7, 2.95, z], [0.9, 0.7, 0.03]);
  for (const x of [-1.39, 1.39]) s.block([x, 2.95, -3.55], [0.03, 0.7, 1.8]);
  s.paint('#2c2e30', 'iron');
  for (let z = -1.4; z < 5.4; z += 0.8) for (const x of [-0.96, 0.96]) s.block([x, 2.3, z], [0.04, 0.9, 0.56]);
  for (const x of [-1.34, 1.34]) {
    s.block([x, 2.05, 2.2], [0.05, 0.05, 9.4]);
    for (let z = -2; z <= 7; z += 1.5) s.block([x, 1.65, z], [0.04, 0.8, 0.04]);
  }
  for (const z of [1, 3.4]) s.tube([0, 3.05, z], [0, 3.3, z], 0.3, 0.26, 10);
  for (let i = 0; i < 6; i++) s.paint(i % 2 ? '#1a1a1a' : '#e8c33a', 'paint').box([-1.4 + i * 0.467, 0.72, l - 0.1], [-1.4 + (i + 1) * 0.467, 1.2, l - 0.04], 'z');
  return s.paint('#fff2d8', 'glassware', 'lamp').block([-0.3, 2.75, l - 0.79], [0.3, 0.3, 0.04]).block([0.3, 2.75, l - 0.79], [0.3, 0.3, 0.04]);
}

export const SIGNALS = {
  signal: { arm: -4.6, height: 5.5, post: 6.3 },
  /** Fits under the railway. */
  signal_low: { arm: -1.5, height: 4.5, post: 5.2 },
};
export const HEAD = { x: -0.34, y: 3.4, step: 0.33 };

function signal({ arm, height, post }: { arm: number; height: number; post: number }): Shape {
  const s = new Shape();
  s.paint('#2b3032', 'iron').tube([0, 0, 0], [0, 0.7, 0], 0.17, 0.13, 10).tube([0, 0.7, 0], [0, post, 0], 0.095, 0.075, 8);
  s.tube([0, height + 0.56, 0], [arm - 0.3, height + 0.66, 0], 0.06, 0.04, 6);
  for (const [x, y] of [[arm, height], [HEAD.x, HEAD.y]]) {
    s.paint('#1c1f20', 'paint').block([x, y, 0], [0.36, 1.06, 0.24]);
    s.paint('#101112', 'paint').block([x, y, 0.135], [0.52, 1.22, 0.015]);
    for (const dy of [-HEAD.step, 0, HEAD.step]) s.paint('#101112', 'paint').block([x, y + dy + 0.14, -0.2], [0.26, 0.02, 0.18]);
  }
  return s;
}

export const BUILT: Record<string, () => Shape> = {
  sedan: () => car(SEDAN), suv: () => car(SUV), van: () => car(VAN), cab, citybus: bus, railcar, bin, newsbox, mailbox, lamp, engine, wagon: () => boxcar('#6b3226'),
  drum: () => drum('#2f5a72', '#c9ccd0'), gas: () => drum('#a8281c', '#ffc531'), chest, spool,
  signal: () => signal(SIGNALS.signal), signal_low: () => signal(SIGNALS.signal_low),
};

const ready = new Map<string, VertexData>();

/** A model made in code, or null if there is none of this name. Shared: treat as read-only. */
export function built(model: string): VertexData | null {
  if (!(model in BUILT)) return null;
  let data = ready.get(model);
  if (!data) ready.set(model, (data = BUILT[model]().build()));
  return data;
}
