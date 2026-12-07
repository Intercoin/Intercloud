/**
 * Tests for Coin.js - Community Coin Economics
 */

import { Coin, CoinRegistry } from '../src/Coin.js';

describe('Coin', () => {
  describe('constructor', () => {
    test('creates coin with default values', () => {
      const coin = new Coin();
      expect(coin.id).toMatch(/^coin_/);
      expect(coin.name).toBe('Community Coin');
      expect(coin.reserves).toBe(0);
      expect(coin.supply).toBe(0);
      expect(coin.sensitivity).toBe(0);
    });

    test('creates coin with specified values', () => {
      const coin = new Coin({
        id: 'test_coin',
        name: 'Test Coin',
        reserves: 1000,
        supply: 10000,
        sensitivity: 0.5
      });
      expect(coin.id).toBe('test_coin');
      expect(coin.name).toBe('Test Coin');
      expect(coin.reserves).toBe(1000);
      expect(coin.supply).toBe(10000);
      expect(coin.sensitivity).toBe(0.5);
    });

    test('rejects invalid sensitivity', () => {
      expect(() => new Coin({ sensitivity: -0.1 })).toThrow();
      expect(() => new Coin({ sensitivity: 1.1 })).toThrow();
    });
  });

  describe('rate()', () => {
    test('returns 0 when supply is 0', () => {
      const coin = new Coin({ reserves: 100, supply: 0 });
      expect(coin.rate()).toBe(0);
    });

    test('calculates reserves / supply', () => {
      const coin = new Coin({ reserves: 1000, supply: 10000 });
      expect(coin.rate()).toBe(0.1);
    });

    test('handles various reserve/supply ratios', () => {
      // 1:1 rate
      let coin = new Coin({ reserves: 1000, supply: 1000 });
      expect(coin.rate()).toBe(1);

      // 2:1 rate
      coin = new Coin({ reserves: 2000, supply: 1000 });
      expect(coin.rate()).toBe(2);

      // Small fractional rate
      coin = new Coin({ reserves: 1, supply: 1000000 });
      expect(coin.rate()).toBe(0.000001);
    });
  });

  describe('effectiveRate()', () => {
    test('returns base rate when discount is 0', () => {
      const coin = new Coin({ reserves: 1000, supply: 10000, sensitivity: 0.5 });
      expect(coin.effectiveRate(0)).toBe(0.1);
    });

    test('applies discount based on sensitivity', () => {
      const coin = new Coin({ reserves: 1000, supply: 10000, sensitivity: 0.5 });
      // effectiveRate = 0.1 * (1 - 0.5 * 0.5) = 0.1 * 0.75 = 0.075
      expect(coin.effectiveRate(0.5)).toBeCloseTo(0.075);
    });

    test('returns 0 when discount is 1 and sensitivity is 1', () => {
      const coin = new Coin({ reserves: 1000, supply: 10000, sensitivity: 1 });
      // effectiveRate = 0.1 * (1 - 1 * 1) = 0
      expect(coin.effectiveRate(1)).toBe(0);
    });

    test('not affected by sensitivity when discount is 0', () => {
      const coin1 = new Coin({ reserves: 1000, supply: 10000, sensitivity: 0 });
      const coin2 = new Coin({ reserves: 1000, supply: 10000, sensitivity: 1 });
      expect(coin1.effectiveRate(0)).toBe(coin2.effectiveRate(0));
    });

    test('rejects invalid discount', () => {
      const coin = new Coin({ reserves: 1000, supply: 10000 });
      expect(() => coin.effectiveRate(-0.1)).toThrow();
      expect(() => coin.effectiveRate(1.1)).toThrow();
    });
  });

  describe('toIntercoin()', () => {
    test('calculates Intercoin value correctly', () => {
      const coin = new Coin({ reserves: 1000, supply: 10000 });
      expect(coin.toIntercoin(100)).toBe(10); // 100 * 0.1 = 10
    });

    test('applies discount', () => {
      const coin = new Coin({ reserves: 1000, supply: 10000, sensitivity: 0.5 });
      // effectiveRate = 0.1 * (1 - 0.5 * 0.5) = 0.075
      expect(coin.toIntercoin(100, 0.5)).toBeCloseTo(7.5);
    });
  });

  describe('fromIntercoin()', () => {
    test('calculates coin amount correctly', () => {
      const coin = new Coin({ reserves: 1000, supply: 10000 });
      expect(coin.fromIntercoin(10)).toBe(100); // 10 / 0.1 = 100
    });

    test('returns 0 when rate is 0', () => {
      const coin = new Coin({ reserves: 0, supply: 10000 });
      expect(coin.fromIntercoin(100)).toBe(0);
    });
  });

  describe('mint()', () => {
    test('increases supply and reserves', () => {
      const coin = new Coin({ reserves: 1000, supply: 10000 });
      coin.mint(1000, 100);
      expect(coin.supply).toBe(11000);
      expect(coin.reserves).toBe(1100);
    });

    test('rejects negative amounts', () => {
      const coin = new Coin();
      expect(() => coin.mint(-100, 10)).toThrow();
      expect(() => coin.mint(100, -10)).toThrow();
    });
  });

  describe('burn()', () => {
    test('decreases supply and reserves', () => {
      const coin = new Coin({ reserves: 1000, supply: 10000 });
      const released = coin.burn(1000);
      expect(released).toBe(100); // 1000 * 0.1 = 100
      expect(coin.supply).toBe(9000);
      expect(coin.reserves).toBe(900);
    });

    test('rejects burning more than supply', () => {
      const coin = new Coin({ reserves: 1000, supply: 10000 });
      expect(() => coin.burn(11000)).toThrow();
    });
  });

  describe('serialization', () => {
    test('serializes and deserializes correctly', () => {
      const coin = new Coin({
        id: 'test',
        name: 'Test',
        reserves: 1000,
        supply: 10000,
        sensitivity: 0.5
      });
      const obj = coin.toObject();
      const restored = Coin.fromObject(obj);
      expect(restored.id).toBe(coin.id);
      expect(restored.name).toBe(coin.name);
      expect(restored.reserves).toBe(coin.reserves);
      expect(restored.supply).toBe(coin.supply);
      expect(restored.sensitivity).toBe(coin.sensitivity);
    });
  });
});

