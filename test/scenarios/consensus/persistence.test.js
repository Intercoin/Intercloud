/**
 * FinalityTracker persistence — serialize/deserialize must preserve all state
 * so equivocation evidence survives node restarts.
 */

import { FinalityTracker, Colour } from '../../../src/Finality.js';

function makeTracker(n = 7) {
  return new FinalityTracker({ swarmSize: n, activityId: 'act-p', headIndex: 0 });
}

function attest(ft, watcherId, hash = 'sha256:aaaa') {
  return ft.addAttestation({ watcherId, headHash: hash });
}

describe('FinalityTracker persistence', () => {
  // ── Basic round-trip ──────────────────────────────────────────────────────

  describe('serialize / deserialize round-trip', () => {
    test('empty tracker survives round-trip', () => {
      const ft = makeTracker(7);
      const data = ft.serialize();
      const restored = FinalityTracker.deserialize(data);

      expect(restored.swarmSize).toBe(7);
      expect(restored.activityId).toBe('act-p');
      expect(restored.headIndex).toBe(0);
      expect(restored.supermajorityThreshold).toBe(5);
      expect(restored.colour).toBe(Colour.YELLOW);
      expect(restored.phase1Attestations.size).toBe(0);
      expect(restored.phase2Confirmations.size).toBe(0);
      expect(restored.pocProofs.length).toBe(0);
      expect(restored.ejectedWatchers.size).toBe(0);
    });

    test('attestations survive round-trip', () => {
      const ft = makeTracker(7);
      attest(ft, 'w0', 'sha256:aaaa');
      attest(ft, 'w1', 'sha256:aaaa');
      attest(ft, 'w2', 'sha256:aaaa');

      const restored = FinalityTracker.deserialize(ft.serialize());
      expect(restored.phase1Attestations.size).toBe(3);
      expect(restored.phase1Attestations.get('w0').hash).toBe('sha256:aaaa');
      expect(restored.phase1Attestations.get('w1').hash).toBe('sha256:aaaa');
      expect(restored.phase1Attestations.get('w2').hash).toBe('sha256:aaaa');
    });

    test('confirmations survive round-trip', () => {
      const ft = makeTracker(7);
      const hash = 'sha256:aaaa';
      for (let i = 0; i < 5; i++) attest(ft, `w${i}`, hash);
      const sawIds = ['w0', 'w1', 'w2', 'w3', 'w4'];
      ft.addConfirmation('w0', sawIds, hash);
      ft.addConfirmation('w1', sawIds, hash);

      const restored = FinalityTracker.deserialize(ft.serialize());
      expect(restored.phase2Confirmations.size).toBe(2);
      const conf = restored.phase2Confirmations.get('w0');
      expect(conf.sawWatcherIds).toBeInstanceOf(Set);
      expect(conf.sawWatcherIds.size).toBe(5);
      expect(conf.hash).toBe(hash);
    });

    test('consensusHash survives round-trip', () => {
      const ft = makeTracker(7);
      attest(ft, 'w0', 'sha256:cccc');
      expect(ft.consensusHash).toBe('sha256:cccc');

      const restored = FinalityTracker.deserialize(ft.serialize());
      expect(restored.consensusHash).toBe('sha256:cccc');
    });
  });

  // ── PoC evidence persistence ──────────────────────────────────────────────

  describe('PoC evidence persistence', () => {
    test('pocProofs survive round-trip', () => {
      const ft = makeTracker(7);
      ft.recordPoC({ watcherId: 'w0', evidence: 'equivocation-data-123' });

      const restored = FinalityTracker.deserialize(ft.serialize());
      expect(restored.pocProofs.length).toBe(1);
      expect(restored.pocProofs[0].watcherId).toBe('w0');
      expect(restored.pocProofs[0].evidence).toBe('equivocation-data-123');
    });

    test('ejectedWatchers survive round-trip', () => {
      const ft = makeTracker(7);
      ft.recordPoC({ watcherId: 'w0', evidence: 'e' });
      ft.recordPoC({ watcherId: 'w1', evidence: 'e' });

      const restored = FinalityTracker.deserialize(ft.serialize());
      expect(restored.ejectedWatchers.size).toBe(2);
      expect(restored.ejectedWatchers.has('w0')).toBe(true);
      expect(restored.ejectedWatchers.has('w1')).toBe(true);
    });

    test('ejected watcher is still rejected after deserialize', () => {
      const ft = makeTracker(7);
      ft.recordPoC({ watcherId: 'w0', evidence: 'e' });

      const restored = FinalityTracker.deserialize(ft.serialize());
      const r = attest(restored, 'w0');
      expect(r.accepted).toBe(false);
      expect(r.reason).toBe('watcher_ejected');
    });
  });

  // ── Colour state persistence ──────────────────────────────────────────────

  describe('colour state persistence', () => {
    test('Yellow state persists', () => {
      const ft = makeTracker(7);
      expect(ft.colour).toBe(Colour.YELLOW);
      const restored = FinalityTracker.deserialize(ft.serialize());
      expect(restored.colour).toBe(Colour.YELLOW);
    });

    test('Red state persists', () => {
      const ft = makeTracker(7);
      ft.forceRed();
      const restored = FinalityTracker.deserialize(ft.serialize());
      expect(restored.colour).toBe(Colour.RED);
      expect(restored.isRed()).toBe(true);
    });

    test('Green state persists', () => {
      const ft = makeTracker(7);
      const hash = 'sha256:aaaa';
      for (let i = 0; i < 5; i++) attest(ft, `w${i}`, hash);
      const sawIds = ['w0', 'w1', 'w2', 'w3', 'w4'];
      for (let i = 0; i < 5; i++) ft.addConfirmation(`w${i}`, sawIds, hash);
      expect(ft.colour).toBe(Colour.GREEN);

      const restored = FinalityTracker.deserialize(ft.serialize());
      expect(restored.colour).toBe(Colour.GREEN);
    });
  });

  // ── KEY SCENARIO: equivocation detected after restart ─────────────────────

  describe('equivocation detection survives restart', () => {
    test('attest → serialize → deserialize → conflicting attest is caught', () => {
      const ft = makeTracker(7);
      attest(ft, 'w5', 'sha256:aaaa');

      // "Restart" — serialize and restore
      const restored = FinalityTracker.deserialize(ft.serialize());

      // Now w5 tries to attest to a different hash — equivocation!
      const r = attest(restored, 'w5', 'sha256:bbbb');
      expect(r.accepted).toBe(false);
      expect(r.conflict).toBeDefined();
      expect(r.conflict.watcherId).toBe('w5');
    });

    test('without persistence, equivocation goes undetected', () => {
      // This demonstrates WHY persistence matters:
      // Without it, the second attestation would be accepted.
      const ft1 = makeTracker(7);
      attest(ft1, 'w5', 'sha256:aaaa');

      // "Restart" WITHOUT persistence — fresh tracker
      const ft2 = makeTracker(7);
      const r = attest(ft2, 'w5', 'sha256:bbbb');
      expect(r.accepted).toBe(true); // Dangerous! Equivocation undetected!
    });
  });

  // ── Edge cases ────────────────────────────────────────────────────────────

  describe('edge cases', () => {
    test('reject wrong version', () => {
      const data = { version: 1, swarmSize: 7 }; // version 1 instead of 2
      expect(() => FinalityTracker.deserialize(data)).toThrow(/incompatible/);
    });

    test('reject null/undefined data', () => {
      expect(() => FinalityTracker.deserialize(null)).toThrow();
      expect(() => FinalityTracker.deserialize(undefined)).toThrow();
    });

    test('serialized data is JSON-safe', () => {
      const ft = makeTracker(7);
      attest(ft, 'w0');
      ft.addConfirmation('w1', ['w0', 'w2', 'w3', 'w4', 'w5'], 'sha256:aaaa');
      ft.recordPoC({ watcherId: 'w6', evidence: 'e' });

      const data = ft.serialize();
      const json = JSON.stringify(data);
      const parsed = JSON.parse(json);
      const restored = FinalityTracker.deserialize(parsed);

      expect(restored.swarmSize).toBe(7);
      // w0 attestation stays — PoC was for w6 (who had no attestation)
      expect(restored.phase1Attestations.size).toBe(1);
      expect(restored.phase1Attestations.has('w0')).toBe(true);
    });

    test('large tracker serializes and restores', () => {
      const n = 50;
      const ft = makeTracker(n);
      for (let i = 0; i < 34; i++) attest(ft, `w${i}`); // threshold = 34
      const sawIds = Array.from({ length: 34 }, (_, i) => `w${i}`);
      for (let i = 0; i < 34; i++) ft.addConfirmation(`w${i}`, sawIds, ft.consensusHash);

      expect(ft.colour).toBe(Colour.GREEN);
      const restored = FinalityTracker.deserialize(ft.serialize());
      expect(restored.colour).toBe(Colour.GREEN);
      expect(restored.phase1Attestations.size).toBe(34);
      expect(restored.phase2Confirmations.size).toBe(34);
    });
  });
});
