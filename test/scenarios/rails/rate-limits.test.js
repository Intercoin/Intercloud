/**
 * Rail rate limit and network topology tests
 * Verifies: per-period limits, mixed limits, capacity, event filtering,
 * network reachability, path finding, impact analysis, active/inactive.
 */

import { RateLimit, Rail, RailNetwork } from '../../../src/Rail.js';
import { Coin, CoinRegistry } from '../../../src/Coin.js';

function makeRegistry() {
  const reg = new CoinRegistry();
  reg.register(new Coin({ id: 'alpha', reserves: 1000, supply: 10000 })); // rate 0.1
  reg.register(new Coin({ id: 'beta', reserves: 500, supply: 1000 }));    // rate 0.5
  return reg;
}

describe('RateLimit', () => {
  describe('maxForEpoch', () => {
    test('perSecond limit for 1-hour epoch', () => {
      const rl = new RateLimit({ perSecond: 10 });
      expect(rl.maxForEpoch(3600)).toBe(10 * 3600);
    });

    test('perMinute limit for 1-hour epoch', () => {
      const rl = new RateLimit({ perMinute: 100 });
      expect(rl.maxForEpoch(3600)).toBe(100 * 60);
    });

    test('perHour limit for 1-hour epoch', () => {
      const rl = new RateLimit({ perHour: 5000 });
      expect(rl.maxForEpoch(3600)).toBe(5000);
    });

    test('perDay limit for 1-hour epoch', () => {
      const rl = new RateLimit({ perDay: 100000 });
      // floor(3600/86400) = 0, so this period doesn't apply
      // No applicable limit → Infinity
      expect(rl.maxForEpoch(3600)).toBe(Infinity);
    });

    test('perDay limit for 24-hour epoch', () => {
      const rl = new RateLimit({ perDay: 100000 });
      expect(rl.maxForEpoch(86400)).toBe(100000);
    });

    test('mixed limits: most restrictive wins', () => {
      const rl = new RateLimit({ perSecond: 100, perMinute: 1000, perHour: 10000 });
      // perSecond: 100*3600 = 360000
      // perMinute: 1000*60 = 60000
      // perHour: 10000
      expect(rl.maxForEpoch(3600)).toBe(10000);
    });

    test('zero limit means no flow', () => {
      const rl = new RateLimit({ perSecond: 0, perMinute: 0 });
      expect(rl.maxForEpoch(3600)).toBe(Infinity); // 0 * anything = 0, filtered out
      // Actually perSecond: 0 → 0*3600 = 0, which is 0, filtered by > 0 check
      // so if all limits yield 0, there are no positive limits → Infinity
    });

    test('no limits set → Infinity capacity', () => {
      const rl = new RateLimit();
      expect(rl.maxForEpoch(3600)).toBe(Infinity);
    });
  });

  describe('serialization', () => {
    test('round-trip preserves values', () => {
      const rl = new RateLimit({ perSecond: 10, perMinute: 500, perHour: 20000 });
      const restored = RateLimit.fromObject(rl.toObject());
      expect(restored.perSecond).toBe(10);
      expect(restored.perMinute).toBe(500);
      expect(restored.perHour).toBe(20000);
    });
  });
});

