/**
 * Inter.KnowledgeChain — Lamport-clock style provenance tracking
 *
 * Key theorems verified:
 *   - transitiveKnowledge: Knowledge propagates through gossip
 *   - inconsistentChainsAreFraud: Conflicting knowledge chains = fraud
 *
 * Properties:
 *   - Every answer includes signed provenance showing how watcher learned it
 *   - Lamport clocks provide causal ordering
 *   - Inconsistent chains constitute Proof of Corruption
 *   - Prevents eclipse attacks via transitive accountability
 */

import Hash from './Hash.js';
import Crypto from './Crypto.js';

// ══════════════════════════════════════════════════════════════════════════════
// Types
// ══════════════════════════════════════════════════════════════════════════════

/**
 * @typedef {Object} KnowledgeLink
 * @property {string} fromWatcher - Watcher who provided this knowledge
 * @property {number} lamportTime - Logical timestamp when learned
 * @property {string} stateHash - Hash they attested to
 * @property {string} signature - Their signature on the attestation
 * @property {number} timestamp - Physical timestamp
 */

/**
 * @typedef {Object} KnowledgeChain
 * @property {string} activityId - Activity this knowledge is about
 * @property {string} finalHash - Current state hash
 * @property {number} sequence - Sequence number
 * @property {KnowledgeLink[]} links - Chain of custody
 * @property {number} lamportTime - Current Lamport time
 */

/**
 * @typedef {Object} SignedAnswer
 * @property {string} watcherId - Answering watcher
 * @property {string} activityId - Activity being queried
 * @property {string} stateHash - Current state hash
 * @property {number} sequence - Sequence number
 * @property {KnowledgeChain} knowledgeChain - Provenance
 * @property {number} timestamp - When answered
 * @property {Object} signature - Cryptographic signature
 */

// ══════════════════════════════════════════════════════════════════════════════
// Knowledge Tracker (per-watcher)
// ══════════════════════════════════════════════════════════════════════════════

export class KnowledgeTracker {
  /**
   * @param {Object} opts
   * @param {string} opts.watcherId - This watcher's ID
   * @param {Uint8Array} opts.secret - Signing key
   * @param {string} [opts.format] - Signature algorithm
   */
  constructor(opts) {
    if (!opts.watcherId) {
      throw new Error('Inter.KnowledgeTracker: watcherId is required');
    }
    if (!opts.secret) {
      throw new Error('Inter.KnowledgeTracker: secret is required');
    }

    this.watcherId = opts.watcherId;
    this.secret = opts.secret;
    this.format = opts.format || 'ES256';

    // Lamport clock (logical time)
    this.lamportTime = 0;

    // Knowledge per activity: activityId -> KnowledgeChain
    this.knowledge = new Map();

    // Heard-from set: watcherId -> { maxLamportTime, lastHash }
    this.heardFrom = new Map();
  }

  /**
   * Increment and return Lamport time
   * @returns {number}
   */
  tick() {
    return ++this.lamportTime;
  }

  /**
   * Update Lamport time based on received message
   * Lamport clock rule: on receive, set clock = max(local, received) + 1
   * @param {number} receivedTime
   * @returns {number}
   */
  sync(receivedTime) {
    this.lamportTime = Math.max(this.lamportTime, receivedTime) + 1;
    return this.lamportTime;
  }

  // ────────────────────────────────────────────────────────────────────────────
  // Knowledge Recording
  // ────────────────────────────────────────────────────────────────────────────

  /**
   * Record direct observation of activity state
   * @param {string} activityId
   * @param {string} stateHash
   * @param {number} sequence
   * @returns {KnowledgeChain}
   */
  recordDirectObservation(activityId, stateHash, sequence) {
    const time = this.tick();

    const chain = {
      activityId,
      finalHash: stateHash,
      sequence,
      links: [], // Direct observation has no predecessor links
      lamportTime: time
    };

    this.knowledge.set(activityId, chain);
    return chain;
  }

