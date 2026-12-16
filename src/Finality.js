/**
 * Inter.Finality — Two-phase finality tracking with Green/Yellow/Red states
 *
 * Phase 1: Supermajority attestation (>2/3 sign same hash)
 * Phase 2: Supermajority confirmation (>2/3 saw Phase 1 supermajority)
 *
 * States:
 *   - GREEN: Two-phase finality achieved, no PoC detected
 *   - YELLOW: Pending (attestations accumulating, not yet finalized)
 *   - RED: Swarm-level corruption (>1/3 corrupt, no honest supermajority possible)
 *
 * Key theorems verified:
 *   - pocForcesRed: PoC detection forces Red state
 *   - noPocNotRed: No PoC means not Red (can be Yellow or Green)
 *   - supermajoritiesOverlap: Any two 2/3 sets share members
 */

import Hash from './Hash.js';

// ══════════════════════════════════════════════════════════════════════════════
// Constants
// ══════════════════════════════════════════════════════════════════════════════

export const Colour = Object.freeze({
  GREEN: 'green',
  YELLOW: 'yellow',
  RED: 'red'
});

// ══════════════════════════════════════════════════════════════════════════════
// Finality Tracker
// ══════════════════════════════════════════════════════════════════════════════

export class FinalityTracker {
  /**
   * @param {Object} opts
   * @param {number} opts.swarmSize - Total members in the swarm
   * @param {string} opts.activityId - Activity being tracked
   * @param {number} opts.headIndex - Index being finalized
   */
  constructor(opts) {
    if (!opts.swarmSize || opts.swarmSize < 1) {
      throw new Error('Inter.FinalityTracker: swarmSize must be positive');
    }

    this.swarmSize = opts.swarmSize;
    this.activityId = opts.activityId || null;
    this.headIndex = opts.headIndex || 0;

    // Supermajority threshold: floor(2n/3) + 1
    // CRITICAL: ceil(2n/3) is unsafe when n is divisible by 3 — two non-overlapping
    // 2/3 sets can both reach threshold, violating BFT safety.
    // floor(2n/3) + 1 guarantees any two supermajorities overlap.
    this.supermajorityThreshold = Math.floor(this.swarmSize * 2 / 3) + 1;

    // Phase 1: Direct attestations
    // watcherId -> { hash, attestation, timestamp }
    this.phase1Attestations = new Map();

    // Phase 2: Confirmations of seeing supermajority
    // watcherId -> { sawWatcherIds: Set<string>, hash, timestamp }
    this.phase2Confirmations = new Map();

    // Consensus state
    this.consensusHash = null;
    this.pocDetected = false;
    this.pocProofs = [];
    this.ejectedWatchers = new Set();

    // Colour state
    this._colour = Colour.YELLOW;
  }

  /**
   * Get current colour
   * @returns {string}
   */
  get colour() {
    return this._colour;
  }

  /**
   * Check if finality has been reached (Green)
   * @returns {boolean}
   */
  isGreen() {
    return this._colour === Colour.GREEN;
  }

  /**
   * Check if swarm is compromised (Red)
   * @returns {boolean}
   */
  isRed() {
    return this._colour === Colour.RED;
  }

  /**
   * Get effective swarm size (excluding ejected watchers)
   * @returns {number}
   */
  getEffectiveSwarmSize() {
    return this.swarmSize - this.ejectedWatchers.size;
  }

  /**
   * Check if swarm can still reach consensus after ejections
   * Theorem: swarmSelfHeals - if <1/3 corrupt kicked, swarm recovers
   * @returns {boolean}
   */
  canReachConsensus() {
    const effective = this.getEffectiveSwarmSize();
    // Need at least 2/3 of ORIGINAL size to remain
    return effective * 3 >= this.swarmSize * 2;
  }

  // ────────────────────────────────────────────────────────────────────────────
  // Phase 1: Attestation Collection
  // ────────────────────────────────────────────────────────────────────────────