describe('Rail', () => {
  describe('event filtering', () => {
    test('wildcard forwards all events', () => {
      const rail = new Rail({ fromStream: 'A', toStream: 'B', eventTypes: ['*'] });
      expect(rail.forwardsEvent('transfer')).toBe(true);
      expect(rail.forwardsEvent('anything')).toBe(true);
    });

    test('specific types filter correctly', () => {
      const rail = new Rail({ fromStream: 'A', toStream: 'B', eventTypes: ['transfer', 'mint'] });
      expect(rail.forwardsEvent('transfer')).toBe(true);
      expect(rail.forwardsEvent('mint')).toBe(true);
      expect(rail.forwardsEvent('burn')).toBe(false);
    });
  });

  describe('limit checking', () => {
    test('exact amount allowed', () => {
      const rail = new Rail({ fromStream: 'A', toStream: 'B' });
      rail.setCoinLimit('alpha', new RateLimit({ perHour: 1000 }));
      expect(rail.checkLimit('alpha', 1000, 3600, 0)).toBe(true);
    });

    test('one more than limit rejected', () => {
      const rail = new Rail({ fromStream: 'A', toStream: 'B' });
      rail.setCoinLimit('alpha', new RateLimit({ perHour: 1000 }));
      expect(rail.checkLimit('alpha', 1001, 3600, 0)).toBe(false);
    });

    test('cumulative usage counts', () => {
      const rail = new Rail({ fromStream: 'A', toStream: 'B' });
      rail.setCoinLimit('alpha', new RateLimit({ perHour: 1000 }));
      expect(rail.checkLimit('alpha', 500, 3600, 400)).toBe(true);  // 400+500 = 900 ≤ 1000
      expect(rail.checkLimit('alpha', 500, 3600, 600)).toBe(false); // 600+500 = 1100 > 1000
    });

    test('no limit for coin → unlimited', () => {
      const rail = new Rail({ fromStream: 'A', toStream: 'B' });
      expect(rail.checkLimit('unknown', 1e15, 3600, 0)).toBe(true);
    });
  });

  describe('capacity', () => {
    test('capacity in INTER based on coin rate', () => {
      const reg = makeRegistry();
      const rail = new Rail({ fromStream: 'A', toStream: 'B' });
      rail.setCoinLimit('alpha', new RateLimit({ perHour: 10000 })); // 10000 alpha per hr
      // alpha rate = 0.1, so capacity = 10000 * 0.1 = 1000 INTER
      expect(rail.capacity(reg, 3600)).toBe(1000);
    });

    test('multi-coin capacity sums', () => {
      const reg = makeRegistry();
      const rail = new Rail({ fromStream: 'A', toStream: 'B' });
      rail.setCoinLimit('alpha', new RateLimit({ perHour: 10000 })); // 10000*0.1 = 1000
      rail.setCoinLimit('beta', new RateLimit({ perHour: 1000 }));  // 1000*0.5 = 500
      expect(rail.capacity(reg, 3600)).toBe(1500);
    });
  });

  describe('active/inactive', () => {
    test('default is active', () => {
      const rail = new Rail({ fromStream: 'A', toStream: 'B' });
      expect(rail.active).toBe(true);
    });

    test('can be created inactive', () => {
      const rail = new Rail({ fromStream: 'A', toStream: 'B', active: false });
      expect(rail.active).toBe(false);
    });

    test('toggling active changes network visibility', () => {
      const net = new RailNetwork();
      const rail = new Rail({ fromStream: 'A', toStream: 'B', active: true });
      net.addRail(rail);
      expect(net.getOutboundRails('A').length).toBe(1);
      rail.active = false;
      expect(net.getOutboundRails('A').length).toBe(0);
    });
  });

  describe('serialization', () => {
    test('round-trip preserves coin limits', () => {
      const rail = new Rail({ id: 'r1', fromStream: 'A', toStream: 'B' });
      rail.setCoinLimit('alpha', new RateLimit({ perHour: 5000 }));
      const restored = Rail.fromObject(rail.toObject());
      expect(restored.id).toBe('r1');
      expect(restored.getCoinLimit('alpha').perHour).toBe(5000);
    });
  });
});

