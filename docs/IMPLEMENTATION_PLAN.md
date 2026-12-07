# Intercloud Implementation Plan

This document outlines the changes needed to bring the implementation in `/src/` into alignment with the formal specification documented in `UNDERSTANDING.md` and the LEAN proofs.

## Overview of Required Changes

| Feature | Current State | Required Change |
|---------|---------------|-----------------|
| VRF swarm assignment | Hash-based assignment | True VRF with epoch seed |
| Leader/non-leader | Not implemented | Add role distinction and leader election |
| Knowledge chains | Not implemented | Add Lamport-clock style provenance |
| Fee structure | Not implemented | Add fee collection + conflict rejection |
| Swarm self-healing | Not implemented | Add PoC-based ejection + recovery |
| Two-phase finality | Not implemented | Add supermajority-seeing-supermajority |
| Epoch shuffle | Not implemented | Add epoch-based swarm reassignment |

---

## 1. Watcher.js Changes

### 1.1 Add Leader/Non-Leader Role

```javascript
// Add to Watcher class constructor
this.role = 'non-leader';  // 'leader' | 'non-leader'
this.swarmId = null;       // Current swarm assignment
this.epochJoined = null;   // Epoch when assigned to current swarm
```

### 1.2 Add Knowledge Chain Tracking

```javascript
/**
 * @typedef {Object} KnowledgeLink
 * @property {string} fromWatcher - Watcher who provided info
 * @property {number} signedAt - Logical timestamp (Lamport clock)
 * @property {string} stateHash - Hash they attested to
 * @property {string} signature - Their signature on the attestation
 */

/**
 * @typedef {Object} KnowledgeChain
 * @property {string} finalHash - Current state hash
 * @property {KnowledgeLink[]} links - Chain of custody
 * @property {string} watcherSignature - This watcher's signature
 */

// Add to Watcher class
this.lamportClock = 0;
this.knowledgeLog = new Map();  // activityId -> KnowledgeChain
```

### 1.3 Modify Attestation to Include Knowledge Chain

```javascript
// In attest() method, add:
const knowledgeChain = this.buildKnowledgeChain(activity.id, headHash);

const attestationData = {
  watcherId: this.id,
  activityId: activity.id,
  headHash,
  headIndex,
  stateHash,
  timestamp,
  nonce,
  knowledgeChain,  // NEW: Include provenance
  lamportTime: ++this.lamportClock  // NEW: Lamport timestamp
};
```

### 1.4 Add Methods for Knowledge Chain

```javascript
/**
 * Build a knowledge chain showing how we learned the current state
 */
buildKnowledgeChain(activityId, currentHash) {
  const existing = this.knowledgeLog.get(activityId);
  return {
    finalHash: currentHash,
    links: existing?.links || [],
    watcherSignature: null  // Signed when attestation is created
  };
}

/**
 * Incorporate knowledge from another watcher's attestation
 */
incorporateKnowledge(attestation) {
  const activityId = attestation.activityId;
  
  // Update Lamport clock
  if (attestation.lamportTime) {
    this.lamportClock = Math.max(this.lamportClock, attestation.lamportTime) + 1;
  }
  
  // Add to knowledge chain
  const link = {
    fromWatcher: attestation.watcherId,
    signedAt: attestation.lamportTime || Date.now(),
    stateHash: attestation.headHash,
    signature: attestation.signature
  };
  
  const existing = this.knowledgeLog.get(activityId) || { links: [] };
  existing.links.push(link);
  this.knowledgeLog.set(activityId, existing);
}
```

---

## 2. WatcherRegistry.js Changes

### 2.1 Add Epoch and VRF Support

```javascript
// Add to constructor
this.currentEpoch = 0;
this.epochSeed = null;
this.epochStartTime = Date.now();
this.epochDuration = 4 * 60 * 60 * 1000;  // 4 hours default

// Swarm structure
this.swarms = new Map();  // swarmId -> Swarm
this.watcherToSwarm = new Map();  // watcherId -> swarmId
```

### 2.2 Add Swarm Structure

