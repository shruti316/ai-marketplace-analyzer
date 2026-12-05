/**
 * Resource-Aware Admission & Concurrency Control for Local Python/ONNX Workers (Milestone 4.4).
 *
 * Ensures MuRIL INT8 (238.4 MB), CLIP ViT-B/32 INT8 (95.8 MB), and RapidOCR ONNX (~155 MB RSS)
 * do not spawn concurrently and exhaust memory on strictly ₹0 CPU infrastructure.
 */

export type WorkerModality = 'MURIL' | 'CLIP' | 'OCR';

export interface AdmissionLease {
  modality: WorkerModality;
  queueWaitMs: number;
  release: () => void;
}

export class AdmissionControlError extends Error {
  public readonly code: 'BUSY' | 'TIMEOUT';
  public readonly queueWaitMs: number;

  constructor(code: 'BUSY' | 'TIMEOUT', message: string, queueWaitMs: number = 0) {
    super(message);
    this.name = 'AdmissionControlError';
    this.code = code;
    this.queueWaitMs = queueWaitMs;
  }
}

export class MLWorkerAdmissionController {
  private maxConcurrent = 1;
  private maxQueueDepth = 2;
  private maxQueueWaitMs = 4000;

  private activeCount = 0;
  private waitQueue: Array<{
    modality: WorkerModality;
    enqueuedAt: number;
    timer: NodeJS.Timeout;
    resolve: (lease: AdmissionLease) => void;
    reject: (err: AdmissionControlError) => void;
  }> = [];

  private totalAcquired = 0;
  private rejectedBusyCount = 0;
  private timedOutWaitCount = 0;
  private maxWaitObservedMs = 0;

  public configure(opts: { maxConcurrent?: number; maxQueueDepth?: number; maxQueueWaitMs?: number }) {
    if (typeof opts.maxConcurrent === 'number' && opts.maxConcurrent >= 1) this.maxConcurrent = opts.maxConcurrent;
    if (typeof opts.maxQueueDepth === 'number' && opts.maxQueueDepth >= 0) this.maxQueueDepth = opts.maxQueueDepth;
    if (typeof opts.maxQueueWaitMs === 'number' && opts.maxQueueWaitMs >= 50) this.maxQueueWaitMs = opts.maxQueueWaitMs;
  }

  public getStats() {
    return {
      maxConcurrent: this.maxConcurrent,
      maxQueueDepth: this.maxQueueDepth,
      maxQueueWaitMs: this.maxQueueWaitMs,
      activeCount: this.activeCount,
      waitingCount: this.waitQueue.length,
      totalAcquired: this.totalAcquired,
      rejectedBusyCount: this.rejectedBusyCount,
      timedOutWaitCount: this.timedOutWaitCount,
      maxWaitObservedMs: this.maxWaitObservedMs,
    };
  }

  public acquire(modality: WorkerModality, customWaitMs?: number): Promise<AdmissionLease> {
    if (this.activeCount < this.maxConcurrent) {
      this.activeCount += 1;
      this.totalAcquired += 1;
      return Promise.resolve(this.createLease(modality, 0));
    }

    if (this.waitQueue.length >= this.maxQueueDepth) {
      this.rejectedBusyCount += 1;
      return Promise.reject(
        new AdmissionControlError(
          'BUSY',
          `WORKER_POOL_BUSY: ${this.activeCount} active and ${this.waitQueue.length} queued (${modality})`,
          0
        )
      );
    }

    const waitBudget = typeof customWaitMs === 'number' ? customWaitMs : this.maxQueueWaitMs;
    const enqueuedAt = Date.now();

    return new Promise<AdmissionLease>((resolve, reject) => {
      const entry = {
        modality,
        enqueuedAt,
        timer: setTimeout(() => {
          const idx = this.waitQueue.indexOf(entry);
          if (idx !== -1) {
            this.waitQueue.splice(idx, 1);
          }
          const waited = Date.now() - enqueuedAt;
          this.timedOutWaitCount += 1;
          this.maxWaitObservedMs = Math.max(this.maxWaitObservedMs, waited);
          reject(
            new AdmissionControlError(
              'TIMEOUT',
              `WORKER_QUEUE_TIMEOUT: Exceeded ${waitBudget}ms waiting for heavy ML worker (${modality})`,
              waited
            )
          );
        }, waitBudget),
        resolve,
        reject,
      };
      this.waitQueue.push(entry);
    });
  }

  private createLease(modality: WorkerModality, queueWaitMs: number): AdmissionLease {
    let released = false;
    return {
      modality,
      queueWaitMs,
      release: () => {
        if (released) return;
        released = true;
        this.activeCount = Math.max(0, this.activeCount - 1);
        this.dispatchNext();
      },
    };
  }

  private dispatchNext() {
    while (this.activeCount < this.maxConcurrent && this.waitQueue.length > 0) {
      const next = this.waitQueue.shift()!;
      clearTimeout(next.timer);
      const waited = Date.now() - next.enqueuedAt;
      this.maxWaitObservedMs = Math.max(this.maxWaitObservedMs, waited);
      this.activeCount += 1;
      this.totalAcquired += 1;
      next.resolve(this.createLease(next.modality, waited));
    }
  }
}

export const mlWorkerAdmission = new MLWorkerAdmissionController();
