import { EventGate } from './event-gate';

describe('EventGate', () => {
  it('runs work at once when nothing holds it', () => {
    const gate = new EventGate();
    const seen: number[] = [];
    gate.run(() => seen.push(1));
    expect(seen).toEqual([1]);
  });

  it('keeps work back while held and releases it in order', () => {
    const gate = new EventGate();
    const seen: number[] = [];
    gate.hold();
    gate.run(() => seen.push(1));
    gate.run(() => seen.push(2));
    expect(seen).toEqual([]);
    expect(gate.queued).toBe(2);
    gate.release();
    expect(seen).toEqual([1, 2]);
  });

  it('waits for every hold before releasing', () => {
    const gate = new EventGate();
    const seen: number[] = [];
    gate.hold();
    gate.hold();
    gate.run(() => seen.push(1));
    gate.release();
    expect(seen).toEqual([]);
    gate.release();
    expect(seen).toEqual([1]);
  });

  it('does not go below zero holds', () => {
    const gate = new EventGate();
    gate.release();
    const seen: number[] = [];
    gate.run(() => seen.push(1));
    expect(seen).toEqual([1]);
  });
});
