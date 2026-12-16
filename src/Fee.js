/**
 * Inter.Fee — Transaction fee structure with conflict-safe properties
 *
 * Key theorems verified:
 *   - conflictMeansBothFail: Conflicting InterActions both rejected
 *   - noFreeSpam: Failed transactions still pay fees
 *
 * Properties:
 *   - Fees are paid at submission, before finality
 *   - Conflicting transactions BOTH fail (neither gets through)
 *   - This prevents spam: every attempt costs, success not guaranteed
 *   - Fee is proportional to Intercoin weight being secured
 *
 * The bootstrap paradox resolution:
 *   - Fees replenish the network economy
 *   - Failed txs still pay, so only additive flow
 *   - Security proportional to fee paid
 */

import Hash from './Hash.js';

// ══════════════════════════════════════════════════════════════════════════════
// Types
// ══════════════════════════════════════════════════════════════════════════════

/**
 * @typedef {Object} PendingTransaction
 * @property {string} id - Transaction ID
 * @property {string} sender - Sender activity ID
 * @property {string} recipient - Recipient activity ID
 * @property {number} amount - Intercoin amount
 * @property {number} fee - Fee paid
 * @property {string} status - 'pending' | 'finalized' | 'rejected_conflict' | 'rejected_other'
 * @property {number} submittedAt - Timestamp
 * @property {number} [resolvedAt] - When finalized or rejected
 * @property {string} [rejectReason] - If rejected, why
 */

/**
 * @typedef {Object} ConflictResult
 * @property {boolean} hasConflict - Whether conflict was detected
 * @property {string[]} conflictingIds - IDs of conflicting transactions
 * @property {number} feesRetained - Total fees from rejected transactions
 */

// ══════════════════════════════════════════════════════════════════════════════
// Fee Manager
// ══════════════════════════════════════════════════════════════════════════════

export class FeeManager {
  /**
   * @param {Object} opts
   * @param {number} [opts.feeRate=0.001] - Fee as fraction of amount (0.1%)
   * @param {number} [opts.minFee=0] - Minimum fee regardless of amount
   * @param {Function} [opts.onFeeCollected] - Called when fee is collected
   * @param {Function} [opts.onConflict] - Called when conflict is detected
   */
  constructor(opts = {}) {
    this.feeRate = opts.feeRate ?? 0.001;
    this.minFee = opts.minFee ?? 0;

    // Hooks
    this.onFeeCollected = opts.onFeeCollected || null;
    this.onConflict = opts.onConflict || null;

    // State
    this.collectedFees = 0;
    this.pendingTransactions = new Map();  // txId -> PendingTransaction

    // Index for conflict detection: activityId -> Set<txId>
    this.byActivity = new Map();

    // Statistics
    this.stats = {
      submitted: 0,
      finalized: 0,
      rejectedConflict: 0,
      rejectedOther: 0,
      totalFeesCollected: 0
    };
  }

  // ────────────────────────────────────────────────────────────────────────────
  // Fee Calculation
  // ────────────────────────────────────────────────────────────────────────────

  /**
   * Calculate fee for a transaction
   * @param {number} intercoinAmount - Amount of Intercoin being transferred
   * @returns {number} Fee to charge
   */
  calculateFee(intercoinAmount) {
    const proportionalFee = intercoinAmount * this.feeRate;
    return Math.max(this.minFee, proportionalFee);
  }

  // ────────────────────────────────────────────────────────────────────────────
  // Transaction Submission
  // ────────────────────────────────────────────────────────────────────────────

  /**
   * Submit a transaction and collect fee immediately
   * Theorem: noFreeSpam - fee is collected regardless of outcome
   * @param {Object} tx - Transaction details
   * @param {string} tx.sender - Sender activity ID
   * @param {string} tx.recipient - Recipient activity ID
   * @param {number} tx.amount - Intercoin amount
   * @returns {{ id: string, fee: number, conflicts: string[] }}
   */
  submit(tx) {
    const { sender, recipient, amount } = tx;

    // Generate transaction ID with cryptographic randomness
    const entropy = globalThis.crypto.getRandomValues(new Uint8Array(16));
    const id = Hash.hash({
      sender,
      recipient,
      amount,
      entropy: Array.from(entropy).map(b => b.toString(16).padStart(2, '0')).join('')
    }).slice(0, 24);

    // Calculate and collect fee IMMEDIATELY
    const fee = this.calculateFee(amount);
    this.collectedFees += fee;
    this.stats.totalFeesCollected += fee;
    this.stats.submitted++;

    // Create pending transaction record
    const pending = {
      id,
      sender,
      recipient,
      amount,
      fee,
      status: 'pending',
      submittedAt: Date.now()
    };

    this.pendingTransactions.set(id, pending);

    // Index by sender activity for conflict detection
    if (!this.byActivity.has(sender)) {
      this.byActivity.set(sender, new Set());
    }
    this.byActivity.get(sender).add(id);

    // Check for conflicts with existing pending transactions
    const conflicts = this._detectConflicts(pending);

    if (this.onFeeCollected) {
      this.onFeeCollected({ txId: id, fee, hasConflicts: conflicts.length > 0 });
    }

    return { id, fee, conflicts };
  }

  // ────────────────────────────────────────────────────────────────────────────
  // Conflict Detection
  // ────────────────────────────────────────────────────────────────────────────

  /**
   * Detect conflicts for a new transaction
   * @param {PendingTransaction} newTx
   * @returns {string[]} IDs of conflicting transactions
   * @private
   */
  _detectConflicts(newTx) {
    const conflicts = [];
    const senderTxIds = this.byActivity.get(newTx.sender);

    if (!senderTxIds) return conflicts;

    for (const txId of senderTxIds) {
      if (txId === newTx.id) continue;

      const existing = this.pendingTransactions.get(txId);
      if (!existing || existing.status !== 'pending') continue;

      if (this._transactionsConflict(newTx, existing)) {
        conflicts.push(txId);
      }
    }

    return conflicts;
  }