```javascript
/**
 * @typedef {Object} Swarm
 * @property {string} id - Swarm identifier
 * @property {string[]} memberIds - All watcher IDs in swarm
 * @property {string|null} leaderId - Current leader
 * @property {number} epoch - Epoch when formed
 * @property {string[]} activitiesAssigned - Activities this swarm watches
 * @property {Map<string, string>} ejected - watcherId -> reason
 */

class Swarm {
  constructor(id, epoch) {
    this.id = id;
    this.epoch = epoch;
    this.memberIds = [];
    this.leaderId = null;
    this.activitiesAssigned = [];
    this.ejected = new Map();
  }
  
  get activeMembers() {
    return this.memberIds.filter(id => !this.ejected.has(id));
  }
  
  get size() {
    return this.activeMembers.length;
  }
  
  canReachConsensus() {
    // Need 2/3 supermajority
    return this.size * 3 >= this.memberIds.length * 2;
  }
  
  ejectMember(watcherId, reason) {
    this.ejected.set(watcherId, reason);
    if (this.leaderId === watcherId) {
      this.electNewLeader();
    }
  }
  
  electNewLeader() {
    // VRF-based election from remaining members
    const candidates = this.activeMembers;
    if (candidates.length === 0) {
      this.leaderId = null;
      return;
    }
    // Deterministic selection based on VRF
    const seed = Hash.hash({ swarm: this.id, epoch: this.epoch, role: 'leader' });
    const index = parseInt(seed.slice(0, 8), 16) % candidates.length;
    this.leaderId = candidates[index];
  }
}
```

### 2.3 Add VRF-Based Assignment

```javascript
/**
 * Assign watchers to swarms using VRF (no self-selection)
 * @param {string} epochSeed - Unpredictable seed for this epoch
 */
shuffleWatchers(epochSeed) {
  this.currentEpoch++;
  this.epochSeed = epochSeed;
  this.epochStartTime = Date.now();
  
  // Clear old assignments
  this.swarms.clear();
  this.watcherToSwarm.clear();
  
  const activeWatchers = this.getActiveWatchers();
  
  // Compute deterministic assignment for each watcher
  for (const watcher of activeWatchers) {
    // VRF output determines swarm assignment - watcher cannot influence this
    const vrfOutput = Hash.hash({
      seed: epochSeed,
      watcherId: watcher.id,
      epoch: this.currentEpoch
    });
    
    // Assign to swarm based on VRF output
    const swarmIndex = parseInt(vrfOutput.slice(0, 8), 16);
    // ... swarm assignment logic
  }
  
  // Assign activities to swarms proportional to Intercoin weight
  this.assignActivitiesToSwarms();
  
  // Elect leaders for each swarm
  for (const swarm of this.swarms.values()) {
    swarm.electNewLeader();
  }
}
```

### 2.4 Add Swarm Self-Healing

```javascript
/**
 * Handle PoC detection - eject watcher and check if swarm can self-heal
 */
async handleEquivocationWithSelfHealing(proof) {
  const watcher = this.watchers.get(proof.watcherId);
  if (!watcher) return;
  
  const swarmId = this.watcherToSwarm.get(proof.watcherId);
  const swarm = this.swarms.get(swarmId);
  
  // Forfeit stake
  const forfeited = watcher.forfeitStake();
  
  // Eject from swarm
  if (swarm) {
    swarm.ejectMember(proof.watcherId, 'equivocation');
    
    // Check if swarm can still reach consensus
    if (swarm.canReachConsensus()) {
      // Self-healing: swarm continues with remaining honest members
      console.log(`Swarm ${swarmId} self-healed after ejecting ${proof.watcherId}`);
    } else {
      // Swarm is compromised - mark all activities as Red
      for (const activityId of swarm.activitiesAssigned) {
        this.markActivityRed(activityId, 'swarm_compromised');
      }
    }
  }
  
  // Store proof and distribute forfeiture
  this.equivocationProofs.set(proof.proofHash, proof);
  if (forfeited > 0) {
    this.distributeForfeiture(forfeited, proof);
  }
}
```

---

## 3. New File: Fee.js

Create a new module for fee handling:

