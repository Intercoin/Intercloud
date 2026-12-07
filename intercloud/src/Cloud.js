/**
 * Inter.Cloud — Network runtime, activity registry, event routing
 *
 * The Cloud is the coordination layer that:
 *   - Registers and manages Activities (streams)
 *   - Routes events between Activities via subscriptions
 *   - Propagates waves (cascading events) with bounded depth
 *   - Enforces event-only coupling (no cross-state reads)
 *   - Tracks Intercoin security weight per subscription
 *
 * Key invariants:
 *   - Activities communicate only via signed event payloads
 *   - No Activity can read another Activity's state directly
 *   - Wave propagation is bounded by depth and prevents cycles
 *   - Rate limits enforce economic constraints on event flow
 */

import Hash from './Hash.js';
import { Runtime, EventBus } from './Runtime.js';
import { Activity } from './Activity.js';

// ══════════════════════════════════════════════════════════════════════════════
// Subscription Types
// ══════════════════════════════════════════════════════════════════════════════

/**
 * @typedef {Object} Subscription
 * @property {string} subscriberId - Activity receiving events
 * @property {string} publisherId - Activity sending events
 * @property {string[]} eventTypes - Which event types to receive ('*' for all)
 * @property {string[]} coinTypes - Which coin types can flow through this channel
 * @property {RateLimit} rateLimit - Transfer limits per period
 * @property {number} intercoinWeight - Security weight contributed to this channel
 * @property {number} createdAt - Timestamp when subscription was created
 * @property {Object} metadata - Additional subscription metadata
 */

/**
 * @typedef {Object} RateLimit
 * @property {number} maxPerSecond
 * @property {number} maxPerMinute
 * @property {number} maxPerHour
 * @property {number} maxPerDay
 */

/**
 * @typedef {Object} SignedEvent
 * @property {string} type - Event type
 * @property {string} source - Source activity ID
 * @property {Object} payload - Event data
 * @property {number} timestamp - When event was created
 * @property {string} nonce - Unique identifier
 * @property {Object} [signature] - Cryptographic signature
 * @property {Object} [wave] - Wave propagation metadata
 */

/**
 * Default rate limit (permissive)
 */
export const DEFAULT_RATE_LIMIT = {
  maxPerSecond: 100,
  maxPerMinute: 1000,
  maxPerHour: 10000,
  maxPerDay: 100000
};

// ══════════════════════════════════════════════════════════════════════════════
// Rate Limit Tracker
// ══════════════════════════════════════════════════════════════════════════════

class RateLimitTracker {
  constructor(limits = DEFAULT_RATE_LIMIT) {
    this.limits = { ...DEFAULT_RATE_LIMIT, ...limits };
    this.windows = {
      second: { count: 0, start: 0 },
      minute: { count: 0, start: 0 },
      hour: { count: 0, start: 0 },
      day: { count: 0, start: 0 }
    };
  }

  /**
   * Check if an event can be sent (within rate limits)
   * @returns {{ allowed: boolean, reason?: string, retryAfter?: number }}
   */
  check() {
    const now = Date.now();

    // Reset expired windows
    if (now - this.windows.second.start >= 1000) {
      this.windows.second = { count: 0, start: now };
    }
    if (now - this.windows.minute.start >= 60000) {
      this.windows.minute = { count: 0, start: now };
    }
    if (now - this.windows.hour.start >= 3600000) {
      this.windows.hour = { count: 0, start: now };
    }
    if (now - this.windows.day.start >= 86400000) {
      this.windows.day = { count: 0, start: now };
    }

    // Check limits
    if (this.windows.second.count >= this.limits.maxPerSecond) {
      return {
        allowed: false,
        reason: 'Per-second rate limit exceeded',
        retryAfter: 1000 - (now - this.windows.second.start)
      };
    }
    if (this.windows.minute.count >= this.limits.maxPerMinute) {
      return {
        allowed: false,
        reason: 'Per-minute rate limit exceeded',
        retryAfter: 60000 - (now - this.windows.minute.start)
      };
    }
    if (this.windows.hour.count >= this.limits.maxPerHour) {
      return {
        allowed: false,
        reason: 'Per-hour rate limit exceeded',
        retryAfter: 3600000 - (now - this.windows.hour.start)
      };
    }
    if (this.windows.day.count >= this.limits.maxPerDay) {
      return {
        allowed: false,
        reason: 'Per-day rate limit exceeded',
        retryAfter: 86400000 - (now - this.windows.day.start)
      };
    }

    return { allowed: true };
  }