  /**
   * Check if two transactions conflict
   * Conflict = same sender, both pending, different transactions
   * @param {PendingTransaction} tx1
   * @param {PendingTransaction} tx2
   * @returns {boolean}
   */
  _transactionsConflict(tx1, tx2) {
    // Same sender activity
    if (tx1.sender !== tx2.sender) return false;

    // Different transactions
    if (tx1.id === tx2.id) return false;

    // Both must be pending
    if (tx1.status !== 'pending' || tx2.status !== 'pending') return false;

    // If we reach here, we have two different pending transactions from the same sender
    // This is a potential double-spend attempt
    return true;
  }

  /**
   * Handle detected conflict: reject ALL conflicting transactions
   * Theorem: conflictMeansBothFail - conflicts cause both to fail
   * @param {string[]} txIds - All transaction IDs involved in conflict
   * @returns {ConflictResult}
   */
  handleConflict(txIds) {
    let feesRetained = 0;

    for (const txId of txIds) {
      const tx = this.pendingTransactions.get(txId);
      if (!tx || tx.status !== 'pending') continue;

      tx.status = 'rejected_conflict';
      tx.resolvedAt = Date.now();
      tx.rejectReason = 'conflict_detected';

      // Fee is NOT refunded (Theorem: noFreeSpam)
      feesRetained += tx.fee;
      this.stats.rejectedConflict++;
    }

    if (this.onConflict) {
      this.onConflict({ txIds, feesRetained });
    }

    return {
      hasConflict: true,
      conflictingIds: txIds,
      feesRetained
    };
  }

  /**
   * Check all pending transactions from an activity for conflicts
   * @param {string} activityId
   * @returns {ConflictResult}
   */
  checkActivityConflicts(activityId) {
    const txIds = this.byActivity.get(activityId);
    if (!txIds || txIds.size < 2) {
      return { hasConflict: false, conflictingIds: [], feesRetained: 0 };
    }

    // Get all pending transactions
    const pendingIds = [];
    for (const txId of txIds) {
      const tx = this.pendingTransactions.get(txId);
      if (tx && tx.status === 'pending') {
        pendingIds.push(txId);
      }
    }

    // If more than one pending, they conflict
    if (pendingIds.length > 1) {
      return this.handleConflict(pendingIds);
    }

    return { hasConflict: false, conflictingIds: [], feesRetained: 0 };
  }

  // ────────────────────────────────────────────────────────────────────────────
  // Transaction Resolution
  // ────────────────────────────────────────────────────────────────────────────

  /**
   * Finalize a transaction (reached Green finality with endorsement)
   * @param {string} txId
   * @returns {boolean}
   */
  finalize(txId) {
    const tx = this.pendingTransactions.get(txId);
    if (!tx || tx.status !== 'pending') {
      return false;
    }

    tx.status = 'finalized';
    tx.resolvedAt = Date.now();
    this.stats.finalized++;

    return true;
  }

  /**
   * Reject a transaction for reasons other than conflict
   * @param {string} txId
   * @param {string} reason
   * @returns {boolean}
   */
  reject(txId, reason) {
    const tx = this.pendingTransactions.get(txId);
    if (!tx || tx.status !== 'pending') {
      return false;
    }

    tx.status = 'rejected_other';
    tx.resolvedAt = Date.now();
    tx.rejectReason = reason;
    this.stats.rejectedOther++;

    // Fee still NOT refunded
    return true;
  }

  // ────────────────────────────────────────────────────────────────────────────
  // Queries
  // ────────────────────────────────────────────────────────────────────────────

  /**
   * Get transaction by ID
   * @param {string} txId
   * @returns {PendingTransaction|undefined}
   */
  get(txId) {
    return this.pendingTransactions.get(txId);
  }

  /**
   * Get all pending transactions for an activity
   * @param {string} activityId
   * @returns {PendingTransaction[]}
   */
  getPendingForActivity(activityId) {
    const txIds = this.byActivity.get(activityId);
    if (!txIds) return [];

    const pending = [];
    for (const txId of txIds) {
      const tx = this.pendingTransactions.get(txId);
      if (tx && tx.status === 'pending') {
        pending.push(tx);
      }
    }
    return pending;
  }

  /**
   * Get statistics
   * @returns {Object}
   */
  getStats() {
    return {
      ...this.stats,
      pending: Array.from(this.pendingTransactions.values())
        .filter(tx => tx.status === 'pending').length,
      feeRate: this.feeRate,
      minFee: this.minFee
    };
  }

  // ────────────────────────────────────────────────────────────────────────────
  // Cleanup
  // ────────────────────────────────────────────────────────────────────────────

  /**
   * Clean up old resolved transactions
   * @param {number} maxAge - Maximum age in ms
   */
  cleanup(maxAge = 24 * 60 * 60 * 1000) {
    const cutoff = Date.now() - maxAge;

    for (const [txId, tx] of this.pendingTransactions) {
      if (tx.status !== 'pending' && tx.resolvedAt < cutoff) {
        this.pendingTransactions.delete(txId);

        // Clean up activity index
        const activityTxs = this.byActivity.get(tx.sender);
        if (activityTxs) {
          activityTxs.delete(txId);
          if (activityTxs.size === 0) {
            this.byActivity.delete(tx.sender);
          }
        }
      }
    }
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// Default Export
// ══════════════════════════════════════════════════════════════════════════════

export default {
  FeeManager
};
