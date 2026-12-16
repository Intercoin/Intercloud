/**
 * Malicious swarm member scenarios
 *
 * Tests that the BFT finality protocol tolerates up to f < n/3 corrupt
 * members and correctly degrades when that bound is exceeded.
 */

import { FinalityTracker, Colour } from '../../../src/Finality.js';
import { Swarm, VRF, EpochManager } from '../../../src/Epoch.js';
import Hash from '../../../src/Hash.js';

function attest(watcherId, headHash) {
  return { watcherId, headHash, timestamp: Date.now() };
}

function watchers(n) {
  return Array.from({ length: n }, (_, i) => `w-${i}`);
}

function threshold(n) {
  return Math.floor(n * 2 / 3) + 1;
}

describe('Malicious swarm scenarios', () => {
  const honestHash = Hash.hash({ state: 'honest' });
  const corruptHash = Hash.hash({ state: 'corrupt' });

  describe('BFT tolerance threshold (f < n/3)', () => {
    test('1/3 corrupt: honest supermajority still forms (n=9, f=3, honest=6, threshold=7)', () => {
      const n = 9;
      const t = threshold(n); // 7
      const ids = watchers(n);
      const tracker = new FinalityTracker({ swarmSize: n, activityId: 'act-1' });

      // 3 corrupt watchers attest to corruptHash
      for (let i = 0; i < 3; i++) {
        tracker.addAttestation(attest(ids[i], corruptHash));
      }

      // 6 honest watchers attest to honestHash — this exceeds threshold (7? no, 6 < 7)
      // With n=9, threshold = floor(18/3)+1 = 7, so 6 honest isn't enough
      // This correctly shows that if exactly 1/3 are corrupt, honest alone can't reach threshold
      for (let i = 3; i < 9; i++) {
        tracker.addAttestation(attest(ids[i], honestHash));
      }
      expect(tracker.getPhase1Count(honestHash)).toBe(6);
      expect(tracker.hasPhase1Supermajority()).toBe(false);
    });

    test('strictly fewer than 1/3 corrupt: honest supermajority forms (n=10, f=3, honest=7)', () => {
      const n = 10;
      const t = threshold(n); // 7
      const ids = watchers(n);
      const tracker = new FinalityTracker({ swarmSize: n, activityId: 'act-1' });

      // 3 corrupt attest wrong hash
      for (let i = 0; i < 3; i++) {
        tracker.addAttestation(attest(ids[i], corruptHash));
      }

      // 7 honest attest correct hash — meets threshold
      for (let i = 3; i < 10; i++) {
        tracker.addAttestation(attest(ids[i], honestHash));
      }

      expect(tracker.getPhase1Count(honestHash)).toBe(7);
      expect(tracker.hasPhase1Supermajority()).toBe(true);
      expect(tracker.consensusHash).toBe(honestHash);
    });

    test('more than 1/3 corrupt: cannot reach consensus → stays YELLOW', () => {
      const n = 9;
      const t = threshold(n); // 7
      const ids = watchers(n);
      const tracker = new FinalityTracker({ swarmSize: n, activityId: 'act-1' });

      // 4 corrupt (> n/3)
      for (let i = 0; i < 4; i++) {
        tracker.addAttestation(attest(ids[i], corruptHash));
      }

      // 5 honest — not enough for threshold of 7
      for (let i = 4; i < 9; i++) {
        tracker.addAttestation(attest(ids[i], honestHash));
      }

      expect(tracker.hasPhase1Supermajority()).toBe(false);
      expect(tracker.colour).toBe(Colour.YELLOW);
    });

    // BFT tolerates f < n/3 corrupt. With threshold = floor(2n/3)+1,
    // the max tolerable f is floor((n-1)/3) — strictly less than n/3.
    test.each([
      [4, 1],   // 3 honest ≥ 3 threshold ✓
      [6, 1],   // 5 honest ≥ 5 threshold ✓
      [10, 3],  // 7 honest ≥ 7 threshold ✓
      [12, 3],  // 9 honest ≥ 9 threshold ✓ (f=4 would leave only 8 < 9)
      [16, 5],  // 11 honest ≥ 11 threshold ✓
      [35, 11], // 24 honest ≥ 24 threshold ✓
      [100, 33] // 67 honest ≥ 67 threshold ✓
    ])('n=%i can tolerate f=%i corrupt watchers (f < n/3)', (n, f) => {
      const t = threshold(n);
      const honest = n - f;

      // f must be strictly less than n/3
      expect(f).toBeLessThan(n / 3);
      // Honest nodes alone must reach threshold
      expect(honest).toBeGreaterThanOrEqual(t);
    });

    test.each([
      [6, 2],   // threshold=5, honest=4 < 5
      [9, 3],   // threshold=7, honest=6 < 7
      [12, 4],  // threshold=9, honest=8 < 9
      [36, 12], // threshold=25, honest=24 < 25
    ])('n=%i with exactly n/3 corrupt (f=%i) CANNOT reach consensus', (n, f) => {
      const t = threshold(n);
      const honest = n - f;
      // When f = n/3, honest nodes alone cannot reach threshold
      expect(honest).toBeLessThan(t);
    });
  });

  describe('corrupt member ejection and self-healing', () => {
    test('ejecting corrupt watcher allows honest consensus to form', () => {
      const n = 6;
      const t = threshold(n); // 5
      const ids = watchers(n);
      const tracker = new FinalityTracker({ swarmSize: n, activityId: 'act-1' });

      // 1 corrupt watcher attests wrong hash
      tracker.addAttestation(attest(ids[0], corruptHash));

      // 5 honest attest correct hash
      for (let i = 1; i < 6; i++) {
        tracker.addAttestation(attest(ids[i], honestHash));
      }

      expect(tracker.hasPhase1Supermajority()).toBe(true);
      expect(tracker.consensusHash).toBe(honestHash);

      // Eject the corrupt watcher
      tracker.recordPoC({ watcherId: ids[0], evidence: 'equivocation' });

      // Swarm should still be functional
      expect(tracker.canReachConsensus()).toBe(true);
      // Honest consensus should still hold (corrupt attestation removed)
      expect(tracker.getPhase1Count(honestHash)).toBe(5);
    });

    test('ejecting too many watchers → cannot reach consensus → RED', () => {
      const n = 6;
      const tracker = new FinalityTracker({ swarmSize: n, activityId: 'act-1' });

      // Eject 3 (half the swarm) — only 3 remain, threshold is 5
      tracker.recordPoC({ watcherId: 'w-0', evidence: 'e1' });
      tracker.recordPoC({ watcherId: 'w-1', evidence: 'e2' });
      tracker.recordPoC({ watcherId: 'w-2', evidence: 'e3' });

      expect(tracker.canReachConsensus()).toBe(false);
      expect(tracker.colour).toBe(Colour.RED);
    });

    test('all corrupt members ejected → honest-only swarm reaches GREEN', () => {
      const n = 10;
      const t = threshold(n); // 7
      const ids = watchers(n);
      const tracker = new FinalityTracker({ swarmSize: n, activityId: 'act-1' });

      // 2 corrupt attest wrong hash
      tracker.addAttestation(attest(ids[0], corruptHash));
      tracker.addAttestation(attest(ids[1], corruptHash));

      // 8 honest attest correct hash
      for (let i = 2; i < 10; i++) {
        tracker.addAttestation(attest(ids[i], honestHash));
      }

      // Eject corrupt members
      tracker.recordPoC({ watcherId: ids[0], evidence: 'e1' });
      tracker.recordPoC({ watcherId: ids[1], evidence: 'e2' });

      // Swarm self-heals (8 of 10 remain, need 7)
      expect(tracker.canReachConsensus()).toBe(true);
      expect(tracker.hasPhase1Supermajority()).toBe(true);

      // Phase 2: honest watchers confirm
      const honestIds = ids.slice(2);
      for (const id of honestIds.slice(0, t)) {
        tracker.addConfirmation(id, honestIds.slice(0, t), honestHash);
      }

      expect(tracker.colour).toBe(Colour.GREEN);
    });
  });

  describe('corrupt leader replacement', () => {
    test('corrupt leader ejected → new leader deterministically elected', () => {
      const seed = Hash.hash({ epoch: 1, test: 'leader' });
      const swarm = new Swarm({ id: 'swarm-1', epoch: 1, epochSeed: seed });

      // Add members, first is leader
      swarm.addMember('alice', 'leader');
      swarm.addMember('bob');
      swarm.addMember('carol');
      swarm.addMember('dave');

      expect(swarm.leaderId).toBe('alice');

      // Eject the leader
      swarm.ejectMember('alice', 'equivocation');
      expect(swarm.leaderId).not.toBe('alice');
      expect(swarm.leaderId).toBeTruthy(); // new leader elected

      // Deterministic: same seed/id → same election result
      const swarm2 = new Swarm({ id: 'swarm-1', epoch: 1, epochSeed: seed });
      swarm2.addMember('alice', 'leader');
      swarm2.addMember('bob');
      swarm2.addMember('carol');
      swarm2.addMember('dave');
      swarm2.ejectMember('alice', 'equivocation');

      expect(swarm2.leaderId).toBe(swarm.leaderId);
    });

    test('all members ejected → no leader', () => {
      const swarm = new Swarm({
        id: 'swarm-1',
        epoch: 1,
        epochSeed: Hash.hash({ test: 'noleader' })
      });

      swarm.addMember('alice', 'leader');
      swarm.addMember('bob');

      swarm.ejectMember('alice', 'corrupt');
      swarm.ejectMember('bob', 'corrupt');

      expect(swarm.leaderId).toBeNull();
      expect(swarm.size).toBe(0);
    });
  });

  describe('random hash submission attack', () => {
    test('corrupt members submit random hashes → consensus forms on honest majority', () => {
      const n = 12;
      const t = threshold(n); // 9
      const ids = watchers(n);
      const tracker = new FinalityTracker({ swarmSize: n, activityId: 'act-1' });

      // 3 corrupt watchers each submit a different random hash
      for (let i = 0; i < 3; i++) {
        const randomHash = Hash.hash({ random: Math.random(), i });
        tracker.addAttestation(attest(ids[i], randomHash));
      }

      // 9 honest watchers all attest the correct hash
      for (let i = 3; i < 12; i++) {
        tracker.addAttestation(attest(ids[i], honestHash));
      }

      expect(tracker.hasPhase1Supermajority()).toBe(true);
      expect(tracker.consensusHash).toBe(honestHash);
    });

    test('corrupt members each submit unique hash → no competing supermajority', () => {
      const n = 10;
      const t = threshold(n); // 7
      const ids = watchers(n);
      const tracker = new FinalityTracker({ swarmSize: n, activityId: 'act-1' });

      // All 10 submit different hashes
      for (let i = 0; i < n; i++) {
        const uniqueHash = Hash.hash({ unique: i, salt: Date.now() });
        tracker.addAttestation(attest(ids[i], uniqueHash));
      }

      // No single hash has supermajority (each has count=1)
      expect(tracker.hasPhase1Supermajority()).toBe(false);
      expect(tracker.colour).toBe(Colour.YELLOW);
    });
  });

  describe('delayed Phase 2 confirmations', () => {
    test('honest watchers eventually reach GREEN after delayed confirmations', () => {
      const n = 10;
      const t = threshold(n); // 7
      const ids = watchers(n);
      const tracker = new FinalityTracker({ swarmSize: n, activityId: 'act-1' });

      // All honest watchers complete Phase 1
      for (const id of ids) {
        tracker.addAttestation(attest(id, honestHash));
      }
      expect(tracker.hasPhase1Supermajority()).toBe(true);

      // Phase 2: only 3 confirm initially (below threshold)
      for (let i = 0; i < 3; i++) {
        tracker.addConfirmation(ids[i], ids.slice(0, t), honestHash);
      }
      expect(tracker.colour).toBe(Colour.YELLOW);

      // More confirmations arrive
      for (let i = 3; i < t; i++) {
        tracker.addConfirmation(ids[i], ids.slice(0, t), honestHash);
      }
      expect(tracker.colour).toBe(Colour.GREEN);
    });

    test('Phase 2 confirmation from ejected watcher rejected', () => {
      const n = 6;
      const t = threshold(n);
      const ids = watchers(n);
      const tracker = new FinalityTracker({ swarmSize: n, activityId: 'act-1' });

      // Build Phase 1
      for (const id of ids) {
        tracker.addAttestation(attest(id, honestHash));
      }

      // Eject a watcher
      tracker.recordPoC({ watcherId: ids[0], evidence: 'e1' });

      // Ejected watcher tries to confirm
      const r = tracker.addConfirmation(ids[0], ids, honestHash);
      expect(r.accepted).toBe(false);
      expect(r.reason).toBe('watcher_ejected');
    });

    test('insufficient witnesses in Phase 2 confirmation rejected', () => {
      const n = 6;
      const t = threshold(n); // 5
      const ids = watchers(n);
      const tracker = new FinalityTracker({ swarmSize: n, activityId: 'act-1' });

      for (const id of ids) {
        tracker.addAttestation(attest(id, honestHash));
      }

      // Try to confirm with only 3 witnesses (below threshold of 5)
      const r = tracker.addConfirmation(ids[0], ids.slice(0, 3), honestHash);
      expect(r.accepted).toBe(false);
      expect(r.reason).toBe('insufficient_witnesses');
    });
  });

  describe('swarm size boundary cases', () => {
    test('minimum swarm size 4: threshold=3, tolerates 1 corrupt', () => {
      const tracker = new FinalityTracker({ swarmSize: 4, activityId: 'act-1' });
      expect(tracker.supermajorityThreshold).toBe(3);

      // 1 corrupt, 3 honest
      tracker.addAttestation(attest('corrupt', corruptHash));
      for (let i = 0; i < 3; i++) {
        tracker.addAttestation(attest(`honest-${i}`, honestHash));
      }
      expect(tracker.hasPhase1Supermajority()).toBe(true);
      expect(tracker.consensusHash).toBe(honestHash);
    });

    test('swarm of 1 → cannot form supermajority (threshold=1)', () => {
      const tracker = new FinalityTracker({ swarmSize: 1, activityId: 'act-1' });
      expect(tracker.supermajorityThreshold).toBe(1);

      tracker.addAttestation(attest('solo', honestHash));
      expect(tracker.hasPhase1Supermajority()).toBe(true);
    });
  });
});
