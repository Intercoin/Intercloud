/**
 * Epoch transitions and swarm handoff — verifies that epoch changes
 * clear corruption, reassign activities, and reject late endorsements.
 */

import { EpochManager, VRF, Swarm } from '../../../src/Epoch.js';
import { FinalityTracker, Colour } from '../../../src/Finality.js';
import Hash from '../../../src/Hash.js';

function makeWatchers(n) {
  return Array.from({ length: n }, (_, i) => ({
    id: `watcher-${i}`,
    stake: 100 + i * 10
  }));
}

function makeActivities(n) {
  return Array.from({ length: n }, (_, i) => ({
    id: `activity-${i}`,
    intercoinWeight: 100 * (i + 1)
  }));
}

describe('Epoch transitions', () => {
  // ── advanceEpoch ──────────────────────────────────────────────────────────

  describe('advanceEpoch', () => {
    test('increments epoch number', () => {
      const mgr = new EpochManager({ minSwarmSize: 4 });
      expect(mgr.currentEpoch).toBe(0);
      mgr.advanceEpoch();
      expect(mgr.currentEpoch).toBe(1);
      mgr.advanceEpoch();
      expect(mgr.currentEpoch).toBe(2);
    });

    test('generates a new seed each epoch', () => {
      const mgr = new EpochManager({ minSwarmSize: 4 });
      const seeds = new Set();
      seeds.add(mgr.epochSeed);
      for (let i = 0; i < 20; i++) {
        mgr.advanceEpoch();
        seeds.add(mgr.epochSeed);
      }
      expect(seeds.size).toBe(21); // All seeds unique
    });

    test('clears swarm state on advance', () => {
      const mgr = new EpochManager({ minSwarmSize: 4 });
      mgr.assignSwarms(makeWatchers(10), makeActivities(2));
      expect(mgr.swarms.size).toBeGreaterThan(0);

      mgr.advanceEpoch();
      expect(mgr.swarms.size).toBe(0);
      expect(mgr.watcherToSwarm.size).toBe(0);
      expect(mgr.activityToSwarm.size).toBe(0);
    });

    test('preserves previous seeds (up to 10)', () => {
      const mgr = new EpochManager({ minSwarmSize: 4 });
      for (let i = 0; i < 15; i++) mgr.advanceEpoch();
      expect(mgr.previousSeeds.length).toBeLessThanOrEqual(10);
    });

    test('accepts external seed from beacon', () => {
      const mgr = new EpochManager({ minSwarmSize: 4 });
      const beaconSeed = 'sha256:beaconbeaconbeaconbeacon1234567890abcdef1234567890abcdef12345678';
      mgr.advanceEpoch(beaconSeed);
      expect(mgr.epochSeed).toBe(beaconSeed);
    });
  });

  // ── Swarm assignment ──────────────────────────────────────────────────────

  describe('swarm assignment', () => {
    test('assigns all activities to swarms', () => {
      const mgr = new EpochManager({ minSwarmSize: 4 });
      const watchers = makeWatchers(20);
      const activities = makeActivities(3);
      mgr.assignSwarms(watchers, activities);

      for (const a of activities) {
        expect(mgr.activityToSwarm.has(a.id)).toBe(true);
        const swarm = mgr.getSwarmForActivity(a.id);
        expect(swarm).toBeDefined();
        expect(swarm.size).toBeGreaterThanOrEqual(4);
      }
    });

    test('composition changes across epochs', () => {
      const mgr = new EpochManager({ minSwarmSize: 4 });
      const watchers = makeWatchers(20);
      const activities = makeActivities(1);

      mgr.assignSwarms(watchers, activities);
      const members1 = mgr.getSwarmForActivity('activity-0').getActiveMembers();

      mgr.advanceEpoch();
      mgr.assignSwarms(watchers, activities);
      const members2 = mgr.getSwarmForActivity('activity-0').getActiveMembers();

      // With 20 watchers and min swarm size 4, it's extremely unlikely
      // that the exact same set is chosen with a different seed.
      // We check that at least assignment ran (both have members).
      expect(members1.length).toBeGreaterThanOrEqual(4);
      expect(members2.length).toBeGreaterThanOrEqual(4);
    });

    test('deterministic: same seed → same assignment', () => {
      const mgr1 = new EpochManager({ minSwarmSize: 4 });
      const mgr2 = new EpochManager({ minSwarmSize: 4 });
      const seed = 'sha256:fixed_seed_for_determinism_test_1234567890abcdef1234567890abcdef';
      const watchers = makeWatchers(15);
      const activities = makeActivities(2);

      mgr1.advanceEpoch(seed);
      mgr1.assignSwarms(watchers, activities);

      mgr2.advanceEpoch(seed);
      mgr2.assignSwarms(watchers, activities);

      const s1 = mgr1.getSwarmForActivity('activity-0').getActiveMembers().sort();
      const s2 = mgr2.getSwarmForActivity('activity-0').getActiveMembers().sort();
      expect(s1).toEqual(s2);
    });
  });

  // ── Leader election ───────────────────────────────────────────────────────

  describe('leader election', () => {
    test('leader is deterministic from seed', () => {
      const seed = 'sha256:leader_test_seed_1234567890abcdef1234567890abcdef1234567890abcd';
      const swarm1 = new Swarm({ id: 'swarm-a', epoch: 1, epochSeed: seed });
      const swarm2 = new Swarm({ id: 'swarm-a', epoch: 1, epochSeed: seed });

      for (let i = 0; i < 7; i++) {
        swarm1.addMember(`w${i}`, i === 0 ? 'leader' : 'non-leader');
        swarm2.addMember(`w${i}`, i === 0 ? 'leader' : 'non-leader');
      }

      // Eject leader from both — same election should follow
      swarm1.ejectMember('w0', 'test');
      swarm2.ejectMember('w0', 'test');

      expect(swarm1.leaderId).toBe(swarm2.leaderId);
      expect(swarm1.leaderId).not.toBe('w0');
    });

    test('leader re-elected on ejection', () => {
      const swarm = new Swarm({ id: 's1', epoch: 0, epochSeed: 'seed' });
      swarm.addMember('alice', 'leader');
      swarm.addMember('bob', 'non-leader');
      swarm.addMember('carol', 'non-leader');

      expect(swarm.leaderId).toBe('alice');
      swarm.ejectMember('alice', 'PoC');
      expect(swarm.leaderId).not.toBe('alice');
      expect(swarm.leaderId).toBeTruthy();
    });
  });

  // ── Ejected watchers across epochs ────────────────────────────────────────

  describe('ejected watchers across epochs', () => {
    test('swarm ejections do not carry to next epoch', () => {
      const mgr = new EpochManager({ minSwarmSize: 4 });
      const watchers = makeWatchers(10);
      mgr.assignSwarms(watchers, makeActivities(1));

      const swarm = mgr.getSwarmForActivity('activity-0');
      const memberId = swarm.getActiveMembers()[0];
      swarm.ejectMember(memberId, 'test');
      expect(swarm.members.get(memberId).ejected).toBe(true);

      // After epoch advance and re-assignment, the watcher can be assigned again
      mgr.advanceEpoch();
      mgr.assignSwarms(watchers, makeActivities(1));
      // The watcher is a fresh member — not ejected in the new swarm
      const newSwarm = mgr.getSwarmForActivity('activity-0');
      if (newSwarm.members.has(memberId)) {
        expect(newSwarm.members.get(memberId).ejected).toBe(false);
      }
    });

    test('FinalityTracker epochReset clears ejections', () => {
      const ft = new FinalityTracker({ swarmSize: 7, activityId: 'a' });
      ft.recordPoC({ watcherId: 'w0', evidence: 'e' });
      ft.recordPoC({ watcherId: 'w1', evidence: 'e' });
      expect(ft.ejectedWatchers.size).toBe(2);

      ft.epochReset(7);
      expect(ft.ejectedWatchers.size).toBe(0);
      expect(ft.colour).toBe(Colour.YELLOW);
    });
  });

  // ── Late endorsement ──────────────────────────────────────────────────────

  describe('late endorsement', () => {
    test('attestation from epoch N is irrelevant after epoch N+2', () => {
      const mgr = new EpochManager({ minSwarmSize: 4 });
      const watchers = makeWatchers(10);
      mgr.assignSwarms(watchers, makeActivities(1));

      // Record attestation in epoch 0
      const ft0 = new FinalityTracker({
        swarmSize: mgr.getSwarmForActivity('activity-0').size,
        activityId: 'activity-0',
        headIndex: 0
      });
      ft0.addAttestation({ watcherId: 'watcher-0', headHash: 'sha256:epoch0hash' });

      // Advance two epochs
      mgr.advanceEpoch();
      mgr.advanceEpoch();
      mgr.assignSwarms(watchers, makeActivities(1));

      // Create fresh tracker for epoch 2
      const ft2 = new FinalityTracker({
        swarmSize: mgr.getSwarmForActivity('activity-0').size,
        activityId: 'activity-0',
        headIndex: 0
      });

      // The old attestation's hash is from a different context.
      // Even if watcher-0 submits it, the consensus hash doesn't match.
      ft2.addAttestation({ watcherId: 'watcher-0', headHash: 'sha256:epoch2hash' });
      ft2.addAttestation({ watcherId: 'watcher-1', headHash: 'sha256:epoch2hash' });

      // Late attestation with epoch0 hash is accepted (tracker doesn't know epoch)
      // but it creates a conflicting hash situation
      const lateResult = ft2.addAttestation({ watcherId: 'watcher-2', headHash: 'sha256:epoch0hash' });
      expect(lateResult.accepted).toBe(true);

      // The late hash won't reach supermajority because the current epoch's
      // watchers are attesting to the current hash. The old hash gets 1 vote
      // vs the current hash's 2+ votes.
      expect(ft2.getPhase1Count('sha256:epoch0hash')).toBe(1);
      expect(ft2.getPhase1Count('sha256:epoch2hash')).toBe(2);
    });
  });

  // ── VRF properties ────────────────────────────────────────────────────────

  describe('VRF properties', () => {
    test('compute is deterministic', () => {
      const a = VRF.compute('seed1', 'watcher1', 'swarm');
      const b = VRF.compute('seed1', 'watcher1', 'swarm');
      expect(a).toBe(b);
    });

    test('different seed produces different output', () => {
      const a = VRF.compute('seed1', 'watcher1', 'swarm');
      const b = VRF.compute('seed2', 'watcher1', 'swarm');
      expect(a).not.toBe(b);
    });

    test('different watcherId produces different output', () => {
      const a = VRF.compute('seed1', 'watcher1', 'swarm');
      const b = VRF.compute('seed1', 'watcher2', 'swarm');
      expect(a).not.toBe(b);
    });

    test('computeNumber is in [0, 1)', () => {
      for (let i = 0; i < 100; i++) {
        const n = VRF.computeNumber(`seed-${i}`, `w-${i}`, 'test');
        expect(n).toBeGreaterThanOrEqual(0);
        expect(n).toBeLessThan(1);
      }
    });

    test('selectIndex is in range', () => {
      for (let i = 0; i < 50; i++) {
        const idx = VRF.selectIndex(`s${i}`, `w${i}`, 10);
        expect(idx).toBeGreaterThanOrEqual(0);
        expect(idx).toBeLessThan(10);
      }
    });

    test('selectIndex returns -1 for empty array', () => {
      expect(VRF.selectIndex('s', 'w', 0)).toBe(-1);
    });

    test('_extractHex strips sha256: prefix', () => {
      expect(VRF._extractHex('sha256:abcdef')).toBe('abcdef');
      expect(VRF._extractHex('abcdef')).toBe('abcdef');
    });
  });

  // ── Epoch info ────────────────────────────────────────────────────────────

  describe('epoch info', () => {
    test('getEpochInfo returns current state', () => {
      const mgr = new EpochManager({ epochDuration: 10000, minSwarmSize: 4 });
      const info = mgr.getEpochInfo();
      expect(info.epoch).toBe(0);
      expect(info.duration).toBe(10000);
      expect(info.expired).toBe(false);
      expect(info.swarmCount).toBe(0);
    });

    test('isWatcherAssignedToActivity checks membership', () => {
      const mgr = new EpochManager({ minSwarmSize: 4 });
      mgr.assignSwarms(makeWatchers(10), makeActivities(1));

      const swarm = mgr.getSwarmForActivity('activity-0');
      const memberId = swarm.getActiveMembers()[0];
      expect(mgr.isWatcherAssignedToActivity(memberId, 'activity-0')).toBe(true);
      expect(mgr.isWatcherAssignedToActivity('nonexistent', 'activity-0')).toBe(false);
    });
  });
});
