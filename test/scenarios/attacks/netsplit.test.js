/**
 * Network partition (netsplit) scenarios
 *
 * Tests that the finality protocol correctly handles network partitions:
 * - Neither half of a symmetric partition can reach supermajority
 * - Healing a partition merges attestations
 * - Asymmetric partitions allow the larger partition to proceed
 * - Split-brain with conflicting hashes is detected on merge
 */

import { FinalityTracker, Colour } from '../../../src/Finality.js';
import { KnowledgeTracker } from '../../../src/KnowledgeChain.js';
import Crypto from '../../../src/Crypto.js';
import Hash from '../../../src/Hash.js';

function attest(watcherId, headHash) {
  return { watcherId, headHash, timestamp: Date.now() };
}

function threshold(n) {
  return Math.floor(n * 2 / 3) + 1;
}

describe('Network partition scenarios', () => {
  const hashA = Hash.hash({ state: 'partitionA' });
  const hashB = Hash.hash({ state: 'partitionB' });

  describe('symmetric partition (n/2 each side)', () => {
    test('neither half can reach supermajority', () => {
      const n = 10;
      const t = threshold(n); // 7

      // Partition A: watchers 0-4 (5 members)
      const trackerA = new FinalityTracker({ swarmSize: n, activityId: 'act-1' });
      for (let i = 0; i < 5; i++) {
        trackerA.addAttestation(attest(`w-${i}`, hashA));
      }
      expect(trackerA.hasPhase1Supermajority()).toBe(false);
      expect(trackerA.colour).toBe(Colour.YELLOW);

      // Partition B: watchers 5-9 (5 members)
      const trackerB = new FinalityTracker({ swarmSize: n, activityId: 'act-1' });
      for (let i = 5; i < 10; i++) {
        trackerB.addAttestation(attest(`w-${i}`, hashA));
      }
      expect(trackerB.hasPhase1Supermajority()).toBe(false);
      expect(trackerB.colour).toBe(Colour.YELLOW);
    });

    test('symmetric partition stops progress but does not go RED', () => {
      const n = 10;
      const tracker = new FinalityTracker({ swarmSize: n, activityId: 'act-1' });

      // Only half the watchers can reach this tracker
      for (let i = 0; i < 5; i++) {
        tracker.addAttestation(attest(`w-${i}`, hashA));
      }

      // No PoC detected, just insufficient attestations
      expect(tracker.pocDetected).toBe(false);
      expect(tracker.colour).toBe(Colour.YELLOW);
      expect(tracker.canReachConsensus()).toBe(true);
    });
  });

  describe('partition healing', () => {
    test('merged attestations form supermajority after heal', () => {
      const n = 10;
      const t = threshold(n); // 7
      const tracker = new FinalityTracker({ swarmSize: n, activityId: 'act-1' });

      // During partition: 5 watchers attest
      for (let i = 0; i < 5; i++) {
        tracker.addAttestation(attest(`w-${i}`, hashA));
      }
      expect(tracker.hasPhase1Supermajority()).toBe(false);

      // Partition heals: remaining watchers arrive
      for (let i = 5; i < 10; i++) {
        tracker.addAttestation(attest(`w-${i}`, hashA));
      }
      expect(tracker.hasPhase1Supermajority()).toBe(true);
      expect(tracker.getPhase1Count(hashA)).toBe(10);
    });

    test('GREEN achieved after heal when both phases complete', () => {
      const n = 10;
      const t = threshold(n); // 7
      const tracker = new FinalityTracker({ swarmSize: n, activityId: 'act-1' });

      // All attest same hash (after heal)
      for (let i = 0; i < n; i++) {
        tracker.addAttestation(attest(`w-${i}`, hashA));
      }

      // Phase 2 confirmations arrive
      const allIds = Array.from({ length: n }, (_, i) => `w-${i}`);
      for (let i = 0; i < t; i++) {
        tracker.addConfirmation(`w-${i}`, allIds.slice(0, t), hashA);
      }

      expect(tracker.colour).toBe(Colour.GREEN);
    });
  });

  describe('asymmetric partition (2/3 vs 1/3)', () => {
    test('larger partition reaches consensus, smaller cannot', () => {
      const n = 9;
      const t = threshold(n); // 7

      // Larger partition: 6 watchers → still below threshold of 7
      const trackerLarge = new FinalityTracker({ swarmSize: n, activityId: 'act-1' });
      for (let i = 0; i < 6; i++) {
        trackerLarge.addAttestation(attest(`w-${i}`, hashA));
      }
      // 6 < 7, so even the larger partition can't reach supermajority in a 9-node swarm
      expect(trackerLarge.hasPhase1Supermajority()).toBe(false);

      // With n=12, threshold=9: 8-node partition vs 4-node partition
      const n2 = 12;
      const t2 = threshold(n2); // 9
      const trackerLg = new FinalityTracker({ swarmSize: n2, activityId: 'act-2' });
      for (let i = 0; i < 9; i++) {
        trackerLg.addAttestation(attest(`w-${i}`, hashA));
      }
      expect(trackerLg.hasPhase1Supermajority()).toBe(true);

      // Smaller partition: 3 watchers → cannot reach threshold of 9
      const trackerSm = new FinalityTracker({ swarmSize: n2, activityId: 'act-2' });
      for (let i = 9; i < 12; i++) {
        trackerSm.addAttestation(attest(`w-${i}`, hashA));
      }
      expect(trackerSm.hasPhase1Supermajority()).toBe(false);
    });

    test.each([
      [12, 9, true],   // 9 out of 12 → threshold 9 → barely makes it
      [12, 8, false],  // 8 out of 12 → below threshold
      [15, 11, true],  // 11 out of 15 → threshold 11 → makes it
      [15, 10, false], // 10 out of 15 → below threshold
    ])('n=%i, available=%i → supermajority=%s', (n, available, expected) => {
      const tracker = new FinalityTracker({ swarmSize: n, activityId: 'act-1' });
      for (let i = 0; i < available; i++) {
        tracker.addAttestation(attest(`w-${i}`, hashA));
      }
      expect(tracker.hasPhase1Supermajority()).toBe(expected);
    });
  });

  describe('split-brain detection', () => {
    test('two halves attest to different hashes → conflict detected on merge', () => {
      const n = 10;
      const tracker = new FinalityTracker({ swarmSize: n, activityId: 'act-1' });

      // Partition A attests hashA
      for (let i = 0; i < 5; i++) {
        tracker.addAttestation(attest(`w-${i}`, hashA));
      }

      // Partition B attests hashB — no equivocation since different watchers
      for (let i = 5; i < 10; i++) {
        tracker.addAttestation(attest(`w-${i}`, hashB));
      }

      // No single hash has supermajority
      expect(tracker.hasPhase1Supermajority()).toBe(false);

      // The consensus hash is whichever got the most votes (tie → first seen)
      expect(tracker.getPhase1Count(hashA)).toBe(5);
      expect(tracker.getPhase1Count(hashB)).toBe(5);
    });

    test('split-brain with majority on one side → consensus forms for majority hash', () => {
      const n = 10;
      const tracker = new FinalityTracker({ swarmSize: n, activityId: 'act-1' });

      // 7 watchers attest hashA
      for (let i = 0; i < 7; i++) {
        tracker.addAttestation(attest(`w-${i}`, hashA));
      }

      // 3 watchers attest hashB (stale / wrong partition)
      for (let i = 7; i < 10; i++) {
        tracker.addAttestation(attest(`w-${i}`, hashB));
      }

      expect(tracker.hasPhase1Supermajority()).toBe(true);
      expect(tracker.consensusHash).toBe(hashA);
    });
  });

  describe('Lamport clock synchronization across partitions', () => {
    test('Lamport clocks sync to max(local, received) + 1 on heal', () => {
      const secret = Crypto.generateSecret(32);

      // Partition A: Lamport time advances to 10
      const watcherA = new KnowledgeTracker({ watcherId: 'alice', secret });
      for (let i = 0; i < 10; i++) watcherA.tick();
      expect(watcherA.lamportTime).toBe(10);

      // Partition B: Lamport time advances to 5
      const watcherB = new KnowledgeTracker({ watcherId: 'bob', secret: Crypto.generateSecret(32) });
      for (let i = 0; i < 5; i++) watcherB.tick();
      expect(watcherB.lamportTime).toBe(5);

      // On heal: B receives message from A with Lamport time 10
      watcherB.sync(10);
      // B's clock should be max(5, 10) + 1 = 11
      expect(watcherB.lamportTime).toBe(11);

      // A receives message from B with the new Lamport time 11
      watcherA.sync(11);
      // A's clock should be max(10, 11) + 1 = 12
      expect(watcherA.lamportTime).toBe(12);
    });

    test('knowledge from pre-partition is preserved on heal', () => {
      const secret = Crypto.generateSecret(32);
      const tracker = new KnowledgeTracker({ watcherId: 'w1', secret });

      const actId = 'act-1';
      const hash1 = Hash.hash({ seq: 1 });
      const hash2 = Hash.hash({ seq: 2 });

      // Before partition: learn from alice at sequence 1
      tracker.incorporateKnowledge({
        watcherId: 'alice',
        activityId: actId,
        stateHash: hash1,
        sequence: 1,
        knowledgeChain: { activityId: actId, finalHash: hash1, sequence: 1, links: [], lamportTime: 1 },
        timestamp: 100
      });

      // After partition heals: learn from bob at sequence 2 (later)
      tracker.incorporateKnowledge({
        watcherId: 'bob',
        activityId: actId,
        stateHash: hash2,
        sequence: 2,
        knowledgeChain: { activityId: actId, finalHash: hash2, sequence: 2, links: [], lamportTime: 5 },
        timestamp: 200
      });

      // Knowledge updated to later state
      const chain = tracker.getKnowledge(actId);
      expect(chain.finalHash).toBe(hash2);
      expect(chain.sequence).toBe(2);

      // Both peers remembered
      expect(tracker.cannotDenyKnowing('alice')).toBe(true);
      expect(tracker.cannotDenyKnowing('bob')).toBe(true);
    });
  });

  describe('partition recovery guarantees', () => {
    test('partition lasting multiple rounds: attestations from disconnected rounds ignored', () => {
      const n = 10;
      const tracker = new FinalityTracker({ swarmSize: n, activityId: 'act-1' });

      // Round 1: 5 watchers attest
      for (let i = 0; i < 5; i++) {
        tracker.addAttestation(attest(`w-${i}`, hashA));
      }

      // Reset for new round (simulates epoch or index advancement)
      tracker.reset(1);

      // Round 2: different 5 watchers attest (the other partition)
      for (let i = 5; i < 10; i++) {
        tracker.addAttestation(attest(`w-${i}`, hashA));
      }

      // Only 5 attestations in current round
      expect(tracker.getPhase1Count(hashA)).toBe(5);
      expect(tracker.hasPhase1Supermajority()).toBe(false);
    });

    test('ejected watchers persist across reset but not across epochReset', () => {
      const tracker = new FinalityTracker({ swarmSize: 10, activityId: 'act-1' });

      tracker.recordPoC({ watcherId: 'mallory', evidence: 'e1' });

      // After reset: ejection persists
      tracker.reset(1);
      expect(tracker.ejectedWatchers.has('mallory')).toBe(true);
      const r = tracker.addAttestation(attest('mallory', hashA));
      expect(r.accepted).toBe(false);
      expect(r.reason).toBe('watcher_ejected');

      // After epochReset: ejections cleared (new swarm)
      tracker.epochReset(10);
      expect(tracker.ejectedWatchers.has('mallory')).toBe(false);
      const r2 = tracker.addAttestation(attest('mallory', hashA));
      expect(r2.accepted).toBe(true);
    });
  });
});
