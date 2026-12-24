/**
 * Talks to Stockfish, which runs in the background on this device.
 * It speaks UCI, a simple language of text messages. See docs/how-it-works.md.
 */

export interface Evaluation {
  /** Hundredths of a pawn. Positive is good for White. */
  cp?: number;
  /** Moves until checkmate. Positive means White gives it, negative means Black does. */
  mate?: number;
  /** The best moves for both sides from here, as squares: "g1f3". */
  line: string[];
  /** True once a longer, more reliable look has been taken. */
  careful?: boolean;
}

export interface Limit {
  /** How many positions Stockfish may look at. */
  nodes: number;
  /** A time cap in milliseconds, so slow phones don't stall. */
  ms: number;
}

/** The parts of a Web Worker we use, so tests can stand in for the real engine. */
export type EnginePort = Pick<Worker, 'postMessage' | 'terminate' | 'onmessage' | 'onerror'>;

export class EngineError extends Error {}

/** Reads one "info" message. Scores arrive from the view of whoever is to move. */
export function parseInfo(message: string, whiteToMove: boolean): Evaluation | null {
  // "lowerbound" and "upperbound" are half-finished guesses, so skip them.
  if (!message.startsWith('info ') || / (lower|upper)bound /.test(message)) return null;
  const score = / score (cp|mate) (-?\d+)/.exec(message);
  const line = / pv (.+)$/.exec(message);
  if (!score || !line) return null;
  const value = Number(score[2]) * (whiteToMove ? 1 : -1);
  return { [score[1]]: value, line: line[1].trim().split(' ').slice(0, 8) };
}

export class Engine {
  private onLine: (line: string) => void = () => {};
  private fail: (error: Error) => void = () => {};
  private broken?: EngineError;
  private queue: Promise<unknown> = Promise.resolve();
  private optionsShown = 1;

  private constructor(private port: EnginePort) {
    port.onmessage = (event) => this.onLine(String(event.data));
    port.onerror = () => {
      this.broken = new EngineError("Stockfish couldn't run in this browser.");
      this.fail(this.broken);
    };
  }

  static async start(
    port: EnginePort = new Worker(`${import.meta.env.BASE_URL}engine/stockfish-19-lite-single.js`),
  ): Promise<Engine> {
    const engine = new Engine(port);
    try {
      await engine.ask(['uci'], (line) => line === 'uciok', 45_000);
      await engine.ask(['setoption name Hash value 16', 'isready'], (line) => line === 'readyok', 10_000);
      return engine;
    } catch (error) {
      engine.stop();
      throw error;
    }
  }

  /** Sends messages, then waits for the reply that finishes them. */
  private ask(messages: string[], isLast: (line: string) => boolean, timeout: number): Promise<void> {
    return new Promise((resolve, reject) => {
      if (this.broken) return reject(this.broken);
      const timer = setTimeout(() => this.fail(new EngineError('Stockfish stopped responding.')), timeout);
      this.fail = (error) => {
        clearTimeout(timer);
        reject(error);
      };
      this.onLine = (line) => {
        if (!isLast(line)) return;
        clearTimeout(timer);
        resolve();
      };
      for (const message of messages) this.port.postMessage(message);
    });
  }

  async evaluate(fen: string, limit: Limit): Promise<Evaluation> {
    return (await this.evaluateOptions(fen, limit, 1))[0];
  }

  /** The best few moves in a position, strongest first. UCI calls this MultiPV. */
  evaluateOptions(fen: string, limit: Limit, count: number): Promise<Evaluation[]> {
    // Stockfish handles one question at a time, so later ones wait their turn.
    const answer = this.queue.then(() => this.search(fen, limit, count));
    this.queue = answer.catch(() => {});
    return answer;
  }

  private async search(fen: string, limit: Limit, count: number): Promise<Evaluation[]> {
    const whiteToMove = fen.split(' ')[1] === 'w';
    const byRank = new Map<number, Evaluation>();
    const messages = [`position fen ${fen}`, `go nodes ${limit.nodes} movetime ${limit.ms}`];
    if (count !== this.optionsShown) messages.unshift(`setoption name MultiPV value ${count}`);
    this.optionsShown = count;
    await this.ask(
      messages,
      (line) => {
        const evaluation = parseInfo(line, whiteToMove);
        if (evaluation) byRank.set(Number(/ multipv (\d+)/.exec(line)?.[1] ?? 1), evaluation);
        return line.startsWith('bestmove');
      },
      limit.ms + 10_000,
    );
    if (!byRank.size) throw new EngineError('Stockfish gave no answer for a position.');
    const ranked = [...byRank].sort(([a], [b]) => a - b).map(([, evaluation]) => evaluation);
    // If time runs out while the order is changing, one move can appear at two ranks.
    return ranked.filter(({ line }, i) => ranked.findIndex((other) => other.line[0] === line[0]) === i);
  }

  stop(): void {
    this.broken ??= new EngineError('Stopped.');
    this.fail(this.broken);
    this.port.terminate();
  }
}
