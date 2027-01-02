export type Axis = 'x' | 'z';
export type Light = 'green' | 'amber' | 'red';

const AMBER = 3;
/** Everyone waits for this long between one street and the other. */
const CLEAR = 1.5;
const GREEN: Record<Axis, number> = { z: 18, x: 15 };
export const CYCLE = GREEN.z + GREEN.x + 2 * (AMBER + CLEAR);

/** The lights at the crossing. They keep to the same seconds every day, which is worth knowing. */
export class Signals {
  /** Seconds since the day began. */
  time = 0;

  /** What traffic along this axis is shown, and for how long still. */
  state(axis: Axis): { light: Light; left: number } {
    const start = axis === 'z' ? 0 : GREEN.z + AMBER + CLEAR;
    const t = (((this.time - start) % CYCLE) + CYCLE) % CYCLE;
    const green = GREEN[axis];
    if (t < green) return { light: 'green', left: green - t };
    if (t < green + AMBER) return { light: 'amber', left: green + AMBER - t };
    return { light: 'red', left: CYCLE - t };
  }

  /** Whether someone on foot who needs this many seconds would make it across, walking along this axis. */
  walk(axis: Axis, seconds: number): boolean {
    const { light, left } = this.state(axis);
    return light === 'green' && left + AMBER > seconds;
  }
}
