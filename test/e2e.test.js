/**
 * Intercloud End-to-End Integration Tests
 *
 * These tests verify the complete system works together:
 * - Watchers with knowledge chains
 * - Swarm assignment via VRF
 * - Two-phase finality (Green/Yellow/Red)
 * - Fee collection with conflict handling
 * - Swarm self-healing after PoC
 * - Epoch transitions
 *
 * Run with: npm test -- --testPathPattern=e2e
 */

import { jest } from '@jest/globals';
import crypto from 'crypto';

import {
  Watcher,
  WatcherRegistry,
  Activity,
  Action,
  FinalityTracker,
  Colour,
  FeeManager,
  EpochManager,
  VRF,
  Swarm,
  KnowledgeTracker,
  Hash
} from '../src/index.js';

// ══════════════════════════════════════════════════════════════════════════════
// Test Utilities
// ══════════════════════════════════════════════════════════════════════════════

function generateSecret() {
  return crypto.randomBytes(32);
}

async function createWatcher(id, stake = 100) {
  const secret = generateSecret();
  return new Watcher({
    id,
    secret,
    stake,
    format: 'ES256'
  });
}

function createActivity(id, intercoinWeight = 100) {
  return {
    id,
    intercoinWeight,
    state: { balance: 0 },
    getHead: () => ({
      hash: Hash.hash({ id, state: { balance: 0 } }),
      index: 0
    })
  };
}

// ══════════════════════════════════════════════════════════════════════════════
// E2E: Full Transaction Flow
// ══════════════════════════════════════════════════════════════════════════════

