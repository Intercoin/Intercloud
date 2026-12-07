/**
 * Rail.js - Pre-Declared Subscription Relations with Rate Limits
 *
 * Rails are edges in the stream subscription graph. Each rail specifies:
 * - Connected streams (from, to)
 * - Per-coin rate limits (max amount per time period)
 * - Allowed event types
 * - Intercoin weight contributed by subscriber
 */

/**
 * Rate limit specification for a time period
 */
class RateLimit {
  constructor(options = {}) {
    this.perSecond = options.perSecond || 0;
    this.perMinute = options.perMinute || 0;
    this.perHour = options.perHour || 0;
    this.perDay = options.perDay || 0;
    this.perWeek = options.perWeek || 0;
  }

  /**
   * Get the maximum amount for a given epoch duration
   * @param {number} epochSeconds - Epoch duration in seconds
   * @returns {number} Maximum amount in the epoch
   */
  maxForEpoch(epochSeconds) {
    // Use the most restrictive applicable limit
    const limits = [
      this.perSecond * epochSeconds,
      this.perMinute * Math.floor(epochSeconds / 60),
      this.perHour * Math.floor(epochSeconds / 3600),
      this.perDay * Math.floor(epochSeconds / 86400),
      this.perWeek * Math.floor(epochSeconds / 604800)
    ].filter(x => x > 0);

    if (limits.length === 0) return Infinity;
    return Math.min(...limits);
  }

  toObject() {
    return {
      perSecond: this.perSecond,
      perMinute: this.perMinute,
      perHour: this.perHour,
      perDay: this.perDay,
      perWeek: this.perWeek
    };
  }

  static fromObject(obj) {
    return new RateLimit(obj);
  }
}

/**
 * A rail connecting two streams with rate limits
 */
class Rail {
  constructor(options = {}) {
    this.id = options.id || this._generateId();
    this.fromStream = options.fromStream;
    this.toStream = options.toStream;
    this.eventTypes = options.eventTypes || ['*']; // '*' means all types
    this.intercoinContributed = options.intercoinContributed || 0;
    this.coinLimits = new Map(); // coinId -> RateLimit
    this.createdAt = options.createdAt || Date.now();
    this.active = options.active !== false;

    // Initialize coin limits
    if (options.coinLimits) {
      for (const [coinId, limit] of Object.entries(options.coinLimits)) {
        this.coinLimits.set(coinId, limit instanceof RateLimit ? limit : new RateLimit(limit));
      }
    }
  }

  _generateId() {
    return 'rail_' + Date.now().toString(36) + Math.random().toString(36).substr(2, 9);
  }

  /**
   * Set rate limit for a specific coin
   */
  setCoinLimit(coinId, limit) {
    this.coinLimits.set(coinId, limit instanceof RateLimit ? limit : new RateLimit(limit));
  }

  /**
   * Get rate limit for a coin
   */
  getCoinLimit(coinId) {
    return this.coinLimits.get(coinId) || new RateLimit();
  }

  /**
   * Check if this rail forwards a specific event type
   */
  forwardsEvent(eventType) {
    return this.eventTypes.includes('*') || this.eventTypes.includes(eventType);
  }

  /**
   * Calculate maximum Intercoin flow through this rail per epoch
   * @param {CoinRegistry} registry - Coin registry for rates
   * @param {number} epochSeconds - Epoch duration
   * @returns {number} Maximum Intercoin capacity
   */
  capacity(registry, epochSeconds = 3600) {
    let total = 0;
    for (const [coinId, limit] of this.coinLimits) {
      const coin = registry.get(coinId);
      if (coin) {
        const maxCoins = limit.maxForEpoch(epochSeconds);
        total += maxCoins * coin.rate();
      }
    }
    return total;
  }

  /**
   * Check if a transfer amount is within limits
   * @param {string} coinId - Coin being transferred
   * @param {number} amount - Transfer amount
   * @param {number} windowSeconds - Time window
   * @param {number} alreadyUsed - Amount already used in this window
   * @returns {boolean}
   */
  checkLimit(coinId, amount, windowSeconds, alreadyUsed = 0) {
    const limit = this.getCoinLimit(coinId);
    const max = limit.maxForEpoch(windowSeconds);
    return (alreadyUsed + amount) <= max;
  }

  toObject() {
    const coinLimits = {};
    for (const [coinId, limit] of this.coinLimits) {
      coinLimits[coinId] = limit.toObject();
    }
    return {
      id: this.id,
      fromStream: this.fromStream,
      toStream: this.toStream,
      eventTypes: this.eventTypes,
      intercoinContributed: this.intercoinContributed,
      coinLimits,
      createdAt: this.createdAt,
      active: this.active
    };
  }

  static fromObject(obj) {
    return new Rail(obj);
  }
}

/**
 * RailNetwork - Directed graph of rails for impact analysis
 */
class RailNetwork {
  constructor() {
    this.streams = new Set();
    this.rails = new Map(); // railId -> Rail
    this.outbound = new Map(); // streamId -> Set of railIds
    this.inbound = new Map(); // streamId -> Set of railIds
  }

  /**
   * Add a stream to the network
   */
  addStream(streamId) {
    this.streams.add(streamId);
    if (!this.outbound.has(streamId)) {
      this.outbound.set(streamId, new Set());
    }
    if (!this.inbound.has(streamId)) {
      this.inbound.set(streamId, new Set());
    }
  }

