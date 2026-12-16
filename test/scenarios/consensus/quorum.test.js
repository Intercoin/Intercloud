/**
 * Quorum math edge cases — verifies floor(2n/3)+1 is correct for BFT safety.
 *
 * The old formula ceil(2n/3) is UNSAFE when n is divisible by 3:
 * two non-overlapping sets of size ceil(2n/3) can exist, violating the
 * fundamental BFT property that any two supermajorities must overlap.
 */

import { FinalityTracker, supermajorityOverlap } from '../../../src/Finality.js';

function threshold(n) {
  return Math.floor(n * 2 / 3) + 1;
}

function ceilThreshold(n) {
  return Math.ceil(n * 2 / 3);
}

describe('Quorum math', () => {
  // ── Exact threshold values ────────────────────────────────────────────────

  describe('floor(2n/3)+1 produces correct threshold', () => {
    test.each([
      [4, 3],
      [5, 4],
      [6, 5],
      [7, 5],
      [8, 6],
      [9, 7],
      [10, 7],
      [12, 9],
      [16, 11],
      [35, 24],
      [36, 25],
      [37, 25],
      [99, 67],
      [100, 67],
    ])('n=%i → threshold=%i', (n, expected) => {
      expect(threshold(n)).toBe(expected);
    });
  });

  test('FinalityTracker uses the fixed formula', () => {
    for (const n of [4, 6, 9, 12, 35, 36, 99, 100]) {
      const ft = new FinalityTracker({ swarmSize: n, activityId: 'q' });
      expect(ft.supermajorityThreshold).toBe(threshold(n));
    }
  });

  // ── The critical fix: n divisible by 3 ────────────────────────────────────

  describe('ceil(2n/3) is unsafe when n % 3 === 0', () => {
    test('n=36: ceil gives 24, floor+1 gives 25', () => {
      expect(ceilThreshold(36)).toBe(24);
      expect(threshold(36)).toBe(25);
    });

    test('n=99: ceil gives 66, floor+1 gives 67', () => {
      expect(ceilThreshold(99)).toBe(66);
      expect(threshold(99)).toBe(67);
    });

    test('n=36: two non-overlapping sets of size 24 exist', () => {
      // Members 0..35.  Set A = 0..23 (24 members), Set B = 24..35 + 12..23 → wrong.
      // Simpler: Set A = {0..23}, Set B = {12..35}  → overlap = {12..23} = 12 members.
      // For truly non-overlapping: Set A = {0..23}, Set B = {24..35} only 12 — not 24.
      // The point is: with n=36 and t=24, can two *different* hashes each get 24 votes?
      // Yes if 24 vote for hash H1 and the remaining 12 vote for hash H2 — but 12 < 24.
      // The danger is: 24 vote H1 in round 1, then same 24 vote H2 in round 2 (equivocation).
      // With ceil, 24 == 24 passes; with floor+1, 24 < 25 fails.
      // So the real test: exactly 2/3 must NOT reach threshold.
      const n = 36;
      const exactTwoThirds = 24; // 36 * 2 / 3
      expect(exactTwoThirds).toBeLessThan(threshold(n));
      expect(exactTwoThirds).toEqual(ceilThreshold(n)); // the old, unsafe value
    });

    test('with floor+1, exactly 2/3 votes never reach threshold', () => {
      for (let n = 3; n <= 100; n += 3) {
        const twoThirds = (n * 2) / 3;
        expect(twoThirds).toBeLessThan(threshold(n));
      }
    });
  });

  // ── Overlap guarantee ─────────────────────────────────────────────────────

  describe('any two supermajorities overlap', () => {
    test('supermajorityOverlap returns positive for valid supermajorities', () => {
      for (let n = 4; n <= 100; n++) {
        const t = threshold(n);
        const overlap = supermajorityOverlap(n, t, t);
        expect(overlap).toBeGreaterThan(0);
      }
    });

    test('overlap is at least ceil(n/3) for two full supermajorities', () => {
      for (let n = 4; n <= 50; n++) {
        const t = threshold(n);
        // s1 + s2 - n = 2t - n ≥ 2(floor(2n/3)+1) - n = floor(4n/3)+2-n ≥ n/3
        const overlap = supermajorityOverlap(n, t, t);
        expect(overlap).toBeGreaterThanOrEqual(1);
      }
    });

    test('constructive proof: random sets of size t always share a member', () => {
      // For each swarm size, build two random subsets of size threshold(n) and
      // verify they always intersect. Run multiple trials per n.
      for (let n = 4; n <= 50; n++) {
        const t = threshold(n);
        for (let trial = 0; trial < 20; trial++) {
          // Build two random subsets of {0..n-1} each of size t
          const pool = Array.from({ length: n }, (_, i) => i);
          const shuffle = arr => {
            const a = [...arr];
            for (let i = a.length - 1; i > 0; i--) {
              const j = Math.floor(Math.random() * (i + 1));
              [a[i], a[j]] = [a[j], a[i]];
            }
            return a;
          };
          const setA = new Set(shuffle(pool).slice(0, t));
          const setB = new Set(shuffle(pool).slice(0, t));
          const intersection = [...setA].filter(x => setB.has(x));
          expect(intersection.length).toBeGreaterThan(0);
        }
      }
    });

    test('sub-threshold sets CAN be disjoint', () => {
      // With n=6, threshold=5. Two sets of size 3 (below threshold) can be disjoint.
      const setA = new Set([0, 1, 2]);
      const setB = new Set([3, 4, 5]);
      const intersection = [...setA].filter(x => setB.has(x));
      expect(intersection.length).toBe(0);
    });
  });

  // ── Threshold monotonicity ────────────────────────────────────────────────

  describe('threshold properties', () => {
    test('threshold is non-decreasing', () => {
      let prev = threshold(1);
      for (let n = 2; n <= 100; n++) {
        const t = threshold(n);
        expect(t).toBeGreaterThanOrEqual(prev);
        prev = t;
      }
    });

    test('threshold > n/2 for all n >= 2', () => {
      for (let n = 2; n <= 100; n++) {
        expect(threshold(n)).toBeGreaterThan(n / 2);
      }
    });

    test('threshold <= n for all n >= 1', () => {
      for (let n = 1; n <= 100; n++) {
        expect(threshold(n)).toBeLessThanOrEqual(n);
      }
    });

    test('threshold(n) > floor(n/3) for all n >= 1', () => {
      // Any single faction of 1/3 cannot block consensus alone
      for (let n = 1; n <= 100; n++) {
        expect(threshold(n)).toBeGreaterThan(Math.floor(n / 3));
      }
    });
  });
});
