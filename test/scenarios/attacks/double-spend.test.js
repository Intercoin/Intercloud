/**
 * Double-spend attack scenarios
 *
 * Tests that the finality protocol detects and prevents attempts to
 * get two conflicting transactions accepted simultaneously.
 */

import { FinalityTracker, Colour } from '../../../src/Finality.js';
import Hash from '../../../src/Hash.js';

// Helper: create an attestation object
function attest(watcherId, headHash) {
  return { watcherId, headHash, timestamp: Date.now() };
}

// Helper: generate watcher IDs
function watchers(n) {
  return Array.from({ length: n }, (_, i) => `watcher-${i}`);
}

// Helper: build a full Phase 1 supermajority for a given hash
function buildPhase1(tracker, ids, hash) {
  for (const id of ids) {
    tracker.addAttestation(attest(id, hash));
  }
}

// Helper: build Phase 2 confirmations
function buildPhase2(tracker, confirmers, attesters, hash) {
  for (const id of confirmers) {
    tracker.addConfirmation(id, attesters, hash);
  }
}

describe('Double-spend attacks', () => {
  const hashA = Hash.hash({ tx: 'A', nonce: 1 });
  const hashB = Hash.hash({ tx: 'B', nonce: 2 });

  describe('equivocation detection', () => {
    test('attacker signs two conflicting attestations → conflict returned', () => {
      const tracker = new FinalityTracker({ swarmSize: 6, activityId: 'act-1' });

      const r1 = tracker.addAttestation(attest('mallory', hashA));
      expect(r1.accepted).toBe(true);

      const r2 = tracker.addAttestation(attest('mallory', hashB));
      expect(r2.accepted).toBe(false);
      expect(r2.conflict).toBeDefined();
      expect(r2.conflict.watcherId).toBe('mallory');
      expect(r2.conflict.attestation1.headHash).toBe(hashA);
      expect(r2.conflict.attestation2.headHash).toBe(hashB);
    });

    test('duplicate attestation with same hash is rejected but not a conflict', () => {
      const tracker = new FinalityTracker({ swarmSize: 6, activityId: 'act-1' });

      tracker.addAttestation(attest('watcher-0', hashA));
      const r2 = tracker.addAttestation(attest('watcher-0', hashA));
      expect(r2.accepted).toBe(false);
      expect(r2.reason).toBe('duplicate');
      expect(r2.conflict).toBeUndefined();
    });

    test('two honest watchers attesting different hashes is not a conflict', () => {
      const tracker = new FinalityTracker({ swarmSize: 6, activityId: 'act-1' });

      const r1 = tracker.addAttestation(attest('alice', hashA));
      const r2 = tracker.addAttestation(attest('bob', hashB));

      // Both accepted — different watchers can honestly disagree
      expect(r1.accepted).toBe(true);
      expect(r2.accepted).toBe(true);
      // No conflict because they are different watchers
      expect(r1.conflict).toBeUndefined();
      expect(r2.conflict).toBeUndefined();
    });

    test('equivocation conflict contains both attestation objects for PoC evidence', () => {
      const tracker = new FinalityTracker({ swarmSize: 6, activityId: 'act-1' });

      const a1 = attest('mallory', hashA);
      const a2 = attest('mallory', hashB);

      tracker.addAttestation(a1);
      const result = tracker.addAttestation(a2);

      // The conflict object is the PoC evidence — it carries both signed attestations
      expect(result.conflict.attestation1).toEqual(a1);
      expect(result.conflict.attestation2).toEqual(a2);
      expect(result.conflict.detectedAt).toBeGreaterThan(0);
    });
  });

  describe('Phase 2 hash mismatch rejection', () => {
    test('Phase 1 completes with hashA, Phase 2 submitted with hashB → rejected', () => {
      const n = 6;
      const threshold = Math.floor(n * 2 / 3) + 1; // 5
      const ids = watchers(n);
      const tracker = new FinalityTracker({ swarmSize: n, activityId: 'act-1' });

      // Build Phase 1 supermajority for hashA
      buildPhase1(tracker, ids.slice(0, threshold), hashA);
      expect(tracker.hasPhase1Supermajority()).toBe(true);
      expect(tracker.consensusHash).toBe(hashA);

      // Attacker tries Phase 2 with hashB
      const result = tracker.addConfirmation('mallory', ids.slice(0, threshold), hashB);
      expect(result.accepted).toBe(false);
      expect(result.reason).toBe('hash_mismatch');
    });

    test('Phase 2 confirmation with matching hash succeeds', () => {
      const n = 6;
      const threshold = Math.floor(n * 2 / 3) + 1;
      const ids = watchers(n);
      const tracker = new FinalityTracker({ swarmSize: n, activityId: 'act-1' });

      buildPhase1(tracker, ids.slice(0, threshold), hashA);

      const result = tracker.addConfirmation(ids[0], ids.slice(0, threshold), hashA);
      expect(result.accepted).toBe(true);
    });
  });

  describe('concurrent attestation submission', () => {
    test('first attester accepted, second conflicting attest from same watcher detected', () => {
      const tracker = new FinalityTracker({ swarmSize: 10, activityId: 'act-1' });

      // Simulate concurrent: both are from 'mallory'
      const r1 = tracker.addAttestation(attest('mallory', hashA));
      expect(r1.accepted).toBe(true);

      // Second attempt with different hash — equivocation
      const r2 = tracker.addAttestation(attest('mallory', hashB));
      expect(r2.accepted).toBe(false);
      expect(r2.conflict).toBeDefined();
    });

    test('multiple honest attestations for same hash all accepted', () => {
      const n = 10;
      const tracker = new FinalityTracker({ swarmSize: n, activityId: 'act-1' });

      for (let i = 0; i < n; i++) {
        const r = tracker.addAttestation(attest(`w-${i}`, hashA));
        expect(r.accepted).toBe(true);
      }
      expect(tracker.getPhase1Count(hashA)).toBe(n);
    });
  });

  describe('double-spend across full two-phase flow', () => {
    test('honest supermajority reaches GREEN despite minority attesting wrong hash', () => {
      const n = 10;
      const threshold = Math.floor(n * 2 / 3) + 1; // 7
      const ids = watchers(n);
      const tracker = new FinalityTracker({ swarmSize: n, activityId: 'act-1' });

      // 7 honest watchers attest hashA
      buildPhase1(tracker, ids.slice(0, threshold), hashA);
      // 3 watchers attest hashB (not enough for supermajority)
      buildPhase1(tracker, ids.slice(threshold), hashB);

      expect(tracker.hasPhase1Supermajority()).toBe(true);
      expect(tracker.consensusHash).toBe(hashA);

      // Phase 2: threshold watchers confirm seeing the Phase 1 supermajority
      buildPhase2(tracker, ids.slice(0, threshold), ids.slice(0, threshold), hashA);

      expect(tracker.hasPhase2Supermajority()).toBe(true);
      expect(tracker.colour).toBe(Colour.GREEN);
    });

    test('two competing factions below threshold → stays YELLOW', () => {
      const n = 10;
      const tracker = new FinalityTracker({ swarmSize: n, activityId: 'act-1' });

      // 5 attest hashA, 5 attest hashB — neither reaches threshold (7)
      for (let i = 0; i < 5; i++) {
        tracker.addAttestation(attest(`a-${i}`, hashA));
        tracker.addAttestation(attest(`b-${i}`, hashB));
      }

      expect(tracker.hasPhase1Supermajority()).toBe(false);
      expect(tracker.colour).toBe(Colour.YELLOW);
    });

    test('ejected watcher cannot double-spend via re-attestation', () => {
      const tracker = new FinalityTracker({ swarmSize: 6, activityId: 'act-1' });

      tracker.addAttestation(attest('mallory', hashA));
      // Mallory caught equivocating elsewhere, ejected
      tracker.recordPoC({ watcherId: 'mallory', evidence: 'external' });

      // Mallory tries to attest again after ejection
      const r = tracker.addAttestation(attest('mallory', hashB));
      expect(r.accepted).toBe(false);
      expect(r.reason).toBe('watcher_ejected');
    });
  });

  describe('edge cases', () => {
    test('empty tracker has no consensus and is YELLOW', () => {
      const tracker = new FinalityTracker({ swarmSize: 4, activityId: 'act-1' });
      expect(tracker.consensusHash).toBeNull();
      expect(tracker.colour).toBe(Colour.YELLOW);
      expect(tracker.hasPhase1Supermajority()).toBe(false);
      expect(tracker.hasPhase2Supermajority()).toBe(false);
    });

    test('single watcher attestation does not create supermajority', () => {
      const tracker = new FinalityTracker({ swarmSize: 4, activityId: 'act-1' });
      tracker.addAttestation(attest('w-0', hashA));
      expect(tracker.hasPhase1Supermajority()).toBe(false);
      expect(tracker.colour).toBe(Colour.YELLOW);
    });

    test('Phase 2 without Phase 1 supermajority stays YELLOW', () => {
      const n = 6;
      const threshold = Math.floor(n * 2 / 3) + 1;
      const ids = watchers(n);
      const tracker = new FinalityTracker({ swarmSize: n, activityId: 'act-1' });

      // Only 2 Phase 1 attestations (below threshold)
      buildPhase1(tracker, ids.slice(0, 2), hashA);

      // Try Phase 2 — consensus hash might be set but won't have supermajority
      buildPhase2(tracker, ids.slice(0, threshold), ids.slice(0, threshold), hashA);

      // Phase 1 doesn't have supermajority → still YELLOW
      expect(tracker.hasPhase1Supermajority()).toBe(false);
      expect(tracker.colour).toBe(Colour.YELLOW);
    });
  });
});
