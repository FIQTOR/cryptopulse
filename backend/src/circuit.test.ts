import { describe, expect, it } from 'vitest';
import { CircuitBreaker } from './circuit.js';

describe('CircuitBreaker', () => {
  it('opens after the failure threshold and blocks calls', () => {
    const b = new CircuitBreaker('test', 2, 1000);
    expect(b.allow()).toBe(true);

    b.failure(new Error('boom'));
    expect(b.allow()).toBe(true);

    b.failure(new Error('boom again'));
    expect(b.allow()).toBe(false);
    const snap = b.snapshot();
    expect(snap.state).toBe('open');
    expect(snap.failures).toBe(2);
    expect(snap.retryInMs).toBeGreaterThan(0);
  });

  it('lets a single probe through after the cooldown and closes on success', () => {
    const b = new CircuitBreaker('probe', 1, 500);
    b.failure(new Error('down'));
    expect(b.allow()).toBe(false);

    expect(b.allow(Date.now() + 600)).toBe(true);
    expect(b.snapshot().state).toBe('half-open');

    b.success();
    expect(b.allow()).toBe(true);
    expect(b.snapshot().state).toBe('closed');
  });

  it('reopens immediately when the half-open probe fails', () => {
    const b = new CircuitBreaker('reopen', 1, 100);
    b.failure(new Error('down'));
    expect(b.allow(Date.now() + 200)).toBe(true);
    b.failure(new Error('still down'));
    expect(b.allow()).toBe(false);
    expect(b.snapshot().state).toBe('open');
  });
});