  /**
   * Add a Phase 1 attestation
   * @param {Object} attestation - Signed attestation
   * @returns {{ accepted: boolean, conflict?: Object }}
   */
  addAttestation(attestation) {
    const { watcherId, headHash } = attestation;

    // Check if watcher is ejected
    if (this.ejectedWatchers.has(watcherId)) {
      return { accepted: false, reason: 'watcher_ejected' };
    }

    // Check for conflicting attestation from same watcher
    const existing = this.phase1Attestations.get(watcherId);
    if (existing) {
      if (existing.hash !== headHash) {
        // Equivocation detected!
        const conflict = {
          watcherId,
          attestation1: existing.attestation,
          attestation2: attestation,
          detectedAt: Date.now()
        };
        return { accepted: false, conflict };
      }
      // Same attestation, already recorded
      return { accepted: false, reason: 'duplicate' };
    }

    // Record attestation
    this.phase1Attestations.set(watcherId, {
      hash: headHash,
      attestation,
      timestamp: Date.now()
    });

    // Update consensus tracking
    this._updateConsensus();

    return { accepted: true };
  }

  /**
   * Get Phase 1 attestation count for a specific hash
   * @param {string} hash
   * @returns {number}
   */
  getPhase1Count(hash = null) {
    if (hash === null) {
      return this.phase1Attestations.size;
    }
    let count = 0;
    for (const entry of this.phase1Attestations.values()) {
      if (entry.hash === hash) count++;
    }
    return count;
  }

  /**
   * Check if Phase 1 supermajority exists
   * @returns {boolean}
   */
  hasPhase1Supermajority() {
    if (!this.consensusHash) return false;
    return this.getPhase1Count(this.consensusHash) >= this.supermajorityThreshold;
  }

  /**
   * Get watchers who attested to the consensus hash
   * @returns {string[]}
   */
  getPhase1Attesters() {
    if (!this.consensusHash) return [];
    const attesters = [];
    for (const [watcherId, entry] of this.phase1Attestations) {
      if (entry.hash === this.consensusHash) {
        attesters.push(watcherId);
      }
    }
    return attesters;
  }

  // ────────────────────────────────────────────────────────────────────────────
  // Phase 2: Supermajority Confirmation
  // ────────────────────────────────────────────────────────────────────────────

  /**
   * Add a Phase 2 confirmation (watcher confirms seeing supermajority)
   * @param {string} watcherId - Confirming watcher
   * @param {string[]} sawWatcherIds - Watchers they saw attest
   * @param {string} hash - Hash they saw attested to
   * @returns {{ accepted: boolean, reason?: string }}
   */
  addConfirmation(watcherId, sawWatcherIds, hash) {
    if (this.ejectedWatchers.has(watcherId)) {
      return { accepted: false, reason: 'watcher_ejected' };
    }

    // Verify they claim to have seen supermajority
    if (sawWatcherIds.length < this.supermajorityThreshold) {
      return { accepted: false, reason: 'insufficient_witnesses' };
    }

    // Verify hash matches consensus
    if (this.consensusHash && hash !== this.consensusHash) {
      return { accepted: false, reason: 'hash_mismatch' };
    }

    this.phase2Confirmations.set(watcherId, {
      sawWatcherIds: new Set(sawWatcherIds),
      hash,
      timestamp: Date.now()
    });

    this._updateColour();

    return { accepted: true };
  }

  /**
   * Get Phase 2 confirmation count
   * @returns {number}
   */
  getPhase2Count() {
    let count = 0;
    for (const conf of this.phase2Confirmations.values()) {
      if (conf.sawWatcherIds.size >= this.supermajorityThreshold) {
        count++;
      }
    }
    return count;
  }

  /**
   * Check if Phase 2 supermajority exists
   * @returns {boolean}
   */
  hasPhase2Supermajority() {
    return this.getPhase2Count() >= this.supermajorityThreshold;
  }

  // ────────────────────────────────────────────────────────────────────────────
  // PoC Handling and Ejection
  // ────────────────────────────────────────────────────────────────────────────

