import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';
import type { Logger } from 'pino';
import type { MakeWeekInput, MakeWeekResult } from '@eat2goal/shared';
import { PLANNER_MAX_WAITING, PLANNER_TIME_LIMIT_MS } from '../../config/constants.js';
import { ApiError } from '../../middleware/errorHandler.js';

/** Starts the planner's thread: the compiled file in the production build, the source (with tsx) in dev and tests. */
export function startPlanWorker(): Worker {
  if (!import.meta.url.endsWith('.ts')) return new Worker(new URL('./planWorker.js', import.meta.url));
  const tsx = pathToFileURL(createRequire(import.meta.url).resolve('tsx')).href;
  return new Worker(new URL('./planWorker.ts', import.meta.url), { execArgv: ['--import', tsx] });
}

const busy = () => new ApiError(503, 'PLANNER_BUSY', 'Many people are making a plan right now. Please try again in a minute.');
const failed = () => new ApiError(503, 'PLANNER_FAILED', 'We could not make your plan. Nothing was changed. Please try again.');
const tooSlow = () => new ApiError(503, 'PLANNER_TIMEOUT', 'Making your plan took too long. Nothing was changed. Please try again.');

interface Job {
  input: MakeWeekInput;
  resolve: (result: MakeWeekResult) => void;
  reject: (err: ApiError) => void;
}

interface Options {
  logger: Logger;
  maxWaiting?: number;
  timeLimitMs?: number;
  /** Tests pass a worker that is slow or crashes. */
  startWorker?: () => Worker;
}

/** Makes one plan at a time in a worker thread. The others wait in a short line. Saves nothing. */
export class PlanRunner {
  private worker: Worker | null = null;
  private running: { job: Job; timer: NodeJS.Timeout; startedAt: number } | null = null;
  private readonly waiting: Job[] = [];
  private closed = false;

  constructor(private readonly options: Options) {}

  /** Throws an ApiError when the line is full, the worker crashes or the time is over. */
  run(input: MakeWeekInput): Promise<MakeWeekResult> {
    return new Promise((resolve, reject) => {
      if (this.closed) return reject(failed());
      if (this.running && this.waiting.length >= (this.options.maxWaiting ?? PLANNER_MAX_WAITING)) return reject(busy());
      this.waiting.push({ input, resolve, reject });
      this.next();
    });
  }

  /** Stops the thread. Plans that are not ready yet fail, and nothing is saved for them. */
  async close(): Promise<void> {
    this.closed = true;
    for (const job of this.waiting.splice(0)) job.reject(failed());
    const { worker } = this;
    this.worker = null;
    this.finish()?.reject(failed());
    await worker?.terminate();
  }

  private next(): void {
    if (this.running || this.closed) return;
    const job = this.waiting.shift();
    if (!job) return;
    // The time limit counts from here, not from the time in the line.
    const timer = setTimeout(() => this.replaceWorker(tooSlow()), this.options.timeLimitMs ?? PLANNER_TIME_LIMIT_MS);
    this.running = { job, timer, startedAt: Date.now() };
    try {
      this.worker ??= this.start();
      this.worker.postMessage(job.input);
    } catch {
      this.replaceWorker(failed());
    }
  }

  private start(): Worker {
    const worker = (this.options.startWorker ?? startPlanWorker)();
    // A worker that was replaced may still send something: that is not for the plan that runs now.
    const isCurrent = () => this.worker === worker;
    worker.on('message', ({ result }: { result?: MakeWeekResult }) => {
      if (!isCurrent()) return;
      if (!result) this.log('PLANNER_FAILED');
      const job = this.finish();
      if (result) job?.resolve(result);
      else job?.reject(failed());
      this.next();
    });
    worker.on('error', () => isCurrent() && this.replaceWorker(failed()));
    worker.on('exit', () => isCurrent() && this.replaceWorker(failed()));
    worker.unref(); // an idle planner does not keep the server alive
    return worker;
  }

  /** Crash or time limit: the next plan gets a new thread. */
  private replaceWorker(err: ApiError): void {
    this.log(err.code);
    const { worker } = this;
    this.worker = null;
    void worker?.terminate();
    this.finish()?.reject(err);
    this.next();
  }

  /** Takes the running plan off. */
  private finish(): Job | undefined {
    const { running } = this;
    this.running = null;
    clearTimeout(running?.timer);
    return running?.job;
  }

  /** The code and the time only. The input and the error text can tell what a user eats or is allergic to. */
  private log(code: string): void {
    const ms = this.running ? Date.now() - this.running.startedAt : 0;
    this.options.logger.error({ code, ms, waiting: this.waiting.length }, 'Planner stopped');
  }
}