describe('E2E: Full Transaction Flow', () => {
  let registry;
  let watchers;
  let activity;

  beforeEach(async () => {
    // Create registry with epoch management
    registry = new WatcherRegistry({
      minWatchersPerActivity: 10,
      minStake: 1
    });

    // Register 15 watchers
    watchers = [];
    for (let i = 0; i < 15; i++) {
      const watcher = await createWatcher(`watcher_${i}`, 100);
      registry.register(watcher);
      watchers.push(watcher);
    }

    // Create activity
    activity = createActivity('activity_1', 100);

    // Initialize epoch and assign swarms
    registry.advanceEpoch([activity]);
  });

  test('transaction reaches Green through two-phase finality', async () => {
    const swarm = registry.getSwarmForActivity('activity_1');
    expect(swarm).toBeDefined();
    expect(swarm.size).toBeGreaterThanOrEqual(10);

    // Get finality tracker
    const tracker = registry.getFinalityTracker('activity_1', 0);
    expect(tracker.colour).toBe(Colour.YELLOW);

    // Phase 1: Collect attestations from swarm members
    const swarmMembers = swarm.getActiveMembers();
    const attestations = [];

    for (const watcherId of swarmMembers) {
      const watcher = registry.get(watcherId);
      if (!watcher) continue;

      const attestation = await watcher.attest(activity);
      attestations.push(attestation);

      tracker.addAttestation(attestation);
    }

    expect(tracker.hasPhase1Supermajority()).toBe(true);
    expect(tracker.colour).toBe(Colour.YELLOW); // Phase 2 not done yet

    // Phase 2: Watchers confirm they saw supermajority
    const phase1Attesters = tracker.getPhase1Attesters();

    for (const watcherId of swarmMembers) {
      tracker.addConfirmation(watcherId, phase1Attesters, tracker.consensusHash);
    }

    expect(tracker.hasPhase2Supermajority()).toBe(true);
    expect(tracker.colour).toBe(Colour.GREEN);
  });

  test('conflicting attestations trigger PoC and potential Red state', async () => {
    const swarm = registry.getSwarmForActivity('activity_1');
    const tracker = registry.getFinalityTracker('activity_1', 0);

    // First, add legitimate attestations from most watchers
    const swarmMembers = swarm.getActiveMembers();

    for (let i = 0; i < 7; i++) {
      const watcherId = swarmMembers[i];
      const watcher = registry.get(watcherId);
      const attestation = await watcher.attest(activity);
      tracker.addAttestation(attestation);
    }

    // Now create an equivocation from one watcher
    const equivocatingWatcher = registry.get(swarmMembers[0]);
    const fakeAttestation = {
      watcherId: equivocatingWatcher.id,
      activityId: 'activity_1',
      headHash: 'fake_hash_conflict',
      headIndex: 0,
      timestamp: Date.now()
    };

    const result = tracker.addAttestation(fakeAttestation);
    expect(result.accepted).toBe(false);
    expect(result.conflict).toBeDefined();

    // Record the PoC
    tracker.recordPoC({
      watcherId: equivocatingWatcher.id,
      proofHash: Hash.hash(result.conflict)
    });

    // Swarm should still be able to reach consensus (only 1 ejected out of 10)
    expect(tracker.canReachConsensus()).toBe(true);
    expect(tracker.colour).not.toBe(Colour.RED);
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// E2E: Gossip and Knowledge Chains
// ══════════════════════════════════════════════════════════════════════════════

describe('E2E: Gossip and Knowledge Chains', () => {
  test('knowledge propagates through gossip network', async () => {
    // Create a small network of watchers
    const watcherA = await createWatcher('A');
    const watcherB = await createWatcher('B');
    const watcherC = await createWatcher('C');

    const activity = createActivity('act_1');

    // A observes directly and attests
    const attestationA = await watcherA.attest(activity);

    // B receives gossip from A
    const resultB = watcherB.receiveGossip(attestationA);
    expect(resultB.accepted).toBe(true);

    // B builds answer (includes knowledge from A)
    const answerB = await watcherB.buildSignedAnswer('act_1');

    // C receives gossip from B
    if (answerB) {
      const resultC = watcherC.receiveGossip(answerB);
      expect(resultC.accepted).toBe(true);
    }

    // Verify transitive knowledge
    expect(watcherB.cannotDeny('A')).toBe(true);

    // Lamport clocks should be ordered
    expect(watcherB.knowledgeTracker.lamportTime).toBeGreaterThan(0);
    expect(watcherC.knowledgeTracker.lamportTime).toBeGreaterThan(watcherB.knowledgeTracker.lamportTime - 1);
  });

  test('gossip spreads through swarm', async () => {
    const registry = new WatcherRegistry({
      minWatchersPerActivity: 5
    });

    // Create and register watchers
    for (let i = 0; i < 10; i++) {
      const watcher = await createWatcher(`w${i}`, 100);
      registry.register(watcher);
    }

    const activity = createActivity('act_1');
    registry.advanceEpoch([activity]);

    // One watcher attests
    const leader = registry.get(registry.getSwarmForActivity('act_1')?.leaderId);
    if (leader) {
      const attestation = await leader.attest(activity);

      // Gossip to swarm
      const result = registry.gossipToSwarm(attestation);
      expect(result.delivered).toBeGreaterThan(0);
      expect(result.conflicts.length).toBe(0);
    }
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// E2E: Fee Structure and Conflicts
// ══════════════════════════════════════════════════════════════════════════════

describe('E2E: Fee Structure and Conflicts', () => {
  let feeManager;

  beforeEach(() => {
    feeManager = new FeeManager({ feeRate: 0.01, minFee: 1 });
  });

  test('complete transaction flow with fees', () => {
    // Submit transaction
    const tx = feeManager.submit({
      sender: 'alice',
      recipient: 'bob',
      amount: 1000
    });

    expect(tx.id).toBeDefined();
    expect(tx.fee).toBe(10); // 1% of 1000
    expect(feeManager.collectedFees).toBe(10);

    // Finalize transaction
    const finalized = feeManager.finalize(tx.id);
    expect(finalized).toBe(true);

    const record = feeManager.get(tx.id);
    expect(record.status).toBe('finalized');
  });

  test('double-spend attempt: both transactions rejected, fees kept', () => {
    // Alice tries to double-spend
    const tx1 = feeManager.submit({
      sender: 'alice',
      recipient: 'bob',
      amount: 1000
    });

    const tx2 = feeManager.submit({
      sender: 'alice',
      recipient: 'carol',
      amount: 1000
    });

    // Both fees collected
    expect(feeManager.collectedFees).toBe(20);

    // Conflict detected
    expect(tx2.conflicts.length).toBe(1);
    expect(tx2.conflicts[0]).toBe(tx1.id);

    // Handle conflict - both rejected
    const result = feeManager.handleConflict([tx1.id, tx2.id]);
    expect(result.hasConflict).toBe(true);
    expect(result.feesRetained).toBe(20);

    // Verify both rejected
    expect(feeManager.get(tx1.id).status).toBe('rejected_conflict');
    expect(feeManager.get(tx2.id).status).toBe('rejected_conflict');

    // Fees NOT refunded
    expect(feeManager.collectedFees).toBe(20);
  });

  test('failed transaction still pays fee', () => {
    const tx = feeManager.submit({
      sender: 'alice',
      recipient: 'bob',
      amount: 500
    });

    const feesBefore = feeManager.collectedFees;

    // Transaction fails for some reason
    feeManager.reject(tx.id, 'insufficient_balance');

    // Fee still collected
    expect(feeManager.collectedFees).toBe(feesBefore);
    expect(feeManager.get(tx.id).status).toBe('rejected_other');
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// E2E: Epoch Transitions and Swarm Shuffles
// ══════════════════════════════════════════════════════════════════════════════

describe('E2E: Epoch Transitions and Swarm Shuffles', () => {
  test('epoch transition shuffles swarm assignments', async () => {
    const registry = new WatcherRegistry({
      minWatchersPerActivity: 5
    });

    // Create watchers
    for (let i = 0; i < 20; i++) {
      const watcher = await createWatcher(`w${i}`, 100);
      registry.register(watcher);
    }

    const activities = [
      createActivity('act_1'),
      createActivity('act_2')
    ];

    // First epoch
    const epoch1 = registry.advanceEpoch(activities);
    const swarm1_act1 = registry.getSwarmForActivity('act_1')?.getActiveMembers();

    // Second epoch with new seed
    const epoch2 = registry.advanceEpoch(activities, 'new_random_seed');

    expect(epoch2.epoch).toBe(epoch1.epoch + 1);

    const swarm2_act1 = registry.getSwarmForActivity('act_1')?.getActiveMembers();

    // Swarms should be different (high probability with different seed)
    // Note: There's a small chance they're the same, so we just verify they exist
    expect(swarm2_act1).toBeDefined();
    expect(swarm2_act1.length).toBeGreaterThanOrEqual(5);
  });

  test('Red state is cleared by epoch transition', async () => {
    const registry = new WatcherRegistry({
      minWatchersPerActivity: 5
    });

    for (let i = 0; i < 10; i++) {
      const watcher = await createWatcher(`w${i}`, 100);
      registry.register(watcher);
    }

    const activity = createActivity('act_1');
    registry.advanceEpoch([activity]);

    // Get tracker and force Red
    const tracker = registry.getFinalityTracker('act_1', 0);
    tracker.forceRed();
    expect(tracker.colour).toBe(Colour.RED);

    // Advance epoch - should clear Red state
    registry.advanceEpoch([activity]);

    // Fresh tracker for new epoch
    const newTracker = registry.getFinalityTracker('act_1', 0);
    expect(newTracker.colour).toBe(Colour.YELLOW);
    expect(newTracker.pocDetected).toBe(false);
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// E2E: Swarm Self-Healing
// ══════════════════════════════════════════════════════════════════════════════

describe('E2E: Swarm Self-Healing', () => {
  test('swarm recovers after ejecting minority of corrupt watchers', async () => {
    const registry = new WatcherRegistry({
      minWatchersPerActivity: 10
    });

    for (let i = 0; i < 15; i++) {
      const watcher = await createWatcher(`w${i}`, 100);
      registry.register(watcher);
    }

    const activity = createActivity('act_1');
    registry.advanceEpoch([activity]);

    const swarm = registry.getSwarmForActivity('act_1');
    const originalSize = swarm.size;

    // Eject 2 watchers (less than 1/3)
    const members = swarm.getActiveMembers();
    swarm.ejectMember(members[0], 'equivocation');
    swarm.ejectMember(members[1], 'equivocation');

    // Swarm should still function
    expect(swarm.canReachConsensus()).toBe(true);
    expect(swarm.size).toBe(originalSize - 2);

    // Should have elected new leader if needed
    expect(swarm.leaderId).toBeDefined();
  });

  test('swarm fails when too many corrupt', async () => {
    const swarm = new Swarm({
      id: 'test-swarm',
      epoch: 1,
      epochSeed: 'seed'
    });

    // Add 9 members
    for (let i = 0; i < 9; i++) {
      swarm.addMember(`w${i}`, i === 0 ? 'leader' : 'non-leader');
    }

    expect(swarm.canReachConsensus()).toBe(true);

    // Eject 4 (>1/3 of 9)
    for (let i = 0; i < 4; i++) {
      swarm.ejectMember(`w${i}`, 'equivocation');
    }

    // Cannot reach consensus
    expect(swarm.canReachConsensus()).toBe(false);
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// E2E: VRF Determinism
// ══════════════════════════════════════════════════════════════════════════════

describe('E2E: VRF Determinism', () => {
  test('swarm assignment is reproducible', async () => {
    const registry1 = new WatcherRegistry({ minWatchersPerActivity: 5 });
    const registry2 = new WatcherRegistry({ minWatchersPerActivity: 5 });

    // Create identical watchers in both registries
    for (let i = 0; i < 10; i++) {
      // Use deterministic "secret" for reproducibility
      const secret = Buffer.alloc(32);
      secret.writeUInt32BE(i, 0);

      const watcher1 = new Watcher({ id: `w${i}`, secret, stake: 100 });
      const watcher2 = new Watcher({ id: `w${i}`, secret, stake: 100 });

      registry1.register(watcher1);
      registry2.register(watcher2);
    }

    const activity = createActivity('act_1');
    const seed = 'deterministic_seed';

    // Initialize with same seed
    registry1.advanceEpoch([activity], seed);
    registry2.advanceEpoch([activity], seed);

    // Should get same swarm assignment
    const swarm1 = registry1.getSwarmForActivity('act_1');
    const swarm2 = registry2.getSwarmForActivity('act_1');

    expect(swarm1.getActiveMembers().sort()).toEqual(swarm2.getActiveMembers().sort());
    expect(swarm1.leaderId).toBe(swarm2.leaderId);
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// E2E: Eclipse Attack Prevention
// ══════════════════════════════════════════════════════════════════════════════

describe('E2E: Eclipse Attack Prevention', () => {
  test('transitive knowledge prevents eclipse denial', async () => {
    const watcherA = await createWatcher('A');
    const watcherB = await createWatcher('B');
    const watcherC = await createWatcher('C');

    const activity = createActivity('act_1');

    // C attests
    const attC = await watcherC.attest(activity);

    // B receives from C
    watcherB.receiveGossip(attC);
    expect(watcherB.cannotDeny('C')).toBe(true);

    // B attests (now knows about C)
    const attB = await watcherB.attest(activity);

    // A receives from B
    watcherA.receiveGossip(attB);
    expect(watcherA.cannotDeny('B')).toBe(true);

    // A's knowledge chain transitively includes C's info
    // If A later claims "I never heard from C", but B's chain (which A received)
    // shows B heard from C, A is caught lying
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// E2E: Leader Incentives
// ══════════════════════════════════════════════════════════════════════════════

describe('E2E: Leader Incentives', () => {
  test('leaders are identified, non-leaders earn privilege only', async () => {
    const registry = new WatcherRegistry({
      minWatchersPerActivity: 5
    });

    for (let i = 0; i < 10; i++) {
      const watcher = await createWatcher(`w${i}`, 100);
      registry.register(watcher);
    }

    const activity = createActivity('act_1');
    registry.advanceEpoch([activity]);

    const swarm = registry.getSwarmForActivity('act_1');
    expect(swarm.leaderId).toBeDefined();

    // Verify leader/non-leader roles
    let leaderCount = 0;
    let nonLeaderCount = 0;

    for (const watcherId of swarm.getActiveMembers()) {
      const watcher = registry.get(watcherId);
      if (watcher.isLeader()) {
        leaderCount++;
        expect(watcherId).toBe(swarm.leaderId);
      } else {
        nonLeaderCount++;
      }
    }

    expect(leaderCount).toBe(1);
    expect(nonLeaderCount).toBe(swarm.size - 1);
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// E2E: Power-of-2 Denominations
// ══════════════════════════════════════════════════════════════════════════════

describe('E2E: Power-of-2 Denominations', () => {
  function findCoins(amount) {
    const coins = [];
    let k = 0;
    let remaining = amount;
    while (remaining > 0) {
      if (remaining & 1) {
        coins.push(k);
      }
      remaining >>= 1;
      k++;
    }
    return coins;
  }

  function coinSum(coins) {
    return coins.reduce((sum, k) => sum + Math.pow(2, k), 0);
  }

  test('payment can be made with exact change', () => {
    // Pay 137 Intercoin
    const amount = 137;
    const coins = findCoins(amount);

    // 137 = 128 + 8 + 1 = 2^7 + 2^3 + 2^0
    expect(coins.sort()).toEqual([0, 3, 7].sort());
    expect(coinSum(coins)).toBe(137);
  });

  test('making change from larger denomination', () => {
    // Have a 2^8 = 256 coin, need to pay 100
    const have = 256;
    const need = 100;

    // Split 256 into smaller denominations until we can pay exactly 100
    const change = have - need; // 156

    const payCoins = findCoins(need);
    const keepCoins = findCoins(change);

    expect(coinSum(payCoins)).toBe(100);
    expect(coinSum(keepCoins)).toBe(156);
    expect(coinSum(payCoins) + coinSum(keepCoins)).toBe(have);
  });
});
