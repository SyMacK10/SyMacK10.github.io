/** Chrome refuses to re-lock for about a second after Esc, so a failed request is not an error. */
export class PointerLock {
  /** Fired when the browser takes the lock away: Esc, alt-tab, a system dialog. */
  onLost: (() => void) | undefined;
  private lostAt = -Infinity;
  private releasing = false;

  constructor(private readonly target: HTMLElement) {
    document.addEventListener('pointerlockchange', () => {
      if (this.locked) return;
      this.lostAt = performance.now();
      if (!this.releasing) this.onLost?.();
      this.releasing = false;
    });
  }

  get locked(): boolean {
    return document.pointerLockElement === this.target;
  }

  /** Some browsers report the Esc that broke the lock as a key press too. */
  get justLost(): boolean {
    return performance.now() - this.lostAt < 200;
  }

  request(): void {
    if (this.locked) return;
    try {
      const result: unknown = this.target.requestPointerLock();
      if (result instanceof Promise) result.catch(() => undefined);
    } catch {
      // Not available here; the mouse still aims while it is over the page.
    }
  }

  release(): void {
    if (!this.locked) return;
    this.releasing = true;
    document.exitPointerLock();
  }
}
