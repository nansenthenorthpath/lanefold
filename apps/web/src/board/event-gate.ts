export class EventGate {
  private holds = 0;
  private queue: (() => void)[] = [];

  run(work: () => void): void {
    if (this.holds > 0) this.queue.push(work);
    else work();
  }

  hold(): void {
    this.holds += 1;
  }

  release(): void {
    this.holds = Math.max(0, this.holds - 1);
    if (this.holds > 0) return;
    const pending = this.queue;
    this.queue = [];
    pending.forEach((work) => work());
  }

  get queued(): number {
    return this.queue.length;
  }
}
