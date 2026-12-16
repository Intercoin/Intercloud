/**
 * Swarm assignment tests — VRF-based deterministic assignment,
 * stake weighting, leader election, and distribution properties.
 */

import { EpochManager, VRF, Swarm, MIN_SWARM_SIZE } from '../../../src/Epoch.js';
import Hash from '../../../src/Hash.js';

function makeWatchers(n, stakeBase = 1) {
  return Array.from({ length: n }, (_, i) => ({
    id: `w${String(i).padStart(4, '0')}`,
    stake: stakeBase + i
  }));
}

describe('Swarm assignment', () => {
  describe('VRF determinism', () => {
    test('same inputs produce same VRF output', () => {
      const seed = Hash.hash({ epoch: 1 });
      const out1 = VRF.compute(seed, 'watcher_A', 'swarm');
      const out2 = VRF.compute(seed, 'watcher_A', 'swarm');
      expect(out1).toBe(out2);
    });

    test('same seed and activity produce same swarm assignment', () => {
      const seed = Hash.hash({ epoch: 42 });
      const watchers = makeWatchers(50);
      const activities = [{ id: 'act_1', intercoinWeight: 100 }];

      const em1 = new EpochManager({ minSwarmSize: 4 });
      const em2 = new EpochManager({ minSwarmSize: 4 });
      em1.advanceEpoch(seed);
      em2.advanceEpoch(seed);
      em1.assignSwarms(watchers, activities);
      em2.assignSwarms(watchers, activities);

      const m1 = em1.getSwarmForActivity('act_1').getActiveMembers().sort();
      const m2 = em2.getSwarmForActivity('act_1').getActiveMembers().sort();
      expect(m1).toEqual(m2);
    });

    test('different watchers get different VRF scores', () => {
      const seed = Hash.hash({ epoch: 1 });
      const scores = new Set();
      for (let i = 0; i < 100; i++) {
        scores.add(VRF.compute(seed, `watcher_${i}`));
      }
      // 100 watchers should produce 100 unique scores (collision prob ~0)
      expect(scores.size).toBe(100);
    });

    test('VRF computeNumber is in [0, 1)', () => {
      const seed = Hash.hash({ epoch: 1 });
      for (let i = 0; i < 200; i++) {
        const n = VRF.computeNumber(seed, `w${i}`);
        expect(n).toBeGreaterThanOrEqual(0);
        expect(n).toBeLessThan(1);
      }
    });

    test('VRF selectIndex is in [0, length)', () => {
      const seed = Hash.hash({ epoch: 1 });
      for (let len = 1; len <= 50; len++) {
        for (let i = 0; i < 20; i++) {
          const idx = VRF.selectIndex(seed, `w${i}`, len);
          expect(idx).toBeGreaterThanOrEqual(0);
          expect(idx).toBeLessThan(len);
        }
      }
    });

    test('VRF selectIndex returns -1 for empty array', () => {
      expect(VRF.selectIndex('seed', 'watcher', 0)).toBe(-1);
    });
  });

  describe('swarm assignment changes with seed', () => {
    test('different seeds produce different assignments', () => {
      const watchers = makeWatchers(100);
      const activities = [{ id: 'act', intercoinWeight: 50 }];
      const assignments = [];

      for (let i = 0; i < 5; i++) {
        const em = new EpochManager({ minSwarmSize: 4 });
        em.advanceEpoch(Hash.hash({ seed: `epoch_${i}` }));
        em.assignSwarms(watchers, activities);
        assignments.push(em.getSwarmForActivity('act').getActiveMembers().sort().join(','));
      }

      // At least some should differ
      const unique = new Set(assignments);
      expect(unique.size).toBeGreaterThan(1);
    });
  });

  describe('minimum swarm size enforcement', () => {
    test('swarm size is at least minSwarmSize', () => {
      const watchers = makeWatchers(100);
      const activities = [{ id: 'act', intercoinWeight: 1 }]; // tiny weight
      const em = new EpochManager({ minSwarmSize: 10 });
      em.assignSwarms(watchers, activities);

      const swarm = em.getSwarmForActivity('act');
      expect(swarm.size).toBeGreaterThanOrEqual(10);
    });

    test('default minimum is MIN_SWARM_SIZE (35)', () => {
      expect(MIN_SWARM_SIZE).toBe(35);
    });

    test('swarm cannot be larger than available watchers', () => {
      const watchers = makeWatchers(5);
      const activities = [{ id: 'act', intercoinWeight: 10000 }];
      const em = new EpochManager({ minSwarmSize: 4 });
      em.assignSwarms(watchers, activities);

      const swarm = em.getSwarmForActivity('act');
      expect(swarm.size).toBeLessThanOrEqual(5);
    });
  });

  describe('swarm size scaling', () => {
    test('larger Intercoin weight produces larger swarm (sqrt relationship)', () => {
      const watchers = makeWatchers(500);

      const em = new EpochManager({ minSwarmSize: 4 });
      em.assignSwarms(watchers, [
        { id: 'small', intercoinWeight: 1 },
        { id: 'medium', intercoinWeight: 100 },
        { id: 'large', intercoinWeight: 10000 }
      ]);

      const small = em.getSwarmForActivity('small').size;
      const medium = em.getSwarmForActivity('medium').size;
      const large = em.getSwarmForActivity('large').size;

      expect(large).toBeGreaterThanOrEqual(medium);
      expect(medium).toBeGreaterThanOrEqual(small);
    });
  });

  describe('stake-weighted selection', () => {
    test('high-stake watchers appear more often across many activities', () => {
      // With stake-weighted VRF scoring, higher stake watchers
      // should appear in more swarms on average
      const watchers = [
        ...Array.from({ length: 5 }, (_, i) => ({ id: `high_${i}`, stake: 1000 })),
        ...Array.from({ length: 95 }, (_, i) => ({ id: `low_${i}`, stake: 1 }))
      ];
      const activities = Array.from({ length: 20 }, (_, i) => ({
        id: `act_${i}`, intercoinWeight: 50
      }));

      const em = new EpochManager({ minSwarmSize: 4 });
      em.assignSwarms(watchers, activities);

      // Count appearances across all swarms
      const counts = new Map();
      for (const a of activities) {
        const swarm = em.getSwarmForActivity(a.id);
        for (const m of swarm.getActiveMembers()) {
          counts.set(m, (counts.get(m) || 0) + 1);
        }
      }

      // High-stake watchers should average more appearances
      const highAvg = [...counts].filter(([k]) => k.startsWith('high_'))
        .reduce((s, [, v]) => s + v, 0) / 5;
      const lowAvg = [...counts].filter(([k]) => k.startsWith('low_'))
        .reduce((s, [, v]) => s + v, 0) / 95;

      // High stake should be assigned more often
      expect(highAvg).toBeGreaterThan(lowAvg);
    });
  });

  describe('leader election', () => {
    test('leader is deterministically chosen', () => {
      const watchers = makeWatchers(20);
      const activities = [{ id: 'act', intercoinWeight: 10 }];

      const seed = Hash.hash({ leader_test: true });
      const em1 = new EpochManager({ minSwarmSize: 4 });
      const em2 = new EpochManager({ minSwarmSize: 4 });
      em1.advanceEpoch(seed);
      em2.advanceEpoch(seed);
      em1.assignSwarms(watchers, activities);
      em2.assignSwarms(watchers, activities);

      expect(em1.getSwarmForActivity('act').leaderId)
        .toBe(em2.getSwarmForActivity('act').leaderId);
    });

    test('leader is a member of the swarm', () => {
      const watchers = makeWatchers(20);
      const activities = [{ id: 'act', intercoinWeight: 10 }];

      const em = new EpochManager({ minSwarmSize: 4 });
      em.assignSwarms(watchers, activities);
      const swarm = em.getSwarmForActivity('act');

      expect(swarm.leaderId).toBeTruthy();
      expect(swarm.getActiveMembers()).toContain(swarm.leaderId);
    });

    test('new leader elected after ejection of current leader', () => {
      const em = new EpochManager({ minSwarmSize: 4 });
      const watchers = makeWatchers(10);
      em.assignSwarms(watchers, [{ id: 'act', intercoinWeight: 10 }]);
      const swarm = em.getSwarmForActivity('act');

      const oldLeader = swarm.leaderId;
      swarm.ejectMember(oldLeader, 'poc');

      // New leader should be elected
      expect(swarm.leaderId).not.toBe(oldLeader);
      expect(swarm.leaderId).toBeTruthy();
      expect(swarm.getActiveMembers()).toContain(swarm.leaderId);
    });
  });

  describe('multi-activity assignment', () => {
    test('a watcher may be in multiple swarms', () => {
      const watchers = makeWatchers(10);
      const activities = Array.from({ length: 5 }, (_, i) => ({
        id: `act_${i}`, intercoinWeight: 10
      }));

      const em = new EpochManager({ minSwarmSize: 4 });
      em.assignSwarms(watchers, activities);

      // With 10 watchers and 5 swarms of size ≥4, some must overlap
      const all = new Set();
      let totalSlots = 0;
      for (const a of activities) {
        for (const m of em.getSwarmForActivity(a.id).getActiveMembers()) {
          all.add(m);
          totalSlots++;
        }
      }
      // Total slots > unique watchers means some watchers are in multiple swarms
      expect(totalSlots).toBeGreaterThan(all.size);
    });

    test('empty watcher list produces no assignments', () => {
      const em = new EpochManager({ minSwarmSize: 4 });
      em.assignSwarms([], [{ id: 'act', intercoinWeight: 10 }]);
      const swarm = em.getSwarmForActivity('act');
      expect(swarm.size).toBe(0);
    });
  });

  describe('large-scale assignment', () => {
    test('1000 watchers: assignment completes and distribution is roughly uniform', () => {
      const watchers = makeWatchers(1000, 1); // uniform stake
      const activities = Array.from({ length: 10 }, (_, i) => ({
        id: `act_${i}`, intercoinWeight: 100
      }));

      const em = new EpochManager({ minSwarmSize: 4 });
      em.assignSwarms(watchers, activities);

      // Count assignments per watcher
      const counts = new Map();
      for (const a of activities) {
        for (const m of em.getSwarmForActivity(a.id).getActiveMembers()) {
          counts.set(m, (counts.get(m) || 0) + 1);
        }
      }

      // With uniform stake, the assignment should be roughly uniform
      const vals = [...counts.values()];
      const mean = vals.reduce((a, b) => a + b, 0) / vals.length;

      // No watcher should have an extreme number of assignments
      // (more than 5x the mean would be suspicious)
      for (const v of vals) {
        expect(v).toBeLessThan(mean * 5);
      }
    });
  });

  describe('Swarm class', () => {
    test('addMember and getActiveMembers', () => {
      const swarm = new Swarm({ id: 's1', epoch: 1, epochSeed: 'seed' });
      swarm.addMember('w1', 'leader');
      swarm.addMember('w2');
      swarm.addMember('w3');

      expect(swarm.size).toBe(3);
      expect(swarm.originalSize).toBe(3);
      expect(swarm.leaderId).toBe('w1');
      expect(swarm.getActiveMembers().sort()).toEqual(['w1', 'w2', 'w3']);
    });

    test('duplicate addMember is idempotent', () => {
      const swarm = new Swarm({ id: 's1', epoch: 1, epochSeed: 'seed' });
      swarm.addMember('w1');
      swarm.addMember('w1');
      expect(swarm.size).toBe(1);
    });

    test('ejectMember removes from active but keeps in members', () => {
      const swarm = new Swarm({ id: 's1', epoch: 1, epochSeed: 'seed' });
      swarm.addMember('w1');
      swarm.addMember('w2');
      swarm.addMember('w3');

      swarm.ejectMember('w2', 'poc');
      expect(swarm.size).toBe(2);
      expect(swarm.originalSize).toBe(3);
      expect(swarm.getActiveMembers()).not.toContain('w2');
    });

    test('canReachConsensus with ejections', () => {
      const swarm = new Swarm({ id: 's1', epoch: 1, epochSeed: 'seed' });
      for (let i = 0; i < 6; i++) swarm.addMember(`w${i}`);

      // 6 members: can tolerate 1 ejection (need 2/3 of 6 = 4 active)
      expect(swarm.canReachConsensus()).toBe(true);

      swarm.ejectMember('w0', 'poc');
      expect(swarm.size).toBe(5);
      expect(swarm.canReachConsensus()).toBe(true); // 5 >= 4

      swarm.ejectMember('w1', 'poc');
      expect(swarm.size).toBe(4);
      expect(swarm.canReachConsensus()).toBe(true); // 4 >= 4

      swarm.ejectMember('w2', 'poc');
      expect(swarm.size).toBe(3);
      expect(swarm.canReachConsensus()).toBe(false); // 3 < 4
    });

    test('assignActivity and status', () => {
      const swarm = new Swarm({ id: 's1', epoch: 1, epochSeed: 'seed' });
      swarm.addMember('w1', 'leader');
      swarm.assignActivity('act_1');
      swarm.assignActivity('act_2');

      const status = swarm.getStatus();
      expect(status.activityCount).toBe(2);
      expect(status.leaderId).toBe('w1');
      expect(status.size).toBe(1);
    });
  });
});
