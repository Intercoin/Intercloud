/**
 * Minting and burning tests
 * Verifies: supply/reserve tracking, conservation laws, edge cases,
 * sequential operations, large denominations.
 */

import { Coin } from '../../../src/Coin.js';

describe('Minting and Burning', () => {
  describe('mint basics', () => {
    test('mint increases supply and reserves', () => {
      const c = new Coin({ reserves: 1000, supply: 10000 });
      c.mint(500, 50);
      expect(c.supply).toBe(10500);
      expect(c.reserves).toBe(1050);
    });

    test('mint from zero establishes initial rate', () => {
      const c = new Coin({ reserves: 0, supply: 0 });
      c.mint(1000, 100);
      expect(c.rate()).toBe(0.1);
      expect(c.supply).toBe(1000);
      expect(c.reserves).toBe(100);
    });

    test('mint with zero amount is a no-op for supply', () => {
      const c = new Coin({ reserves: 1000, supply: 10000 });
      c.mint(0, 50);
      expect(c.supply).toBe(10000);
      expect(c.reserves).toBe(1050);
    });

    test('mint with zero backing is a no-op for reserves', () => {
      const c = new Coin({ reserves: 1000, supply: 10000 });
      const rateBefore = c.rate();
      c.mint(1000, 0);
      expect(c.supply).toBe(11000);
      expect(c.reserves).toBe(1000);
      expect(c.rate()).toBeLessThan(rateBefore);
    });

    test('rejects negative mint amount', () => {
      const c = new Coin({ reserves: 1000, supply: 10000 });
      expect(() => c.mint(-100, 10)).toThrow();
    });

    test('rejects negative backing', () => {
      const c = new Coin({ reserves: 1000, supply: 10000 });
      expect(() => c.mint(100, -10)).toThrow();
    });
  });

  describe('burn basics', () => {
    test('burn decreases supply and releases proportional reserves', () => {
      const c = new Coin({ reserves: 1000, supply: 10000 });
      const released = c.burn(2000);
      expect(released).toBe(200); // 2000 × 0.1
      expect(c.supply).toBe(8000);
      expect(c.reserves).toBe(800);
    });

    test('burn returns exact intercoin value at current rate', () => {
      const c = new Coin({ reserves: 500, supply: 2000 }); // rate 0.25
      const released = c.burn(100);
      expect(released).toBe(25); // 100 × 0.25
    });

    test('cannot burn more than supply', () => {
      const c = new Coin({ reserves: 1000, supply: 10000 });
      expect(() => c.burn(10001)).toThrow('Cannot burn more than supply');
    });

    test('cannot burn negative amount', () => {
      const c = new Coin({ reserves: 1000, supply: 10000 });
      expect(() => c.burn(-100)).toThrow();
    });

    test('burn to zero supply releases all reserves', () => {
      const c = new Coin({ reserves: 1000, supply: 10000 });
      const released = c.burn(10000);
      expect(released).toBe(1000);
      expect(c.supply).toBe(0);
      expect(c.reserves).toBe(0);
    });

    test('burn exactly supply → 0 remaining', () => {
      const c = new Coin({ reserves: 777, supply: 3333 });
      c.burn(3333);
      expect(c.supply).toBe(0);
      expect(Math.abs(c.reserves)).toBeLessThan(1e-10);
    });
  });

  describe('conservation laws', () => {
    test('mint-then-burn cycle preserves rate', () => {
      const c = new Coin({ reserves: 1000, supply: 10000 });
      const rateBefore = c.rate();
      c.mint(5000, 500); // proportional mint
      c.burn(5000);
      expect(Math.abs(c.rate() - rateBefore)).toBeLessThan(1e-10);
    });

    test('burn releases exactly what proportional mint added', () => {
      const c = new Coin({ reserves: 1000, supply: 10000 });
      const rateBefore = c.rate();
      c.mint(1000, 100); // proportional
      const released = c.burn(1000);
      expect(Math.abs(released - 100)).toBeLessThan(1e-10);
      expect(Math.abs(c.rate() - rateBefore)).toBeLessThan(1e-10);
    });

    test('total intercoin value = reserves (conservation)', () => {
      const c = new Coin({ reserves: 1000, supply: 10000 });
      // Total value of all supply = supply × rate = supply × (reserves/supply) = reserves
      expect(c.toIntercoin(c.supply)).toBe(c.reserves);
    });

    test('conservation holds after multiple operations', () => {
      const c = new Coin({ reserves: 1000, supply: 10000 });
      c.mint(2000, 300);
      c.burn(500);
      c.mint(1000, 50);
      c.burn(3000);
      // total value of remaining supply should equal remaining reserves
      expect(Math.abs(c.toIntercoin(c.supply) - c.reserves)).toBeLessThan(1e-8);
    });
  });

  describe('sequential operations', () => {
    test('multiple sequential mints accumulate correctly', () => {
      const c = new Coin({ reserves: 0, supply: 0 });
      c.mint(1000, 100);
      c.mint(1000, 100);
      c.mint(1000, 100);
      expect(c.supply).toBe(3000);
      expect(c.reserves).toBe(300);
      expect(c.rate()).toBeCloseTo(0.1, 10);
    });

    test('alternating mint/burn with varying backing', () => {
      const c = new Coin({ reserves: 1000, supply: 10000 });
      const ops = [];
      c.mint(1000, 200);  ops.push(c.rate());
      c.burn(500);         ops.push(c.rate());
      c.mint(2000, 100);   ops.push(c.rate());
      c.burn(1000);        ops.push(c.rate());
      // All rates should be finite positive numbers
      ops.forEach(r => {
        expect(r).toBeGreaterThan(0);
        expect(Number.isFinite(r)).toBe(true);
      });
    });

    test('running totals are consistent after 100 operations', () => {
      const c = new Coin({ reserves: 10000, supply: 100000 });
      let totalMinted = 0, totalBurned = 0;
      let totalReservesIn = 0, totalReservesOut = 0;
      for (let i = 0; i < 100; i++) {
        if (i % 3 === 0 && c.supply > 100) {
          const amt = Math.min(100, c.supply);
          const released = c.burn(amt);
          totalBurned += amt;
          totalReservesOut += released;
        } else {
          const amt = 100;
          const backing = 5 + (i % 20);
          c.mint(amt, backing);
          totalMinted += amt;
          totalReservesIn += backing;
        }
      }
      expect(c.supply).toBe(100000 + totalMinted - totalBurned);
      expect(Math.abs(c.reserves - (10000 + totalReservesIn - totalReservesOut))).toBeLessThan(1e-6);
    });
  });

  describe('large denomination safety', () => {
    test('large amounts stay within safe integer range', () => {
      const c = new Coin({ reserves: 1e15, supply: 1e15 });
      c.mint(1e12, 1e12);
      expect(Number.isFinite(c.rate())).toBe(true);
      expect(c.rate()).toBeCloseTo(1, 5);
    });

    test('toIntercoin with large amounts is accurate', () => {
      const c = new Coin({ reserves: 1e12, supply: 1e12 });
      const val = c.toIntercoin(1e10);
      expect(val).toBe(1e10);
    });

    test('burn with large supply does not lose precision', () => {
      const c = new Coin({ reserves: 1e14, supply: 1e15 }); // rate 0.1
      const released = c.burn(1e14);
      expect(released).toBe(1e13);
      expect(c.supply).toBe(9e14);
      expect(c.reserves).toBe(9e13);
    });
  });
});