```javascript
/**
 * Inter.Fee — Transaction fee structure
 * 
 * Key properties:
 *   - Fees are paid regardless of transaction outcome
 *   - Conflicting transactions both fail, both pay fees
 *   - Fee is proportional to Intercoin weight being secured
 */

export class FeeManager {
  constructor(opts = {}) {
    this.feeRate = opts.feeRate || 0.001;  // 0.1% default
    this.collectedFees = 0;
    this.pendingTransactions = new Map();  // txId -> { fee, parties }
  }
  
  /**
   * Calculate fee for a transaction
   */
  calculateFee(intercoinAmount) {
    return intercoinAmount * this.feeRate;
  }
  
  /**
   * Collect fee for a submitted transaction
   * Fee is collected immediately, before finality
   */
  collectFee(txId, fee, sender) {
    this.collectedFees += fee;
    this.pendingTransactions.set(txId, {
      fee,
      sender,
      status: 'pending',
      submittedAt: Date.now()
    });
    return true;
  }
  
  /**
   * Check for conflicts between transactions
   * @returns {string[]} IDs of conflicting transactions
   */
  detectConflicts(newTx, existingTxs) {
    const conflicts = [];
    for (const [txId, tx] of existingTxs) {
      if (this.transactionsConflict(newTx, tx)) {
        conflicts.push(txId);
      }
    }
    return conflicts;
  }
  
  /**
   * Handle conflict: reject ALL conflicting transactions
   * Fees are already collected - this is the "no free spam" property
   */
  handleConflict(txIds) {
    for (const txId of txIds) {
      const tx = this.pendingTransactions.get(txId);
      if (tx) {
        tx.status = 'rejected_conflict';
        // Note: fee is NOT refunded
      }
    }
    return {
      rejected: txIds,
      feesRetained: txIds.reduce((sum, id) => {
        const tx = this.pendingTransactions.get(id);
        return sum + (tx?.fee || 0);
      }, 0)
    };
  }
  
  /**
   * Check if two transactions conflict
   */
  transactionsConflict(tx1, tx2) {
    // Same sender, overlapping time window, different recipients/amounts
    return tx1.sender === tx2.sender && 
           tx1.activityId === tx2.activityId &&
           tx1.id !== tx2.id;
  }
}
```

---

## 4. New File: Finality.js

Create a module for two-phase finality:

```javascript
/**
 * Inter.Finality — Two-phase finality tracking
 * 
 * Phase 1: Supermajority attestation (>2/3 sign same hash)
 * Phase 2: Supermajority confirmation (>2/3 saw Phase 1)
 */

export const Colour = {
  GREEN: 'green',
  YELLOW: 'yellow', 
  RED: 'red'
};

export class FinalityTracker {
  constructor(swarmSize) {
    this.swarmSize = swarmSize;
    this.supermajorityThreshold = Math.ceil(swarmSize * 2 / 3);
    
    // Phase 1: attestations
    this.attestations = new Map();  // watcherId -> attestation
    
    // Phase 2: confirmations (who has seen supermajority)
    this.confirmations = new Map();  // watcherId -> { sawAttestations: Set<watcherId> }
    
    this.pocDetected = false;
    this.colour = Colour.YELLOW;
  }
  
  /**
   * Record a Phase 1 attestation
   */
  addAttestation(attestation) {
    this.attestations.set(attestation.watcherId, attestation);
    this.updateColour();
  }
  
  /**
   * Record a Phase 2 confirmation
   */
  addConfirmation(watcherId, sawAttestationIds) {
    this.confirmations.set(watcherId, {
      sawAttestations: new Set(sawAttestationIds)
    });
    this.updateColour();
  }
  
  /**
   * Record PoC detection
   */
  markPoC() {
    this.pocDetected = true;
    this.colour = Colour.RED;
  }
  
  /**
   * Update colour based on current state
   */
  updateColour() {
    if (this.pocDetected) {
      this.colour = Colour.RED;
      return;
    }
    
    // Check Phase 1: do we have supermajority attestation?
    if (this.attestations.size < this.supermajorityThreshold) {
      this.colour = Colour.YELLOW;
      return;
    }
    
    // Check Phase 2: do supermajority SEE supermajority?
    const phase2Count = this.countPhase2Confirmations();
    if (phase2Count >= this.supermajorityThreshold) {
      this.colour = Colour.GREEN;
    } else {
      this.colour = Colour.YELLOW;
    }
  }
  
  /**
   * Count watchers who have seen supermajority attestations
   */
  countPhase2Confirmations() {
    let count = 0;
    for (const [watcherId, conf] of this.confirmations) {
      if (conf.sawAttestations.size >= this.supermajorityThreshold) {
        count++;
      }
    }
    return count;
  }
  
  /**
   * Check if finality has been reached
   */
  isGreen() {
    return this.colour === Colour.GREEN;
  }
  
  /**
   * Get current status
   */
  getStatus() {
    return {
      colour: this.colour,
      phase1Count: this.attestations.size,
      phase2Count: this.countPhase2Confirmations(),
      supermajorityNeeded: this.supermajorityThreshold,
      pocDetected: this.pocDetected
    };
  }
}
```

