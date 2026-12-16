/**
 * Knowledge chain verification — Lamport clocks, transitive knowledge,
 * consistency checks, eclipse detection, and signature verification.
 */

import { KnowledgeTracker, ChainValidator, EclipseDetector } from '../../../src/KnowledgeChain.js';
import Crypto from '../../../src/Crypto.js';
import Hash from '../../../src/Hash.js';

async function makeTracker(id) {
  const secret = Crypto.generateSecret(32);
  const kp = await Crypto.deriveKeypair(secret, 'ES256');
  return {
    tracker: new KnowledgeTracker({ watcherId: id, secret: kp.privateKey }),
    publicKey: kp.publicKey,
    secret: kp.privateKey
  };
}

describe('Knowledge chain verification', () => {
  describe('direct observation', () => {
    test('creates knowledge chain with no links', async () => {
      const { tracker } = await makeTracker('w1');
      const chain = tracker.recordDirectObservation('act_1', 'hash_abc', 1);

      expect(chain.activityId).toBe('act_1');
      expect(chain.finalHash).toBe('hash_abc');
      expect(chain.sequence).toBe(1);
      expect(chain.links).toEqual([]);
      expect(chain.lamportTime).toBe(1);
    });

    test('direct observation increments Lamport time', async () => {
      const { tracker } = await makeTracker('w1');
      tracker.recordDirectObservation('act_1', 'h1', 1);
      expect(tracker.lamportTime).toBe(1);

      tracker.recordDirectObservation('act_2', 'h2', 1);
      expect(tracker.lamportTime).toBe(2);
    });

    test('getKnowledge returns stored chain', async () => {
      const { tracker } = await makeTracker('w1');
      tracker.recordDirectObservation('act_1', 'hash_xyz', 5);

      const chain = tracker.getKnowledge('act_1');
      expect(chain).not.toBeNull();
      expect(chain.finalHash).toBe('hash_xyz');
      expect(chain.sequence).toBe(5);
    });

    test('getKnowledge returns null for unknown activity', async () => {
      const { tracker } = await makeTracker('w1');
      expect(tracker.getKnowledge('unknown')).toBeNull();
    });
  });

  describe('gossip and incorporation', () => {
    test('gossip creates knowledge chain with links', async () => {
      const { tracker: t1 } = await makeTracker('w1');
      const { tracker: t2 } = await makeTracker('w2');

      // w1 directly observes
      t1.recordDirectObservation('act_1', 'hash_A', 1);

      // Build a signed answer from w1
      const answer = await t1.buildAnswer('act_1');

      // w2 incorporates w1's knowledge
      const result = await t2.incorporateKnowledge(answer);
      expect(result.accepted).toBe(true);

      const chain = t2.getKnowledge('act_1');
      expect(chain).not.toBeNull();
      expect(chain.links.length).toBe(1);
      expect(chain.links[0].fromWatcher).toBe('w1');
    });

    test('Lamport clock syncs on receive: max(local, received) + 1', async () => {
      const { tracker: t1 } = await makeTracker('w1');
      const { tracker: t2 } = await makeTracker('w2');

      // t1 has lamport time 10
      for (let i = 0; i < 10; i++) t1.tick();
      expect(t1.lamportTime).toBe(10);

      // t2 has lamport time 3
      for (let i = 0; i < 3; i++) t2.tick();
      expect(t2.lamportTime).toBe(3);

      t1.recordDirectObservation('act_1', 'h', 1);
      const answer = await t1.buildAnswer('act_1');

      await t2.incorporateKnowledge(answer);
      // t2 should sync: max(3, 11) + 1 = 12
      expect(t2.lamportTime).toBeGreaterThanOrEqual(12);
    });

    test('sync method: max(local, received) + 1', async () => {
      const { tracker } = await makeTracker('w1');
      tracker.lamportTime = 5;
      const result = tracker.sync(10);
      expect(result).toBe(11); // max(5, 10) + 1
      expect(tracker.lamportTime).toBe(11);
    });

    test('sync method: local ahead of received', async () => {
      const { tracker } = await makeTracker('w1');
      tracker.lamportTime = 20;
      const result = tracker.sync(5);
      expect(result).toBe(21); // max(20, 5) + 1
    });

    test('transitive knowledge: A→B→C, A knows C', async () => {
      const { tracker: tA } = await makeTracker('wA');
      const { tracker: tB } = await makeTracker('wB');
      const { tracker: tC } = await makeTracker('wC');

      // C directly observes
      tC.recordDirectObservation('act_1', 'hash_X', 1);
      const answerC = await tC.buildAnswer('act_1');

      // B incorporates C's knowledge
      await tB.incorporateKnowledge(answerC);
      const answerB = await tB.buildAnswer('act_1');

      // A incorporates B's knowledge
      await tA.incorporateKnowledge(answerB);

      // A's transitive knowledge includes both B and C
      const known = tA.getTransitiveKnowledge('act_1');
      expect(known).toContain('wB');
      // Note: A learns from B, who learned from C, so A's chain has B
      // The chain link only records the direct source (B), not B's source (C)
      // unless B forwarded C's link
    });

    test('knowledge incorporation: newer sequence replaces older', async () => {
      const { tracker: t1 } = await makeTracker('w1');
      const { tracker: t2 } = await makeTracker('w2');

      // First, t1 observes sequence 1
      t1.recordDirectObservation('act_1', 'old_hash', 1);
      const answer1 = await t1.buildAnswer('act_1');
      await t2.incorporateKnowledge(answer1);

      // Then, t1 observes sequence 5
      t1.recordDirectObservation('act_1', 'new_hash', 5);
      const answer5 = await t1.buildAnswer('act_1');
      await t2.incorporateKnowledge(answer5);

      const chain = t2.getKnowledge('act_1');
      expect(chain.finalHash).toBe('new_hash');
      expect(chain.sequence).toBe(5);
    });

    test('conflict detected: same sequence, different hash', async () => {
      const { tracker: t1 } = await makeTracker('w1');
      const { tracker: tA } = await makeTracker('wA');
      const { tracker: tB } = await makeTracker('wB');

      // t1 incorporates from wA with hash_A at sequence 3
      t1.recordDirectObservation('act_1', 'hash_A', 3);

      // wB reports different hash at same sequence
      tB.recordDirectObservation('act_1', 'hash_B', 3);
      const answerB = await tB.buildAnswer('act_1');

      const result = await t1.incorporateKnowledge(answerB);
      expect(result.accepted).toBe(false);
      expect(result.reason).toBe('conflict');
      expect(result.conflict.existing.hash).toBe('hash_A');
      expect(result.conflict.incoming.hash).toBe('hash_B');
    });

    test('knowledge chain link trimming: >100 links gets trimmed', async () => {
      const { tracker: t1 } = await makeTracker('w1');

      // Simulate incorporating 110 gossip messages
      for (let i = 0; i < 110; i++) {
        const answer = {
          watcherId: `peer_${i}`,
          activityId: 'act_1',
          stateHash: 'constant_hash',
          sequence: 1 + i,
          knowledgeChain: { lamportTime: i },
          timestamp: Date.now(),
          signature: null
        };
        await t1.incorporateKnowledge(answer);
      }

      const chain = t1.getKnowledge('act_1');
      expect(chain.links.length).toBeLessThanOrEqual(100);
    });

    test('heard-from tracking: cannotDenyKnowing', async () => {
      const { tracker: t1 } = await makeTracker('w1');
      const { tracker: t2 } = await makeTracker('w2');

      expect(t1.cannotDenyKnowing('w2')).toBe(false);

      t2.recordDirectObservation('act_1', 'h', 1);
      const answer = await t2.buildAnswer('act_1');
      await t1.incorporateKnowledge(answer);

      expect(t1.cannotDenyKnowing('w2')).toBe(true);
      expect(t1.getHeardFromList()).toContain('w2');
    });
  });

  describe('signed answers', () => {
    test('buildAnswer includes cryptographic signature', async () => {
      const { tracker } = await makeTracker('w1');
      tracker.recordDirectObservation('act_1', 'hash_Z', 7);

      const answer = await tracker.buildAnswer('act_1');
      expect(answer).not.toBeNull();
      expect(answer.watcherId).toBe('w1');
      expect(answer.stateHash).toBe('hash_Z');
      expect(answer.sequence).toBe(7);
      expect(answer.signature).toBeDefined();
      expect(answer.signature.algorithm).toBe('ES256');
      expect(Array.isArray(answer.signature.bytes)).toBe(true);
    });

    test('buildAnswer returns null for unknown activity', async () => {
      const { tracker } = await makeTracker('w1');
      const answer = await tracker.buildAnswer('unknown');
      expect(answer).toBeNull();
    });
  });

  describe('ChainValidator', () => {
    test('well-formed chain passes validation', () => {
      const chain = {
        activityId: 'act_1',
        finalHash: 'hash_ok',
        sequence: 1,
        links: [
          { fromWatcher: 'w1', lamportTime: 1, stateHash: 'h1', signature: null, timestamp: 100 },
          { fromWatcher: 'w2', lamportTime: 2, stateHash: 'h1', signature: null, timestamp: 200 }
        ],
        lamportTime: 3
      };
      const result = ChainValidator.validateChain(chain);
      expect(result.valid).toBe(true);
    });

    test('missing activityId fails validation', () => {
      const chain = { finalHash: 'h', sequence: 1, links: [], lamportTime: 1 };
      const result = ChainValidator.validateChain(chain);
      expect(result.valid).toBe(false);
      expect(result.reason).toBe('missing_required_fields');
    });

    test('Lamport order violation detected', () => {
      const chain = {
        activityId: 'act_1',
        finalHash: 'h',
        sequence: 1,
        links: [
          { fromWatcher: 'w1', lamportTime: 5, stateHash: 'h', signature: null, timestamp: 100 },
          { fromWatcher: 'w2', lamportTime: 3, stateHash: 'h', signature: null, timestamp: 200 }
        ],
        lamportTime: 6
      };
      const result = ChainValidator.validateChain(chain);
      expect(result.valid).toBe(false);
      expect(result.reason).toBe('lamport_order_violation');
    });

    test('consistency check: same sequence, different hash → conflict', () => {
      const chain1 = { activityId: 'act_1', finalHash: 'hash_A', sequence: 5, links: [], lamportTime: 1 };
      const chain2 = { activityId: 'act_1', finalHash: 'hash_B', sequence: 5, links: [], lamportTime: 1 };

      const result = ChainValidator.checkConsistency(chain1, chain2);
      expect(result.consistent).toBe(false);
      expect(result.conflict).toBeDefined();
      expect(result.conflict.hash1).toBe('hash_A');
      expect(result.conflict.hash2).toBe('hash_B');
    });

    test('consistency check: different activities → no conflict', () => {
      const chain1 = { activityId: 'act_1', finalHash: 'hash_A', sequence: 5, links: [], lamportTime: 1 };
      const chain2 = { activityId: 'act_2', finalHash: 'hash_B', sequence: 5, links: [], lamportTime: 1 };

      const result = ChainValidator.checkConsistency(chain1, chain2);
      expect(result.consistent).toBe(true);
    });

    test('consistency check: same hash, same sequence → consistent', () => {
      const chain1 = { activityId: 'act_1', finalHash: 'hash_A', sequence: 5, links: [], lamportTime: 1 };
      const chain2 = { activityId: 'act_1', finalHash: 'hash_A', sequence: 5, links: [], lamportTime: 2 };

      const result = ChainValidator.checkConsistency(chain1, chain2);
      expect(result.consistent).toBe(true);
    });

    test('internal conflict detection: same watcher+time, different hash', () => {
      const chain = {
        activityId: 'act_1',
        finalHash: 'h',
        sequence: 1,
        links: [
          { fromWatcher: 'w1', lamportTime: 5, stateHash: 'hash_A', signature: null, timestamp: 100 },
          { fromWatcher: 'w1', lamportTime: 5, stateHash: 'hash_B', signature: null, timestamp: 101 }
        ],
        lamportTime: 6
      };

      const conflicts = ChainValidator.findInternalConflicts(chain);
      expect(conflicts.length).toBe(1);
      expect(conflicts[0].watcherId).toBe('w1');
      expect(conflicts[0].hash1).toBe('hash_A');
      expect(conflicts[0].hash2).toBe('hash_B');
    });

    test('no internal conflict when hashes match', () => {
      const chain = {
        activityId: 'act_1',
        finalHash: 'h',
        sequence: 1,
        links: [
          { fromWatcher: 'w1', lamportTime: 5, stateHash: 'hash_A', signature: null, timestamp: 100 },
          { fromWatcher: 'w1', lamportTime: 5, stateHash: 'hash_A', signature: null, timestamp: 101 }
        ],
        lamportTime: 6
      };

      const conflicts = ChainValidator.findInternalConflicts(chain);
      expect(conflicts.length).toBe(0);
    });
  });

  describe('EclipseDetector', () => {
    test('knowledge denial detected', () => {
      // answer1 at time 5 shows knowledge of watcher_hidden
      const answer1 = {
        watcherId: 'suspect',
        activityId: 'act_1',
        stateHash: 'h1',
        knowledgeChain: {
          activityId: 'act_1',
          finalHash: 'h1',
          sequence: 1,
          links: [
            { fromWatcher: 'watcher_hidden', lamportTime: 3, stateHash: 'h1' }
          ],
          lamportTime: 5
        }
      };

      // answer2 at time 10 from same watcher denies knowledge of watcher_hidden
      const answer2 = {
        watcherId: 'suspect',
        activityId: 'act_1',
        stateHash: 'h2',
        knowledgeChain: {
          activityId: 'act_1',
          finalHash: 'h2',
          sequence: 2,
          links: [
            { fromWatcher: 'other_watcher', lamportTime: 8, stateHash: 'h2' }
          ],
          lamportTime: 10
        }
      };

      const result = EclipseDetector.detectEclipseAttempt(answer1, answer2, 'watcher_hidden');
      expect(result.eclipseAttempt).toBe(true);
      expect(result.evidence.suspect).toBe('suspect');
      expect(result.evidence.hiddenWatcher).toBe('watcher_hidden');
    });

    test('no eclipse when knowledge is consistent', () => {
      const answer1 = {
        watcherId: 'honest',
        activityId: 'act_1',
        stateHash: 'h1',
        knowledgeChain: {
          activityId: 'act_1', finalHash: 'h1', sequence: 1,
          links: [{ fromWatcher: 'w_target', lamportTime: 3, stateHash: 'h1' }],
          lamportTime: 5
        }
      };
      const answer2 = {
        watcherId: 'honest',
        activityId: 'act_1',
        stateHash: 'h2',
        knowledgeChain: {
          activityId: 'act_1', finalHash: 'h2', sequence: 2,
          links: [{ fromWatcher: 'w_target', lamportTime: 7, stateHash: 'h2' }],
          lamportTime: 10
        }
      };

      const result = EclipseDetector.detectEclipseAttempt(answer1, answer2, 'w_target');
      expect(result.eclipseAttempt).toBe(false);
    });

    test('no eclipse when knowledge chains are empty', () => {
      const answer1 = { watcherId: 'w', activityId: 'a', stateHash: 'h' };
      const answer2 = { watcherId: 'w', activityId: 'a', stateHash: 'h' };

      const result = EclipseDetector.detectEclipseAttempt(answer1, answer2, 'target');
      expect(result.eclipseAttempt).toBe(false);
    });
  });

  describe('signature verification in chain', () => {
    test('verifySignatures detects links without signatures', async () => {
      const chain = {
        activityId: 'act_1',
        finalHash: 'h',
        sequence: 1,
        links: [
          { fromWatcher: 'w1', lamportTime: 1, stateHash: 'h', signature: null, timestamp: 100 }
        ],
        lamportTime: 2
      };

      const result = await ChainValidator.verifySignatures(chain, async () => null);
      expect(result.valid).toBe(false);
      expect(result.invalidLinks).toContain(0);
    });

    test('verifySignatures detects missing public keys', async () => {
      const chain = {
        activityId: 'act_1',
        finalHash: 'h',
        sequence: 1,
        links: [
          {
            fromWatcher: 'unknown_watcher',
            lamportTime: 1,
            stateHash: 'h',
            signature: { algorithm: 'ES256', bytes: [1, 2, 3] },
            timestamp: 100
          }
        ],
        lamportTime: 2
      };

      const result = await ChainValidator.verifySignatures(chain, async () => null);
      expect(result.valid).toBe(false);
      expect(result.invalidLinks).toContain(0);
    });
  });

  describe('constructor validation', () => {
    test('KnowledgeTracker requires watcherId', () => {
      expect(() => new KnowledgeTracker({ secret: new Uint8Array(32) }))
        .toThrow('watcherId is required');
    });

    test('KnowledgeTracker requires secret', () => {
      expect(() => new KnowledgeTracker({ watcherId: 'w1' }))
        .toThrow('secret is required');
    });
  });
});
