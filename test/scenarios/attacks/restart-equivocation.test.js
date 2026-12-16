/**
 * Restart-based equivocation attack scenarios
 *
 * Tests the persistence fix: without durable FinalityTracker state, a watcher
 * can restart and sign conflicting attestations without detection.
 * With the serialize/deserialize fix, equivocation is detected across restarts.
 */

import { FinalityTracker, Colour } from '../../../src/Finality.js';
import Hash from '../../../src/Hash.js';

function attest(watcherId, headHash) {
  return { watcherId, headHash, timestamp: Date.now() };
}

describe('Restart-based equivocation', () => {
  const hashA = Hash.hash({ tx: 'legitimate' });
  const hashB = Hash.hash({ tx: 'conflicting' });
  const hashC = Hash.hash({ tx: 'third' });

  describe('the bug: in-memory-only tracker loses equivocation evidence', () => {
    test('without persistence: restart clears all attestation history', () => {
      // First run: Mallory attests to hashA
      const tracker1 = new FinalityTracker({ swarmSize: 6, activityId: 'act-1' });
      tracker1.addAttestation(attest('mallory', hashA));
      expect(tracker1.getPhase1Count()).toBe(1);

      // "Restart": create a new tracker (simulating process restart without persistence)
      const tracker2 = new FinalityTracker({ swarmSize: 6, activityId: 'act-1' });
      expect(tracker2.getPhase1Count()).toBe(0); // history lost!

      // Mallory attests to a DIFFERENT hash — equivocation goes undetected
      const r = tracker2.addAttestation(attest('mallory', hashB));
      expect(r.accepted).toBe(true); // BUG: should detect equivocation
      // No conflict returned because the first attestation was lost
      expect(r.conflict).toBeUndefined();
    });

    test('without persistence: PoC evidence is lost on restart', () => {
      const tracker1 = new FinalityTracker({ swarmSize: 6, activityId: 'act-1' });
      tracker1.recordPoC({ watcherId: 'mallory', evidence: 'equivocation proof' });
      expect(tracker1.pocProofs.length).toBe(1);
      expect(tracker1.ejectedWatchers.has('mallory')).toBe(true);

      // Restart
      const tracker2 = new FinalityTracker({ swarmSize: 6, activityId: 'act-1' });
      expect(tracker2.pocProofs.length).toBe(0); // lost!
      expect(tracker2.ejectedWatchers.has('mallory')).toBe(false); // lost!

      // Mallory re-admitted after restart
      const r = tracker2.addAttestation(attest('mallory', hashA));
      expect(r.accepted).toBe(true); // should have been ejected
    });
  });

  describe('the fix: persistence via serialize/deserialize', () => {
    test('equivocation detected after serialize → deserialize → conflicting attest', () => {
      // First run: Mallory attests hashA
      const tracker1 = new FinalityTracker({ swarmSize: 6, activityId: 'act-1' });
      tracker1.addAttestation(attest('mallory', hashA));
      tracker1.addAttestation(attest('alice', hashA));

      // Persist state before "restart"
      const data = tracker1.serialize();

      // "Restart": restore from persisted state
      const tracker2 = FinalityTracker.deserialize(data);

      // Mallory tries to attest a different hash → equivocation detected!
      const r = tracker2.addAttestation(attest('mallory', hashB));
      expect(r.accepted).toBe(false);
      expect(r.conflict).toBeDefined();
      expect(r.conflict.watcherId).toBe('mallory');
      expect(r.conflict.attestation1.headHash).toBe(hashA);
      expect(r.conflict.attestation2.headHash).toBe(hashB);
    });

    test('PoC evidence survives serialize/deserialize', () => {
      const tracker1 = new FinalityTracker({ swarmSize: 6, activityId: 'act-1' });
      tracker1.recordPoC({ watcherId: 'mallory', evidence: 'equivocation proof' });

      const data = tracker1.serialize();
      const tracker2 = FinalityTracker.deserialize(data);

      expect(tracker2.pocProofs.length).toBe(1);
      expect(tracker2.ejectedWatchers.has('mallory')).toBe(true);

      // Mallory still ejected after restore
      const r = tracker2.addAttestation(attest('mallory', hashA));
      expect(r.accepted).toBe(false);
      expect(r.reason).toBe('watcher_ejected');
    });

    test('colour state survives serialize/deserialize', () => {
      const n = 6;
      const t = Math.floor(n * 2 / 3) + 1;
      const tracker1 = new FinalityTracker({ swarmSize: n, activityId: 'act-1' });

      // Build to GREEN
      for (let i = 0; i < n; i++) {
        tracker1.addAttestation(attest(`w-${i}`, hashA));
      }
      const allIds = Array.from({ length: n }, (_, i) => `w-${i}`);
      for (let i = 0; i < t; i++) {
        tracker1.addConfirmation(`w-${i}`, allIds.slice(0, t), hashA);
      }
      expect(tracker1.colour).toBe(Colour.GREEN);

      const data = tracker1.serialize();
      const tracker2 = FinalityTracker.deserialize(data);
      expect(tracker2.colour).toBe(Colour.GREEN);
    });

    test('consensus hash survives serialize/deserialize', () => {
      const tracker1 = new FinalityTracker({ swarmSize: 6, activityId: 'act-1' });
      tracker1.addAttestation(attest('w-0', hashA));
      tracker1.addAttestation(attest('w-1', hashA));

      const data = tracker1.serialize();
      const tracker2 = FinalityTracker.deserialize(data);

      expect(tracker2.consensusHash).toBe(hashA);
      expect(tracker2.getPhase1Count(hashA)).toBe(2);
    });

    test('Phase 2 confirmations survive serialize/deserialize', () => {
      const n = 6;
      const t = Math.floor(n * 2 / 3) + 1;
      const tracker1 = new FinalityTracker({ swarmSize: n, activityId: 'act-1' });

      // Build Phase 1
      const allIds = Array.from({ length: n }, (_, i) => `w-${i}`);
      for (const id of allIds) {
        tracker1.addAttestation(attest(id, hashA));
      }

      // Add some Phase 2 confirmations
      tracker1.addConfirmation('w-0', allIds.slice(0, t), hashA);
      tracker1.addConfirmation('w-1', allIds.slice(0, t), hashA);

      const data = tracker1.serialize();
      const tracker2 = FinalityTracker.deserialize(data);

      expect(tracker2.getPhase2Count()).toBe(2);

      // Can continue adding confirmations in restored tracker
      tracker2.addConfirmation('w-2', allIds.slice(0, t), hashA);
      expect(tracker2.getPhase2Count()).toBe(3);
    });
  });

  describe('multiple restarts', () => {
    test('state consistent through multiple serialize/deserialize cycles', () => {
      let tracker = new FinalityTracker({ swarmSize: 10, activityId: 'act-1' });

      // Cycle 1: add attestations
      tracker.addAttestation(attest('w-0', hashA));
      tracker.addAttestation(attest('w-1', hashA));
      let data = tracker.serialize();
      tracker = FinalityTracker.deserialize(data);

      // Cycle 2: add more attestations
      tracker.addAttestation(attest('w-2', hashA));
      tracker.addAttestation(attest('w-3', hashA));
      data = tracker.serialize();
      tracker = FinalityTracker.deserialize(data);

      // Cycle 3: add PoC
      tracker.recordPoC({ watcherId: 'mallory', evidence: 'e1' });
      data = tracker.serialize();
      tracker = FinalityTracker.deserialize(data);

      // All state accumulated correctly
      expect(tracker.getPhase1Count(hashA)).toBe(4);
      expect(tracker.pocProofs.length).toBe(1);
      expect(tracker.ejectedWatchers.has('mallory')).toBe(true);
    });

    test('each cycle detects equivocation from earlier cycles', () => {
      let tracker = new FinalityTracker({ swarmSize: 6, activityId: 'act-1' });

      // Cycle 1: Mallory attests hashA
      tracker.addAttestation(attest('mallory', hashA));
      let data = tracker.serialize();
      tracker = FinalityTracker.deserialize(data);

      // Cycle 2: Mallory tries hashB → detected
      let r = tracker.addAttestation(attest('mallory', hashB));
      expect(r.accepted).toBe(false);
      expect(r.conflict).toBeDefined();
      data = tracker.serialize();
      tracker = FinalityTracker.deserialize(data);

      // Cycle 3: Mallory tries hashC → still detected (original hashA)
      r = tracker.addAttestation(attest('mallory', hashC));
      expect(r.accepted).toBe(false);
      expect(r.conflict).toBeDefined();
      expect(r.conflict.attestation1.headHash).toBe(hashA); // original persists
    });
  });

  describe('serialization edge cases', () => {
    test('wrong version → deserialize throws', () => {
      expect(() => FinalityTracker.deserialize({ version: 1 }))
        .toThrow('incompatible serialized version');
    });

    test('null data → deserialize throws', () => {
      expect(() => FinalityTracker.deserialize(null))
        .toThrow('incompatible serialized version');
    });

    test('undefined data → deserialize throws', () => {
      expect(() => FinalityTracker.deserialize(undefined))
        .toThrow('incompatible serialized version');
    });

    test('missing version → deserialize throws', () => {
      expect(() => FinalityTracker.deserialize({}))
        .toThrow('incompatible serialized version');
    });

    test('empty tracker serializes and restores cleanly', () => {
      const tracker = new FinalityTracker({ swarmSize: 4, activityId: 'act-1' });
      const data = tracker.serialize();

      expect(data.version).toBe(2);
      expect(data.swarmSize).toBe(4);
      expect(data.activityId).toBe('act-1');
      expect(data.phase1Attestations).toEqual([]);
      expect(data.phase2Confirmations).toEqual([]);
      expect(data.pocProofs).toEqual([]);
      expect(data.ejectedWatchers).toEqual([]);

      const restored = FinalityTracker.deserialize(data);
      expect(restored.swarmSize).toBe(4);
      expect(restored.activityId).toBe('act-1');
      expect(restored.colour).toBe(Colour.YELLOW);
    });

    test('serialized data is JSON-safe (can be stored in a file)', () => {
      const tracker = new FinalityTracker({ swarmSize: 6, activityId: 'act-1' });
      tracker.addAttestation(attest('w-0', hashA));
      tracker.recordPoC({ watcherId: 'mallory', evidence: { sig1: 'aa', sig2: 'bb' } });

      const data = tracker.serialize();
      const json = JSON.stringify(data);
      const parsed = JSON.parse(json);
      const restored = FinalityTracker.deserialize(parsed);

      // w-0's attestation is still present — only mallory was ejected (and had no attestation)
      expect(restored.getPhase1Count(hashA)).toBe(1);
      expect(restored.pocProofs.length).toBe(1);
      expect(restored.ejectedWatchers.has('mallory')).toBe(true);
    });

    test('supermajorityThreshold is preserved, not recalculated', () => {
      const tracker = new FinalityTracker({ swarmSize: 36, activityId: 'act-1' });
      // With the fix: floor(72/3)+1 = 25
      expect(tracker.supermajorityThreshold).toBe(25);

      const data = tracker.serialize();
      expect(data.supermajorityThreshold).toBe(25);

      const restored = FinalityTracker.deserialize(data);
      expect(restored.supermajorityThreshold).toBe(25);
    });
  });

  describe('RED state persistence', () => {
    test('RED state survives restart', () => {
      const tracker = new FinalityTracker({ swarmSize: 6, activityId: 'act-1' });
      tracker.forceRed();
      expect(tracker.colour).toBe(Colour.RED);

      const data = tracker.serialize();
      const restored = FinalityTracker.deserialize(data);
      expect(restored.colour).toBe(Colour.RED);
      expect(restored.pocDetected).toBe(true);
    });

    test('RED from too many ejections survives restart', () => {
      const tracker = new FinalityTracker({ swarmSize: 6, activityId: 'act-1' });

      // Eject 3 of 6 → can't reach consensus → RED
      tracker.recordPoC({ watcherId: 'w-0', evidence: 'e1' });
      tracker.recordPoC({ watcherId: 'w-1', evidence: 'e2' });
      tracker.recordPoC({ watcherId: 'w-2', evidence: 'e3' });
      expect(tracker.colour).toBe(Colour.RED);

      const data = tracker.serialize();
      const restored = FinalityTracker.deserialize(data);
      expect(restored.colour).toBe(Colour.RED);
      expect(restored.ejectedWatchers.size).toBe(3);
      expect(restored.canReachConsensus()).toBe(false);
    });
  });
});
