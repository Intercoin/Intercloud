/**
 * Eclipse attack scenarios
 *
 * Tests that the KnowledgeChain and EclipseDetector correctly identify
 * when a watcher is trying to hide knowledge of honest peers.
 */

import { KnowledgeTracker, ChainValidator, EclipseDetector } from '../../../src/KnowledgeChain.js';
import Crypto from '../../../src/Crypto.js';
import Hash from '../../../src/Hash.js';

// Helper: create a mock watcher with key
async function createWatcher(id) {
  const secret = Crypto.generateSecret(32);
  const kp = await Crypto.deriveKeypair(secret, 'ES256');
  return {
    id,
    secret,
    publicKey: kp.publicKey,
    tracker: new KnowledgeTracker({ watcherId: id, secret })
  };
}

// Helper: build a signed answer directly (without full crypto for speed)
function mockAnswer(watcherId, activityId, stateHash, sequence, links = [], lamportTime = 1) {
  return {
    watcherId,
    activityId,
    stateHash,
    sequence,
    knowledgeChain: {
      activityId,
      finalHash: stateHash,
      sequence,
      links,
      lamportTime
    },
    timestamp: Date.now(),
    signature: { algorithm: 'ES256', bytes: [0] } // mock sig for non-crypto tests
  };
}

describe('Eclipse attack detection', () => {
  const actId = 'activity-1';
  const hashA = Hash.hash({ state: 'A' });
  const hashB = Hash.hash({ state: 'B' });

  describe('EclipseDetector.detectEclipseAttempt', () => {
    test('watcher denies knowledge after previously knowing a peer → eclipse detected', () => {
      // answer1: Mallory's first answer shows she heard from victim
      const answer1 = mockAnswer('mallory', actId, hashA, 1, [
        { fromWatcher: 'victim', lamportTime: 1, stateHash: hashA, signature: null, timestamp: 100 },
        { fromWatcher: 'alice', lamportTime: 2, stateHash: hashA, signature: null, timestamp: 200 }
      ], 3);

      // answer2: Mallory's later answer omits the victim entirely
      const answer2 = mockAnswer('mallory', actId, hashA, 2, [
        { fromWatcher: 'alice', lamportTime: 4, stateHash: hashA, signature: null, timestamp: 300 }
      ], 5);

      const result = EclipseDetector.detectEclipseAttempt(answer1, answer2, 'victim');

      expect(result.eclipseAttempt).toBe(true);
      expect(result.evidence.suspect).toBe('mallory');
      expect(result.evidence.hiddenWatcher).toBe('victim');
      expect(result.evidence.knowsAt).toBe(3);
      expect(result.evidence.deniesAt).toBe(5);
    });

    test('watcher never knew about hidden peer → not an eclipse attempt', () => {
      const answer1 = mockAnswer('mallory', actId, hashA, 1, [
        { fromWatcher: 'alice', lamportTime: 1, stateHash: hashA, signature: null, timestamp: 100 }
      ], 2);

      const answer2 = mockAnswer('mallory', actId, hashA, 2, [
        { fromWatcher: 'alice', lamportTime: 3, stateHash: hashA, signature: null, timestamp: 200 }
      ], 4);

      const result = EclipseDetector.detectEclipseAttempt(answer1, answer2, 'victim');
      expect(result.eclipseAttempt).toBe(false);
    });

    test('watcher still includes hidden peer in later answer → not an eclipse', () => {
      const answer1 = mockAnswer('mallory', actId, hashA, 1, [
        { fromWatcher: 'victim', lamportTime: 1, stateHash: hashA, signature: null, timestamp: 100 }
      ], 2);

      const answer2 = mockAnswer('mallory', actId, hashA, 2, [
        { fromWatcher: 'victim', lamportTime: 3, stateHash: hashA, signature: null, timestamp: 200 },
        { fromWatcher: 'alice', lamportTime: 4, stateHash: hashA, signature: null, timestamp: 300 }
      ], 5);

      const result = EclipseDetector.detectEclipseAttempt(answer1, answer2, 'victim');
      expect(result.eclipseAttempt).toBe(false);
    });

    test('no knowledge chains → not an eclipse attempt', () => {
      const answer1 = { watcherId: 'mallory', activityId: actId, stateHash: hashA, sequence: 1 };
      const answer2 = { watcherId: 'mallory', activityId: actId, stateHash: hashA, sequence: 2 };

      const result = EclipseDetector.detectEclipseAttempt(answer1, answer2, 'victim');
      expect(result.eclipseAttempt).toBe(false);
    });

    test('earlier answer denies, later answer includes → not fraud (learned later)', () => {
      // answer1 at time 2 doesn't know victim
      const answer1 = mockAnswer('mallory', actId, hashA, 1, [
        { fromWatcher: 'alice', lamportTime: 1, stateHash: hashA, signature: null, timestamp: 100 }
      ], 2);

      // answer2 at time 5 now knows victim (learned in between)
      const answer2 = mockAnswer('mallory', actId, hashA, 2, [
        { fromWatcher: 'victim', lamportTime: 3, stateHash: hashA, signature: null, timestamp: 200 },
        { fromWatcher: 'alice', lamportTime: 4, stateHash: hashA, signature: null, timestamp: 300 }
      ], 5);

      // answer1 doesn't know victim, answer2 does — this is fine, not fraud
      const result = EclipseDetector.detectEclipseAttempt(answer1, answer2, 'victim');
      expect(result.eclipseAttempt).toBe(false);
    });
  });

  describe('KnowledgeTracker transitive accountability', () => {
    test('new watcher only hearing from attacker-controlled peers has limited knowledge', async () => {
      const secret = Crypto.generateSecret(32);
      const victim = new KnowledgeTracker({ watcherId: 'victim', secret });

      // Victim only hears from two attackers — use different sequences so both create links
      const attackerAnswer1 = mockAnswer('attacker-1', actId, hashA, 1, [], 1);
      const attackerAnswer2 = mockAnswer('attacker-2', actId, hashA, 2, [], 2);

      await victim.incorporateKnowledge(attackerAnswer1);
      await victim.incorporateKnowledge(attackerAnswer2);

      const known = victim.getTransitiveKnowledge(actId);
      expect(known).toContain('attacker-1');
      expect(known).toContain('attacker-2');
      // Does NOT know about honest peers
      expect(known).not.toContain('alice');
      expect(known).not.toContain('bob');
      expect(known.length).toBe(2);
    });

    test('multiple independent sources prevent eclipse', async () => {
      const secret = Crypto.generateSecret(32);
      const tracker = new KnowledgeTracker({ watcherId: 'newbie', secret });

      // Hear from 5 independent honest watchers — each at increasing sequence
      for (let i = 0; i < 5; i++) {
        const answer = mockAnswer(`honest-${i}`, actId, hashA, i + 1, [], i + 1);
        await tracker.incorporateKnowledge(answer);
      }

      const known = tracker.getTransitiveKnowledge(actId);
      expect(known.length).toBe(5);
      for (let i = 0; i < 5; i++) {
        expect(known).toContain(`honest-${i}`);
      }
    });

    test('cannotDenyKnowing returns true for heard-from peers', async () => {
      const secret = Crypto.generateSecret(32);
      const tracker = new KnowledgeTracker({ watcherId: 'w1', secret });

      await tracker.incorporateKnowledge(mockAnswer('alice', actId, hashA, 1, [], 1));
      await tracker.incorporateKnowledge(mockAnswer('bob', actId, hashA, 2, [], 2));

      expect(tracker.cannotDenyKnowing('alice')).toBe(true);
      expect(tracker.cannotDenyKnowing('bob')).toBe(true);
      expect(tracker.cannotDenyKnowing('carol')).toBe(false);
    });

    test('getHeardFromList returns all directly contacted peers', async () => {
      const secret = Crypto.generateSecret(32);
      const tracker = new KnowledgeTracker({ watcherId: 'w1', secret });

      await tracker.incorporateKnowledge(mockAnswer('a', actId, hashA, 1, [], 1));
      await tracker.incorporateKnowledge(mockAnswer('b', actId, hashA, 2, [], 2));
      await tracker.incorporateKnowledge(mockAnswer('c', actId, hashA, 3, [], 3));

      const list = tracker.getHeardFromList();
      expect(list.sort()).toEqual(['a', 'b', 'c']);
    });
  });

  describe('ChainValidator conflict detection', () => {
    test('two chains with same sequence but different hash → inconsistent', () => {
      const chain1 = { activityId: actId, finalHash: hashA, sequence: 5, links: [], lamportTime: 10 };
      const chain2 = { activityId: actId, finalHash: hashB, sequence: 5, links: [], lamportTime: 11 };

      const result = ChainValidator.checkConsistency(chain1, chain2);
      expect(result.consistent).toBe(false);
      expect(result.conflict.activityId).toBe(actId);
      expect(result.conflict.hash1).toBe(hashA);
      expect(result.conflict.hash2).toBe(hashB);
    });

    test('two chains for different activities → consistent (independent)', () => {
      const chain1 = { activityId: 'act-1', finalHash: hashA, sequence: 5, links: [], lamportTime: 10 };
      const chain2 = { activityId: 'act-2', finalHash: hashB, sequence: 5, links: [], lamportTime: 11 };

      const result = ChainValidator.checkConsistency(chain1, chain2);
      expect(result.consistent).toBe(true);
    });

    test('two chains with different sequence → consistent (one is ahead)', () => {
      const chain1 = { activityId: actId, finalHash: hashA, sequence: 5, links: [], lamportTime: 10 };
      const chain2 = { activityId: actId, finalHash: hashB, sequence: 6, links: [], lamportTime: 11 };

      const result = ChainValidator.checkConsistency(chain1, chain2);
      expect(result.consistent).toBe(true);
    });

    test('internal conflict: same watcher claims different hashes at same time', () => {
      const chain = {
        activityId: actId,
        finalHash: hashA,
        sequence: 5,
        links: [
          { fromWatcher: 'mallory', lamportTime: 3, stateHash: hashA, timestamp: 100 },
          { fromWatcher: 'mallory', lamportTime: 3, stateHash: hashB, timestamp: 101 }
        ],
        lamportTime: 5
      };

      const conflicts = ChainValidator.findInternalConflicts(chain);
      expect(conflicts.length).toBe(1);
      expect(conflicts[0].watcherId).toBe('mallory');
      expect(conflicts[0].hash1).toBe(hashA);
      expect(conflicts[0].hash2).toBe(hashB);
    });

    test('no internal conflict when different watchers report at same time', () => {
      const chain = {
        activityId: actId,
        finalHash: hashA,
        sequence: 5,
        links: [
          { fromWatcher: 'alice', lamportTime: 3, stateHash: hashA, timestamp: 100 },
          { fromWatcher: 'bob', lamportTime: 3, stateHash: hashA, timestamp: 101 }
        ],
        lamportTime: 5
      };

      const conflicts = ChainValidator.findInternalConflicts(chain);
      expect(conflicts.length).toBe(0);
    });
  });

  describe('chain validation', () => {
    test('well-formed chain passes validation', () => {
      const chain = {
        activityId: actId,
        finalHash: hashA,
        sequence: 1,
        links: [
          { fromWatcher: 'alice', lamportTime: 1, stateHash: hashA, timestamp: 100 },
          { fromWatcher: 'bob', lamportTime: 2, stateHash: hashA, timestamp: 200 }
        ],
        lamportTime: 3
      };

      const result = ChainValidator.validateChain(chain);
      expect(result.valid).toBe(true);
    });

    test('Lamport ordering violation → invalid', () => {
      const chain = {
        activityId: actId,
        finalHash: hashA,
        sequence: 1,
        links: [
          { fromWatcher: 'alice', lamportTime: 5, stateHash: hashA, timestamp: 100 },
          { fromWatcher: 'bob', lamportTime: 2, stateHash: hashA, timestamp: 200 } // backward!
        ],
        lamportTime: 6
      };

      const result = ChainValidator.validateChain(chain);
      expect(result.valid).toBe(false);
      expect(result.reason).toBe('lamport_order_violation');
    });

    test('missing required fields → invalid', () => {
      expect(ChainValidator.validateChain({ finalHash: hashA, sequence: 1, links: [] }).valid).toBe(false);
      expect(ChainValidator.validateChain({ activityId: actId, sequence: 1, links: [] }).valid).toBe(false);
    });

    test('non-array links → invalid', () => {
      const chain = { activityId: actId, finalHash: hashA, sequence: 1, links: 'invalid' };
      const result = ChainValidator.validateChain(chain);
      expect(result.valid).toBe(false);
      expect(result.reason).toBe('links_not_array');
    });
  });

  describe('knowledge conflict detection on incorporation', () => {
    test('conflicting knowledge for same sequence → rejected with conflict', async () => {
      const secret = Crypto.generateSecret(32);
      const tracker = new KnowledgeTracker({ watcherId: 'w1', secret });

      // First knowledge: sequence 5, hashA
      await tracker.incorporateKnowledge(mockAnswer('alice', actId, hashA, 5, [], 1));

      // Conflicting: same sequence 5, different hash
      const result = await tracker.incorporateKnowledge(mockAnswer('bob', actId, hashB, 5, [], 2));
      expect(result.accepted).toBe(false);
      expect(result.reason).toBe('conflict');
      expect(result.conflict.existing.hash).toBe(hashA);
      expect(result.conflict.incoming.hash).toBe(hashB);
    });

    test('knowledge chain link trimming at 100 entries', async () => {
      const secret = Crypto.generateSecret(32);
      const tracker = new KnowledgeTracker({ watcherId: 'w1', secret });

      // Add first observation
      tracker.recordDirectObservation(actId, hashA, 0);

      // Add 110 gossip entries with increasing sequence to pass the update condition
      for (let i = 1; i <= 110; i++) {
        const h = Hash.hash({ seq: i });
        await tracker.incorporateKnowledge(mockAnswer(`peer-${i}`, actId, h, i, [], i));
      }

      const chain = tracker.getKnowledge(actId);
      // Should be trimmed to ~50 (from the latest when over 100)
      expect(chain.links.length).toBeLessThanOrEqual(60);
    });
  });
});
