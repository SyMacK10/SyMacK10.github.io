/** Missing from TypeScript's own list, as not every browser has it. */
interface TimerQueries {
  TIME_ELAPSED_EXT: number;
  GPU_DISJOINT_EXT: number;
}

/** How long the graphics card itself works on each frame. Not every browser tells. */
export class GpuClock {
  private readonly queries: WebGLQuery[] = [];

  private constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly ext: TimerQueries,
  ) {}

  static create(gl: WebGL2RenderingContext): GpuClock | null {
    const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2') as TimerQueries | null;
    return ext && new GpuClock(gl, ext);
  }

  time(draw: () => void): void {
    const query = this.gl.createQuery();
    if (!query) return draw();
    this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, query);
    draw();
    this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
    this.queries.push(query);
  }

  /** Average of every frame timed since the last call, in ms. Null if the card was interrupted or does not answer. */
  async average(wait: () => Promise<void>): Promise<number | null> {
    const { gl, ext } = this;
    const queries = this.queries.splice(0);
    const last = queries.at(-1);
    if (!last) return null;
    const until = performance.now() + 1000;
    while (!gl.getQueryParameter(last, gl.QUERY_RESULT_AVAILABLE) && performance.now() < until) await wait();
    const good = gl.getQueryParameter(last, gl.QUERY_RESULT_AVAILABLE) && !gl.getParameter(ext.GPU_DISJOINT_EXT);
    let sum = 0;
    for (const query of queries) {
      if (good) sum += gl.getQueryParameter(query, gl.QUERY_RESULT);
      gl.deleteQuery(query);
    }
    // Some cards answer, but always with nothing.
    return good && sum > 0 ? sum / queries.length / 1e6 : null;
  }
}
