/**
 * Tests for Inter.Watcher — Chilling-effect consensus
 */

import { jest } from '@jest/globals';
import {
  Watcher,
  WatcherRegistry,
  createChallenge,
  attestationMatchesActivity,
  calculateConsensus
} from '../src/Watcher.js';
import { Activity } from '../src/Activity.js';
import Crypto from '../src/Crypto.js';
import Hash from '../src/Hash.js';

// Helper to create a watcher with keypair
async function createWatcherWithKeys(opts = {}) {
  const secret = Crypto.generateSecret();
  const { publicKey, privateKey } = await Crypto.deriveKeypair(secret, 'ES256');
  return new Watcher({
    secret: privateKey,
    publicKey,
    ...opts
  });
}

// Helper to create an activity with some actions
async function createActivityWithActions(id, actionCount = 3) {
  const secret = Crypto.generateSecret();
  const { privateKey } = await Crypto.deriveKeypair(secret, 'ES256');
  const activity = new Activity({ id });

  for (let i = 0; i < actionCount; i++) {
    await activity.createAction(`action-${i}`, { value: i }, privateKey);
  }

  return activity;
}

// ══════════════════════════════════════════════════════════════════════════════
// Watcher Class
// ══════════════════════════════════════════════════════════════════════════════

describe('Watcher', () => {
  describe('construction', () => {
    test('requires secret', () => {
      expect(() => new Watcher({}))
        .toThrow('secret (private key) is required');
    });

    test('creates watcher with secret', async () => {
      const watcher = await createWatcherWithKeys();

      expect(watcher.id).toBeDefined();
      expect(watcher.active).toBe(true);
      expect(watcher.stake).toBe(0);
    });

    test('creates watcher with custom id', async () => {
      const watcher = await createWatcherWithKeys({ id: 'my-watcher' });
      expect(watcher.id).toBe('my-watcher');
    });

    test('creates watcher with initial stake', async () => {
      const watcher = await createWatcherWithKeys({ stake: 1000 });
      expect(watcher.stake).toBe(1000);
    });
  });

  describe('attestation', () => {
    test('creates signed attestation for activity', async () => {
      const watcher = await createWatcherWithKeys();
      const activity = await createActivityWithActions('test-activity');

      const attestation = await watcher.attest(activity);

      expect(attestation.watcherId).toBe(watcher.id);
      expect(attestation.activityId).toBe('test-activity');
      expect(attestation.headHash).toBe(activity.getHead().hash);
      expect(attestation.headIndex).toBe(activity.getHead().index);
      expect(attestation.timestamp).toBeDefined();
      expect(attestation.signature).toBeDefined();
      expect(attestation.signature.algorithm).toBe('ES256');
    });

    test('tracks attested activities', async () => {
      const watcher = await createWatcherWithKeys();
      const activity = await createActivityWithActions('test-activity');

      await watcher.attest(activity);

      expect(watcher.hasAttested('test-activity')).toBe(true);
      expect(watcher.hasAttested('other-activity')).toBe(false);
    });

    test('records attestation statistics', async () => {
      const watcher = await createWatcherWithKeys();
      const activity = await createActivityWithActions('test-activity');

      await watcher.attest(activity);
      await watcher.attest(activity);

      expect(watcher.stats.attestationsIssued).toBe(2);
    });

    test('inactive watcher cannot attest', async () => {
      const watcher = await createWatcherWithKeys();
      watcher.forfeitStake();
      const activity = await createActivityWithActions('test-activity');

      await expect(watcher.attest(activity))
        .rejects.toThrow('watcher is inactive');
    });
  });

  describe('challenge response', () => {
    test('answers challenge with attestation', async () => {
      const watcher = await createWatcherWithKeys();
      const activity = await createActivityWithActions('test-activity');
      const challenge = createChallenge('test-activity');

      const response = await watcher.answerChallenge(challenge, activity);

      expect(response.challengeNonce).toBe(challenge.nonce);
      expect(response.attestation).toBeDefined();
      expect(response.attestation.activityId).toBe('test-activity');
    });

    test('records challenge statistics', async () => {
      const watcher = await createWatcherWithKeys();
      const activity = await createActivityWithActions('test-activity');
      const challenge = createChallenge('test-activity');

      await watcher.answerChallenge(challenge, activity);

      expect(watcher.stats.challengesAnswered).toBe(1);
    });
  });

  describe('stake management', () => {
    test('adds stake', async () => {
      const watcher = await createWatcherWithKeys({ stake: 100 });
      watcher.addStake(50);

      expect(watcher.stake).toBe(150);
    });

    test('rejects negative stake', async () => {
      const watcher = await createWatcherWithKeys();

      expect(() => watcher.addStake(-10))
        .toThrow('Stake amount must be positive');
    });

    test('forfeits stake on equivocation', async () => {
      const watcher = await createWatcherWithKeys({ stake: 1000 });

      const forfeited = watcher.forfeitStake();

      expect(forfeited).toBe(1000);
      expect(watcher.stake).toBe(0);
      expect(watcher.active).toBe(false);
      expect(watcher.removedAt).toBeDefined();
      expect(watcher.removalReason).toBe('equivocation');
    });

    test('records rewards', async () => {
      const watcher = await createWatcherWithKeys();
      watcher.recordReward(50);
      watcher.recordReward(25);

      expect(watcher.stats.rewardsEarned).toBe(75);
    });
  });

  describe('status', () => {
    test('returns comprehensive status', async () => {
      const watcher = await createWatcherWithKeys({ id: 'test', stake: 500 });
      const activity = await createActivityWithActions('test-activity');
      await watcher.attest(activity);

      const status = watcher.getStatus();

      expect(status.id).toBe('test');
      expect(status.active).toBe(true);
      expect(status.stake).toBe(500);
      expect(status.attestedCount).toBe(1);
      expect(status.stats.attestationsIssued).toBe(1);
    });
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// Watcher Registry
// ══════════════════════════════════════════════════════════════════════════════

describe('WatcherRegistry', () => {
  let registry;

  beforeEach(() => {
    registry = new WatcherRegistry();
  });

  describe('registration', () => {
    test('registers a watcher', async () => {
      const watcher = await createWatcherWithKeys({ id: 'w1' });
      registry.register(watcher);

      expect(registry.get('w1')).toBe(watcher);
      expect(registry.list()).toContain('w1');
    });

    test('rejects duplicate registration', async () => {
      const watcher = await createWatcherWithKeys({ id: 'w1' });
      registry.register(watcher);

      const watcher2 = await createWatcherWithKeys({ id: 'w1' });
      expect(() => registry.register(watcher2))
        .toThrow("Watcher 'w1' already registered");
    });

    test('enforces minimum stake', async () => {
      registry = new WatcherRegistry({ minStake: 100 });
      const watcher = await createWatcherWithKeys({ id: 'w1', stake: 50 });

      expect(() => registry.register(watcher))
        .toThrow('Insufficient stake');
    });

    test('unregisters a watcher', async () => {
      const watcher = await createWatcherWithKeys({ id: 'w1' });
      registry.register(watcher);
      registry.unregister('w1');

      expect(registry.get('w1')).toBeUndefined();
    });
  });

  describe('activity assignment', () => {
    beforeEach(async () => {
      // Register several watchers with different stakes
      for (let i = 1; i <= 5; i++) {
        const watcher = await createWatcherWithKeys({
          id: `w${i}`,
          stake: i * 100
        });
        registry.register(watcher);
      }
    });

    test('assigns watchers to activity', () => {
      const assigned = registry.assign('activity-1', 3);

      expect(assigned).toHaveLength(3);
      expect(registry.getAssignedWatchers('activity-1')).toHaveLength(3);
    });

    test('uses stake-weighted selection', () => {
      // Run multiple assignments and verify higher-stake watchers appear more often
      const counts = { w1: 0, w2: 0, w3: 0, w4: 0, w5: 0 };

      for (let i = 0; i < 100; i++) {
        const assigned = registry.assign(`activity-${i}`, 2);
        for (const id of assigned) {
          counts[id]++;
        }
      }

      // Higher stake watchers (w4, w5) should be assigned more often
      // This is probabilistic, but with 100 samples should be clear
      expect(counts.w5 + counts.w4).toBeGreaterThan(counts.w1 + counts.w2);
    });

    test('checks if watcher is assigned', () => {
      const assigned = registry.assign('activity-1', 3);

      expect(registry.isAssigned(assigned[0], 'activity-1')).toBe(true);
      expect(registry.isAssigned('nonexistent', 'activity-1')).toBe(false);
    });
  });

  describe('attestation verification', () => {
    test('verifies valid attestation', async () => {
      const watcher = await createWatcherWithKeys({ id: 'w1' });
      registry.register(watcher);

      const activity = await createActivityWithActions('test-activity');
      const attestation = await watcher.attest(activity);

      const valid = await registry.verifyAttestation(attestation);
      expect(valid).toBe(true);
    });

    test('rejects attestation from unknown watcher', async () => {
      const watcher = await createWatcherWithKeys({ id: 'unknown' });
      const activity = await createActivityWithActions('test-activity');
      const attestation = await watcher.attest(activity);

      const valid = await registry.verifyAttestation(attestation);
      expect(valid).toBe(false);
    });

    test('stores attestations', async () => {
      const watcher = await createWatcherWithKeys({ id: 'w1' });
      registry.register(watcher);

      const activity = await createActivityWithActions('test-activity');
      const attestation = await watcher.attest(activity);

      const result = await registry.storeAttestation(attestation);
      expect(result.stored).toBe(true);
    });
  });

  describe('equivocation detection', () => {
    test('detects equivocation from conflicting attestations', async () => {
      const watcher = await createWatcherWithKeys({ id: 'w1' });
      registry.register(watcher);

      // Create two attestations with different headHashes for same index
      const a1 = {
        watcherId: 'w1',
        activityId: 'activity-1',
        headHash: 'hash-a',
        headIndex: 5,
        timestamp: Date.now(),
        signature: { algorithm: 'ES256', bytes: [] }
      };

      const a2 = {
        watcherId: 'w1',
        activityId: 'activity-1',
        headHash: 'hash-b',  // Different hash!
        headIndex: 5,
        timestamp: Date.now() + 1,
        signature: { algorithm: 'ES256', bytes: [] }
      };

      const proof = registry.detectEquivocation(a1, a2);

      expect(proof).not.toBeNull();
      expect(proof.watcherId).toBe('w1');
      expect(proof.attestation1.headHash).toBe('hash-a');
      expect(proof.attestation2.headHash).toBe('hash-b');
    });

    test('no equivocation if same headHash', async () => {
      const a1 = {
        watcherId: 'w1',
        activityId: 'activity-1',
        headHash: 'same-hash',
        headIndex: 5,
        timestamp: Date.now()
      };

      const a2 = {
        watcherId: 'w1',
        activityId: 'activity-1',
        headHash: 'same-hash',
        headIndex: 5,
        timestamp: Date.now() + 1
      };

      const proof = registry.detectEquivocation(a1, a2);
      expect(proof).toBeNull();
    });

    test('no equivocation if different watchers', async () => {
      const a1 = {
        watcherId: 'w1',
        activityId: 'activity-1',
        headHash: 'hash-a',
        headIndex: 5
      };

      const a2 = {
        watcherId: 'w2',  // Different watcher
        activityId: 'activity-1',
        headHash: 'hash-b',
        headIndex: 5
      };

      const proof = registry.detectEquivocation(a1, a2);
      expect(proof).toBeNull();
    });

    test('equivocation detected on store triggers forfeiture', async () => {
      const watcher = await createWatcherWithKeys({ id: 'w1', stake: 1000 });
      registry.register(watcher);

      // Create valid attestation
      const activity = await createActivityWithActions('test-activity');
      const attestation1 = await watcher.attest(activity);
      await registry.storeAttestation(attestation1);

      // Create conflicting attestation (fake, manually constructed)
      const attestation2 = {
        ...attestation1,
        headHash: 'conflicting-hash-' + Math.random(),
        timestamp: Date.now() + 1,
        nonce: 'different-nonce'
      };

      const result = await registry.storeAttestation(attestation2);

      expect(result.equivocation).toBeDefined();
      expect(watcher.active).toBe(false);
      expect(watcher.stake).toBe(0);
    });

    test('equivocation hook is called', async () => {
      const equivocations = [];
      registry = new WatcherRegistry({
        onEquivocation: (proof) => equivocations.push(proof)
      });

      const watcher = await createWatcherWithKeys({ id: 'w1', stake: 1000 });
      registry.register(watcher);

      const activity = await createActivityWithActions('test-activity');
      const attestation1 = await watcher.attest(activity);
      await registry.storeAttestation(attestation1);

      const attestation2 = {
        ...attestation1,
        headHash: 'conflicting-hash',
        timestamp: Date.now() + 1,
        nonce: 'different-nonce'
      };

      await registry.storeAttestation(attestation2);

      expect(equivocations).toHaveLength(1);
      expect(equivocations[0].watcherId).toBe('w1');
    });
  });

  describe('challenge protocol', () => {
    test('issues challenge to assigned watchers', async () => {
      // Setup watchers
      for (let i = 1; i <= 3; i++) {
        const watcher = await createWatcherWithKeys({ id: `w${i}`, stake: 100 });
        registry.register(watcher);
      }

      const activity = await createActivityWithActions('test-activity');
      registry.assign('test-activity', 3);

      const { responses, equivocations } = await registry.issueChallenge('test-activity', activity);

      expect(responses).toHaveLength(3);
      expect(equivocations).toHaveLength(0);

      // All responses should attest to same state
      const hashes = new Set(responses.map(r => r.attestation.headHash));
      expect(hashes.size).toBe(1);
    });
  });

  describe('forfeiture distribution', () => {
    test('distributes forfeited stake to other watchers', async () => {
      const rewards = [];
      registry = new WatcherRegistry({
        onReward: (info) => rewards.push(info)
      });

      // Register watchers with different stakes
      const w1 = await createWatcherWithKeys({ id: 'w1', stake: 1000 });
      const w2 = await createWatcherWithKeys({ id: 'w2', stake: 500 });
      const w3 = await createWatcherWithKeys({ id: 'w3', stake: 500 });

      registry.register(w1);
      registry.register(w2);
      registry.register(w3);

      // Trigger equivocation for w1
      const activity = await createActivityWithActions('test-activity');
      const attestation1 = await w1.attest(activity);
      await registry.storeAttestation(attestation1);

      const attestation2 = {
        ...attestation1,
        headHash: 'conflicting',
        timestamp: Date.now() + 1,
        nonce: 'different'
      };
      await registry.storeAttestation(attestation2);

      // Check rewards were distributed
      expect(rewards).toHaveLength(1);
      expect(rewards[0].amount).toBe(1000);
      expect(rewards[0].submitterShare).toBe(500);
      expect(rewards[0].watcherShare).toBe(500);

      // w2 and w3 should have received rewards
      expect(w2.stats.rewardsEarned).toBeGreaterThan(0);
      expect(w3.stats.rewardsEarned).toBeGreaterThan(0);
    });
  });

  describe('statistics', () => {
    test('provides registry statistics', async () => {
      for (let i = 1; i <= 5; i++) {
        const watcher = await createWatcherWithKeys({ id: `w${i}`, stake: i * 100 });
        registry.register(watcher);
      }

      registry.assign('activity-1', 3);
      registry.assign('activity-2', 2);

      const stats = registry.getStats();

      expect(stats.totalWatchers).toBe(5);
      expect(stats.activeWatchers).toBe(5);
      expect(stats.totalStake).toBe(1500); // 100+200+300+400+500
      expect(stats.assignedActivities).toBe(2);
    });
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// Utility Functions
// ══════════════════════════════════════════════════════════════════════════════

describe('Attestation Utilities', () => {
  describe('createChallenge', () => {
    test('creates challenge with required fields', () => {
      const challenge = createChallenge('activity-1');

      expect(challenge.activityId).toBe('activity-1');
      expect(challenge.requesterId).toBeDefined();
      expect(challenge.timestamp).toBeDefined();
      expect(challenge.nonce).toBeDefined();
    });

    test('creates unique challenges', () => {
      const c1 = createChallenge('activity-1');
      const c2 = createChallenge('activity-1');

      expect(c1.nonce).not.toBe(c2.nonce);
    });
  });

  describe('attestationMatchesActivity', () => {
    test('returns true for matching attestation', async () => {
      const watcher = await createWatcherWithKeys();
      const activity = await createActivityWithActions('test-activity');
      const attestation = await watcher.attest(activity);

      expect(attestationMatchesActivity(attestation, activity)).toBe(true);
    });

    test('returns false for mismatched activity id', async () => {
      const watcher = await createWatcherWithKeys();
      const activity1 = await createActivityWithActions('activity-1');
      const activity2 = await createActivityWithActions('activity-2');

      const attestation = await watcher.attest(activity1);

      expect(attestationMatchesActivity(attestation, activity2)).toBe(false);
    });

    test('returns false for outdated attestation', async () => {
      const watcher = await createWatcherWithKeys();
      const secret = Crypto.generateSecret();
      const { privateKey } = await Crypto.deriveKeypair(secret, 'ES256');
      const activity = new Activity({ id: 'test-activity' });

      // Create action and attest
      await activity.createAction('action-1', {}, privateKey);
      const attestation = await watcher.attest(activity);

      // Add more actions
      await activity.createAction('action-2', {}, privateKey);

      // Attestation is now outdated
      expect(attestationMatchesActivity(attestation, activity)).toBe(false);
    });
  });

  describe('calculateConsensus', () => {
    test('returns null consensus for empty attestations', () => {
      const result = calculateConsensus([]);

      expect(result.consensus).toBeNull();
      expect(result.agreement).toBe(0);
    });

    test('returns full consensus when all agree', () => {
      const attestations = [
        { headHash: 'hash-a', headIndex: 5, watcherId: 'w1' },
        { headHash: 'hash-a', headIndex: 5, watcherId: 'w2' },
        { headHash: 'hash-a', headIndex: 5, watcherId: 'w3' }
      ];

      const result = calculateConsensus(attestations);

      expect(result.consensus.headHash).toBe('hash-a');
      expect(result.agreement).toBe(1.0);
      expect(result.dissent).toHaveLength(0);
    });

    test('returns majority consensus with dissent', () => {
      const attestations = [
        { headHash: 'hash-a', headIndex: 5, watcherId: 'w1' },
        { headHash: 'hash-a', headIndex: 5, watcherId: 'w2' },
        { headHash: 'hash-b', headIndex: 5, watcherId: 'w3' }  // Dissenter
      ];

      const result = calculateConsensus(attestations);

      expect(result.consensus.headHash).toBe('hash-a');
      expect(result.agreement).toBeCloseTo(0.666, 2);
      expect(result.dissent).toHaveLength(1);
      expect(result.dissent[0].watcherId).toBe('w3');
    });

    test('handles tie by selecting first majority', () => {
      const attestations = [
        { headHash: 'hash-a', headIndex: 5, watcherId: 'w1' },
        { headHash: 'hash-b', headIndex: 5, watcherId: 'w2' }
      ];

      const result = calculateConsensus(attestations);

      // One of them should be consensus
      expect(['hash-a', 'hash-b']).toContain(result.consensus.headHash);
      expect(result.agreement).toBe(0.5);
      expect(result.dissent).toHaveLength(1);
    });
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// Integration Tests
// ══════════════════════════════════════════════════════════════════════════════

describe('Integration: Chilling Effect Protocol', () => {
  test('honest watchers maintain consistent attestations', async () => {
    const registry = new WatcherRegistry();

    // Create 5 honest watchers
    for (let i = 1; i <= 5; i++) {
      const watcher = await createWatcherWithKeys({ id: `honest-${i}`, stake: 1000 });
      registry.register(watcher);
    }

    // Create activity
    const activity = await createActivityWithActions('shared-activity', 10);
    registry.assign('shared-activity', 5);

    // Issue multiple challenges
    for (let round = 0; round < 3; round++) {
      const { responses, equivocations } = await registry.issueChallenge('shared-activity', activity);

      // All honest watchers should give consistent responses
      expect(responses).toHaveLength(5);
      expect(equivocations).toHaveLength(0);

      const consensus = calculateConsensus(responses.map(r => r.attestation));
      expect(consensus.agreement).toBe(1.0);
    }

    // No watchers should have been removed
    expect(registry.getActiveWatchers()).toHaveLength(5);
  });

  test('equivocating watcher is detected and removed', async () => {
    const registry = new WatcherRegistry();

    // Create watchers
    const honest = await createWatcherWithKeys({ id: 'honest', stake: 1000 });
    const dishonest = await createWatcherWithKeys({ id: 'dishonest', stake: 1000 });

    registry.register(honest);
    registry.register(dishonest);

    // Create activity
    const activity = await createActivityWithActions('activity-1', 5);
    registry.assign('activity-1', 2);

    // First round - both attest honestly
    const { responses: r1 } = await registry.issueChallenge('activity-1', activity);
    expect(r1).toHaveLength(2);

    // Simulate dishonest watcher giving conflicting attestation
    // (In reality, this would be detected via cross-audit)
    const dishonestAttestation = r1.find(r => r.attestation.watcherId === 'dishonest').attestation;
    const conflicting = {
      ...dishonestAttestation,
      headHash: 'fake-hash-' + Math.random(),
      timestamp: Date.now() + 1,
      nonce: 'fake-nonce'
    };

    // Store conflicting attestation - should trigger equivocation
    const result = await registry.storeAttestation(conflicting);

    expect(result.equivocation).toBeDefined();
    expect(dishonest.active).toBe(false);
    expect(dishonest.stake).toBe(0);

    // Honest watcher should have received reward
    expect(honest.stats.rewardsEarned).toBeGreaterThan(0);
  });

  test('stake-weighted assignment favors higher stake watchers', async () => {
    const registry = new WatcherRegistry();

    // Create watchers with very different stakes
    const low = await createWatcherWithKeys({ id: 'low-stake', stake: 10 });
    const high = await createWatcherWithKeys({ id: 'high-stake', stake: 10000 });

    registry.register(low);
    registry.register(high);

    // Assign to many activities and count
    let highCount = 0;
    let lowCount = 0;

    for (let i = 0; i < 100; i++) {
      const assigned = registry.assign(`activity-${i}`, 1);
      if (assigned.includes('high-stake')) highCount++;
      if (assigned.includes('low-stake')) lowCount++;
    }

    // High stake watcher should be assigned more often
    expect(highCount).toBeGreaterThan(lowCount);
  });
});
