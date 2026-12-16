/**
 * Coin colour / state lifecycle tests (Green / Yellow / Red)
 * Verifies: initial state, phase transitions, PoC handling,
 * self-healing, epoch reset, mixed scenarios.
 */

import { FinalityTracker, Colour } from '../../../src/Finality.js';

function makeTracker(size = 7) {
  return new FinalityTracker({ swarmSize: size, activityId: 'test-activity', headIndex: 1 });
}

function attestN(tracker, hash, count, startId = 0) {
  for (let i = startId; i < startId + count; i++) {
    tracker.addAttestation({ watcherId: `w${i}`, headHash: hash });
  }
}

function confirmN(tracker, hash, count, threshold, startId = 0) {
  const sawIds = [];
  for (let i = 0; i < threshold; i++) sawIds.push(`w${i}`);
  for (let i = startId; i < startId + count; i++) {
    tracker.addConfirmation(`w${i}`, sawIds, hash);
  }
}

describe('Green / Yellow / Red lifecycle', () => {
  describe('initial state', () => {
    test('new tracker starts YELLOW', () => {
      const t = makeTracker();
      expect(t.colour).toBe(Colour.YELLOW);
      expect(t.isGreen()).toBe(false);
      expect(t.isRed()).toBe(false);
    });

    test('no attestations → stays YELLOW', () => {
      const t = makeTracker();
      expect(t.getPhase1Count()).toBe(0);
      expect(t.colour).toBe(Colour.YELLOW);
    });
  });

  describe('Phase 1 only → stays YELLOW', () => {
    test('Phase 1 supermajority alone is not GREEN', () => {
      const t = makeTracker(7); // threshold = floor(14/3)+1 = 5
      attestN(t, 'hash1', 5);
      expect(t.hasPhase1Supermajority()).toBe(true);
      expect(t.colour).toBe(Colour.YELLOW); // NOT green yet
    });

    test('Phase 1 below threshold → YELLOW', () => {
      const t = makeTracker(7);
      attestN(t, 'hash1', 4);
      expect(t.hasPhase1Supermajority()).toBe(false);
      expect(t.colour).toBe(Colour.YELLOW);
    });
  });

  describe('Phase 1 + Phase 2 → GREEN', () => {
    test('both phases at supermajority → GREEN', () => {
      const t = makeTracker(7); // threshold = 5
      attestN(t, 'hash1', 5);
      expect(t.hasPhase1Supermajority()).toBe(true);
      confirmN(t, 'hash1', 5, 5);
      expect(t.hasPhase2Supermajority()).toBe(true);
      expect(t.colour).toBe(Colour.GREEN);
      expect(t.isGreen()).toBe(true);
    });

    test('all members attest and confirm → GREEN', () => {
      const t = makeTracker(7);
      attestN(t, 'hash1', 7);
      confirmN(t, 'hash1', 7, 7);
      expect(t.colour).toBe(Colour.GREEN);
    });

    test('exactly threshold confirmations → GREEN', () => {
      const t = makeTracker(4); // threshold = floor(8/3)+1 = 3
      attestN(t, 'hash1', 3);
      confirmN(t, 'hash1', 3, 3);
      expect(t.colour).toBe(Colour.GREEN);
    });
  });

  describe('PoC forces RED', () => {
    test('PoC on YELLOW tracker → RED', () => {
      const t = makeTracker(7);
      attestN(t, 'hash1', 2);
      t.recordPoC({ watcherId: 'w0', evidence: 'equivocation' });
      // After ejecting 1 of 7, effective = 6, can still reach consensus
      // But if PoC count exceeds threshold, it goes RED
      // With 1 ejection from 7, effective=6, need ceil(2*7/3)=5 → still possible
      // So NOT necessarily RED from one ejection
      // Let's force RED instead
      const t2 = makeTracker(4); // threshold = 3
      attestN(t2, 'hash1', 2);
      // Eject 2 of 4 → effective = 2, need 3 → cannot reach → RED
      t2.recordPoC({ watcherId: 'w0', evidence: 'equivocation' });
      t2.recordPoC({ watcherId: 'w1', evidence: 'equivocation' });
      expect(t2.colour).toBe(Colour.RED);
      expect(t2.isRed()).toBe(true);
    });

    test('forceRed() sets RED regardless of state', () => {
      const t = makeTracker(7);
      attestN(t, 'hash1', 5);
      confirmN(t, 'hash1', 5, 5);
      expect(t.colour).toBe(Colour.GREEN);
      t.forceRed();
      expect(t.colour).toBe(Colour.RED);
    });

    test('RED after PoC cannot be recovered by more attestations', () => {
      const t = makeTracker(4);
      t.recordPoC({ watcherId: 'w0', evidence: 'eq1' });
      t.recordPoC({ watcherId: 'w1', evidence: 'eq2' });
      expect(t.colour).toBe(Colour.RED);
      // Try adding more attestations from remaining members
      t.addAttestation({ watcherId: 'w2', headHash: 'hash1' });
      t.addAttestation({ watcherId: 'w3', headHash: 'hash1' });
      expect(t.colour).toBe(Colour.RED); // stays RED
    });
  });

  describe('self-healing after ejection', () => {
    test('eject < 1/3 corrupt → swarm recovers to YELLOW', () => {
      const t = makeTracker(7); // threshold = 5
      attestN(t, 'hash1', 2);
      // Eject 1 of 7 → effective = 6, can still reach consensus (6*3 >= 7*2)
      t.recordPoC({ watcherId: 'w0', evidence: 'equivocation' });
      expect(t.canReachConsensus()).toBe(true);
      expect(t.colour).toBe(Colour.YELLOW); // not RED
    });

    test('eject 1, then remaining honest reach GREEN', () => {
      const t = makeTracker(7);
      t.recordPoC({ watcherId: 'w6', evidence: 'bad' });
      expect(t.canReachConsensus()).toBe(true);
      // Attest with 5 of remaining 6 honest members
      attestN(t, 'hash1', 5);
      confirmN(t, 'hash1', 5, 5);
      expect(t.colour).toBe(Colour.GREEN);
    });

    test('eject 2 of 7 → effective = 5, still possible', () => {
      const t = makeTracker(7);
      t.recordPoC({ watcherId: 'w5', evidence: 'bad' });
      t.recordPoC({ watcherId: 'w6', evidence: 'bad' });
      // effective = 5, need 5*3 >= 7*2 → 15 >= 14 → true
      expect(t.canReachConsensus()).toBe(true);
    });

    test('eject 3 of 7 → effective = 4, cannot reach consensus', () => {
      const t = makeTracker(7);
      t.recordPoC({ watcherId: 'w4', evidence: 'bad' });
      t.recordPoC({ watcherId: 'w5', evidence: 'bad' });
      t.recordPoC({ watcherId: 'w6', evidence: 'bad' });
      // effective = 4, need 4*3 >= 7*2 → 12 >= 14 → false
      expect(t.canReachConsensus()).toBe(false);
      expect(t.colour).toBe(Colour.RED);
    });
  });

  describe('epoch reset', () => {
    test('epochReset clears RED to YELLOW with fresh swarm', () => {
      const t = makeTracker(4);
      t.recordPoC({ watcherId: 'w0', evidence: 'eq1' });
      t.recordPoC({ watcherId: 'w1', evidence: 'eq2' });
      expect(t.colour).toBe(Colour.RED);
      t.epochReset(7);
      expect(t.colour).toBe(Colour.YELLOW);
      expect(t.swarmSize).toBe(7);
      expect(t.ejectedWatchers.size).toBe(0);
      expect(t.pocProofs.length).toBe(0);
    });

    test('epochReset preserves nothing from previous epoch', () => {
      const t = makeTracker(7);
      attestN(t, 'hash1', 5);
      confirmN(t, 'hash1', 5, 5);
      expect(t.colour).toBe(Colour.GREEN);
      t.epochReset(10);
      expect(t.colour).toBe(Colour.YELLOW);
      expect(t.phase1Attestations.size).toBe(0);
      expect(t.getPhase2Count()).toBe(0);
      expect(t.consensusHash).toBeNull();
    });

    test('epochReset with different swarm size changes threshold', () => {
      const t = makeTracker(7); // threshold = 5
      expect(t.supermajorityThreshold).toBe(5);
      t.epochReset(10); // threshold = floor(20/3)+1 = 7
      expect(t.supermajorityThreshold).toBe(7);
    });
  });

  describe('index reset', () => {
    test('reset preserves ejectedWatchers', () => {
      const t = makeTracker(7);
      t.recordPoC({ watcherId: 'w6', evidence: 'bad' });
      expect(t.ejectedWatchers.has('w6')).toBe(true);
      t.reset(2);
      expect(t.ejectedWatchers.has('w6')).toBe(true);
      expect(t.headIndex).toBe(2);
    });

    test('reset clears attestations and confirmations', () => {
      const t = makeTracker(7);
      attestN(t, 'hash1', 5);
      confirmN(t, 'hash1', 5, 5);
      expect(t.colour).toBe(Colour.GREEN);
      t.reset(2);
      expect(t.colour).toBe(Colour.YELLOW);
      expect(t.phase1Attestations.size).toBe(0);
    });

    test('multiple sequential resets cycle correctly', () => {
      const t = makeTracker(7);
      for (let idx = 1; idx <= 5; idx++) {
        expect(t.colour).toBe(Colour.YELLOW);
        attestN(t, `hash${idx}`, 5, idx * 10);
        confirmN(t, `hash${idx}`, 5, 5, idx * 10);
        expect(t.colour).toBe(Colour.GREEN);
        t.reset(idx + 1);
      }
      expect(t.colour).toBe(Colour.YELLOW);
    });
  });

  describe('mixed scenarios', () => {
    test('GREEN → PoC → RED → epochReset → YELLOW → GREEN', () => {
      const t = makeTracker(7);
      // Reach GREEN
      attestN(t, 'hash1', 5);
      confirmN(t, 'hash1', 5, 5);
      expect(t.colour).toBe(Colour.GREEN);
      // PoC forces RED
      t.forceRed();
      expect(t.colour).toBe(Colour.RED);
      // Epoch reset clears
      t.epochReset(7);
      expect(t.colour).toBe(Colour.YELLOW);
      // New attestations reach GREEN again
      attestN(t, 'hash2', 5, 10);
      confirmN(t, 'hash2', 5, 5, 10);
      expect(t.colour).toBe(Colour.GREEN);
    });

    test('ejected watcher cannot attest', () => {
      const t = makeTracker(7);
      t.recordPoC({ watcherId: 'w0', evidence: 'bad' });
      const result = t.addAttestation({ watcherId: 'w0', headHash: 'hash1' });
      expect(result.accepted).toBe(false);
      expect(result.reason).toBe('watcher_ejected');
    });

    test('ejected watcher cannot confirm', () => {
      const t = makeTracker(7);
      t.recordPoC({ watcherId: 'w0', evidence: 'bad' });
      const result = t.addConfirmation('w0', ['w1', 'w2', 'w3', 'w4', 'w5'], 'hash1');
      expect(result.accepted).toBe(false);
      expect(result.reason).toBe('watcher_ejected');
    });
  });
});
