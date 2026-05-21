'use strict';

// Per (connectorId, currency) sliding-window success-rate tracker.
// Backed by a plain array per key; events older than windowMs are evicted lazily on read.
// For production we'd swap this for Redis sorted sets keyed by (connector, currency).
class SuccessRateTracker {
  constructor({ windowMinutes = 5, minSamples = 20, now = () => Date.now() } = {}) {
    this.windowMs = windowMinutes * 60 * 1000;
    this.minSamples = minSamples;
    this.now = now;
    this.events = new Map(); // key -> [{ ts, ok }]
  }

  _key(connectorId, currency) {
    return `${connectorId}|${currency.toUpperCase()}`;
  }

  record(connectorId, currency, ok) {
    const k = this._key(connectorId, currency);
    if (!this.events.has(k)) this.events.set(k, []);
    this.events.get(k).push({ ts: this.now(), ok: !!ok });
  }

  // Returns { rate: 0..1, samples, sufficient }.
  // `sufficient=false` means we have < minSamples observations in the window — the caller
  // (router) treats this as "assume healthy" so we don't black-hole new/quiet connectors.
  rate(connectorId, currency) {
    const k = this._key(connectorId, currency);
    const arr = this.events.get(k);
    if (!arr || arr.length === 0) {
      return { rate: 1, samples: 0, sufficient: false };
    }
    const cutoff = this.now() - this.windowMs;
    // Evict expired (in-place, from the front)
    let i = 0;
    while (i < arr.length && arr[i].ts < cutoff) i += 1;
    if (i > 0) arr.splice(0, i);
    if (arr.length === 0) {
      return { rate: 1, samples: 0, sufficient: false };
    }
    const ok = arr.reduce((acc, e) => acc + (e.ok ? 1 : 0), 0);
    return {
      rate: ok / arr.length,
      samples: arr.length,
      sufficient: arr.length >= this.minSamples,
    };
  }

  // Seed historical observations for a connector. Used at boot to make the demo
  // deterministic (without pre-seeded data the first request has no history and
  // the floor filter does nothing).
  // Accepts both shapes for ergonomics in tests:
  //   tracker.seed(id, cur, samples, successes)
  //   tracker.seed(id, cur, { samples, successes })
  seed(connectorId, currency, samplesOrOpts, maybeSuccesses) {
    let samples;
    let successes;
    if (typeof samplesOrOpts === 'object' && samplesOrOpts !== null) {
      ({ samples, successes } = samplesOrOpts);
    } else {
      samples = samplesOrOpts;
      successes = maybeSuccesses;
    }
    if (!Number.isFinite(samples) || samples <= 0) return;
    if (!Number.isFinite(successes)) successes = samples;
    const k = this._key(connectorId, currency);
    if (!this.events.has(k)) this.events.set(k, []);
    const list = this.events.get(k);
    // Spread synthetic events evenly across the window so eviction doesn't drop them on tick 1
    const start = this.now() - this.windowMs + 1000;
    const step = (this.windowMs - 2000) / Math.max(samples, 1);
    for (let i = 0; i < samples; i += 1) {
      list.push({ ts: start + i * step, ok: i < successes });
    }
  }
}

module.exports = { SuccessRateTracker };
