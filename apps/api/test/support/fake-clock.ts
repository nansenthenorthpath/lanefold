import { Clock } from '../../src/common/clock';

export class FakeClock extends Clock {
  private current: Date;

  constructor(start: Date = new Date()) {
    super();
    this.current = start;
  }

  now(): Date {
    return new Date(this.current);
  }

  advanceMinutes(minutes: number): void {
    this.current = new Date(this.current.getTime() + minutes * 60_000);
  }

  set(date: Date): void {
    this.current = date;
  }
}
