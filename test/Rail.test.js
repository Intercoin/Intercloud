/**
 * Tests for Rail.js - Rail Network and Impact Analysis
 */

import { RateLimit, Rail, RailNetwork } from '../src/Rail.js';
import { Coin, CoinRegistry } from '../src/Coin.js';

describe('RateLimit', () => {
  describe('constructor', () => {
    test('creates rate limit with default values', () => {
      const limit = new RateLimit();
      expect(limit.perSecond).toBe(0);
      expect(limit.perMinute).toBe(0);
      expect(limit.perHour).toBe(0);
      expect(limit.perDay).toBe(0);
      expect(limit.perWeek).toBe(0);
    });

    test('creates rate limit with specified values', () => {
      const limit = new RateLimit({
        perSecond: 1,
        perMinute: 10,
        perHour: 100,
        perDay: 1000,
        perWeek: 5000
      });
      expect(limit.perSecond).toBe(1);
      expect(limit.perMinute).toBe(10);
      expect(limit.perHour).toBe(100);
    });
  });

  describe('maxForEpoch()', () => {
    test('returns Infinity when no limits set', () => {
      const limit = new RateLimit();
      expect(limit.maxForEpoch(3600)).toBe(Infinity);
    });

    test('scales perSecond by epoch duration', () => {
      const limit = new RateLimit({ perSecond: 10 });
      expect(limit.maxForEpoch(60)).toBe(600); // 10 * 60
    });

    test('uses most restrictive limit', () => {
      const limit = new RateLimit({ perSecond: 10, perMinute: 100 });
      // perSecond gives 600, perMinute gives 100
      expect(limit.maxForEpoch(60)).toBe(100);
    });

    test('handles various epoch sizes', () => {
      const limit = new RateLimit({ perHour: 1000 });
      expect(limit.maxForEpoch(3600)).toBe(1000);
      expect(limit.maxForEpoch(7200)).toBe(2000); // 2 hours
      // half hour: 0 complete hours, so perHour constraint doesn't apply -> Infinity
      // (no applicable limit for sub-hour epochs when only perHour is set)
      expect(limit.maxForEpoch(1800)).toBe(Infinity);
    });
  });

  describe('serialization', () => {
    test('serializes and deserializes correctly', () => {
      const limit = new RateLimit({ perSecond: 10, perHour: 1000 });
      const obj = limit.toObject();
      const restored = RateLimit.fromObject(obj);
      expect(restored.perSecond).toBe(10);
      expect(restored.perHour).toBe(1000);
    });
  });
});

