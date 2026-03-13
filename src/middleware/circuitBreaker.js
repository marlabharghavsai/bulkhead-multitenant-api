'use strict';

/**
 * Circuit Breaker — per-tier state machine.
 *
 * States: CLOSED (normal) → OPEN (failing, fast-fail) → HALF_OPEN (probing)
 *
 * Transitions:
 *  CLOSED  → OPEN      after `failureThreshold` consecutive failures
 *  OPEN    → HALF_OPEN after `timeoutMs` milliseconds
 *  HALF_OPEN → CLOSED  if the probe succeeds
 *  HALF_OPEN → OPEN    if the probe fails
 */

const STATES = { CLOSED: 'CLOSED', OPEN: 'OPEN', HALF_OPEN: 'HALF_OPEN' };

class CircuitBreaker {
  /**
   * @param {object} opts
   * @param {number} opts.failureThreshold
   * @param {number} opts.timeoutMs
   */
  constructor({ failureThreshold, timeoutMs }) {
    this.failureThreshold = failureThreshold;
    this.timeoutMs        = timeoutMs;

    this.state        = STATES.CLOSED;
    this.failures     = 0;
    this.lastOpenedAt = null;
  }

  /** True when requests should be rejected immediately. */
  isOpen() {
    if (this.state === STATES.OPEN) {
      if (Date.now() - this.lastOpenedAt >= this.timeoutMs) {
        this.state = STATES.HALF_OPEN;
        return false; // allow the probe through
      }
      return true;
    }
    return false;
  }

  /** Record a successful operation. */
  recordSuccess() {
    this.failures = 0;
    this.state    = STATES.CLOSED;
  }

  /** Record a failed operation. */
  recordFailure() {
    this.failures++;
    if (this.state === STATES.HALF_OPEN || this.failures >= this.failureThreshold) {
      this.state        = STATES.OPEN;
      this.lastOpenedAt = Date.now();
    }
  }

  /** Serializable metrics snapshot. */
  getMetrics() {
    return {
      state:    this.state,
      failures: this.failures,
    };
  }
}

module.exports = { CircuitBreaker, STATES };
