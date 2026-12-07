/**
 * Inter.Incentive — Watcher incentive model with PoC bounty lottery
 *
 * Core principle: Zero-sum within Intercloud consensus layer
 *
 * Key invariants:
 *   - Transaction fees (0.1% Safebux) are BURNED (pure spam prevention)
 *   - Watchers earn Safebux from STORAGE (Drops/Jets), not from watching
 *   - Watching is a PRIVILEGE that enables leader election lottery
 *   - Leaders earn ITR per InterAction (capped at 1000 ITR)
 *   - Non-leaders earn NOTHING per transaction (position for future leadership)
 *   - Slashed stakes go to PoC bounty lottery (RANDAO-based)
 *
 * PoC Bounty Lottery:
 *   - Anyone who discovers a PoC submits a commitment hash
 *   - Window closes, then RANDAO from FUTURE epoch picks winner
 *   - This prevents front-running and incentivizes gossip
 *
 * Why zero-sum for fees:
 *   - Prevents collusion to generate fake transactions for fee income
 *   - Fees only flow OUT of the system (burned)
 *   - Watcher income is from storage (Drops/Jets), not consensus
 *
 * List of Liars:
 *   - All gossip is signed
 *   - Claiming you didn't receive a PoC when you signed receipt = fraud
 *   - Creates accountability without central authority
 */

import Hash from './Hash.js';

// ══════════════════════════════════════════════════════════════════════════════
// Constants
// ══════════════════════════════════════════════════════════════════════════════

/** Transaction fee rate (spam prevention, burned) */
export const TX_FEE_RATE = 0.001;  // 0.1%

/** Leader fee rate (paid in ITR) */
export const LEADER_FEE_RATE = 0.01;  // 1%

/** Maximum leader fee per InterAction */
export const MAX_LEADER_FEE = 1000;  // 1000 ITR cap

/** PoC claim window (how long to submit "I knew" claims) */
export const POC_CLAIM_WINDOW_MS = 10 * 60 * 1000;  // 10 minutes

/** Epochs to wait before lottery (uses future RANDAO) */
export const LOTTERY_EPOCH_DELAY = 2;

// ══════════════════════════════════════════════════════════════════════════════
// Types
// ══════════════════════════════════════════════════════════════════════════════

/**
 * @typedef {Object} PoCClaim
 * @property {string} watcherId - Who is claiming
 * @property {string} pocHash - Hash of the PoC being claimed
 * @property {string} commitmentHash - H(pocHash || watcherId || secret)
 * @property {string} secret - Revealed after window closes
 * @property {number} claimedAt - Timestamp
 * @property {boolean} revealed - Whether secret has been revealed
 */

/**
 * @typedef {Object} BountyLottery
 * @property {string} pocHash - The PoC this lottery is for
 * @property {number} forfeitedStake - Total stake to distribute
 * @property {PoCClaim[]} claims - Valid claims
 * @property {number} claimWindowEnd - When claims stop being accepted
 * @property {number} lotteryEpoch - Which epoch's RANDAO to use
 * @property {string} [winnerId] - Who won (after lottery runs)
 * @property {boolean} resolved - Whether lottery has been resolved
 */

/**
 * @typedef {Object} GossipReceipt
 * @property {string} watcherId - Who received the gossip
 * @property {string} contentHash - Hash of what was received
 * @property {number} receivedAt - Timestamp
 * @property {string} signature - Signed acknowledgment
 */

// ══════════════════════════════════════════════════════════════════════════════
// Fee Manager (Zero-Sum Model)
// ══════════════════════════════════════════════════════════════════════════════

export class ZeroSumFeeManager {
  constructor() {
    // Statistics only - fees are burned, not stored
    this.stats = {
      totalBurned: 0,          // Safebux burned as spam prevention
      totalLeaderFees: 0,      // ITR paid to leaders
      transactionCount: 0
    };
  }

  /**
   * Calculate and "burn" transaction fee (spam prevention)
   * @param {number} safebuxAmount - Value in Safebux
   * @returns {{ fee: number, burned: true }}
   */
  calculateTransactionFee(safebuxAmount) {
    const fee = safebuxAmount * TX_FEE_RATE;
    this.stats.totalBurned += fee;
    this.stats.transactionCount++;
    return { fee, burned: true };
  }

