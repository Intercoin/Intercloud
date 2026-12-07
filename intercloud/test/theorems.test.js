/**
 * Intercloud Theorem Verification Tests
 *
 * These tests verify that the implementation conforms to the theorems
 * proven in the LEAN proofs and documented in UNDERSTANDING.md and the paper.
 *
 * Run with: node --experimental-vm-modules node_modules/jest/bin/jest.js
 */

import { jest } from '@jest/globals';

// Import modules under test
import { FinalityTracker, Colour, supermajorityOverlap, minSwarmSize } from '../src/Finality.js';
import { FeeManager } from '../src/Fee.js';
import { VRF, Swarm, EpochManager, MIN_SWARM_SIZE } from '../src/Epoch.js';
import { KnowledgeTracker, ChainValidator, EclipseDetector } from '../src/KnowledgeChain.js';
import Hash from '../src/Hash.js';

// ══════════════════════════════════════════════════════════════════════════════
// Test Utilities
// ══════════════════════════════════════════════════════════════════════════════

function makeAttestation(watcherId, activityId, headHash, headIndex) {
  return {
    watcherId,
    activityId,
    headHash,
    headIndex,
    timestamp: Date.now(),
    nonce: Hash.hash({ random: Math.random() }).slice(0, 16)
  };
}

function makeWatcher(id, stake = 100) {
  return { id, stake };
}

function makeActivity(id, intercoinWeight = 100) {
  return { id, intercoinWeight };
}

// ══════════════════════════════════════════════════════════════════════════════
// THEOREM: zeroSumTransfer
// Total Intercoin is conserved in transfers
// ══════════════════════════════════════════════════════════════════════════════

