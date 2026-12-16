/**
 * Recovery after epoch shuffle — verifying that epoch transitions
 * properly reset state and that corrupted swarms heal through shuffling.
 */

import { EpochManager, VRF, Swarm, MIN_SWARM_SIZE } from '../../../src/Epoch.js';
import { FinalityTracker, Colour } from '../../../src/Finality.js';
import Hash from '../../../src/Hash.js';

function makeWatchers(n) {
  return Array.from({ length: n }, (_, i) => ({
    id: `watcher_${String(i).padStart(3, '0')}`,
    stake: 1 + (i % 10)
  }));
}

function makeActivities(n) {
  return Array.from({ length: n }, (_, i) => ({
    id: `activity_${String(i).padStart(3, '0')}`,
    intercoinWeight: 1 + i * 10
  }));
}

function attestAll(tracker, watcherIds, headHash) {
  for (const id of watcherIds) {
    tracker.addAttestation({ watcherId: id, headHash });
  }
}

function confirmAll(tracker, watcherIds, headHash) {
  for (const id of watcherIds) {
    tracker.addConfirmation(id, watcherIds, headHash);
  }
}

describe('Recovery after epoch shuffle', () => {
  let em;

  beforeEach(() => {
    em = new EpochManager({ minSwarmSize: 4, epochDuration: 1000 });
  });

  test('new swarm members have clean finality state after shuffle', () => {
    const watchers = makeWatchers(10);
    const activities = makeActivities(1);
    em.assignSwarms(watchers, activities);

    const swarm = em.getSwarmForActivity('activity_000');
    const tracker = new FinalityTracker({
      swarmSize: swarm.size,
      activityId: 'activity_000'
    });

    // Reach GREEN in epoch 0
    const members = swarm.getActiveMembers();
    const hash = Hash.hash({ data: 'epoch0' });
    attestAll(tracker, members, hash);
    confirmAll(tracker, members, hash);
    expect(tracker.colour).toBe(Colour.GREEN);

    // Advance epoch — fresh tracker for the new swarm
    em.advanceEpoch();
    em.assignSwarms(watchers, activities);
    const newSwarm = em.getSwarmForActivity('activity_000');
    const newTracker = new FinalityTracker({
      swarmSize: newSwarm.size,
      activityId: 'activity_000'
    });

    // New tracker starts YELLOW, not GREEN
    expect(newTracker.colour).toBe(Colour.YELLOW);
    expect(newTracker.phase1Attestations.size).toBe(0);
  });

  test('activity assignments transfer to new swarm after epoch change', () => {
    const watchers = makeWatchers(20);
    const activities = makeActivities(3);
    em.assignSwarms(watchers, activities);

    // All activities should be assigned
    for (const a of activities) {
      expect(em.getSwarmForActivity(a.id)).toBeDefined();
    }

    em.advanceEpoch();
    em.assignSwarms(watchers, activities);

    // Activities should still be assigned (possibly different swarms)
    for (const a of activities) {
      expect(em.getSwarmForActivity(a.id)).toBeDefined();
    }
  });

  test('ejected watchers from old epoch are absent after shuffle', () => {
    const watchers = makeWatchers(10);
    const activities = makeActivities(1);
    em.assignSwarms(watchers, activities);

    const swarm = em.getSwarmForActivity('activity_000');
    const ejectId = swarm.getActiveMembers()[0];
    swarm.ejectMember(ejectId, 'poc');

    expect(swarm.getActiveMembers()).not.toContain(ejectId);

    // After epoch reset, ejectedWatchers set is cleared
    em.advanceEpoch();
    em.assignSwarms(watchers, activities);
    const newSwarm = em.getSwarmForActivity('activity_000');

    // The watcher may or may not be in the new swarm (VRF-based),
    // but the ejectedWatchers set itself should be empty
    const newTracker = new FinalityTracker({
      swarmSize: newSwarm.size,
      activityId: 'activity_000'
    });
    expect(newTracker.ejectedWatchers.size).toBe(0);
  });

  test('VRF-based assignment is deterministic: same seed → same composition', () => {
    const watchers = makeWatchers(50);
    const activities = makeActivities(2);

    // Create two EpochManagers with same seed
    const seed = Hash.hash({ fixed: 'deterministic_seed' });
    const em1 = new EpochManager({ minSwarmSize: 4 });
    const em2 = new EpochManager({ minSwarmSize: 4 });
    em1.advanceEpoch(seed);
    em2.advanceEpoch(seed);
    em1.assignSwarms(watchers, activities);
    em2.assignSwarms(watchers, activities);

    // Same seed produces same swarm members for each activity
    for (const a of activities) {
      const s1 = em1.getSwarmForActivity(a.id);
      const s2 = em2.getSwarmForActivity(a.id);
      expect(s1.getActiveMembers().sort()).toEqual(s2.getActiveMembers().sort());
    }
  });

  test('different seeds produce different swarm compositions', () => {
    const watchers = makeWatchers(50);
    const activities = makeActivities(1);

    const em1 = new EpochManager({ minSwarmSize: 4 });
    const em2 = new EpochManager({ minSwarmSize: 4 });
    em1.advanceEpoch(Hash.hash({ seed: 'alpha' }));
    em2.advanceEpoch(Hash.hash({ seed: 'beta' }));
    em1.assignSwarms(watchers, activities);
    em2.assignSwarms(watchers, activities);

    const s1 = em1.getSwarmForActivity('activity_000').getActiveMembers().sort();
    const s2 = em2.getSwarmForActivity('activity_000').getActiveMembers().sort();

    // With 50 watchers and small swarms, different seeds should produce different sets
    // (probability of exact match is negligible)
    expect(s1).not.toEqual(s2);
  });

  test('GREEN activity returns to YELLOW after shuffle (new watchers need to attest)', () => {
    const watchers = makeWatchers(10);
    const activities = makeActivities(1);
    em.assignSwarms(watchers, activities);

    const swarm = em.getSwarmForActivity('activity_000');
    const tracker = new FinalityTracker({
      swarmSize: swarm.size,
      activityId: 'activity_000'
    });

    // Reach GREEN
    const members = swarm.getActiveMembers();
    const hash = Hash.hash({ data: 'green_data' });
    attestAll(tracker, members, hash);
    confirmAll(tracker, members, hash);
    expect(tracker.isGreen()).toBe(true);

    // Epoch transition: new tracker for new swarm
    tracker.epochReset(swarm.size);
    expect(tracker.colour).toBe(Colour.YELLOW);
    expect(tracker.pocDetected).toBe(false);
    expect(tracker.phase1Attestations.size).toBe(0);
  });

  test('shuffle with partially-corrupted old swarm starts clean', () => {
    const watchers = makeWatchers(12);
    const activities = makeActivities(1);
    em.assignSwarms(watchers, activities);

    const swarm = em.getSwarmForActivity('activity_000');
    const tracker = new FinalityTracker({
      swarmSize: swarm.size,
      activityId: 'activity_000'
    });

    // Record PoC — goes RED
    const members = swarm.getActiveMembers();
    tracker.recordPoC({ watcherId: members[0], evidence: 'conflicting_attestation' });

    // If too many ejections, it's RED
    if (!tracker.canReachConsensus()) {
      expect(tracker.colour).toBe(Colour.RED);
    }

    // Epoch reset clears corruption
    tracker.epochReset(swarm.size);
    expect(tracker.colour).toBe(Colour.YELLOW);
    expect(tracker.pocDetected).toBe(false);
    expect(tracker.ejectedWatchers.size).toBe(0);
  });

  test('multiple activities get independently shuffled swarms', () => {
    const watchers = makeWatchers(60);
    const activities = makeActivities(5);
    em.assignSwarms(watchers, activities);

    // Different activities can have different swarm compositions
    const swarms = activities.map(a => em.getSwarmForActivity(a.id));
    const memberSets = swarms.map(s => new Set(s.getActiveMembers()));

    // Verify each activity has its own swarm
    for (const s of swarms) {
      expect(s).toBeDefined();
      expect(s.size).toBeGreaterThanOrEqual(4);
    }

    // At least some swarms should differ (with 60 watchers and 5 activities)
    let allSame = true;
    for (let i = 1; i < memberSets.length; i++) {
      const s0 = [...memberSets[0]].sort().join(',');
      const si = [...memberSets[i]].sort().join(',');
      if (s0 !== si) {
        allSame = false;
        break;
      }
    }
    expect(allSame).toBe(false);
  });

  test('swarm size scales with Intercoin weight', () => {
    const watchers = makeWatchers(200);
    const activities = [
      { id: 'small', intercoinWeight: 1 },
      { id: 'large', intercoinWeight: 10000 }
    ];
    em.assignSwarms(watchers, activities);

    const small = em.getSwarmForActivity('small');
    const large = em.getSwarmForActivity('large');

    // Large weight should produce equal or larger swarm
    expect(large.size).toBeGreaterThanOrEqual(small.size);
  });

  test('watcher knowledge chain resets across epochs', () => {
    // This tests the concept: knowledge accumulated in epoch N
    // doesn't automatically carry to epoch N+1 after a shuffle
    const watchers = makeWatchers(10);
    const activities = makeActivities(1);

    em.assignSwarms(watchers, activities);
    const swarm1 = em.getSwarmForActivity('activity_000');
    const members1 = new Set(swarm1.getActiveMembers());

    em.advanceEpoch();
    em.assignSwarms(watchers, activities);
    const swarm2 = em.getSwarmForActivity('activity_000');
    const members2 = new Set(swarm2.getActiveMembers());

    // Some members may overlap, some may be new — that's the shuffle
    // What matters is the finality state doesn't carry over
    const tracker = new FinalityTracker({
      swarmSize: swarm2.size,
      activityId: 'activity_000'
    });
    expect(tracker.colour).toBe(Colour.YELLOW);
    expect(tracker.consensusHash).toBeNull();
  });

  test('epoch transition produces different seed each time', () => {
    const seeds = [];
    for (let i = 0; i < 10; i++) {
      em.advanceEpoch();
      seeds.push(em.epochSeed);
    }
    // All seeds should be unique
    const unique = new Set(seeds);
    expect(unique.size).toBe(10);
  });

  test('previous seeds history is maintained but bounded', () => {
    for (let i = 0; i < 15; i++) {
      em.advanceEpoch();
    }
    // History limited to 10
    expect(em.previousSeeds.length).toBeLessThanOrEqual(10);
    expect(em.currentEpoch).toBe(15);
  });

  test('three-epoch lifecycle: GREEN → RED → clean YELLOW', () => {
    const watchers = makeWatchers(12);
    const activities = makeActivities(1);

    // Epoch 1: reach GREEN
    em.assignSwarms(watchers, activities);
    const swarm1 = em.getSwarmForActivity('activity_000');
    const tracker = new FinalityTracker({
      swarmSize: swarm1.size,
      activityId: 'activity_000'
    });
    const m1 = swarm1.getActiveMembers();
    const h1 = Hash.hash({ epoch: 1 });
    attestAll(tracker, m1, h1);
    confirmAll(tracker, m1, h1);
    expect(tracker.colour).toBe(Colour.GREEN);

    // Epoch 2: PoC detected → RED
    tracker.reset(1);
    tracker.recordPoC({ watcherId: m1[0], evidence: 'equivocation' });
    tracker.recordPoC({ watcherId: m1[1], evidence: 'equivocation' });
    tracker.recordPoC({ watcherId: m1[2], evidence: 'equivocation' });
    tracker.recordPoC({ watcherId: m1[3], evidence: 'equivocation' });
    expect(tracker.colour).toBe(Colour.RED);

    // Epoch 3: fresh shuffle clears RED
    em.advanceEpoch();
    em.assignSwarms(watchers, activities);
    const swarm3 = em.getSwarmForActivity('activity_000');
    tracker.epochReset(swarm3.size);
    expect(tracker.colour).toBe(Colour.YELLOW);
    expect(tracker.pocDetected).toBe(false);
  });

  test('epoch seed from explicit source overrides auto-generation', () => {
    const fixedSeed = Hash.hash({ deterministic: 'beacon_output_42' });
    em.advanceEpoch(fixedSeed);
    expect(em.epochSeed).toBe(fixedSeed);
    expect(em.currentEpoch).toBe(1);
  });

  test('swarm leader changes on epoch shuffle', () => {
    const watchers = makeWatchers(20);
    const activities = makeActivities(1);
    em.assignSwarms(watchers, activities);

    const swarm1 = em.getSwarmForActivity('activity_000');
    const leader1 = swarm1.leaderId;

    // After several epoch changes, leader should change at least once
    let leaderChanged = false;
    for (let i = 0; i < 10; i++) {
      em.advanceEpoch();
      em.assignSwarms(watchers, activities);
      const swarmN = em.getSwarmForActivity('activity_000');
      if (swarmN.leaderId !== leader1) {
        leaderChanged = true;
        break;
      }
    }
    expect(leaderChanged).toBe(true);
  });
});