  /**
   * Calculate leader fee for an InterAction (paid in ITR)
   * @param {number} intercoinValue - Value in Intercoin
   * @returns {{ fee: number, capped: boolean }}
   */
  calculateLeaderFee(intercoinValue) {
    const rawFee = intercoinValue * LEADER_FEE_RATE;
    const fee = Math.min(rawFee, MAX_LEADER_FEE);
    this.stats.totalLeaderFees += fee;
    return { fee, capped: rawFee > MAX_LEADER_FEE };
  }

  getStats() {
    return { ...this.stats };
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// PoC Bounty Lottery
// ══════════════════════════════════════════════════════════════════════════════

export class BountyLotteryManager {
  /**
   * @param {Object} opts
   * @param {Function} opts.getEpochRANDAO - (epochNum) => string (RANDAO value)
   * @param {Function} opts.getCurrentEpoch - () => number
   */
  constructor(opts = {}) {
    this.getEpochRANDAO = opts.getEpochRANDAO || (() => Hash.hash({ time: Date.now() }));
    this.getCurrentEpoch = opts.getCurrentEpoch || (() => 0);

    // Active lotteries: pocHash -> BountyLottery
    this.lotteries = new Map();

    // Resolved lotteries (for history)
    this.resolved = [];

    // List of Liars: watcherId -> Set<pocHash> (PoCs they signed receipt for)
    this.gossipReceipts = new Map();
  }

  /**
   * Start a bounty lottery for a PoC
   * @param {string} pocHash
   * @param {number} forfeitedStake
   * @returns {BountyLottery}
   */
  startLottery(pocHash, forfeitedStake) {
    if (this.lotteries.has(pocHash)) {
      return this.lotteries.get(pocHash);
    }

    const currentEpoch = this.getCurrentEpoch();
    const lottery = {
      pocHash,
      forfeitedStake,
      claims: [],
      claimWindowEnd: Date.now() + POC_CLAIM_WINDOW_MS,
      lotteryEpoch: currentEpoch + LOTTERY_EPOCH_DELAY,
      winnerId: null,
      resolved: false
    };

    this.lotteries.set(pocHash, lottery);
    return lottery;
  }

  /**
   * Submit a claim "I knew this PoC"
   * @param {string} pocHash
   * @param {string} watcherId
   * @param {string} commitmentHash - H(pocHash || watcherId || secret)
   * @returns {{ accepted: boolean, reason?: string }}
   */
  submitClaim(pocHash, watcherId, commitmentHash) {
    const lottery = this.lotteries.get(pocHash);
    if (!lottery) {
      return { accepted: false, reason: 'No lottery for this PoC' };
    }

    if (Date.now() > lottery.claimWindowEnd) {
      return { accepted: false, reason: 'Claim window closed' };
    }

    // Check for duplicate claim
    const existing = lottery.claims.find(c =>
      c.watcherId === watcherId || c.commitmentHash === commitmentHash
    );
    if (existing) {
      return { accepted: false, reason: 'Duplicate claim' };
    }

    lottery.claims.push({
      watcherId,
      pocHash,
      commitmentHash,
      secret: null,
      claimedAt: Date.now(),
      revealed: false
    });

    return { accepted: true };
  }

  /**
   * Reveal the secret for a claim (after window closes)
   * @param {string} pocHash
   * @param {string} watcherId
   * @param {string} secret
   * @returns {{ valid: boolean, reason?: string }}
   */
  revealClaim(pocHash, watcherId, secret) {
    const lottery = this.lotteries.get(pocHash);
    if (!lottery) {
      return { valid: false, reason: 'No lottery for this PoC' };
    }

    if (Date.now() <= lottery.claimWindowEnd) {
      return { valid: false, reason: 'Claim window still open' };
    }

    const claim = lottery.claims.find(c => c.watcherId === watcherId);
    if (!claim) {
      return { valid: false, reason: 'No claim from this watcher' };
    }

    if (claim.revealed) {
      return { valid: false, reason: 'Already revealed' };
    }

    // Verify commitment
    const expectedHash = Hash.hash({ pocHash, watcherId, secret });
    if (expectedHash !== claim.commitmentHash) {
      // Invalid reveal - disqualify this claim
      lottery.claims = lottery.claims.filter(c => c.watcherId !== watcherId);
      return { valid: false, reason: 'Commitment mismatch' };
    }

    claim.secret = secret;
    claim.revealed = true;
    return { valid: true };
  }

  /**
   * Run the lottery using RANDAO from the designated epoch
   * @param {string} pocHash
   * @returns {{ winnerId: string | null, bounty: number, participants: number }}
   */
  runLottery(pocHash) {
    const lottery = this.lotteries.get(pocHash);
    if (!lottery) {
      return { winnerId: null, bounty: 0, participants: 0 };
    }

    if (lottery.resolved) {
      return {
        winnerId: lottery.winnerId,
        bounty: lottery.forfeitedStake,
        participants: lottery.claims.length
      };
    }

    const currentEpoch = this.getCurrentEpoch();
    if (currentEpoch < lottery.lotteryEpoch) {
      return { winnerId: null, bounty: 0, participants: 0, reason: 'Lottery epoch not reached' };
    }

    // Get revealed claims only
    const validClaims = lottery.claims.filter(c => c.revealed);
    if (validClaims.length === 0) {
      lottery.resolved = true;
      lottery.winnerId = null;
      this.resolved.push(lottery);
      this.lotteries.delete(pocHash);
      return { winnerId: null, bounty: lottery.forfeitedStake, participants: 0 };
    }

    // Use RANDAO from the lottery epoch
    const randao = this.getEpochRANDAO(lottery.lotteryEpoch);

    // Select winner deterministically from RANDAO
    const selectionHash = Hash.hash({ randao, pocHash });
    // Extract hex portion after "sha256:" prefix
    const hex = selectionHash.includes(':') ? selectionHash.split(':')[1] : selectionHash;
    const selectionIndex = parseInt(hex.slice(0, 8), 16) % validClaims.length;
    const winner = validClaims[selectionIndex];

    lottery.winnerId = winner.watcherId;
    lottery.resolved = true;

    this.resolved.push(lottery);
    this.lotteries.delete(pocHash);

    return {
      winnerId: winner.watcherId,
      bounty: lottery.forfeitedStake,
      participants: validClaims.length
    };
  }

  /**
   * Record a signed gossip receipt (for List of Liars)
   * @param {GossipReceipt} receipt
   */
  recordGossipReceipt(receipt) {
    if (!this.gossipReceipts.has(receipt.watcherId)) {
      this.gossipReceipts.set(receipt.watcherId, new Set());
    }
    this.gossipReceipts.get(receipt.watcherId).add(receipt.contentHash);
  }

  /**
   * Check if a watcher signed receipt for a PoC (List of Liars check)
   * @param {string} watcherId
   * @param {string} pocHash
   * @returns {boolean}
   */
  hasSignedReceipt(watcherId, pocHash) {
    const receipts = this.gossipReceipts.get(watcherId);
    return receipts ? receipts.has(pocHash) : false;
  }

  /**
   * Get pending lotteries
   * @returns {BountyLottery[]}
   */
  getPendingLotteries() {
    return Array.from(this.lotteries.values());
  }

  /**
   * Get lottery history
   * @param {number} limit
   * @returns {BountyLottery[]}
   */
  getHistory(limit = 100) {
    return this.resolved.slice(-limit);
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// Incentive Manager (Unified)
// ══════════════════════════════════════════════════════════════════════════════

export class IncentiveManager {
  /**
   * @param {Object} opts
   * @param {Function} opts.getEpochRANDAO
   * @param {Function} opts.getCurrentEpoch
   * @param {Function} [opts.onBountyAwarded] - (winnerId, amount, pocHash) => void
   */
  constructor(opts = {}) {
    this.feeManager = new ZeroSumFeeManager();
    this.lotteryManager = new BountyLotteryManager({
      getEpochRANDAO: opts.getEpochRANDAO,
      getCurrentEpoch: opts.getCurrentEpoch
    });

    this.onBountyAwarded = opts.onBountyAwarded || null;

    // Track watcher earnings (ITR for leaders only)
    this.watcherEarnings = new Map();  // watcherId -> { itr: number, bounties: number }
  }

  /**
   * Process a transaction (burn fee, pay leader)
   * @param {Object} tx
   * @param {number} tx.safebuxValue - Value for fee calculation
   * @param {number} tx.intercoinValue - Value for leader fee
   * @param {string} tx.leaderId - Current swarm leader
   * @returns {{ txFeeBurned: number, leaderFee: number }}
   */
  processTransaction(tx) {
    // Burn transaction fee (spam prevention)
    const { fee: txFee } = this.feeManager.calculateTransactionFee(tx.safebuxValue);

    // Pay leader (in ITR)
    const { fee: leaderFee } = this.feeManager.calculateLeaderFee(tx.intercoinValue);

    // Record leader earnings
    this.recordLeaderEarning(tx.leaderId, leaderFee);

    return { txFeeBurned: txFee, leaderFee };
  }

  /**
   * Record leader earning (ITR)
   * @param {string} watcherId
   * @param {number} itrAmount
   */
  recordLeaderEarning(watcherId, itrAmount) {
    if (!this.watcherEarnings.has(watcherId)) {
      this.watcherEarnings.set(watcherId, { itr: 0, bounties: 0 });
    }
    this.watcherEarnings.get(watcherId).itr += itrAmount;
  }

  /**
   * Handle equivocation: start bounty lottery
   * @param {string} pocHash
   * @param {number} forfeitedStake
   * @returns {BountyLottery}
   */
  handleEquivocation(pocHash, forfeitedStake) {
    return this.lotteryManager.startLottery(pocHash, forfeitedStake);
  }

  /**
   * Submit a bounty claim
   * @param {string} pocHash
   * @param {string} watcherId
   * @param {string} secret - Used to generate commitment
   * @returns {{ accepted: boolean, commitmentHash?: string, reason?: string }}
   */
  claimBounty(pocHash, watcherId, secret) {
    const commitmentHash = Hash.hash({ pocHash, watcherId, secret });
    const result = this.lotteryManager.submitClaim(pocHash, watcherId, commitmentHash);

    if (result.accepted) {
      return { accepted: true, commitmentHash };
    }
    return result;
  }

  /**
   * Reveal a bounty claim
   * @param {string} pocHash
   * @param {string} watcherId
   * @param {string} secret
   * @returns {{ valid: boolean, reason?: string }}
   */
  revealBountyClaim(pocHash, watcherId, secret) {
    return this.lotteryManager.revealClaim(pocHash, watcherId, secret);
  }

  /**
   * Run bounty lottery and award winner
   * @param {string} pocHash
   * @returns {{ winnerId: string | null, bounty: number, participants: number }}
   */
  awardBounty(pocHash) {
    const result = this.lotteryManager.runLottery(pocHash);

    if (result.winnerId) {
      // Record bounty earning
      if (!this.watcherEarnings.has(result.winnerId)) {
        this.watcherEarnings.set(result.winnerId, { itr: 0, bounties: 0 });
      }
      this.watcherEarnings.get(result.winnerId).bounties += result.bounty;

      if (this.onBountyAwarded) {
        this.onBountyAwarded(result.winnerId, result.bounty, pocHash);
      }
    }

    return result;
  }

  /**
   * Process all pending lotteries that are ready
   * @returns {Array<{ pocHash: string, winnerId: string | null, bounty: number }>}
   */
  processReadyLotteries() {
    const results = [];
    for (const lottery of this.lotteryManager.getPendingLotteries()) {
      if (!lottery.resolved && this.lotteryManager.getCurrentEpoch() >= lottery.lotteryEpoch) {
        const result = this.awardBounty(lottery.pocHash);
        results.push({ pocHash: lottery.pocHash, ...result });
      }
    }
    return results;
  }

  /**
   * Get watcher earnings summary
   * @param {string} watcherId
   * @returns {{ itr: number, bounties: number, total: number }}
   */
  getWatcherEarnings(watcherId) {
    const earnings = this.watcherEarnings.get(watcherId) || { itr: 0, bounties: 0 };
    return { ...earnings, total: earnings.itr + earnings.bounties };
  }

  /**
   * Get system statistics
   */
  getStats() {
    return {
      fees: this.feeManager.getStats(),
      pendingLotteries: this.lotteryManager.getPendingLotteries().length,
      resolvedLotteries: this.lotteryManager.resolved.length,
      watchersWithEarnings: this.watcherEarnings.size
    };
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// Export
// ══════════════════════════════════════════════════════════════════════════════

export default {
  TX_FEE_RATE,
  LEADER_FEE_RATE,
  MAX_LEADER_FEE,
  POC_CLAIM_WINDOW_MS,
  LOTTERY_EPOCH_DELAY,
  ZeroSumFeeManager,
  BountyLotteryManager,
  IncentiveManager
};