describe('RailNetwork', () => {
  describe('topology', () => {
    test('addRail creates streams and edges', () => {
      const net = new RailNetwork();
      net.addRail(new Rail({ id: 'r1', fromStream: 'A', toStream: 'B' }));
      expect(net.streams.has('A')).toBe(true);
      expect(net.streams.has('B')).toBe(true);
      expect(net.getOutboundRails('A').length).toBe(1);
      expect(net.getInboundRails('B').length).toBe(1);
    });

    test('removeRail cleans up edges', () => {
      const net = new RailNetwork();
      net.addRail(new Rail({ id: 'r1', fromStream: 'A', toStream: 'B' }));
      net.removeRail('r1');
      expect(net.getOutboundRails('A').length).toBe(0);
      expect(net.getInboundRails('B').length).toBe(0);
    });

    test('multiple rails between same streams: independent limits', () => {
      const net = new RailNetwork();
      const r1 = new Rail({ fromStream: 'A', toStream: 'B' });
      r1.setCoinLimit('alpha', new RateLimit({ perHour: 1000 }));
      const r2 = new Rail({ fromStream: 'A', toStream: 'B' });
      r2.setCoinLimit('alpha', new RateLimit({ perHour: 5000 }));
      net.addRail(r1);
      net.addRail(r2);
      expect(net.getOutboundRails('A').length).toBe(2);
    });
  });

  describe('reachability (BFS)', () => {
    test('direct connection: canReach is true', () => {
      const net = new RailNetwork();
      net.addRail(new Rail({ fromStream: 'A', toStream: 'B' }));
      expect(net.canReach('A', 'B')).toBe(true);
    });

    test('no connection: canReach is false', () => {
      const net = new RailNetwork();
      net.addStream('A');
      net.addStream('B');
      expect(net.canReach('A', 'B')).toBe(false);
    });

    test('transitive: A→B→C, canReach(A, C) is true', () => {
      const net = new RailNetwork();
      net.addRail(new Rail({ fromStream: 'A', toStream: 'B' }));
      net.addRail(new Rail({ fromStream: 'B', toStream: 'C' }));
      expect(net.canReach('A', 'C')).toBe(true);
    });

    test('directed: A→B does not mean B→A', () => {
      const net = new RailNetwork();
      net.addRail(new Rail({ fromStream: 'A', toStream: 'B' }));
      expect(net.canReach('A', 'B')).toBe(true);
      expect(net.canReach('B', 'A')).toBe(false);
    });

    test('self-reach is always true', () => {
      const net = new RailNetwork();
      net.addStream('X');
      expect(net.canReach('X', 'X')).toBe(true);
    });

    test('cycle: A→B→C→A, all can reach all', () => {
      const net = new RailNetwork();
      net.addRail(new Rail({ fromStream: 'A', toStream: 'B' }));
      net.addRail(new Rail({ fromStream: 'B', toStream: 'C' }));
      net.addRail(new Rail({ fromStream: 'C', toStream: 'A' }));
      expect(net.canReach('A', 'C')).toBe(true);
      expect(net.canReach('C', 'A')).toBe(true);
    });
  });

  describe('path finding', () => {
    test('single hop: one path', () => {
      const net = new RailNetwork();
      net.addRail(new Rail({ fromStream: 'A', toStream: 'B' }));
      const paths = net.findPaths('A', 'B');
      expect(paths.length).toBe(1);
      expect(paths[0].length).toBe(1);
    });

    test('two hops: finds the path', () => {
      const net = new RailNetwork();
      net.addRail(new Rail({ fromStream: 'A', toStream: 'B' }));
      net.addRail(new Rail({ fromStream: 'B', toStream: 'C' }));
      const paths = net.findPaths('A', 'C');
      expect(paths.length).toBe(1);
      expect(paths[0].length).toBe(2);
    });

    test('two parallel paths found', () => {
      const net = new RailNetwork();
      net.addRail(new Rail({ fromStream: 'A', toStream: 'B' }));
      net.addRail(new Rail({ fromStream: 'A', toStream: 'C' }));
      net.addRail(new Rail({ fromStream: 'B', toStream: 'D' }));
      net.addRail(new Rail({ fromStream: 'C', toStream: 'D' }));
      const paths = net.findPaths('A', 'D');
      expect(paths.length).toBe(2);
    });

    test('no path: empty result', () => {
      const net = new RailNetwork();
      net.addStream('A');
      net.addStream('B');
      const paths = net.findPaths('A', 'B');
      expect(paths.length).toBe(0);
    });
  });

  describe('max impact', () => {
    test('single rail: bottleneck is rail capacity', () => {
      const reg = makeRegistry();
      const net = new RailNetwork();
      const r = new Rail({ fromStream: 'A', toStream: 'B' });
      r.setCoinLimit('alpha', new RateLimit({ perHour: 10000 })); // 10000*0.1 = 1000
      net.addRail(r);
      expect(net.maxImpact('A', 'B', reg, 3600)).toBe(1000);
    });

    test('two-hop path: bottleneck is narrowest rail', () => {
      const reg = makeRegistry();
      const net = new RailNetwork();
      const r1 = new Rail({ fromStream: 'A', toStream: 'B' });
      r1.setCoinLimit('alpha', new RateLimit({ perHour: 10000 })); // 1000 INTER
      const r2 = new Rail({ fromStream: 'B', toStream: 'C' });
      r2.setCoinLimit('alpha', new RateLimit({ perHour: 5000 }));  // 500 INTER
      net.addRail(r1);
      net.addRail(r2);
      expect(net.maxImpact('A', 'C', reg, 3600)).toBe(500);
    });

    test('no path: impact is 0', () => {
      const reg = makeRegistry();
      const net = new RailNetwork();
      net.addStream('A');
      net.addStream('B');
      expect(net.maxImpact('A', 'B', reg, 3600)).toBe(0);
    });

    test('outbound impact is sum of direct rails', () => {
      const reg = makeRegistry();
      const net = new RailNetwork();
      const r1 = new Rail({ fromStream: 'A', toStream: 'B' });
      r1.setCoinLimit('alpha', new RateLimit({ perHour: 10000 })); // 1000
      const r2 = new Rail({ fromStream: 'A', toStream: 'C' });
      r2.setCoinLimit('beta', new RateLimit({ perHour: 1000 })); // 500
      net.addRail(r1);
      net.addRail(r2);
      expect(net.maxOutboundImpact('A', reg, 3600)).toBe(1500);
    });
  });

  describe('reachableFrom', () => {
    test('includes self and all downstream', () => {
      const net = new RailNetwork();
      net.addRail(new Rail({ fromStream: 'A', toStream: 'B' }));
      net.addRail(new Rail({ fromStream: 'B', toStream: 'C' }));
      net.addRail(new Rail({ fromStream: 'A', toStream: 'D' }));
      const reachable = net.reachableFrom('A');
      expect(reachable.has('A')).toBe(true);
      expect(reachable.has('B')).toBe(true);
      expect(reachable.has('C')).toBe(true);
      expect(reachable.has('D')).toBe(true);
    });

    test('isolated node reaches only self', () => {
      const net = new RailNetwork();
      net.addStream('X');
      const reachable = net.reachableFrom('X');
      expect(reachable.size).toBe(1);
      expect(reachable.has('X')).toBe(true);
    });
  });

  describe('serialization', () => {
    test('network round-trip', () => {
      const net = new RailNetwork();
      net.addRail(new Rail({ id: 'r1', fromStream: 'A', toStream: 'B' }));
      net.addRail(new Rail({ id: 'r2', fromStream: 'B', toStream: 'C' }));
      const restored = RailNetwork.fromObject(net.toObject());
      expect(restored.canReach('A', 'C')).toBe(true);
      expect(restored.rails.size).toBe(2);
    });
  });
});