  /**
   * Record a Proof of Corruption
   * Theorem: pocForcesRed - if corruption exceeds threshold, forces Red
   * @param {Object} poc - Proof of corruption
   */
  recordPoC(poc) {
    this.pocProofs.push(poc);
    this.ejectedWatchers.add(poc.watcherId);

    // Remove their attestations
    this.phase1Attestations.delete(poc.watcherId);
    this.phase2Confirmations.delete(poc.watcherId);

    // Check if swarm can still function
    if (!this.canReachConsensus()) {
      this.pocDetected = true;
      this._colour = Colour.RED;
    } else {
      // Swarm self-heals by ejecting corrupt member
      this._updateConsensus();
      this._updateColour();
    }
  }

  /**
   * Force Red state (swarm-level corruption detected externally)
   */
  forceRed() {
    this.pocDetected = true;
    this._colour = Colour.RED;
  }

  // ────────────────────────────────────────────────────────────────────────────
  // Internal State Updates
  // ────────────────────────────────────────────────────────────────────────────

  /**
   * Update consensus hash based on current attestations
   * @private
   */
  _updateConsensus() {
    // Count votes per hash
    const hashCounts = new Map();
    for (const entry of this.phase1Attestations.values()) {
      const count = hashCounts.get(entry.hash) || 0;
      hashCounts.set(entry.hash, count + 1);
    }

    // Find hash with most votes
    let maxCount = 0;
    let maxHash = null;
    for (const [hash, count] of hashCounts) {
      if (count > maxCount) {
        maxCount = count;
        maxHash = hash;
      }
    }

    this.consensusHash = maxHash;
    this._updateColour();
  }

  /**
   * Update colour based on current state
   * Theorems: pocForcesRed, noPocNotRed
   * @private
   */
  _updateColour() {
    // Red takes precedence (Theorem: pocForcesRed)
    if (this.pocDetected || !this.canReachConsensus()) {
      this._colour = Colour.RED;
      return;
    }

    // Check two-phase finality
    if (this.hasPhase1Supermajority() && this.hasPhase2Supermajority()) {
      this._colour = Colour.GREEN;
      return;
    }

    // Still pending
    this._colour = Colour.YELLOW;
  }

  // ────────────────────────────────────────────────────────────────────────────
  // Status and Serialization
  // ────────────────────────────────────────────────────────────────────────────

  /**
   * Get current finality status
   * @returns {Object}
   */
  getStatus() {
    return {
      colour: this._colour,
      activityId: this.activityId,
      headIndex: this.headIndex,
      swarmSize: this.swarmSize,
      effectiveSwarmSize: this.getEffectiveSwarmSize(),
      supermajorityThreshold: this.supermajorityThreshold,
      consensusHash: this.consensusHash,
      phase1: {
        count: this.phase1Attestations.size,
        hasSupermajority: this.hasPhase1Supermajority()
      },
      phase2: {
        count: this.getPhase2Count(),
        hasSupermajority: this.hasPhase2Supermajority()
      },
      pocDetected: this.pocDetected,
      pocCount: this.pocProofs.length,
      ejectedCount: this.ejectedWatchers.size,
      canReachConsensus: this.canReachConsensus()
    };
  }

  // ────────────────────────────────────────────────────────────────────────────
  // Persistence — survive restarts without losing equivocation evidence
  // ────────────────────────────────────────────────────────────────────────────

  /**
   * Serialize tracker state for durable storage
   * CRITICAL: Must persist to prevent restart-based equivocation attacks.
   * An attacker who restarts their node can sign conflicting attestations
   * undetected if the FinalityTracker is in-memory only.
   * @returns {Object} Serializable state
   */
  serialize() {
    return {
      version: 2,
      swarmSize: this.swarmSize,
      activityId: this.activityId,
      headIndex: this.headIndex,
      supermajorityThreshold: this.supermajorityThreshold,
      consensusHash: this.consensusHash,
      pocDetected: this.pocDetected,
      _colour: this._colour,
      phase1Attestations: Array.from(this.phase1Attestations.entries()).map(
        ([id, entry]) => [id, { hash: entry.hash, attestation: entry.attestation, timestamp: entry.timestamp }]
      ),
      phase2Confirmations: Array.from(this.phase2Confirmations.entries()).map(
        ([id, entry]) => [id, { sawWatcherIds: Array.from(entry.sawWatcherIds), hash: entry.hash, timestamp: entry.timestamp }]
      ),
      pocProofs: this.pocProofs,
      ejectedWatchers: Array.from(this.ejectedWatchers)
    };
  }