describe('Rail', () => {
  describe('constructor', () => {
    test('creates rail with default values', () => {
      const rail = new Rail({ fromStream: 'a', toStream: 'b' });
      expect(rail.id).toMatch(/^rail_/);
      expect(rail.fromStream).toBe('a');
      expect(rail.toStream).toBe('b');
      expect(rail.eventTypes).toEqual(['*']);
      expect(rail.active).toBe(true);
    });

    test('creates rail with coin limits', () => {
      const rail = new Rail({
        fromStream: 'a',
        toStream: 'b',
        coinLimits: {
          coin1: { perHour: 1000 }
        }
      });
      const limit = rail.getCoinLimit('coin1');
      expect(limit.perHour).toBe(1000);
    });
  });

  describe('forwardsEvent()', () => {
    test('forwards all events with wildcard', () => {
      const rail = new Rail({ fromStream: 'a', toStream: 'b' });
      expect(rail.forwardsEvent('transfer')).toBe(true);
      expect(rail.forwardsEvent('anything')).toBe(true);
    });

    test('filters by event type', () => {
      const rail = new Rail({
        fromStream: 'a',
        toStream: 'b',
        eventTypes: ['transfer', 'mint']
      });
      expect(rail.forwardsEvent('transfer')).toBe(true);
      expect(rail.forwardsEvent('mint')).toBe(true);
      expect(rail.forwardsEvent('burn')).toBe(false);
    });
  });

  describe('capacity()', () => {
    test('calculates total Intercoin capacity', () => {
      const registry = new CoinRegistry();
      registry.register(new Coin({ id: 'coin1', reserves: 100, supply: 1000 })); // rate 0.1

      const rail = new Rail({
        fromStream: 'a',
        toStream: 'b',
        coinLimits: {
          coin1: { perHour: 1000 } // 1000 coins per hour
        }
      });

      // 1000 coins * 0.1 rate = 100 Intercoin per hour
      expect(rail.capacity(registry, 3600)).toBe(100);
    });

    test('sums across multiple coins', () => {
      const registry = new CoinRegistry();
      registry.register(new Coin({ id: 'coin1', reserves: 100, supply: 1000 })); // rate 0.1
      registry.register(new Coin({ id: 'coin2', reserves: 200, supply: 1000 })); // rate 0.2

      const rail = new Rail({
        fromStream: 'a',
        toStream: 'b',
        coinLimits: {
          coin1: { perHour: 1000 },
          coin2: { perHour: 500 }
        }
      });

      // coin1: 1000 * 0.1 = 100
      // coin2: 500 * 0.2 = 100
      // total = 200
      expect(rail.capacity(registry, 3600)).toBe(200);
    });
  });

  describe('checkLimit()', () => {
    test('allows transfer within limits', () => {
      const rail = new Rail({
        fromStream: 'a',
        toStream: 'b',
        coinLimits: {
          coin1: { perHour: 1000 }
        }
      });
      expect(rail.checkLimit('coin1', 500, 3600, 0)).toBe(true);
      expect(rail.checkLimit('coin1', 500, 3600, 500)).toBe(true);
    });

    test('rejects transfer exceeding limits', () => {
      const rail = new Rail({
        fromStream: 'a',
        toStream: 'b',
        coinLimits: {
          coin1: { perHour: 1000 }
        }
      });
      expect(rail.checkLimit('coin1', 1001, 3600, 0)).toBe(false);
      expect(rail.checkLimit('coin1', 500, 3600, 501)).toBe(false);
    });
  });

  describe('serialization', () => {
    test('serializes and deserializes correctly', () => {
      const rail = new Rail({
        id: 'test_rail',
        fromStream: 'a',
        toStream: 'b',
        eventTypes: ['transfer'],
        coinLimits: { coin1: { perHour: 1000 } }
      });
      const obj = rail.toObject();
      const restored = Rail.fromObject(obj);
      expect(restored.id).toBe('test_rail');
      expect(restored.fromStream).toBe('a');
      expect(restored.toStream).toBe('b');
      expect(restored.eventTypes).toEqual(['transfer']);
    });
  });
});

