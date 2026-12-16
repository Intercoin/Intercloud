/**
 * Two-phase finality — attestation accumulation, supermajority detection,
 * equivocation handling, PoC → Red, and self-healing.
 */

import { FinalityTracker, Colour, supermajorityOverlap } from '../../../src/Finality.js';

function makeTracker(n = 7) {
  return new FinalityTracker({ swarmSize: n, activityId: 'act-1', headIndex: 0 });
}

function watcherIds(n) {
  return Array.from({ length: n }, (_, i) => `w${i}`);
}

function attest(ft, watcherId, hash = 'sha256:aaaa') {
  return ft.addAttestation({ watcherId, headHash: hash });
}

describe('Two-phase finality', () => {
  // ── Phase 1: attestation accumulation ─────────────────────────────────────

  describe('Phase 1 — attestation accumulation', () => {
    test('accepts attestations from unique watchers', () => {
      const ft = makeTracker(7);
      for (let i = 0; i < 5; i++) {
        const r = attest(ft, `w${i}`);
        expect(r.accepted).toBe(true);
      }
      expect(ft.getPhase1Count()).toBe(5);
    });

    test('rejects duplicate attestation from same watcher', () => {
      const ft = makeTracker(7);
      attest(ft, 'w0');
      const r = attest(ft, 'w0');
      expect(r.accepted).toBe(false);
      expect(r.reason).toBe('duplicate');
    });

    test('detects equivocation (same watcher, different hash)', () => {
      const ft = makeTracker(7);
      attest(ft, 'w0', 'sha256:aaaa');
      const r = attest(ft, 'w0', 'sha256:bbbb');
      expect(r.accepted).toBe(false);
      expect(r.conflict).toBeDefined();
      expect(r.conflict.watcherId).toBe('w0');
    });

    test('no supermajority below threshold', () => {
      const ft = makeTracker(7); // threshold = floor(14/3)+1 = 5
      for (let i = 0; i < 4; i++) attest(ft, `w${i}`);
      expect(ft.hasPhase1Supermajority()).toBe(false);
    });

    test('supermajority at exactly threshold', () => {
      const ft = makeTracker(7); // threshold = 5
      for (let i = 0; i < 5; i++) attest(ft, `w${i}`);
      expect(ft.hasPhase1Supermajority()).toBe(true);
    });

    test('supermajority for n=36 requires 25 votes, not 24', () => {
      const ft = makeTracker(36);
      expect(ft.supermajorityThreshold).toBe(25);

      // 24 votes: not enough
      for (let i = 0; i < 24; i++) attest(ft, `w${i}`);
      expect(ft.hasPhase1Supermajority()).toBe(false);

      // 25th vote tips it
      attest(ft, 'w24');
      expect(ft.hasPhase1Supermajority()).toBe(true);
    });

    test('getPhase1Attesters returns watchers who attested to consensus', () => {
      const ft = makeTracker(5);
      for (let i = 0; i < 4; i++) attest(ft, `w${i}`);
      const attesters = ft.getPhase1Attesters();
      expect(attesters).toEqual(expect.arrayContaining(['w0', 'w1', 'w2', 'w3']));
      expect(attesters.length).toBe(4);
    });
  });

  // ── Phase 2: confirmation ─────────────────────────────────────────────────

  describe('Phase 2 — confirmation to Green', () => {
    test('Phase 1 supermajority alone is Yellow', () => {
      const ft = makeTracker(7);
      for (let i = 0; i < 5; i++) attest(ft, `w${i}`);
      expect(ft.colour).toBe(Colour.YELLOW);
    });

    test('Phase 2 without Phase 1 stays Yellow', () => {
      const ft = makeTracker(7);
      const sawIds = watcherIds(5);
      ft.addConfirmation('w0', sawIds, 'sha256:aaaa');
      expect(ft.colour).toBe(Colour.YELLOW);
    });

    test('Both phases reaching supermajority → Green', () => {
      const ft = makeTracker(7); // threshold = 5
      const hash = 'sha256:aaaa';

      // Phase 1: 5 attestations
      for (let i = 0; i < 5; i++) attest(ft, `w${i}`, hash);
      expect(ft.hasPhase1Supermajority()).toBe(true);

      // Phase 2: 5 confirmations, each claiming to have seen 5 attesters
      const sawIds = watcherIds(5);
      for (let i = 0; i < 5; i++) {
        ft.addConfirmation(`w${i}`, sawIds, hash);
      }
      expect(ft.hasPhase2Supermajority()).toBe(true);
      expect(ft.colour).toBe(Colour.GREEN);
      expect(ft.isGreen()).toBe(true);
    });

    test('Phase 2 confirmation rejected from ejected watcher', () => {
      const ft = makeTracker(7);
      ft.recordPoC({ watcherId: 'w0', evidence: 'fake' });
      const r = ft.addConfirmation('w0', watcherIds(5), 'sha256:aaaa');
      expect(r.accepted).toBe(false);
      expect(r.reason).toBe('watcher_ejected');
    });

    test('Phase 2 confirmation rejected with insufficient witnesses', () => {
      const ft = makeTracker(7); // threshold = 5
      const r = ft.addConfirmation('w0', ['w1', 'w2'], 'sha256:aaaa');
      expect(r.accepted).toBe(false);
      expect(r.reason).toBe('insufficient_witnesses');
    });
  });

  // ── PoC → Red ─────────────────────────────────────────────────────────────

  describe('Proof of Corruption', () => {
    test('single PoC ejects watcher but swarm continues if <1/3 corrupt', () => {
      const ft = makeTracker(7);
      ft.recordPoC({ watcherId: 'w0', evidence: 'equivocation' });
      expect(ft.ejectedWatchers.has('w0')).toBe(true);
      expect(ft.getEffectiveSwarmSize()).toBe(6);
      expect(ft.canReachConsensus()).toBe(true);
      expect(ft.colour).not.toBe(Colour.RED);
    });

    test('too many ejections → Red', () => {
      const ft = makeTracker(7);
      // Eject 3 of 7 → effective = 4, need 2/3 of 7 = 4.67 → 4 < 4.67 → can't reach consensus
      ft.recordPoC({ watcherId: 'w0', evidence: 'e' });
      ft.recordPoC({ watcherId: 'w1', evidence: 'e' });
      expect(ft.canReachConsensus()).toBe(true); // 5*3 >= 7*2 → 15 >= 14 ✓
      ft.recordPoC({ watcherId: 'w2', evidence: 'e' });
      expect(ft.canReachConsensus()).toBe(false); // 4*3 = 12 < 14
      expect(ft.colour).toBe(Colour.RED);
    });

    test('forceRed sets Red regardless of ejection count', () => {
      const ft = makeTracker(7);
      ft.forceRed();
      expect(ft.isRed()).toBe(true);
      expect(ft.colour).toBe(Colour.RED);
    });

    test('ejected watcher attestation is rejected', () => {
      const ft = makeTracker(7);
      ft.recordPoC({ watcherId: 'w0', evidence: 'e' });
      const r = attest(ft, 'w0');
      expect(r.accepted).toBe(false);
      expect(r.reason).toBe('watcher_ejected');
    });

    test('existing attestations from ejected watcher are removed', () => {
      const ft = makeTracker(7);
      attest(ft, 'w0');
      expect(ft.getPhase1Count()).toBe(1);
      ft.recordPoC({ watcherId: 'w0', evidence: 'e' });
      expect(ft.getPhase1Count()).toBe(0);
    });
  });

  // ── Self-healing ──────────────────────────────────────────────────────────

  describe('Self-healing', () => {
    test('swarm with <1/3 ejected can still reach Green', () => {
      const ft = makeTracker(10); // threshold = 7
      ft.recordPoC({ watcherId: 'w0', evidence: 'e' });
      ft.recordPoC({ watcherId: 'w1', evidence: 'e' });
      // 8 effective, 8*3=24 >= 10*2=20 → can reach consensus
      expect(ft.canReachConsensus()).toBe(true);

      const hash = 'sha256:aaaa';
      // Phase 1: 7 of remaining 8
      for (let i = 2; i <= 8; i++) attest(ft, `w${i}`, hash);
      expect(ft.hasPhase1Supermajority()).toBe(true);

      // Phase 2
      const sawIds = Array.from({ length: 7 }, (_, i) => `w${i + 2}`);
      for (let i = 2; i <= 8; i++) {
        ft.addConfirmation(`w${i}`, sawIds, hash);
      }
      expect(ft.colour).toBe(Colour.GREEN);
    });

    test('exactly 1/3 ejected: swarm survives', () => {
      const ft = makeTracker(9); // eject 3 → 6 remain, 6*3=18 >= 9*2=18 → barely OK
      ft.recordPoC({ watcherId: 'w0', evidence: 'e' });
      ft.recordPoC({ watcherId: 'w1', evidence: 'e' });
      ft.recordPoC({ watcherId: 'w2', evidence: 'e' });
      expect(ft.canReachConsensus()).toBe(true);
    });

    test('more than 1/3 ejected: swarm fails', () => {
      const ft = makeTracker(9); // eject 4 → 5 remain, 5*3=15 < 9*2=18
      ft.recordPoC({ watcherId: 'w0', evidence: 'e' });
      ft.recordPoC({ watcherId: 'w1', evidence: 'e' });
      ft.recordPoC({ watcherId: 'w2', evidence: 'e' });
      ft.recordPoC({ watcherId: 'w3', evidence: 'e' });
      expect(ft.canReachConsensus()).toBe(false);
      expect(ft.colour).toBe(Colour.RED);
    });
  });

  // ── Reset ─────────────────────────────────────────────────────────────────

  describe('Reset', () => {
    test('reset clears attestations and confirmations', () => {
      const ft = makeTracker(7);
      for (let i = 0; i < 5; i++) attest(ft, `w${i}`);
      ft.reset(1);
      expect(ft.getPhase1Count()).toBe(0);
      expect(ft.getPhase2Count()).toBe(0);
      expect(ft.headIndex).toBe(1);
      expect(ft.colour).toBe(Colour.YELLOW);
    });

    test('reset preserves ejectedWatchers', () => {
      const ft = makeTracker(7);
      ft.recordPoC({ watcherId: 'w0', evidence: 'e' });
      ft.reset(1);
      expect(ft.ejectedWatchers.has('w0')).toBe(true);
    });

    test('epochReset clears ejectedWatchers', () => {
      const ft = makeTracker(7);
      ft.recordPoC({ watcherId: 'w0', evidence: 'e' });
      ft.epochReset(7);
      expect(ft.ejectedWatchers.size).toBe(0);
      expect(ft.headIndex).toBe(0);
      expect(ft.colour).toBe(Colour.YELLOW);
    });

    test('epochReset with new swarm size updates threshold', () => {
      const ft = makeTracker(7);
      ft.epochReset(10);
      expect(ft.swarmSize).toBe(10);
      expect(ft.supermajorityThreshold).toBe(Math.floor(10 * 2 / 3) + 1);
    });
  });

  // ── Status ────────────────────────────────────────────────────────────────

  describe('getStatus', () => {
    test('returns all relevant fields', () => {
      const ft = makeTracker(7);
      attest(ft, 'w0');
      const s = ft.getStatus();
      expect(s).toMatchObject({
        colour: Colour.YELLOW,
        activityId: 'act-1',
        headIndex: 0,
        swarmSize: 7,
        effectiveSwarmSize: 7,
        supermajorityThreshold: 5,
        phase1: { count: 1, hasSupermajority: false },
        phase2: { count: 0, hasSupermajority: false },
        pocDetected: false,
        pocCount: 0,
        ejectedCount: 0,
        canReachConsensus: true,
      });
    });
  });
});