describe('CoinRegistry', () => {
  describe('register()', () => {
    test('registers coins', () => {
      const registry = new CoinRegistry();
      const coin = new Coin({ id: 'test' });
      registry.register(coin);
      expect(registry.get('test')).toBe(coin);
    });

    test('rejects duplicate IDs', () => {
      const registry = new CoinRegistry();
      registry.register(new Coin({ id: 'test' }));
      expect(() => registry.register(new Coin({ id: 'test' }))).toThrow();
    });
  });

  describe('list()', () => {
    test('lists all coins', () => {
      const registry = new CoinRegistry();
      registry.register(new Coin({ id: 'a' }));
      registry.register(new Coin({ id: 'b' }));
      expect(registry.list().length).toBe(2);
    });
  });

  describe('dotProduct()', () => {
    test('calculates total Intercoin value', () => {
      const registry = new CoinRegistry();
      registry.register(new Coin({ id: 'a', reserves: 100, supply: 1000 })); // rate 0.1
      registry.register(new Coin({ id: 'b', reserves: 200, supply: 1000 })); // rate 0.2

      // 100 * 0.1 + 50 * 0.2 = 10 + 10 = 20
      const total = registry.dotProduct({ a: 100, b: 50 });
      expect(total).toBe(20);
    });

    test('applies discount', () => {
      const registry = new CoinRegistry();
      registry.register(new Coin({ id: 'a', reserves: 100, supply: 1000, sensitivity: 0.5 }));

      // With 50% discount: effectiveRate = 0.1 * (1 - 0.5 * 0.5) = 0.075
      // 100 * 0.075 = 7.5
      const total = registry.dotProduct({ a: 100 }, 0.5);
      expect(total).toBeCloseTo(7.5);
    });

    test('throws for unknown coins', () => {
      const registry = new CoinRegistry();
      expect(() => registry.dotProduct({ unknown: 100 })).toThrow();
    });
  });

  describe('serialization', () => {
    test('serializes and deserializes correctly', () => {
      const registry = new CoinRegistry();
      registry.register(new Coin({ id: 'a', reserves: 100, supply: 1000 }));
      registry.register(new Coin({ id: 'b', reserves: 200, supply: 2000 }));

      const obj = registry.toObject();
      const restored = CoinRegistry.fromObject(obj);

      expect(restored.list().length).toBe(2);
      expect(restored.get('a').reserves).toBe(100);
      expect(restored.get('b').reserves).toBe(200);
    });
  });
});

describe('Economic Invariants', () => {
  describe('Exchange rate bounds', () => {
    test('effectiveRate <= rate always', () => {
      for (let sens = 0; sens <= 1; sens += 0.1) {
        for (let disc = 0; disc <= 1; disc += 0.1) {
          const coin = new Coin({ reserves: 1000, supply: 10000, sensitivity: sens });
          expect(coin.effectiveRate(disc)).toBeLessThanOrEqual(coin.rate() + 1e-10);
        }
      }
    });

    test('effectiveRate >= 0 always', () => {
      for (let sens = 0; sens <= 1; sens += 0.1) {
        for (let disc = 0; disc <= 1; disc += 0.1) {
          const coin = new Coin({ reserves: 1000, supply: 10000, sensitivity: sens });
          expect(coin.effectiveRate(disc)).toBeGreaterThanOrEqual(0);
        }
      }
    });
  });

  describe('Conservation', () => {
    test('mint and burn are inverses', () => {
      const coin = new Coin({ reserves: 1000, supply: 10000 });
      const originalRate = coin.rate();

      coin.mint(1000, 100);
      coin.burn(1000);

      // Rate should be preserved (allowing for float precision)
      expect(Math.abs(coin.rate() - originalRate)).toBeLessThan(1e-10);
    });

    test('dot product is linear', () => {
      const registry = new CoinRegistry();
      registry.register(new Coin({ id: 'a', reserves: 100, supply: 1000 }));
      registry.register(new Coin({ id: 'b', reserves: 200, supply: 1000 }));

      const v1 = registry.dotProduct({ a: 100, b: 50 });
      const v2 = registry.dotProduct({ a: 100, b: 0 }) + registry.dotProduct({ a: 0, b: 50 });

      expect(Math.abs(v1 - v2)).toBeLessThan(1e-10);
    });
  });
});