describe('RailNetwork', () => {
  let registry;

  beforeEach(() => {
    registry = new CoinRegistry();
    registry.register(new Coin({ id: 'coin1', reserves: 100, supply: 1000 })); // rate 0.1
  });

  describe('addRail()', () => {
    test('adds streams automatically', () => {
      const network = new RailNetwork();
      network.addRail(new Rail({ fromStream: 'a', toStream: 'b' }));
      expect(network.streams.has('a')).toBe(true);
      expect(network.streams.has('b')).toBe(true);
    });
  });

  describe('getOutboundRails()', () => {
    test('returns outbound rails', () => {
      const network = new RailNetwork();
      network.addRail(new Rail({ id: 'r1', fromStream: 'a', toStream: 'b' }));
      network.addRail(new Rail({ id: 'r2', fromStream: 'a', toStream: 'c' }));

      const rails = network.getOutboundRails('a');
      expect(rails.length).toBe(2);
    });

    test('does not return inactive rails', () => {
      const network = new RailNetwork();
      network.addRail(new Rail({ id: 'r1', fromStream: 'a', toStream: 'b', active: false }));

      const rails = network.getOutboundRails('a');
      expect(rails.length).toBe(0);
    });
  });

  describe('canReach()', () => {
    test('detects direct reachability', () => {
      const network = new RailNetwork();
      network.addRail(new Rail({ fromStream: 'a', toStream: 'b' }));
      expect(network.canReach('a', 'b')).toBe(true);
      expect(network.canReach('b', 'a')).toBe(false);
    });

    test('detects transitive reachability', () => {
      const network = new RailNetwork();
      network.addRail(new Rail({ fromStream: 'a', toStream: 'b' }));
      network.addRail(new Rail({ fromStream: 'b', toStream: 'c' }));
      expect(network.canReach('a', 'c')).toBe(true);
      expect(network.canReach('c', 'a')).toBe(false);
    });

    test('returns true for self', () => {
      const network = new RailNetwork();
      network.addStream('a');
      expect(network.canReach('a', 'a')).toBe(true);
    });
  });

  describe('findPaths()', () => {
    test('finds direct path', () => {
      const network = new RailNetwork();
      network.addRail(new Rail({ id: 'r1', fromStream: 'a', toStream: 'b' }));

      const paths = network.findPaths('a', 'b');
      expect(paths.length).toBe(1);
      expect(paths[0].length).toBe(1);
    });

    test('finds multiple paths', () => {
      const network = new RailNetwork();
      network.addRail(new Rail({ id: 'r1', fromStream: 'a', toStream: 'b' }));
      network.addRail(new Rail({ id: 'r2', fromStream: 'a', toStream: 'c' }));
      network.addRail(new Rail({ id: 'r3', fromStream: 'b', toStream: 'd' }));
      network.addRail(new Rail({ id: 'r4', fromStream: 'c', toStream: 'd' }));

      const paths = network.findPaths('a', 'd');
      expect(paths.length).toBe(2);
    });

    test('respects maxDepth', () => {
      const network = new RailNetwork();
      network.addRail(new Rail({ fromStream: 'a', toStream: 'b' }));
      network.addRail(new Rail({ fromStream: 'b', toStream: 'c' }));
      network.addRail(new Rail({ fromStream: 'c', toStream: 'd' }));

      const paths = network.findPaths('a', 'd', 2);
      expect(paths.length).toBe(0);
    });
  });

  describe('maxOutboundImpact()', () => {
    test('sums all outbound rail capacities', () => {
      const network = new RailNetwork();
      network.addRail(new Rail({
        fromStream: 'a',
        toStream: 'b',
        coinLimits: { coin1: { perHour: 1000 } }
      }));
      network.addRail(new Rail({
        fromStream: 'a',
        toStream: 'c',
        coinLimits: { coin1: { perHour: 500 } }
      }));

      // 1000 * 0.1 + 500 * 0.1 = 150
      expect(network.maxOutboundImpact('a', registry, 3600)).toBe(150);
    });
  });

  describe('maxImpact()', () => {
    test('returns 0 for unreachable targets', () => {
      const network = new RailNetwork();
      network.addStream('a');
      network.addStream('b');
      expect(network.maxImpact('a', 'b', registry)).toBe(0);
    });

    test('calculates bottleneck capacity', () => {
      const network = new RailNetwork();
      network.addRail(new Rail({
        fromStream: 'a',
        toStream: 'b',
        coinLimits: { coin1: { perHour: 1000 } }
      }));
      network.addRail(new Rail({
        fromStream: 'b',
        toStream: 'c',
        coinLimits: { coin1: { perHour: 500 } }
      }));

      // Path a->b->c has capacities 100 and 50
      // Bottleneck is 50
      expect(network.maxImpact('a', 'c', registry, 3600)).toBe(50);
    });
  });

  describe('reachableFrom()', () => {
    test('finds all reachable streams', () => {
      const network = new RailNetwork();
      network.addRail(new Rail({ fromStream: 'a', toStream: 'b' }));
      network.addRail(new Rail({ fromStream: 'b', toStream: 'c' }));
      network.addRail(new Rail({ fromStream: 'a', toStream: 'd' }));
      network.addStream('e');

      const reachable = network.reachableFrom('a');
      expect(reachable.has('a')).toBe(true);
      expect(reachable.has('b')).toBe(true);
      expect(reachable.has('c')).toBe(true);
      expect(reachable.has('d')).toBe(true);
      expect(reachable.has('e')).toBe(false);
    });
  });

  describe('removeRail()', () => {
    test('removes a rail', () => {
      const network = new RailNetwork();
      network.addRail(new Rail({ id: 'r1', fromStream: 'a', toStream: 'b' }));

      expect(network.canReach('a', 'b')).toBe(true);
      network.removeRail('r1');
      expect(network.canReach('a', 'b')).toBe(false);
    });
  });

  describe('serialization', () => {
    test('serializes and deserializes correctly', () => {
      const network = new RailNetwork();
      network.addRail(new Rail({ id: 'r1', fromStream: 'a', toStream: 'b' }));
      network.addRail(new Rail({ id: 'r2', fromStream: 'b', toStream: 'c' }));

      const obj = network.toObject();
      const restored = RailNetwork.fromObject(obj);

      expect(restored.streams.size).toBe(3);
      expect(restored.rails.size).toBe(2);
      expect(restored.canReach('a', 'c')).toBe(true);
    });
  });
});

