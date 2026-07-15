import PQueue from 'p-queue';
import { EventEmitter } from 'events';
import { createChildLogger } from '../logger/logger';
import { config } from '../config';
import { PrinterService } from '../printer/printer.service';
import { PrintJob, PrintResult, PrintJobStatus, PrintErrorCode } from '../types';

const log = createChildLogger('PrintQueue');

interface QueuedJob {
  job: PrintJob;
  attempts: number;
  status: PrintJobStatus;
  addedAt: number;
  lastAttemptAt?: number;
  result?: PrintResult;
}

export declare interface PrintQueue {
  on(event: 'printed', listener: (result: PrintResult) => void): this;
  on(event: 'failed', listener: (result: PrintResult) => void): this;
  on(event: 'queued', listener: (jobId: string) => void): this;
  emit(event: 'printed', result: PrintResult): boolean;
  emit(event: 'failed', result: PrintResult): boolean;
  emit(event: 'queued', jobId: string): boolean;
}

export class PrintQueue extends EventEmitter {
  private readonly queue: PQueue;
  private readonly jobs = new Map<string, QueuedJob>();
  private readonly maxRetries: number;
  private readonly timeoutMs: number;

  constructor(private readonly printerService: PrinterService) {
    super();

    this.maxRetries = config.printRetryAttempts;
    this.timeoutMs = config.printTimeoutMs;

    this.queue = new PQueue({
      concurrency: 1,
      timeout: this.timeoutMs,
      throwOnTimeout: true,
    });

    this.queue.on('idle', () => {
      log.debug('Print queue is idle', { processed: this.queue.size });
    });

    this.queue.on('error', (err: unknown) => {
      log.error('Queue internal error', { error: String(err) });
    });
  }

  /**
   * Adds a print job to the queue. Jobs with higher priority run first.
   * Priority is inverted: PQueue treats lower numbers as higher priority.
   */
  enqueue(job: PrintJob): void {
    if (this.jobs.has(job.id)) {
      log.warn('Duplicate job ID, skipping', { jobId: job.id });
      return;
    }

    const queued: QueuedJob = {
      job,
      attempts: 0,
      status: PrintJobStatus.PENDING,
      addedAt: Date.now(),
    };

    this.jobs.set(job.id, queued);
    this.emit('queued', job.id);

    log.info('Job enqueued', {
      jobId: job.id,
      orderNumber: job.receiptData.orderNumber,
      priority: job.priority,
      queueSize: this.size(),
    });

    // PQueue priority: higher job.priority value = runs sooner
    void this.queue.add(() => this.processWithRetry(job.id), {
      priority: job.priority,
    });
  }

  private async processWithRetry(jobId: string): Promise<void> {
    const entry = this.jobs.get(jobId);
    if (!entry) return;

    entry.status = PrintJobStatus.PRINTING;

    for (let attempt = 1; attempt <= this.maxRetries; attempt++) {
      entry.attempts = attempt;
      entry.lastAttemptAt = Date.now();

      if (attempt > 1) {
        entry.status = PrintJobStatus.RETRYING;
        const backoffMs = Math.min(1000 * 2 ** (attempt - 2), 10_000);
        log.info('Retrying print job', { jobId, attempt, backoffMs });
        await delay(backoffMs);
      }

      const result = await this.executeWithTimeout(entry.job);
      result.attempts = attempt;

      if (result.success) {
        entry.status = PrintJobStatus.DONE;
        entry.result = result;

        log.info('Print job succeeded', { jobId, attempt });
        this.emit('printed', result);
        this.cleanupJob(jobId);
        return;
      }

      const isRetryable = this.isRetryableError(result.errorCode);
      log.warn('Print attempt failed', {
        jobId,
        attempt,
        errorCode: result.errorCode,
        retryable: isRetryable,
      });

      if (!isRetryable || attempt === this.maxRetries) {
        entry.status = PrintJobStatus.FAILED;
        entry.result = result;

        log.error('Print job permanently failed', {
          jobId,
          totalAttempts: attempt,
          errorCode: result.errorCode,
          error: result.errorMessage,
        });

        this.emit('failed', result);
        this.cleanupJob(jobId);
        return;
      }
    }
  }

  private async executeWithTimeout(job: PrintJob): Promise<PrintResult> {
    return Promise.race([
      this.printerService.print(job),
      delay(this.timeoutMs).then(
        (): PrintResult => ({
          jobId: job.id,
          success: false,
          errorCode: PrintErrorCode.TIMEOUT,
          errorMessage: `Print job timed out after ${this.timeoutMs}ms`,
          attempts: 1,
        }),
      ),
    ]);
  }

  private isRetryableError(code?: PrintErrorCode): boolean {
    if (!code) return true;
    // Do not retry data/config errors — they will never succeed
    const nonRetryable: PrintErrorCode[] = [
      PrintErrorCode.NO_PRINTER,
      PrintErrorCode.INVALID_DATA,
      PrintErrorCode.ESC_POS_ERROR,
    ];
    return !nonRetryable.includes(code);
  }

  private cleanupJob(jobId: string): void {
    // Keep the entry for status queries for 60 seconds, then evict
    setTimeout(() => {
      this.jobs.delete(jobId);
    }, 60_000);
  }

  // ── Public inspection API ─────────────────────────────────────────────────

  size(): number {
    return this.queue.size + this.queue.pending;
  }

  isPending(): boolean {
    return this.queue.pending > 0;
  }

  getJobStatus(jobId: string): QueuedJob | undefined {
    return this.jobs.get(jobId);
  }

  getAllJobs(): QueuedJob[] {
    return Array.from(this.jobs.values());
  }

  async pause(): Promise<void> {
    this.queue.pause();
    log.info('Print queue paused');
  }

  resume(): void {
    this.queue.start();
    log.info('Print queue resumed');
  }

  async waitForIdle(): Promise<void> {
    await this.queue.onIdle();
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
