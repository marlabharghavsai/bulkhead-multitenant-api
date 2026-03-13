'use strict';

const { CircuitBreaker, STATES } = require('../src/middleware/circuitBreaker');

describe('CircuitBreaker', () => {
  let cb;

  beforeEach(() => {
    cb = new CircuitBreaker({ failureThreshold: 3, timeoutMs: 1000 });
  });

  it('starts in CLOSED state', () => {
    expect(cb.getMetrics().state).toBe(STATES.CLOSED);
    expect(cb.isOpen()).toBe(false);
  });

  it('transitions to OPEN after threshold failures', () => {
    cb.recordFailure();
    cb.recordFailure();
    expect(cb.isOpen()).toBe(false); // still 2 failures
    cb.recordFailure();
    expect(cb.getMetrics().state).toBe(STATES.OPEN);
    expect(cb.isOpen()).toBe(true);
  });

  it('resets failures on success', () => {
    cb.recordFailure();
    cb.recordFailure();
    cb.recordSuccess();
    expect(cb.getMetrics().failures).toBe(0);
    expect(cb.getMetrics().state).toBe(STATES.CLOSED);
  });

  it('transitions to HALF_OPEN after timeout', async () => {
    cb = new CircuitBreaker({ failureThreshold: 1, timeoutMs: 50 });
    cb.recordFailure();
    expect(cb.getMetrics().state).toBe(STATES.OPEN);

    await new Promise((r) => setTimeout(r, 60));
    expect(cb.isOpen()).toBe(false); // should be HALF_OPEN now
    expect(cb.getMetrics().state).toBe(STATES.HALF_OPEN);
  });

  it('returns to CLOSED from HALF_OPEN on success', async () => {
    cb = new CircuitBreaker({ failureThreshold: 1, timeoutMs: 50 });
    cb.recordFailure();
    await new Promise((r) => setTimeout(r, 60));
    cb.isOpen(); // triggers HALF_OPEN
    cb.recordSuccess();
    expect(cb.getMetrics().state).toBe(STATES.CLOSED);
  });
});