describe('Rail Network Invariants', () => {
  let registry;

  beforeEach(() => {
    registry = new CoinRegistry();
    registry.register(new Coin({ id: 'coin1', reserves: 100, supply: 1000 }));
    registry.register(new Coin({ id: 'coin2', reserves: 200, supply: 1000 }));
  });

  describe('Impact monotonicity', () => {
    test('decreasing limits decreases impact', () => {
      const network = new RailNetwork();
      const rail1 = new Rail({
        id: 'r1',
        fromStream: 'a',
        toStream: 'b',
        coinLimits: { coin1: { perHour: 1000 } }
      });
      network.addRail(rail1);

      const impact1 = network.maxOutboundImpact('a', registry, 3600);

      rail1.setCoinLimit('coin1', new RateLimit({ perHour: 500 }));
      const impact2 = network.maxOutboundImpact('a', registry, 3600);

      expect(impact2).toBeLessThan(impact1);
    });
  });

  describe('No path implies no impact', () => {
    test('isolated nodes have no impact on each other', () => {
      const network = new RailNetwork();
      network.addStream('a');
      network.addStream('b');

      expect(network.maxImpact('a', 'b', registry)).toBe(0);
      expect(network.maxImpact('b', 'a', registry)).toBe(0);
    });
  });

  describe('Adding rails increases reachability', () => {
    test('new rail can only add reachability', () => {
      const network = new RailNetwork();
      network.addStream('a');
      network.addStream('b');
      network.addStream('c');

      const before = network.reachableFrom('a').size;
      network.addRail(new Rail({ fromStream: 'a', toStream: 'b' }));
      const after = network.reachableFrom('a').size;

      expect(after).toBeGreaterThanOrEqual(before);
    });
  });

  describe('Impact bounded by outbound', () => {
    test('impact to any target <= total outbound', () => {
      const network = new RailNetwork();
      network.addRail(new Rail({
        fromStream: 'a',
        toStream: 'b',
        coinLimits: { coin1: { perHour: 1000 } }
      }));
      network.addRail(new Rail({
        fromStream: 'b',
        toStream: 'c',
        coinLimits: { coin1: { perHour: 500 } }
      }));

      const outbound = network.maxOutboundImpact('a', registry, 3600);
      const toC = network.maxImpact('a', 'c', registry, 3600);

      expect(toC).toBeLessThanOrEqual(outbound);
    });
  });
});
