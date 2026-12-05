interface Job {
  start(): Promise<void>;
  cancel(): void;
}

// One RT borrower. Alternate lanes under contention so neither handshakes
// nor lease reconciliation can monopolize the existing database pool.
export class RealtimeWork {
  private readonly admissions: Job[] = [];
  private readonly maintenance: Job[] = [];
  private pending?: Promise<void>;
  private stopped = false;
  private lastWasAdmission = false;

  submit<T>(lane: 'admission' | 'maintenance', operation: () => Promise<T>) {
    return new Promise<T | undefined>((resolve, reject) => {
      if (this.stopped) {
        resolve(undefined);
        return;
      }
      const queue = lane === 'admission' ? this.admissions : this.maintenance;
      queue.push({
        start: async () => {
          try {
            resolve(await operation());
          } catch (error) {
            reject(error);
          }
        },
        cancel: () => resolve(undefined),
      });
      this.pump();
    });
  }

  private pump() {
    if (this.stopped || this.pending) return;
    const first = this.lastWasAdmission ? this.maintenance : this.admissions;
    const second = this.lastWasAdmission ? this.admissions : this.maintenance;
    const job = first.shift();
    const next = job ?? second.shift();
    if (!next) return;
    this.lastWasAdmission = job
      ? first === this.admissions
      : second === this.admissions;
    this.pending = Promise.resolve()
      .then(() => {
        if (this.stopped) next.cancel();
        else return next.start();
      })
      .finally(() => {
        this.pending = undefined;
        this.pump();
      });
  }

  stop() {
    this.stopped = true;
    for (const job of [...this.admissions, ...this.maintenance]) job.cancel();
    this.admissions.length = 0;
    this.maintenance.length = 0;
    return this.pending;
  }
}