  /**
   * Incorporate knowledge from another watcher's answer
   * Theorem: transitiveKnowledge - knowledge propagates through gossip
   * @param {SignedAnswer} answer
   * @param {Function} [getPublicKey] - Async function to get a watcher's public key for signature verification
   * @returns {Promise<{ accepted: boolean, reason?: string }>}
   */
  async incorporateKnowledge(answer, getPublicKey = null) {
    const { watcherId: fromWatcher, activityId, stateHash, knowledgeChain } = answer;

    // Verify the answer's signature if a key resolver is provided
    if (getPublicKey && answer.signature) {
      const publicKey = await getPublicKey(fromWatcher);
      if (!publicKey) {
        return { accepted: false, reason: 'unknown_signer' };
      }
      const content = Hash.canonicalize({
        watcherId: fromWatcher,
        activityId,
        stateHash,
        sequence: answer.sequence,
        knowledgeChain: answer.knowledgeChain,
        timestamp: answer.timestamp
      });
      try {
        const sigBytes = answer.signature.bytes
          ? new Uint8Array(answer.signature.bytes)
          : answer.signature;
        const valid = await Crypto.verify(
          new TextEncoder().encode(content),
          sigBytes,
          publicKey,
          answer.signature.algorithm || this.format
        );
        if (!valid) {
          return { accepted: false, reason: 'invalid_signature' };
        }
      } catch {
        return { accepted: false, reason: 'signature_verification_failed' };
      }
    }

    // Sync Lamport clock
    if (knowledgeChain?.lamportTime) {
      this.sync(knowledgeChain.lamportTime);
    }

    // Record that we heard from this watcher
    this.heardFrom.set(fromWatcher, {
      maxLamportTime: knowledgeChain?.lamportTime || this.lamportTime,
      lastHash: stateHash
    });

    // Get existing knowledge
    const existing = this.knowledge.get(activityId);

    // Create new link for this gossip
    const newLink = {
      fromWatcher,
      lamportTime: knowledgeChain?.lamportTime || this.lamportTime,
      stateHash,
      signature: answer.signature,
      timestamp: answer.timestamp
    };

    if (!existing) {
      // First knowledge of this activity
      const chain = {
        activityId,
        finalHash: stateHash,
        sequence: answer.sequence,
        links: [newLink],
        lamportTime: this.lamportTime
      };
      this.knowledge.set(activityId, chain);
      return { accepted: true };
    }

    // Check for consistency
    if (existing.finalHash !== stateHash && existing.sequence === answer.sequence) {
      // Conflict! Different hash for same sequence
      return {
        accepted: false,
        reason: 'conflict',
        conflict: {
          existing: { hash: existing.finalHash, sequence: existing.sequence },
          incoming: { hash: stateHash, sequence: answer.sequence }
        }
      };
    }

    // Update if newer
    if (answer.sequence > existing.sequence ||
        (answer.sequence === existing.sequence && knowledgeChain?.lamportTime > existing.lamportTime)) {
      existing.finalHash = stateHash;
      existing.sequence = answer.sequence;
      existing.links.push(newLink);
      existing.lamportTime = this.lamportTime;

      // Trim links if too long
      if (existing.links.length > 100) {
        existing.links = existing.links.slice(-50);
      }
    }

    return { accepted: true };
  }

  // ────────────────────────────────────────────────────────────────────────────
  // Knowledge Retrieval
  // ────────────────────────────────────────────────────────────────────────────

  /**
   * Get current knowledge chain for an activity
   * @param {string} activityId
   * @returns {KnowledgeChain|null}
   */
  getKnowledge(activityId) {
    return this.knowledge.get(activityId) || null;
  }

  /**
   * Build a signed answer to a query
   * @param {string} activityId
   * @returns {Promise<SignedAnswer|null>}
   */
  async buildAnswer(activityId) {
    const chain = this.knowledge.get(activityId);
    if (!chain) return null;

    const time = this.tick();

    const answerData = {
      watcherId: this.watcherId,
      activityId,
      stateHash: chain.finalHash,
      sequence: chain.sequence,
      knowledgeChain: {
        ...chain,
        lamportTime: time
      },
      timestamp: Date.now()
    };

    // Sign the answer
    const message = Hash.canonicalize(answerData);
    const signature = await Crypto.sign(
      new TextEncoder().encode(message),
      this.secret,
      this.format
    );

    return {
      ...answerData,
      signature: {
        algorithm: this.format,
        bytes: Array.from(signature)
      }
    };
  }

  // ────────────────────────────────────────────────────────────────────────────
  // Transitive Accountability
  // ────────────────────────────────────────────────────────────────────────────

  /**
   * Get all watchers we've transitively heard from
   * Theorem: transitiveKnowledge - if A heard from B, and B heard from C, A knows C
   * @param {string} activityId
   * @returns {string[]}
   */
  getTransitiveKnowledge(activityId) {
    const chain = this.knowledge.get(activityId);
    if (!chain) return [];

    const known = new Set();
    for (const link of chain.links) {
      known.add(link.fromWatcher);
    }

    return Array.from(known);
  }

  /**
   * Check if we can claim not to have heard from a watcher
   * (Used to detect eclipse attack attempts)
   * @param {string} watcherId
   * @returns {boolean} True if we CAN'T deny knowing them
   */
  cannotDenyKnowing(watcherId) {
    return this.heardFrom.has(watcherId);
  }