  /**
   * Add a rail to the network
   */
  addRail(rail) {
    // Ensure streams exist
    this.addStream(rail.fromStream);
    this.addStream(rail.toStream);

    // Add rail
    this.rails.set(rail.id, rail);
    this.outbound.get(rail.fromStream).add(rail.id);
    this.inbound.get(rail.toStream).add(rail.id);

    return rail;
  }

  /**
   * Remove a rail
   */
  removeRail(railId) {
    const rail = this.rails.get(railId);
    if (!rail) return false;

    this.outbound.get(rail.fromStream)?.delete(railId);
    this.inbound.get(rail.toStream)?.delete(railId);
    this.rails.delete(railId);
    return true;
  }

  /**
   * Get all outbound rails from a stream
   */
  getOutboundRails(streamId) {
    const railIds = this.outbound.get(streamId) || new Set();
    return Array.from(railIds).map(id => this.rails.get(id)).filter(r => r && r.active);
  }

  /**
   * Get all inbound rails to a stream
   */
  getInboundRails(streamId) {
    const railIds = this.inbound.get(streamId) || new Set();
    return Array.from(railIds).map(id => this.rails.get(id)).filter(r => r && r.active);
  }

  /**
   * Calculate maximum outbound Intercoin impact from a stream
   * @param {string} streamId - Source stream
   * @param {CoinRegistry} registry - Coin registry
   * @param {number} epochSeconds - Epoch duration
   * @returns {number} Maximum outbound Intercoin
   */
  maxOutboundImpact(streamId, registry, epochSeconds = 3600) {
    const rails = this.getOutboundRails(streamId);
    return rails.reduce((total, rail) => total + rail.capacity(registry, epochSeconds), 0);
  }

  /**
   * Calculate maximum inbound Intercoin impact to a stream
   */
  maxInboundImpact(streamId, registry, epochSeconds = 3600) {
    const rails = this.getInboundRails(streamId);
    return rails.reduce((total, rail) => total + rail.capacity(registry, epochSeconds), 0);
  }

  /**
   * Check if stream A can reach stream B (BFS)
   */
  canReach(fromStreamId, toStreamId) {
    if (fromStreamId === toStreamId) return true;

    const visited = new Set();
    const queue = [fromStreamId];

    while (queue.length > 0) {
      const current = queue.shift();
      if (visited.has(current)) continue;
      visited.add(current);

      for (const rail of this.getOutboundRails(current)) {
        if (rail.toStream === toStreamId) return true;
        if (!visited.has(rail.toStream)) {
          queue.push(rail.toStream);
        }
      }
    }

    return false;
  }

  /**
   * Find all paths from A to B (for impact analysis)
   * @param {string} fromStreamId - Source
   * @param {string} toStreamId - Target
   * @param {number} maxDepth - Maximum path length
   * @returns {Array<Array<Rail>>} All paths as rail sequences
   */
  findPaths(fromStreamId, toStreamId, maxDepth = 10) {
    const paths = [];

    const dfs = (current, path, visited) => {
      if (path.length > maxDepth) return;

      if (current === toStreamId) {
        paths.push([...path]);
        return;
      }

      for (const rail of this.getOutboundRails(current)) {
        if (!visited.has(rail.toStream)) {
          visited.add(rail.toStream);
          path.push(rail);
          dfs(rail.toStream, path, visited);
          path.pop();
          visited.delete(rail.toStream);
        }
      }
    };

    const visited = new Set([fromStreamId]);
    dfs(fromStreamId, [], visited);

    return paths;
  }

  /**
   * Calculate bottleneck capacity of a path
   */
  pathCapacity(path, registry, epochSeconds = 3600) {
    if (path.length === 0) return 0;
    return Math.min(...path.map(rail => rail.capacity(registry, epochSeconds)));
  }

  /**
   * Calculate maximum impact from A to B (simplified max-flow)
   * Uses sum of bottleneck capacities over edge-disjoint paths
   */
  maxImpact(fromStreamId, toStreamId, registry, epochSeconds = 3600) {
    if (!this.canReach(fromStreamId, toStreamId)) return 0;
    if (fromStreamId === toStreamId) return Infinity;

    const paths = this.findPaths(fromStreamId, toStreamId);
    if (paths.length === 0) return 0;

    // Simple approximation: max over all paths
    // (True max-flow would use Ford-Fulkerson)
    return Math.max(...paths.map(path => this.pathCapacity(path, registry, epochSeconds)));
  }

  /**
   * Get streams reachable from a source
   */
  reachableFrom(streamId) {
    const reachable = new Set();
    const queue = [streamId];

    while (queue.length > 0) {
      const current = queue.shift();
      if (reachable.has(current)) continue;
      reachable.add(current);

      for (const rail of this.getOutboundRails(current)) {
        if (!reachable.has(rail.toStream)) {
          queue.push(rail.toStream);
        }
      }
    }

    return reachable;
  }

  toObject() {
    const rails = {};
    for (const [id, rail] of this.rails) {
      rails[id] = rail.toObject();
    }
    return {
      streams: Array.from(this.streams),
      rails
    };
  }

  static fromObject(obj) {
    const network = new RailNetwork();
    for (const streamId of obj.streams || []) {
      network.addStream(streamId);
    }
    for (const [id, railData] of Object.entries(obj.rails || {})) {
      network.addRail(Rail.fromObject(railData));
    }
    return network;
  }
}

export { RateLimit, Rail, RailNetwork };