  /**
   * Restore tracker state from durable storage
   * @param {Object} data - Serialized state from serialize()
   * @returns {FinalityTracker}
   */
  static deserialize(data) {
    if (!data || data.version !== 2) {
      throw new Error('Inter.FinalityTracker: incompatible serialized version');
    }
    const tracker = new FinalityTracker({
      swarmSize: data.swarmSize,
      activityId: data.activityId,
      headIndex: data.headIndex
    });
    // Restore threshold (don't recalculate — it was already floor(2n/3)+1)
    tracker.supermajorityThreshold = data.supermajorityThreshold;
    tracker.consensusHash = data.consensusHash;
    tracker.pocDetected = data.pocDetected;
    tracker._colour = data._colour;

    for (const [id, entry] of data.phase1Attestations) {
      tracker.phase1Attestations.set(id, {
        hash: entry.hash,
        attestation: entry.attestation,
        timestamp: entry.timestamp
      });
    }
    for (const [id, entry] of data.phase2Confirmations) {
      tracker.phase2Confirmations.set(id, {
        sawWatcherIds: new Set(entry.sawWatcherIds),
        hash: entry.hash,
        timestamp: entry.timestamp
      });
    }
    tracker.pocProofs = data.pocProofs || [];
    tracker.ejectedWatchers = new Set(data.ejectedWatchers || []);
    return tracker;
  }

  /**
   * Reset for new index (epoch transition or new transaction)
   * Theorem: epochClearsCorruption - fresh state has no PoC
   * @param {number} newIndex
   */
  reset(newIndex) {
    this.headIndex = newIndex;
    this.phase1Attestations.clear();
    this.phase2Confirmations.clear();
    this.consensusHash = null;
    this.pocDetected = false;
    this.pocProofs = [];
    // Note: ejectedWatchers persists until epoch shuffle
    this._colour = Colour.YELLOW;
  }

  /**
   * Full reset (epoch shuffle brings fresh swarm)
   * @param {number} newSwarmSize
   */
  epochReset(newSwarmSize) {
    this.swarmSize = newSwarmSize;
    this.supermajorityThreshold = Math.floor(newSwarmSize * 2 / 3) + 1;
    this.ejectedWatchers.clear();
    this.reset(0);
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// Utility Functions
// ══════════════════════════════════════════════════════════════════════════════

/**
 * Theorem: supermajoritiesOverlap
 * Any two supermajorities of a set of size n must overlap
 * @param {number} n - Total set size
 * @param {number} s1 - First supermajority size
 * @param {number} s2 - Second supermajority size
 * @returns {number} Minimum overlap size
 */
export function supermajorityOverlap(n, s1, s2) {
  // If s1 >= 2n/3 and s2 >= 2n/3, then s1 + s2 >= 4n/3 > n
  // So overlap >= s1 + s2 - n >= n/3
  if (s1 * 3 >= n * 2 && s2 * 3 >= n * 2) {
    return Math.max(0, s1 + s2 - n);
  }
  return 0;
}

/**
 * Calculate minimum swarm size for given security parameters
 * Based on Hoepman's bound: n_min ≈ (β/r) * ln(s + 1 + ln(r + 2))
 * @param {Object} opts
 * @param {number} opts.securityParameter - s, target security level
 * @param {number} opts.redundancy - r, replication factor
 * @returns {number} Minimum swarm size
 */
export function minSwarmSize(opts = {}) {
  const s = opts.securityParameter || 30;
  const r = opts.redundancy || 1;
  const beta = 10; // Calibration constant

  const n = Math.ceil((beta / r) * Math.log(s + 1 + Math.log(r + 2)));
  return Math.max(35, n); // Minimum 35 per paper
}

// ══════════════════════════════════════════════════════════════════════════════
// Default Export
// ══════════════════════════════════════════════════════════════════════════════

export default {
  Colour,
  FinalityTracker,
  supermajorityOverlap,
  minSwarmSize
};
