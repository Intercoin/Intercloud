/**
 * Exchange rate and bonding curve tests
 * Verifies: rate = reserves / supply, bonding curve monotonicity,
 * effectiveRate with discounts, inverse consistency, edge cases.
 */

import { Coin, CoinRegistry } from '../../../src/Coin.js';

describe('Exchange Rates', () => {
  describe('base rate = reserves / supply', () => {
    test('1:10 ratio → rate 0.1', () => {
      const c = new Coin({ reserves: 1000, supply: 10000 });
      expect(c.rate()).toBe(0.1);
    });

    test('1:1 ratio → rate 1', () => {
      const c = new Coin({ reserves: 5000, supply: 5000 });
      expect(c.rate()).toBe(1);
    });

    test('2:1 ratio → rate 2', () => {
      const c = new Coin({ reserves: 10000, supply: 5000 });
      expect(c.rate()).toBe(2);
    });

    test('small fractional rate', () => {
      const c = new Coin({ reserves: 1, supply: 1_000_000 });
      expect(c.rate()).toBe(0.000001);
    });

    test('large reserves, small supply', () => {
      const c = new Coin({ reserves: 1e12, supply: 100 });
      expect(c.rate()).toBe(1e10);
    });
  });

  describe('zero supply edge case', () => {
    test('rate returns 0 when supply is 0', () => {
      const c = new Coin({ reserves: 100, supply: 0 });
      expect(c.rate()).toBe(0);
    });

    test('fromIntercoin returns 0 when rate is 0', () => {
      const c = new Coin({ reserves: 0, supply: 0 });
      expect(c.fromIntercoin(100)).toBe(0);
    });

    test('toIntercoin returns 0 when rate is 0', () => {
      const c = new Coin({ reserves: 0, supply: 100 });
      expect(c.toIntercoin(50)).toBe(0);
    });
  });

  describe('bonding curve monotonicity', () => {
    test('minting with more backing per coin increases rate', () => {
      const c = new Coin({ reserves: 1000, supply: 10000 });
      const rateBefore = c.rate();
      // Mint 1000 coins backed by 200 INTER (0.2 per coin, > current 0.1)
      c.mint(1000, 200);
      expect(c.rate()).toBeGreaterThan(rateBefore);
    });

    test('minting with less backing per coin decreases rate', () => {
      const c = new Coin({ reserves: 1000, supply: 10000 });
      const rateBefore = c.rate();
      // Mint 1000 coins backed by 50 INTER (0.05 per coin, < current 0.1)
      c.mint(1000, 50);
      expect(c.rate()).toBeLessThan(rateBefore);
    });

    test('minting with proportional backing preserves rate', () => {
      const c = new Coin({ reserves: 1000, supply: 10000 });
      const rateBefore = c.rate();
      // Mint 1000 coins backed by 100 INTER (0.1 per coin, = current rate)
      c.mint(1000, 100);
      expect(Math.abs(c.rate() - rateBefore)).toBeLessThan(1e-12);
    });

    test('burning decreases supply and releases proportional reserves', () => {
      const c = new Coin({ reserves: 1000, supply: 10000 });
      const rateBefore = c.rate();
      c.burn(1000);
      // After proportional burn, rate should stay the same
      expect(Math.abs(c.rate() - rateBefore)).toBeLessThan(1e-12);
    });

    test('repeated minting with increasing backing → monotonically increasing rate', () => {
      const c = new Coin({ reserves: 100, supply: 1000 });
      const rates = [c.rate()];
      for (let i = 1; i <= 10; i++) {
        // Each round mints same coins but with increasing backing
        c.mint(100, 20 + i * 5);
        rates.push(c.rate());
      }
      for (let i = 1; i < rates.length; i++) {
        expect(rates[i]).toBeGreaterThan(rates[i - 1]);
      }
    });
  });

  describe('effectiveRate with discounts', () => {
    test('discount 0 → effectiveRate equals base rate', () => {
      const c = new Coin({ reserves: 1000, supply: 10000, sensitivity: 0.8 });
      expect(c.effectiveRate(0)).toBe(c.rate());
    });

    test('discount 1, sensitivity 1 → effectiveRate is 0', () => {
      const c = new Coin({ reserves: 1000, supply: 10000, sensitivity: 1 });
      expect(c.effectiveRate(1)).toBe(0);
    });

    test('effectiveRate = rate × (1 - discount × sensitivity)', () => {
      const c = new Coin({ reserves: 1000, supply: 10000, sensitivity: 0.6 });
      const expected = 0.1 * (1 - 0.4 * 0.6);
      expect(c.effectiveRate(0.4)).toBeCloseTo(expected, 10);
    });

    test('effectiveRate always between 0 and rate for all discount/sensitivity combos', () => {
      for (let sens = 0; sens <= 1; sens += 0.1) {
        for (let disc = 0; disc <= 1; disc += 0.1) {
          const c = new Coin({ reserves: 1000, supply: 10000, sensitivity: sens });
          const eff = c.effectiveRate(disc);
          expect(eff).toBeGreaterThanOrEqual(-1e-10);
          expect(eff).toBeLessThanOrEqual(c.rate() + 1e-10);
        }
      }
    });

    test('sensitivity 0 → discount has no effect', () => {
      const c = new Coin({ reserves: 1000, supply: 10000, sensitivity: 0 });
      expect(c.effectiveRate(0.5)).toBe(c.rate());
      expect(c.effectiveRate(1)).toBe(c.rate());
    });
  });

  describe('toIntercoin / fromIntercoin inverse consistency', () => {
    test('fromIntercoin(toIntercoin(x)) ≈ x', () => {
      const c = new Coin({ reserves: 1000, supply: 10000 });
      const amount = 500;
      const intercoin = c.toIntercoin(amount);
      const roundTrip = c.fromIntercoin(intercoin);
      expect(Math.abs(roundTrip - amount)).toBeLessThan(1e-10);
    });

    test('toIntercoin(fromIntercoin(x)) ≈ x', () => {
      const c = new Coin({ reserves: 1000, supply: 10000 });
      const intercoin = 42;
      const coins = c.fromIntercoin(intercoin);
      const roundTrip = c.toIntercoin(coins);
      expect(Math.abs(roundTrip - intercoin)).toBeLessThan(1e-10);
    });

    test('inverse consistency with discount applied', () => {
      const c = new Coin({ reserves: 1000, supply: 10000, sensitivity: 0.5 });
      const amount = 300;
      const intercoin = c.toIntercoin(amount, 0.3);
      const roundTrip = c.fromIntercoin(intercoin, 0.3);
      expect(Math.abs(roundTrip - amount)).toBeLessThan(1e-10);
    });
  });

  describe('large numbers', () => {
    test('billions of reserves and supply', () => {
      const c = new Coin({ reserves: 5e9, supply: 1e10 });
      expect(c.rate()).toBe(0.5);
      expect(c.toIntercoin(1e6)).toBe(5e5);
    });

    test('no overflow near MAX_SAFE_INTEGER boundary', () => {
      const c = new Coin({ reserves: 1e15, supply: 1e15 });
      expect(c.rate()).toBe(1);
      expect(c.toIntercoin(1e15)).toBe(1e15);
      // Verify the value is still a safe integer
      expect(Number.isSafeInteger(c.toIntercoin(1e15))).toBe(true);
    });
  });

  describe('multiple coins with different rates', () => {
    test('different backing ratios produce different exchange rates', () => {
      const rich = new Coin({ id: 'rich', reserves: 5000, supply: 1000 }); // rate 5
      const poor = new Coin({ id: 'poor', reserves: 100, supply: 10000 }); // rate 0.01
      expect(rich.rate()).toBe(5);
      expect(poor.rate()).toBe(0.01);
      // Same coin amount worth very different INTER
      expect(rich.toIntercoin(100)).toBe(500);
      expect(poor.toIntercoin(100)).toBe(1);
    });
  });
});