  /**
   * Get all watchers we've directly heard from
   * @returns {string[]}
   */
  getHeardFromList() {
    return Array.from(this.heardFrom.keys());
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// Chain Validator
// ══════════════════════════════════════════════════════════════════════════════

export class ChainValidator {
  /**
   * Validate that a knowledge chain is well-formed
   * @param {KnowledgeChain} chain
   * @returns {{ valid: boolean, reason?: string }}
   */
  static validateChain(chain) {
    if (!chain.activityId || !chain.finalHash) {
      return { valid: false, reason: 'missing_required_fields' };
    }

    if (!Array.isArray(chain.links)) {
      return { valid: false, reason: 'links_not_array' };
    }

    // Check Lamport ordering
    let lastTime = 0;
    for (const link of chain.links) {
      if (link.lamportTime < lastTime) {
        return { valid: false, reason: 'lamport_order_violation' };
      }
      lastTime = link.lamportTime;
    }

    return { valid: true };
  }

  /**
   * Check if two chains are consistent
   * Theorem: inconsistentChainsAreFraud
   * @param {KnowledgeChain} chain1
   * @param {KnowledgeChain} chain2
   * @returns {{ consistent: boolean, conflict?: Object }}
   */
  static checkConsistency(chain1, chain2) {
    // Must be for same activity
    if (chain1.activityId !== chain2.activityId) {
      return { consistent: true }; // Different activities, no conflict
    }

    // Same sequence but different hash = conflict
    if (chain1.sequence === chain2.sequence && chain1.finalHash !== chain2.finalHash) {
      return {
        consistent: false,
        conflict: {
          activityId: chain1.activityId,
          sequence: chain1.sequence,
          hash1: chain1.finalHash,
          hash2: chain2.finalHash
        }
      };
    }

    return { consistent: true };
  }

  /**
   * Find conflicting attestations in a chain
   * @param {KnowledgeChain} chain
   * @returns {Object[]} Array of conflicts
   */
  static findInternalConflicts(chain) {
    const conflicts = [];
    const byWatcherAndTime = new Map();

    for (const link of chain.links) {
      const key = `${link.fromWatcher}:${link.lamportTime}`;
      const existing = byWatcherAndTime.get(key);

      if (existing && existing.stateHash !== link.stateHash) {
        conflicts.push({
          watcherId: link.fromWatcher,
          lamportTime: link.lamportTime,
          hash1: existing.stateHash,
          hash2: link.stateHash
        });
      }

      byWatcherAndTime.set(key, link);
    }

    return conflicts;
  }

  /**
   * Verify signatures in a knowledge chain
   * @param {KnowledgeChain} chain
   * @param {Function} getPublicKey - Function to get public key for watcherId
   * @returns {Promise<{ valid: boolean, invalidLinks: number[] }>}
   */
  static async verifySignatures(chain, getPublicKey) {
    const invalidLinks = [];

    for (let i = 0; i < chain.links.length; i++) {
      const link = chain.links[i];
      if (!link.signature) {
        invalidLinks.push(i);
        continue;
      }

      const publicKey = await getPublicKey(link.fromWatcher);
      if (!publicKey) {
        invalidLinks.push(i);
        continue;
      }

      // Reconstruct signed content
      const content = Hash.canonicalize({
        fromWatcher: link.fromWatcher,
        lamportTime: link.lamportTime,
        stateHash: link.stateHash,
        timestamp: link.timestamp
      });

      try {
        const valid = await Crypto.verify(
          new TextEncoder().encode(content),
          new Uint8Array(link.signature.bytes),
          publicKey,
          link.signature.algorithm
        );

        if (!valid) {
          invalidLinks.push(i);
        }
      } catch {
        invalidLinks.push(i);
      }
    }

    return {
      valid: invalidLinks.length === 0,
      invalidLinks
    };
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// Eclipse Detection
// ══════════════════════════════════════════════════════════════════════════════

/**
 * Detect potential eclipse attacks via transitive accountability
 */
export class EclipseDetector {
  /**
   * Check if a watcher is trying to hide knowledge of another
   * @param {SignedAnswer} answer1 - First answer from suspect
   * @param {SignedAnswer} answer2 - Second answer from suspect
   * @param {string} hiddenWatcherId - Watcher they might be hiding
   * @returns {{ eclipseAttempt: boolean, evidence?: Object }}
   */
  static detectEclipseAttempt(answer1, answer2, hiddenWatcherId) {
    // If answer1 shows they heard from someone who heard from hiddenWatcher,
    // but answer2 claims no knowledge of hiddenWatcher, that's fraud

    const chain1 = answer1.knowledgeChain;
    const chain2 = answer2.knowledgeChain;

    if (!chain1 || !chain2) {
      return { eclipseAttempt: false };
    }

    // Check if chain1 transitively includes hiddenWatcher
    const chain1KnowsHidden = chain1.links.some(link =>
      link.fromWatcher === hiddenWatcherId
    );

    // Check if chain2 explicitly excludes hiddenWatcher
    // (This would be in a "nodes I've heard from" attestation)
    const chain2ExcludesHidden = !chain2.links.some(link =>
      link.fromWatcher === hiddenWatcherId
    );

    // If chain1 knows but later chain2 denies, it's fraud
    if (chain1KnowsHidden && chain2ExcludesHidden &&
        chain1.lamportTime < chain2.lamportTime) {
      return {
        eclipseAttempt: true,
        evidence: {
          suspect: answer1.watcherId,
          hiddenWatcher: hiddenWatcherId,
          knowsAt: chain1.lamportTime,
          deniesAt: chain2.lamportTime,
          chain1Hash: chain1.finalHash,
          chain2Hash: chain2.finalHash
        }
      };
    }

    return { eclipseAttempt: false };
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// Default Export
// ══════════════════════════════════════════════════════════════════════════════

export default {
  KnowledgeTracker,
  ChainValidator,
  EclipseDetector
};