---

## 5. Activity.js Changes

### 5.1 Add Finality Tracking

```javascript
// Add to Activity constructor
this.finalityTracker = null;  // Set when assigned to swarm
this.fee = null;  // Fee paid for current pending transaction

// Add method
initializeFinality(swarmSize) {
  this.finalityTracker = new FinalityTracker(swarmSize);
}

getColour() {
  return this.finalityTracker?.colour || Colour.YELLOW;
}
```

---

## 6. Testing Plan

### Unit Tests Needed

1. **VRF Assignment Tests**
   - Verify same inputs produce same assignment
   - Verify watcher cannot influence their assignment
   - Verify distribution is uniform across swarms

2. **Knowledge Chain Tests**
   - Verify chain is built correctly
   - Verify inconsistent chains are detected
   - Verify Lamport clock ordering

3. **Fee Structure Tests**
   - Verify fees collected before finality
   - Verify conflicting transactions both rejected
   - Verify fees retained on rejection

4. **Swarm Self-Healing Tests**
   - Verify ejection after PoC
   - Verify swarm continues if <1/3 corrupt
   - Verify Red state if >=1/3 corrupt

5. **Two-Phase Finality Tests**
   - Verify Phase 1 requires supermajority
   - Verify Phase 2 requires seeing supermajority
   - Verify PoC triggers Red

---

## 7. Migration Steps

1. **Phase 1: Add new structures (non-breaking)**
   - Add Swarm class
   - Add FinalityTracker class
   - Add FeeManager class
   - Add knowledge chain fields to Watcher

2. **Phase 2: Integrate epoch/shuffle**
   - Add epoch tracking to WatcherRegistry
   - Implement VRF-based shuffle
   - Connect activities to swarms

3. **Phase 3: Enable two-phase finality**
   - Replace simple attestation counting with FinalityTracker
   - Add Phase 2 confirmation protocol

4. **Phase 4: Enable fee structure**
   - Integrate FeeManager with Activity transactions
   - Add conflict detection
   - Implement "both fail" rule

5. **Phase 5: Enable self-healing**
   - Replace simple PoC handling with self-healing logic
   - Add swarm health monitoring

---

## 8. File Summary

| File | Changes |
|------|---------|
| `src/Watcher.js` | Add role, knowledge chain, Lamport clock |
| `src/WatcherRegistry.js` | Add Swarm class, VRF shuffle, self-healing |
| `src/Fee.js` | NEW: Fee collection and conflict handling |
| `src/Finality.js` | NEW: Two-phase finality with colours |
| `src/Activity.js` | Add finality tracker integration |
| `src/Epoch.js` | NEW: Epoch management and RANDAO |
| `test/*.test.js` | Add tests for all new functionality |

---

## 9. Cryptography Note

**IMPORTANT**: All signatures use **SPHINCS+-SHA2-128s** only.

Do NOT use:
- ML-DSA / Dilithium (lattice-based)
- Any other post-quantum signature scheme

The existing ES256 signatures in the codebase should be migrated to SPHINCS+ for production deployment.