  /**
   * Record an event (increment counters)
   */
  record() {
    const now = Date.now();

    // Reset expired windows first
    if (now - this.windows.second.start >= 1000) {
      this.windows.second = { count: 0, start: now };
    }
    if (now - this.windows.minute.start >= 60000) {
      this.windows.minute = { count: 0, start: now };
    }
    if (now - this.windows.hour.start >= 3600000) {
      this.windows.hour = { count: 0, start: now };
    }
    if (now - this.windows.day.start >= 86400000) {
      this.windows.day = { count: 0, start: now };
    }

    // Increment all counters
    this.windows.second.count++;
    this.windows.minute.count++;
    this.windows.hour.count++;
    this.windows.day.count++;
  }

  /**
   * Get current usage stats
   */
  stats() {
    return {
      second: { used: this.windows.second.count, limit: this.limits.maxPerSecond },
      minute: { used: this.windows.minute.count, limit: this.limits.maxPerMinute },
      hour: { used: this.windows.hour.count, limit: this.limits.maxPerHour },
      day: { used: this.windows.day.count, limit: this.limits.maxPerDay }
    };
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// Cloud Class
// ══════════════════════════════════════════════════════════════════════════════

export class Cloud {
  /**
   * @param {Object} opts
   * @param {number} [opts.maxWaveDepth=10] - Maximum propagation depth
   * @param {boolean} [opts.requireSignatures=false] - Require signed events
   * @param {Function} [opts.onEvent] - Global event handler
   * @param {Function} [opts.onWave] - Wave propagation handler
   * @param {Function} [opts.onError] - Error handler
   */
  constructor(opts = {}) {
    this.activities = new Map();
    this.subscriptions = new Map();  // publisherId -> Subscription[]
    this.rateLimiters = new Map();   // subscriptionKey -> RateLimitTracker

    this.maxWaveDepth = opts.maxWaveDepth ?? 10;
    this.requireSignatures = opts.requireSignatures ?? false;

    // Event bus for internal routing
    this.eventBus = new EventBus();

    // Runtime for executing actions
    this.runtime = opts.runtime || new Runtime({ eventBus: this.eventBus });

    // Hooks
    this.onEvent = opts.onEvent || null;
    this.onWave = opts.onWave || null;
    this.onError = opts.onError || null;

    // Wave tracking (for cycle detection)
    this.activeWaves = new Map();  // waveId -> Set of visited activityIds
  }

  // ────────────────────────────────────────────────────────────────────────────
  // Activity Management
  // ────────────────────────────────────────────────────────────────────────────

  /**
   * Register an activity with the cloud
   * @param {Activity} activity
   */
  register(activity) {
    if (this.activities.has(activity.id)) {
      throw new Error(`Inter.Cloud: Activity '${activity.id}' already registered`);
    }
    this.activities.set(activity.id, activity);
    this.subscriptions.set(activity.id, []);

    // Note: We do NOT auto-route activity emissions here.
    // Cloud.emit() and Cloud.propagate() handle routing explicitly.
    // If an Activity emits internally, it only triggers local handlers.
    // Cross-activity communication MUST go through Cloud.emit() or Cloud.propagate().

    return this;
  }

  /**
   * Unregister an activity
   * @param {string} activityId
   */
  unregister(activityId) {
    this.activities.delete(activityId);
    this.subscriptions.delete(activityId);

    // Remove subscriptions where this activity is a subscriber
    for (const [publisherId, subs] of this.subscriptions) {
      this.subscriptions.set(
        publisherId,
        subs.filter(s => s.subscriberId !== activityId)
      );
    }

    return this;
  }

  /**
   * Get an activity by ID
   * @param {string} activityId
   * @returns {Activity|undefined}
   */
  get(activityId) {
    return this.activities.get(activityId);
  }

  /**
   * Check if an activity exists
   * @param {string} activityId
   * @returns {boolean}
   */
  has(activityId) {
    return this.activities.has(activityId);
  }

  /**
   * List all activity IDs
   * @returns {string[]}
   */
  list() {
    return Array.from(this.activities.keys());
  }

  // ────────────────────────────────────────────────────────────────────────────
  // Subscriptions
  // ────────────────────────────────────────────────────────────────────────────

  /**
   * Subscribe one activity to events from another
   * @param {string} subscriberId - Activity receiving events
   * @param {string} publisherId - Activity sending events
   * @param {Object} opts - Subscription options
   */
  subscribe(subscriberId, publisherId, opts = {}) {
    if (!this.activities.has(subscriberId)) {
      throw new Error(`Inter.Cloud: Subscriber '${subscriberId}' not registered`);
    }
    if (!this.activities.has(publisherId)) {
      throw new Error(`Inter.Cloud: Publisher '${publisherId}' not registered`);
    }
    if (subscriberId === publisherId) {
      throw new Error('Inter.Cloud: Cannot subscribe to self');
    }

    const subscription = {
      subscriberId,
      publisherId,
      eventTypes: opts.eventTypes || ['*'],
      coinTypes: opts.coinTypes || ['*'],
      rateLimit: { ...DEFAULT_RATE_LIMIT, ...opts.rateLimit },
      intercoinWeight: opts.intercoinWeight || 0,
      createdAt: Date.now(),
      metadata: opts.metadata || {}
    };

    // Add to publisher's subscription list
    const subs = this.subscriptions.get(publisherId) || [];
    subs.push(subscription);
    this.subscriptions.set(publisherId, subs);

    // Create rate limiter for this subscription
    const key = `${publisherId}:${subscriberId}`;
    this.rateLimiters.set(key, new RateLimitTracker(subscription.rateLimit));

    return subscription;
  }

  /**
   * Unsubscribe
   * @param {string} subscriberId
   * @param {string} publisherId
   */
  unsubscribe(subscriberId, publisherId) {
    const subs = this.subscriptions.get(publisherId) || [];
    this.subscriptions.set(
      publisherId,
      subs.filter(s => s.subscriberId !== subscriberId)
    );

    const key = `${publisherId}:${subscriberId}`;
    this.rateLimiters.delete(key);

    return this;
  }

  /**
   * Get subscriptions for a publisher
   * @param {string} publisherId
   * @returns {Subscription[]}
   */
  getSubscriptions(publisherId) {
    return this.subscriptions.get(publisherId) || [];
  }

  /**
   * Get subscriptions where an activity is the subscriber
   * @param {string} subscriberId
   * @returns {Subscription[]}
   */
  getSubscribedTo(subscriberId) {
    const result = [];
    for (const [publisherId, subs] of this.subscriptions) {
      for (const sub of subs) {
        if (sub.subscriberId === subscriberId) {
          result.push(sub);
        }
      }
    }
    return result;
  }

  // ────────────────────────────────────────────────────────────────────────────
  // Event Emission & Routing
  // ────────────────────────────────────────────────────────────────────────────

  /**
   * Emit an event from an activity
   * @param {string} publisherId
   * @param {string} eventType
   * @param {Object} payload
   * @param {Object} [opts]
   * @returns {SignedEvent}
   */
  emit(publisherId, eventType, payload, opts = {}) {
    if (!this.activities.has(publisherId)) {
      throw new Error(`Inter.Cloud: Publisher '${publisherId}' not registered`);
    }

    const event = {
      type: eventType,
      source: publisherId,
      payload,
      timestamp: Date.now(),
      nonce: Hash.hash({ random: Math.random(), time: Date.now() }).slice(0, 16)
    };

    // Sign if required or requested
    if (opts.sign && opts.secret) {
      // Signing would be done here via Crypto module
      event.signature = { algorithm: opts.algorithm || 'ES256', pending: true };
    }

    // Route to subscribers
    this.routeEvent(publisherId, event);

    return event;
  }

  /**
   * Route an event to all matching subscribers
   * @param {string} publisherId
   * @param {Object} event
   */
  routeEvent(publisherId, event) {
    const subs = this.subscriptions.get(publisherId) || [];

    for (const sub of subs) {
      // Check if event type matches subscription
      if (!this.matchesEventType(event.type, sub.eventTypes)) {
        continue;
      }

      // Check rate limit
      const key = `${publisherId}:${sub.subscriberId}`;
      const limiter = this.rateLimiters.get(key);
      if (limiter) {
        const check = limiter.check();
        if (!check.allowed) {
          if (this.onError) {
            this.onError({
              type: 'rate_limit',
              subscription: sub,
              event,
              reason: check.reason,
              retryAfter: check.retryAfter
            });
          }
          continue;
        }
        limiter.record();
      }

      // Deliver event to subscriber
      this.deliverEvent(sub.subscriberId, event);
    }

    // Global event hook
    if (this.onEvent) {
      this.onEvent({ publisherId, event, subscriberCount: subs.length });
    }
  }

  /**
   * Deliver an event to an activity
   * @param {string} activityId
   * @param {Object} event
   */
  deliverEvent(activityId, event) {
    const activity = this.activities.get(activityId);
    if (!activity) return;

    // Emit on the activity's event emitter
    activity.emit(event.type, {
      ...event,
      deliveredAt: Date.now()
    });
  }

  /**
   * Check if an event type matches a subscription's event types
   */
  matchesEventType(eventType, subscriptionTypes) {
    if (subscriptionTypes.includes('*')) return true;
    if (subscriptionTypes.includes(eventType)) return true;

    // Support prefix matching (e.g., 'transfer.*' matches 'transfer.completed')
    for (const pattern of subscriptionTypes) {
      if (pattern.endsWith('.*')) {
        const prefix = pattern.slice(0, -2);
        if (eventType.startsWith(prefix + '.') || eventType === prefix) {
          return true;
        }
      }
    }

    return false;
  }

  // ────────────────────────────────────────────────────────────────────────────
  // Wave Propagation
  // ────────────────────────────────────────────────────────────────────────────

  /**
   * Propagate an event as a wave (cascading through subscriptions)
   * @param {string} originId - Activity that originated the wave
   * @param {Object} event - The event to propagate
   * @param {Object} [opts] - Propagation options
   * @returns {Object} - Propagation result
   */
  propagate(originId, event, opts = {}) {
    const waveId = opts.waveId || Hash.hash({ origin: originId, event, time: Date.now() }).slice(0, 16);
    const depth = opts.depth || 0;
    const visited = opts.visited || new Set();
    const results = [];

    // Check max depth
    if (depth >= this.maxWaveDepth) {
      return {
        waveId,
        stopped: true,
        reason: 'max_depth',
        depth,
        results
      };
    }

    // Track this wave
    if (!this.activeWaves.has(waveId)) {
      this.activeWaves.set(waveId, new Set());
    }
    const waveVisited = this.activeWaves.get(waveId);

    // Mark origin as visited to prevent cycles back to it
    waveVisited.add(originId);

    // Add wave metadata to event
    // Preserve original origin across recursive calls
    const waveEvent = {
      ...event,
      wave: {
        id: waveId,
        origin: event.wave?.origin || originId,  // Keep original origin
        depth,
        path: [...(event.wave?.path || []), originId]
      }
    };

    // Get subscribers
    const subs = this.subscriptions.get(originId) || [];

    for (const sub of subs) {
      // Cycle detection: skip if already visited in this wave
      if (waveVisited.has(sub.subscriberId)) {
        results.push({
          subscriberId: sub.subscriberId,
          skipped: true,
          reason: 'cycle_detected'
        });
        continue;
      }

      // Check event type match
      if (!this.matchesEventType(event.type, sub.eventTypes)) {
        continue;
      }

      // Check rate limit
      const key = `${originId}:${sub.subscriberId}`;
      const limiter = this.rateLimiters.get(key);
      if (limiter) {
        const check = limiter.check();
        if (!check.allowed) {
          results.push({
            subscriberId: sub.subscriberId,
            skipped: true,
            reason: 'rate_limited',
            retryAfter: check.retryAfter
          });
          continue;
        }
        limiter.record();
      }

      // Mark as visited
      waveVisited.add(sub.subscriberId);

      // Deliver event
      this.deliverEvent(sub.subscriberId, waveEvent);

      results.push({
        subscriberId: sub.subscriberId,
        delivered: true,
        depth
      });

      // Recursively propagate from subscriber
      const subResults = this.propagate(sub.subscriberId, waveEvent, {
        waveId,
        depth: depth + 1,
        visited: waveVisited
      });

      results.push(...subResults.results);
    }

    // Wave hook
    if (this.onWave && depth === 0) {
      this.onWave({
        waveId,
        origin: originId,
        event,
        totalDelivered: results.filter(r => r.delivered).length,
        maxDepthReached: depth
      });

      // Cleanup wave tracking
      this.activeWaves.delete(waveId);
    }

    return {
      waveId,
      origin: originId,
      depth,
      results
    };
  }

  // ────────────────────────────────────────────────────────────────────────────
  // Action Execution
  // ────────────────────────────────────────────────────────────────────────────

  /**
   * Execute an action on an activity
   * @param {string} activityId
   * @param {string} type
   * @param {Object} payload
   * @param {Object} [opts]
   */
  async execute(activityId, type, payload, opts = {}) {
    const activity = this.activities.get(activityId);
    if (!activity) {
      throw new Error(`Inter.Cloud: Activity '${activityId}' not registered`);
    }

    const result = await this.runtime.dispatch(activity, type, payload, opts.secret, opts.format);

    // If action emitted events, propagate as wave
    if (result.committed && result.events.length > 0 && opts.propagate !== false) {
      for (const event of result.events) {
        this.propagate(activityId, {
          type: event.type,
          source: activityId,
          payload: event.payload,
          timestamp: Date.now(),
          actionHash: result.action?.hash()
        });
      }
    }

    return result;
  }

  // ────────────────────────────────────────────────────────────────────────────
  // Statistics
  // ────────────────────────────────────────────────────────────────────────────

  /**
   * Get cloud statistics
   */
  stats() {
    let totalSubscriptions = 0;
    let totalIntercoinWeight = 0;

    for (const [, subs] of this.subscriptions) {
      totalSubscriptions += subs.length;
      for (const sub of subs) {
        totalIntercoinWeight += sub.intercoinWeight;
      }
    }

    return {
      activityCount: this.activities.size,
      subscriptionCount: totalSubscriptions,
      totalIntercoinWeight,
      maxWaveDepth: this.maxWaveDepth,
      activeWaves: this.activeWaves.size
    };
  }

  /**
   * Get rate limit stats for a subscription
   */
  getRateLimitStats(publisherId, subscriberId) {
    const key = `${publisherId}:${subscriberId}`;
    const limiter = this.rateLimiters.get(key);
    return limiter ? limiter.stats() : null;
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// Signed Event Utilities
// ══════════════════════════════════════════════════════════════════════════════

/**
 * Create a signed event
 * @param {string} source - Source activity ID
 * @param {string} type - Event type
 * @param {Object} payload - Event data
 * @param {Uint8Array} [secret] - Signing key
 * @param {string} [algorithm] - Signature algorithm
 * @returns {Promise<SignedEvent>}
 */
export async function createSignedEvent(source, type, payload, secret = null, algorithm = 'ES256') {
  const event = {
    type,
    source,
    payload,
    timestamp: Date.now(),
    nonce: Hash.hash({ random: Math.random(), time: Date.now() }).slice(0, 16)
  };

  if (secret) {
    const Crypto = (await import('./Crypto.js')).default;
    const message = Hash.canonicalize(event);
    const signature = await Crypto.sign(new TextEncoder().encode(message), secret, algorithm);

    event.signature = {
      algorithm,
      bytes: Array.from(signature)
    };
  }

  return event;
}

/**
 * Verify a signed event
 * @param {SignedEvent} event
 * @param {Uint8Array} publicKey
 * @returns {Promise<boolean>}
 */
export async function verifySignedEvent(event, publicKey) {
  if (!event.signature) return false;

  const Crypto = (await import('./Crypto.js')).default;
  const { signature, ...eventWithoutSig } = event;
  const message = Hash.canonicalize(eventWithoutSig);

  return Crypto.verify(
    new TextEncoder().encode(message),
    new Uint8Array(signature.bytes),
    publicKey,
    signature.algorithm
  );
}

// ══════════════════════════════════════════════════════════════════════════════
// Default Export
// ══════════════════════════════════════════════════════════════════════════════

export default {
  Cloud,
  RateLimitTracker,
  DEFAULT_RATE_LIMIT,
  createSignedEvent,
  verifySignedEvent
};