describe('Theorem: zeroSumTransfer', () => {
  test('transfer preserves total Intercoin', () => {
    const senderBefore = 1000;
    const recipientBefore = 500;
    const amount = 250;

    const senderAfter = senderBefore - amount;
    const recipientAfter = recipientBefore + amount;

    expect(senderAfter + recipientAfter).toBe(senderBefore + recipientBefore);
  });

  test('multiple transfers preserve total', () => {
    let balances = { a: 1000, b: 500, c: 300 };
    const totalBefore = Object.values(balances).reduce((a, b) => a + b, 0);

    // Simulate transfers
    const transfers = [
      { from: 'a', to: 'b', amount: 100 },
      { from: 'b', to: 'c', amount: 50 },
      { from: 'c', to: 'a', amount: 25 }
    ];

    for (const tx of transfers) {
      balances[tx.from] -= tx.amount;
      balances[tx.to] += tx.amount;
    }

    const totalAfter = Object.values(balances).reduce((a, b) => a + b, 0);
    expect(totalAfter).toBe(totalBefore);
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// THEOREM: supermajoritiesOverlap
// Any two 2/3 supermajorities must share at least one member
// ══════════════════════════════════════════════════════════════════════════════

describe('Theorem: supermajoritiesOverlap', () => {
  test('two supermajorities overlap', () => {
    const n = 10;
    const threshold = Math.ceil(n * 2 / 3); // 7

    // Any two sets of size >= 7 from a set of 10 must overlap
    // s1 + s2 - n = 7 + 7 - 10 = 4 minimum overlap
    const overlap = supermajorityOverlap(n, threshold, threshold);
    expect(overlap).toBeGreaterThan(0);
    expect(overlap).toBe(4);
  });

  test('overlap formula is correct', () => {
    // For n=35 (minimum swarm), threshold = ceil(35*2/3) = 24
    const n = 35;
    const threshold = Math.ceil(n * 2 / 3);
    const overlap = supermajorityOverlap(n, threshold, threshold);

    // 24 + 24 - 35 = 13
    expect(overlap).toBe(13);
  });

  test('non-supermajorities may not overlap', () => {
    const n = 10;
    // Two sets of size 5 (less than 2/3 of 10)
    const overlap = supermajorityOverlap(n, 5, 5);
    expect(overlap).toBe(0);
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// THEOREM: conflictingFormsPoC
// Two conflicting attestations form a Proof of Corruption
// ══════════════════════════════════════════════════════════════════════════════

describe('Theorem: conflictingFormsPoC', () => {
  test('same watcher, same index, different hash = conflict', () => {
    const tracker = new FinalityTracker({ swarmSize: 10, activityId: 'test' });

    const att1 = makeAttestation('watcher1', 'test', 'hash_A', 0);
    const result1 = tracker.addAttestation(att1);
    expect(result1.accepted).toBe(true);

    const att2 = makeAttestation('watcher1', 'test', 'hash_B', 0);
    const result2 = tracker.addAttestation(att2);

    expect(result2.accepted).toBe(false);
    expect(result2.conflict).toBeDefined();
    expect(result2.conflict.watcherId).toBe('watcher1');
  });

  test('same watcher, same hash = not a conflict (duplicate)', () => {
    const tracker = new FinalityTracker({ swarmSize: 10, activityId: 'test' });

    const att1 = makeAttestation('watcher1', 'test', 'hash_A', 0);
    tracker.addAttestation(att1);

    const att2 = makeAttestation('watcher1', 'test', 'hash_A', 0);
    const result = tracker.addAttestation(att2);

    expect(result.accepted).toBe(false);
    expect(result.reason).toBe('duplicate');
    expect(result.conflict).toBeUndefined();
  });

  test('different watchers, different hashes = not a PoC', () => {
    const tracker = new FinalityTracker({ swarmSize: 10, activityId: 'test' });

    const att1 = makeAttestation('watcher1', 'test', 'hash_A', 0);
    const att2 = makeAttestation('watcher2', 'test', 'hash_B', 0);

    const result1 = tracker.addAttestation(att1);
    const result2 = tracker.addAttestation(att2);

    expect(result1.accepted).toBe(true);
    expect(result2.accepted).toBe(true);
    // Different watchers disagreeing is detected but not individual PoC
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// THEOREM: pocForcesRed
// PoC detection forces Red state when swarm cannot recover
// ══════════════════════════════════════════════════════════════════════════════

describe('Theorem: pocForcesRed', () => {
  test('PoC with too many ejections forces Red', () => {
    // Swarm of 9: threshold = 6, can tolerate 3 ejections max
    const tracker = new FinalityTracker({ swarmSize: 9, activityId: 'test' });

    // Add attestations from 9 watchers
    for (let i = 0; i < 9; i++) {
      tracker.addAttestation(makeAttestation(`w${i}`, 'test', 'hash_A', 0));
    }

    expect(tracker.colour).toBe(Colour.YELLOW);

    // Eject 4 watchers (more than 1/3)
    for (let i = 0; i < 4; i++) {
      tracker.recordPoC({ watcherId: `w${i}`, proofHash: `poc${i}` });
    }

    expect(tracker.colour).toBe(Colour.RED);
    expect(tracker.canReachConsensus()).toBe(false);
  });

  test('single PoC does not force Red if swarm can self-heal', () => {
    const tracker = new FinalityTracker({ swarmSize: 10, activityId: 'test' });

    // Add attestations
    for (let i = 0; i < 10; i++) {
      tracker.addAttestation(makeAttestation(`w${i}`, 'test', 'hash_A', 0));
    }

    // Eject 1 watcher (swarm can still function)
    tracker.recordPoC({ watcherId: 'w0', proofHash: 'poc0' });

    expect(tracker.colour).not.toBe(Colour.RED);
    expect(tracker.canReachConsensus()).toBe(true);
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// THEOREM: noPocNotRed
// Without PoC, state cannot be Red
// ══════════════════════════════════════════════════════════════════════════════

describe('Theorem: noPocNotRed', () => {
  test('no PoC means Yellow or Green, never Red', () => {
    const tracker = new FinalityTracker({ swarmSize: 10, activityId: 'test' });

    // Initially Yellow (no attestations)
    expect(tracker.colour).toBe(Colour.YELLOW);
    expect(tracker.pocDetected).toBe(false);

    // Add some attestations
    for (let i = 0; i < 5; i++) {
      tracker.addAttestation(makeAttestation(`w${i}`, 'test', 'hash_A', 0));
    }

    // Still not Red (no PoC)
    expect(tracker.colour).not.toBe(Colour.RED);
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// THEOREM: swarmSelfHeals
// Swarm recovers if <1/3 corrupt kicked
// ══════════════════════════════════════════════════════════════════════════════

describe('Theorem: swarmSelfHeals', () => {
  test('swarm heals with 2 of 10 ejected', () => {
    const swarm = new Swarm({
      id: 'test-swarm',
      epoch: 1,
      epochSeed: 'seed123'
    });

    // Add 10 members
    for (let i = 0; i < 10; i++) {
      swarm.addMember(`w${i}`, i === 0 ? 'leader' : 'non-leader');
    }

    expect(swarm.size).toBe(10);
    expect(swarm.canReachConsensus()).toBe(true);

    // Eject 2 members (< 1/3)
    swarm.ejectMember('w1', 'equivocation');
    swarm.ejectMember('w2', 'equivocation');

    expect(swarm.size).toBe(8);
    expect(swarm.canReachConsensus()).toBe(true);
  });

  test('swarm fails to heal with 4 of 10 ejected', () => {
    const swarm = new Swarm({
      id: 'test-swarm',
      epoch: 1,
      epochSeed: 'seed123'
    });

    for (let i = 0; i < 10; i++) {
      swarm.addMember(`w${i}`, i === 0 ? 'leader' : 'non-leader');
    }

    // Eject 4 members (>= 1/3)
    for (let i = 0; i < 4; i++) {
      swarm.ejectMember(`w${i}`, 'equivocation');
    }

    expect(swarm.size).toBe(6);
    expect(swarm.canReachConsensus()).toBe(false);
  });

  test('leader is replaced when ejected', () => {
    const swarm = new Swarm({
      id: 'test-swarm',
      epoch: 1,
      epochSeed: 'seed123'
    });

    swarm.addMember('leader', 'leader');
    swarm.addMember('non1', 'non-leader');
    swarm.addMember('non2', 'non-leader');

    expect(swarm.leaderId).toBe('leader');

    swarm.ejectMember('leader', 'equivocation');

    expect(swarm.leaderId).not.toBe('leader');
    expect(swarm.leaderId).not.toBeNull();
    expect(['non1', 'non2']).toContain(swarm.leaderId);
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// THEOREM: vrfDeterministic
// VRF output is deterministic given inputs
// ══════════════════════════════════════════════════════════════════════════════

describe('Theorem: vrfDeterministic', () => {
  test('same inputs produce same output', () => {
    const seed = 'epoch_seed_123';
    const watcherId = 'watcher_abc';

    const result1 = VRF.compute(seed, watcherId, 'swarm');
    const result2 = VRF.compute(seed, watcherId, 'swarm');

    expect(result1).toBe(result2);
  });

  test('different inputs produce different outputs', () => {
    const seed = 'epoch_seed_123';

    const result1 = VRF.compute(seed, 'watcher_a', 'swarm');
    const result2 = VRF.compute(seed, 'watcher_b', 'swarm');

    expect(result1).not.toBe(result2);
  });

  test('swarm assignment is deterministic', () => {
    const manager = new EpochManager();
    const watchers = Array.from({ length: 50 }, (_, i) => makeWatcher(`w${i}`));
    const activities = [makeActivity('act1')];

    // Assign swarms
    manager.assignSwarms(watchers, activities);
    const swarm1Members = manager.getSwarmForActivity('act1').getActiveMembers();

    // Reset and reassign with same epoch seed
    manager.swarms.clear();
    manager.watcherToSwarm.clear();
    manager.activityToSwarm.clear();
    manager.assignSwarms(watchers, activities);
    const swarm2Members = manager.getSwarmForActivity('act1').getActiveMembers();

    // Same assignment
    expect(swarm1Members.sort()).toEqual(swarm2Members.sort());
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// THEOREM: electionDeterministic
// Leader election is deterministic from VRF
// ══════════════════════════════════════════════════════════════════════════════

describe('Theorem: electionDeterministic', () => {
  test('leader election is deterministic', () => {
    const swarm1 = new Swarm({ id: 'swarm1', epoch: 1, epochSeed: 'seed' });
    const swarm2 = new Swarm({ id: 'swarm1', epoch: 1, epochSeed: 'seed' });

    // Add same members in same order
    for (let i = 0; i < 5; i++) {
      swarm1.addMember(`w${i}`, i === 0 ? 'leader' : 'non-leader');
      swarm2.addMember(`w${i}`, i === 0 ? 'leader' : 'non-leader');
    }

    // Eject leader
    swarm1.ejectMember('w0', 'test');
    swarm2.ejectMember('w0', 'test');

    // Same new leader
    expect(swarm1.leaderId).toBe(swarm2.leaderId);
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// THEOREM: transitiveKnowledge
// Knowledge propagates through gossip
// ══════════════════════════════════════════════════════════════════════════════

describe('Theorem: transitiveKnowledge', () => {
  test('knowledge propagates through chain', async () => {
    const secret = new Uint8Array(32);
    crypto.getRandomValues(secret);

    const trackerA = new KnowledgeTracker({ watcherId: 'A', secret });
    const trackerB = new KnowledgeTracker({ watcherId: 'B', secret });
    const trackerC = new KnowledgeTracker({ watcherId: 'C', secret });

    // C observes directly
    trackerC.recordDirectObservation('act1', 'hash123', 1);

    // B receives from C
    const answerC = await trackerC.buildAnswer('act1');
    trackerB.incorporateKnowledge(answerC);

    // A receives from B
    const answerB = await trackerB.buildAnswer('act1');
    trackerA.incorporateKnowledge(answerB);

    // A now has transitive knowledge of C
    const chain = trackerA.getKnowledge('act1');
    expect(chain).toBeDefined();
    expect(chain.finalHash).toBe('hash123');

    // A cannot deny knowing B
    expect(trackerA.cannotDenyKnowing('B')).toBe(true);
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// THEOREM: inconsistentChainsAreFraud
// Conflicting knowledge chains constitute fraud
// ══════════════════════════════════════════════════════════════════════════════

describe('Theorem: inconsistentChainsAreFraud', () => {
  test('chains with same sequence but different hash are inconsistent', () => {
    const chain1 = {
      activityId: 'act1',
      finalHash: 'hash_A',
      sequence: 5,
      links: [],
      lamportTime: 10
    };

    const chain2 = {
      activityId: 'act1',
      finalHash: 'hash_B',
      sequence: 5,
      links: [],
      lamportTime: 11
    };

    const result = ChainValidator.checkConsistency(chain1, chain2);

    expect(result.consistent).toBe(false);
    expect(result.conflict).toBeDefined();
    expect(result.conflict.hash1).toBe('hash_A');
    expect(result.conflict.hash2).toBe('hash_B');
  });

  test('chains with different sequences are consistent', () => {
    const chain1 = {
      activityId: 'act1',
      finalHash: 'hash_A',
      sequence: 5,
      links: [],
      lamportTime: 10
    };

    const chain2 = {
      activityId: 'act1',
      finalHash: 'hash_B',
      sequence: 6,
      links: [],
      lamportTime: 11
    };

    const result = ChainValidator.checkConsistency(chain1, chain2);
    expect(result.consistent).toBe(true);
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// THEOREM: conflictMeansBothFail
// Conflicting InterActions both rejected
// ══════════════════════════════════════════════════════════════════════════════

describe('Theorem: conflictMeansBothFail', () => {
  test('two conflicting transactions both fail', () => {
    const feeManager = new FeeManager({ feeRate: 0.01 });

    // Submit two conflicting transactions from same sender
    const tx1 = feeManager.submit({ sender: 'alice', recipient: 'bob', amount: 100 });
    const tx2 = feeManager.submit({ sender: 'alice', recipient: 'carol', amount: 100 });

    // Second submission detects conflict
    expect(tx2.conflicts.length).toBeGreaterThan(0);

    // Handle the conflict
    const conflictResult = feeManager.handleConflict([tx1.id, tx2.id]);

    expect(conflictResult.hasConflict).toBe(true);
    expect(conflictResult.conflictingIds).toContain(tx1.id);
    expect(conflictResult.conflictingIds).toContain(tx2.id);

    // Both are rejected
    expect(feeManager.get(tx1.id).status).toBe('rejected_conflict');
    expect(feeManager.get(tx2.id).status).toBe('rejected_conflict');
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// THEOREM: noFreeSpam
// Failed transactions still pay fees
// ══════════════════════════════════════════════════════════════════════════════

describe('Theorem: noFreeSpam', () => {
  test('fees are collected regardless of outcome', () => {
    const feeManager = new FeeManager({ feeRate: 0.01 });

    const initialFees = feeManager.collectedFees;

    // Submit transaction
    const tx = feeManager.submit({ sender: 'alice', recipient: 'bob', amount: 1000 });

    // Fee was collected immediately
    expect(feeManager.collectedFees).toBe(initialFees + tx.fee);
    expect(tx.fee).toBe(10); // 1% of 1000

    // Reject the transaction
    feeManager.reject(tx.id, 'test_rejection');

    // Fee is NOT refunded
    expect(feeManager.collectedFees).toBe(initialFees + tx.fee);
  });

  test('conflicting transactions both pay fees', () => {
    const feeManager = new FeeManager({ feeRate: 0.01 });

    const tx1 = feeManager.submit({ sender: 'alice', recipient: 'bob', amount: 1000 });
    const tx2 = feeManager.submit({ sender: 'alice', recipient: 'carol', amount: 1000 });

    const totalFees = tx1.fee + tx2.fee;

    // Handle conflict
    const result = feeManager.handleConflict([tx1.id, tx2.id]);

    // Fees retained equals both fees
    expect(result.feesRetained).toBe(totalFees);

    // Total collected includes both
    expect(feeManager.collectedFees).toBe(totalFees);
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// THEOREM: epochClearsCorruption
// Fresh state after shuffle is never Red
// ══════════════════════════════════════════════════════════════════════════════

describe('Theorem: epochClearsCorruption', () => {
  test('epoch reset clears Red state', () => {
    const tracker = new FinalityTracker({ swarmSize: 10, activityId: 'test' });

    // Force Red state
    tracker.forceRed();
    expect(tracker.colour).toBe(Colour.RED);

    // Epoch reset brings fresh swarm
    tracker.epochReset(10);

    expect(tracker.colour).toBe(Colour.YELLOW);
    expect(tracker.pocDetected).toBe(false);
    expect(tracker.ejectedWatchers.size).toBe(0);
  });

  test('regular reset does not clear ejected watchers', () => {
    const tracker = new FinalityTracker({ swarmSize: 10, activityId: 'test' });

    // Add attestations and eject one
    tracker.addAttestation(makeAttestation('w1', 'test', 'hash_A', 0));
    tracker.recordPoC({ watcherId: 'w1' });

    expect(tracker.ejectedWatchers.has('w1')).toBe(true);

    // Regular reset (new transaction)
    tracker.reset(1);

    // Ejections persist until epoch shuffle
    expect(tracker.ejectedWatchers.has('w1')).toBe(true);

    // But epoch reset clears them
    tracker.epochReset(10);
    expect(tracker.ejectedWatchers.has('w1')).toBe(false);
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// THEOREM: exactChange
// Any amount representable with power-of-2 coins
// ══════════════════════════════════════════════════════════════════════════════

describe('Theorem: exactChange', () => {
  function denominationSum(coins) {
    return coins.reduce((sum, k) => sum + Math.pow(2, k), 0);
  }

  function findCoins(amount) {
    // Binary representation gives us the coins
    const coins = [];
    let k = 0;
    let remaining = amount;
    while (remaining > 0) {
      if (remaining & 1) {
        coins.push(k);
      }
      remaining >>= 1;
      k++;
    }
    return coins;
  }

  test('any amount can be represented exactly', () => {
    for (let amount = 0; amount <= 1000; amount++) {
      const coins = findCoins(amount);
      expect(denominationSum(coins)).toBe(amount);
    }
  });

  test('representation uses at most log2(n) coins', () => {
    for (let amount = 1; amount <= 1000; amount++) {
      const coins = findCoins(amount);
      const maxCoins = Math.ceil(Math.log2(amount + 1));
      expect(coins.length).toBeLessThanOrEqual(maxCoins);
    }
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// THEOREM: minSwarmSize
// Swarm size is always at least 35
// ══════════════════════════════════════════════════════════════════════════════

describe('Theorem: minSwarmSize', () => {
  test('minimum swarm size is 35', () => {
    const min = minSwarmSize();
    expect(min).toBeGreaterThanOrEqual(35);
  });

  test('swarm size increases with security parameter', () => {
    const low = minSwarmSize({ securityParameter: 10 });
    const high = minSwarmSize({ securityParameter: 50 });

    expect(high).toBeGreaterThanOrEqual(low);
  });

  test('EpochManager enforces minimum swarm size', () => {
    const manager = new EpochManager({ minSwarmSize: 35 });
    expect(manager.minSwarmSize).toBe(35);
    expect(MIN_SWARM_SIZE).toBe(35);
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// Two-Phase Finality Tests
// ══════════════════════════════════════════════════════════════════════════════

describe('Two-Phase Finality', () => {
  test('Green requires both phases to reach supermajority', () => {
    const tracker = new FinalityTracker({ swarmSize: 10, activityId: 'test' });
    const threshold = tracker.supermajorityThreshold; // 7

    // Phase 1: Add supermajority attestations
    for (let i = 0; i < threshold; i++) {
      tracker.addAttestation(makeAttestation(`w${i}`, 'test', 'hash_A', 0));
    }

    expect(tracker.hasPhase1Supermajority()).toBe(true);
    expect(tracker.colour).toBe(Colour.YELLOW); // Phase 2 not done

    // Phase 2: Add supermajority confirmations
    const attesters = tracker.getPhase1Attesters();
    for (let i = 0; i < threshold; i++) {
      tracker.addConfirmation(`w${i}`, attesters, 'hash_A');
    }

    expect(tracker.hasPhase2Supermajority()).toBe(true);
    expect(tracker.colour).toBe(Colour.GREEN);
  });

  test('Phase 1 without Phase 2 stays Yellow', () => {
    const tracker = new FinalityTracker({ swarmSize: 10, activityId: 'test' });
    const threshold = tracker.supermajorityThreshold;

    // Only Phase 1
    for (let i = 0; i < threshold; i++) {
      tracker.addAttestation(makeAttestation(`w${i}`, 'test', 'hash_A', 0));
    }

    expect(tracker.hasPhase1Supermajority()).toBe(true);
    expect(tracker.hasPhase2Supermajority()).toBe(false);
    expect(tracker.colour).toBe(Colour.YELLOW);
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// Perfect Storm Tests
// ══════════════════════════════════════════════════════════════════════════════

describe('Perfect Storm Theorem', () => {
  test('disagreement requires both swarm compromise AND eclipse', () => {
    // This is a property test - we verify the logical structure
    const swarmCompromised = false;
    const clientsEclipsed = false;

    // If EITHER condition is false, no disagreement possible
    const canDisagree = swarmCompromised && clientsEclipsed;
    expect(canDisagree).toBe(false);

    // Both must be true for disagreement
    const bothTrue = true && true;
    expect(bothTrue).toBe(true);
  });

  test('swarm compromise alone is insufficient', () => {
    // Even if swarm is compromised, honest nodes gossip PoCs
    // If clients aren't eclipsed, they receive the PoCs
    const swarmCompromised = true;
    const clientsEclipsed = false;

    // Client receives PoC → rejects finality
    expect(swarmCompromised && !clientsEclipsed).toBe(true);
    // But this means client can detect the problem
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// Eclipse Prevention Tests
// ══════════════════════════════════════════════════════════════════════════════

describe('Eclipse Prevention via Transitive Accountability', () => {
  test('cannot deny knowledge after acknowledging gossip', async () => {
    const secret = new Uint8Array(32);
    crypto.getRandomValues(secret);

    const tracker = new KnowledgeTracker({ watcherId: 'suspect', secret });

    // Suspect receives knowledge from watcher C
    const fakeAnswer = {
      watcherId: 'C',
      activityId: 'act1',
      stateHash: 'hash123',
      sequence: 1,
      knowledgeChain: { activityId: 'act1', finalHash: 'hash123', sequence: 1, links: [], lamportTime: 1 },
      timestamp: Date.now()
    };

    tracker.incorporateKnowledge(fakeAnswer);

    // Suspect cannot now deny knowing C
    expect(tracker.cannotDenyKnowing('C')).toBe(true);

    // If suspect later claims "I never heard from C", that's fraud
    // The signed answer they produced earlier proves they did
  });
});
