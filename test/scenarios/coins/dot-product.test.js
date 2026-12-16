/**
 * Portfolio valuation (dot product) tests
 * Verifies: single/multi-coin valuation, linearity, discounts,
 * edge cases, mutation effects, arbitrage, scale.
 */

import { Coin, CoinRegistry } from '../../../src/Coin.js';

function makeRegistry(...specs) {
  const reg = new CoinRegistry();
  for (const s of specs) {
    reg.register(new Coin(s));
  }
  return reg;
}

describe('Dot Product (Portfolio Valuation)', () => {
  describe('single coin', () => {
    test('dotProduct with one coin matches toIntercoin', () => {
      const reg = makeRegistry({ id: 'a', reserves: 1000, supply: 10000 });
      const coin = reg.get('a');
      expect(reg.dotProduct({ a: 500 })).toBe(coin.toIntercoin(500));
    });

    test('zero amount → total 0', () => {
      const reg = makeRegistry({ id: 'a', reserves: 1000, supply: 10000 });
      expect(reg.dotProduct({ a: 0 })).toBe(0);
    });
  });

  describe('multiple coins', () => {
    test('sum of individual intercoin values', () => {
      const reg = makeRegistry(
        { id: 'a', reserves: 100, supply: 1000 },  // rate 0.1
        { id: 'b', reserves: 200, supply: 1000 }   // rate 0.2
      );
      // 100*0.1 + 50*0.2 = 10 + 10 = 20
      expect(reg.dotProduct({ a: 100, b: 50 })).toBe(20);
    });

    test('three coins with different rates', () => {
      const reg = makeRegistry(
        { id: 'x', reserves: 500, supply: 1000 },   // rate 0.5
        { id: 'y', reserves: 1000, supply: 1000 },  // rate 1.0
        { id: 'z', reserves: 2000, supply: 1000 }   // rate 2.0
      );
      // 10*0.5 + 20*1.0 + 30*2.0 = 5 + 20 + 60 = 85
      expect(reg.dotProduct({ x: 10, y: 20, z: 30 })).toBe(85);
    });
  });

  describe('linearity', () => {
    test('f(a + b) = f(a) + f(b) — additivity', () => {
      const reg = makeRegistry(
        { id: 'a', reserves: 100, supply: 1000 },
        { id: 'b', reserves: 200, supply: 1000 }
      );
      const combined = reg.dotProduct({ a: 100, b: 50 });
      const separate = reg.dotProduct({ a: 100, b: 0 }) + reg.dotProduct({ a: 0, b: 50 });
      expect(Math.abs(combined - separate)).toBeLessThan(1e-10);
    });

    test('f(k × a) = k × f(a) — scalar multiplication', () => {
      const reg = makeRegistry(
        { id: 'a', reserves: 300, supply: 1000 },
        { id: 'b', reserves: 500, supply: 1000 }
      );
      const base = reg.dotProduct({ a: 10, b: 20 });
      const scaled = reg.dotProduct({ a: 30, b: 60 }); // 3x
      expect(Math.abs(scaled - 3 * base)).toBeLessThan(1e-10);
    });

    test('linearity holds for 10 coins', () => {
      const specs = [];
      for (let i = 0; i < 10; i++) {
        specs.push({ id: `c${i}`, reserves: (i + 1) * 100, supply: 1000 });
      }
      const reg = makeRegistry(...specs);
      const amounts = {};
      let totalFromParts = 0;
      for (let i = 0; i < 10; i++) {
        amounts[`c${i}`] = (i + 1) * 10;
        totalFromParts += reg.dotProduct({ [`c${i}`]: (i + 1) * 10 });
      }
      const combined = reg.dotProduct(amounts);
      expect(Math.abs(combined - totalFromParts)).toBeLessThan(1e-8);
    });
  });

  describe('with discounts', () => {
    test('discount reduces total value', () => {
      const reg = makeRegistry(
        { id: 'a', reserves: 1000, supply: 10000, sensitivity: 0.5 }
      );
      const full = reg.dotProduct({ a: 100 }, 0);
      const discounted = reg.dotProduct({ a: 100 }, 0.5);
      expect(discounted).toBeLessThan(full);
    });

    test('discount 0 matches no-discount call', () => {
      const reg = makeRegistry(
        { id: 'a', reserves: 1000, supply: 10000, sensitivity: 0.5 }
      );
      expect(reg.dotProduct({ a: 100 }, 0)).toBe(reg.dotProduct({ a: 100 }));
    });

    test('per-coin sensitivity applied independently', () => {
      const reg = makeRegistry(
        { id: 'a', reserves: 1000, supply: 10000, sensitivity: 0 },   // no discount effect
        { id: 'b', reserves: 1000, supply: 10000, sensitivity: 1.0 }  // full discount effect
      );
      const val = reg.dotProduct({ a: 100, b: 100 }, 0.5);
      // a: 100 * 0.1 * (1 - 0) = 10
      // b: 100 * 0.1 * (1 - 0.5) = 5
      expect(val).toBeCloseTo(15, 10);
    });
  });

  describe('empty portfolio', () => {
    test('empty amounts object → total 0', () => {
      const reg = makeRegistry({ id: 'a', reserves: 1000, supply: 10000 });
      expect(reg.dotProduct({})).toBe(0);
    });
  });

  describe('unknown coin', () => {
    test('throws for unknown coin ID', () => {
      const reg = makeRegistry({ id: 'a', reserves: 1000, supply: 10000 });
      expect(() => reg.dotProduct({ unknown: 100 })).toThrow('Unknown coin');
    });

    test('throws even when other coins are valid', () => {
      const reg = makeRegistry({ id: 'a', reserves: 1000, supply: 10000 });
      expect(() => reg.dotProduct({ a: 100, bad: 50 })).toThrow();
    });
  });

  describe('mutation effects', () => {
    test('dotProduct changes after minting', () => {
      const reg = makeRegistry({ id: 'a', reserves: 1000, supply: 10000 });
      const before = reg.dotProduct({ a: 100 });
      reg.get('a').mint(5000, 1000); // increases rate
      const after = reg.dotProduct({ a: 100 });
      expect(after).toBeGreaterThan(before);
    });

    test('dotProduct changes after burning', () => {
      const reg = makeRegistry({ id: 'a', reserves: 1000, supply: 10000 });
      const before = reg.dotProduct({ a: 100 });
      reg.get('a').burn(5000); // rate stays same but supply drops
      const after = reg.dotProduct({ a: 100 });
      // Rate = reserves/supply → rate stays the same with proportional burn
      expect(Math.abs(after - before)).toBeLessThan(1e-10);
    });
  });

  describe('cross-coin arbitrage', () => {
    test('two coins with different rates for same backing: buying cheap is profitable', () => {
      const reg = makeRegistry(
        { id: 'cheap', reserves: 100, supply: 10000 },  // rate 0.01
        { id: 'dear',  reserves: 100, supply: 100 }     // rate 1.0
      );
      // Spend 10 INTER to buy cheap coins: 10 / 0.01 = 1000 coins
      const cheapCoins = reg.get('cheap').fromIntercoin(10);
      expect(cheapCoins).toBe(1000);
      // Those 1000 cheap coins are worth 10 INTER
      expect(reg.get('cheap').toIntercoin(cheapCoins)).toBe(10);
      // Meanwhile 10 INTER buys only 10 dear coins
      const dearCoins = reg.get('dear').fromIntercoin(10);
      expect(dearCoins).toBe(10);
      // Both portfolios worth same INTER amount (no free arbitrage within system)
      expect(reg.dotProduct({ cheap: cheapCoins })).toBe(reg.dotProduct({ dear: dearCoins }));
    });
  });

  describe('large portfolio', () => {
    test('100 coins with varying rates', () => {
      const specs = [];
      for (let i = 1; i <= 100; i++) {
        specs.push({ id: `coin${i}`, reserves: i * 100, supply: 1000 });
      }
      const reg = makeRegistry(...specs);
      const amounts = {};
      let expectedTotal = 0;
      for (let i = 1; i <= 100; i++) {
        amounts[`coin${i}`] = 10;
        expectedTotal += 10 * (i * 100 / 1000); // 10 × rate
      }
      const total = reg.dotProduct(amounts);
      expect(Math.abs(total - expectedTotal)).toBeLessThan(1e-6);
    });
  });

  describe('serialization round-trip', () => {
    test('dotProduct consistent after registry serialize/deserialize', () => {
      const reg = makeRegistry(
        { id: 'a', reserves: 500, supply: 2000 },
        { id: 'b', reserves: 300, supply: 1500 }
      );
      const before = reg.dotProduct({ a: 100, b: 200 });
      const restored = CoinRegistry.fromObject(reg.toObject());
      const after = restored.dotProduct({ a: 100, b: 200 });
      expect(after).toBe(before);
    });
  });
});
