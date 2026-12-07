/**
 * Inter.Policy — Write-queue evaluation and authorization
 *
 * Policies are themselves RULES that evaluate the complete write queue
 * before commit. They can:
 *
 *   - APPROVE: Allow the write queue to commit
 *   - REJECT: Block the commit with a reason
 *   - CONSTRAIN: Modify the proposal (e.g., cap amounts)
 *   - HOLD: Require additional signatures before commit
 *
 * Policies enable:
 *   - Rate limiting (max N actions per period)
 *   - Multi-sig requirements (M-of-N approvals)
 *   - Fraud detection (risk scoring)
 *   - Spending limits (daily/weekly caps)
 *   - Allowlists/blocklists
 *   - Time-based restrictions
 *
 * Key invariants:
 *   - Policies see the complete proposal but cannot modify state directly
 *   - CONSTRAIN modifications must still satisfy all policies
 *   - HELD proposals persist until signatures are collected or timeout
 */

import Rules from './Rules.js';
import Hash from './Hash.js';

// ══════════════════════════════════════════════════════════════════════════════
// Policy Result Types
// ══════════════════════════════════════════════════════════════════════════════

export const PolicyDecision = {
  APPROVED: 'approved',
  REJECTED: 'rejected',
  CONSTRAINED: 'constrained',
  HELD: 'held'
};

/**
 * @typedef {Object} PolicyResult
 * @property {'approved'|'rejected'|'constrained'|'held'} decision
 * @property {string} [reason] - For rejected
 * @property {Object} [modifications] - For constrained
 * @property {string[]} [awaiting] - For held (required signers)
 * @property {number} [timeout] - For held (ms until auto-reject)
 */

/**
 * Create an approval result
 */
export function approved() {
  return { decision: PolicyDecision.APPROVED };
}

/**
 * Create a rejection result
 */
export function rejected(reason) {
  return { decision: PolicyDecision.REJECTED, reason };
}

/**
 * Create a constrained result (modify the proposal)
 */
export function constrained(modifications) {
  return { decision: PolicyDecision.CONSTRAINED, modifications };
}

/**
 * Create a held result (awaiting signatures)
 */
export function held(awaiting, timeout = 86400000) {
  return { decision: PolicyDecision.HELD, awaiting, timeout };
}

// ══════════════════════════════════════════════════════════════════════════════
// Policy Class
// ══════════════════════════════════════════════════════════════════════════════

/**
 * A policy that evaluates write proposals
 */
export class Policy {
  /**
   * @param {string} name - Policy identifier
   * @param {Object} opts - Policy options
   * @param {Function} opts.evaluate - (ctx) => PolicyResult
   * @param {string[]} [opts.appliesTo] - Action types this applies to (null = all)
   * @param {number} [opts.priority] - Evaluation order (lower = first)
   * @param {boolean} [opts.required] - If true, rejection blocks commit
   */
  constructor(name, opts = {}) {
    this.name = name;
    this.evaluateFn = opts.evaluate || (() => approved());
    this.appliesTo = opts.appliesTo || null;
    this.priority = opts.priority ?? 100;
    this.required = opts.required !== false;
    this.metadata = opts.metadata || {};
  }

  /**
   * Check if this policy applies to a given action type
   */
  applies(actionType) {
    if (!this.appliesTo) return true;
    return this.appliesTo.includes(actionType);
  }

  /**
   * Evaluate the policy against a context
   * @param {Object} ctx - Evaluation context
   * @returns {PolicyResult}
   */
  evaluate(ctx) {
    try {
      return this.evaluateFn(ctx);
    } catch (err) {
      return rejected(`Policy '${this.name}' error: ${err.message}`);
    }
  }

  /**
   * Create a policy from a Rules expression
   */
  static fromRule(name, ruleExpr, opts = {}) {
    const rule = Rules.compile(ruleExpr);
    return new Policy(name, {
      ...opts,
      evaluate: (ctx) => {
        const result = rule.evaluate(ctx);
        if (result === true || result === 1) {
          return approved();
        } else if (result === false || result === 0) {
          return rejected(opts.message || `Rule '${name}' not satisfied`);
        } else if (typeof result === 'string') {
          return rejected(result);
        } else if (typeof result === 'object' && result !== null) {
          // Rule returned a policy result directly
          return result;
        }
        return rejected(`Rule '${name}' returned unexpected value: ${result}`);
      }
    });
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// Policy Evaluator
// ══════════════════════════════════════════════════════════════════════════════

/**
 * Evaluates multiple policies against a proposal
 */
export class PolicyEvaluator {
  constructor() {
    this.policies = [];
    this.holdStore = new Map();  // proposalHash -> HeldProposal
  }

  /**
   * Add a policy
   */
  add(policy) {
    this.policies.push(policy);
    // Keep sorted by priority
    this.policies.sort((a, b) => a.priority - b.priority);
    return this;
  }

  /**
   * Remove a policy by name
   */
  remove(name) {
    this.policies = this.policies.filter(p => p.name !== name);
    return this;
  }

  /**
   * Get a policy by name
   */
  get(name) {
    return this.policies.find(p => p.name === name);
  }

  /**
   * Evaluate all applicable policies
   * @param {Object} ctx - Evaluation context
   * @returns {Object} - { decision, results, modifications, awaiting, reason }
   */
  evaluate(ctx) {
    const results = [];
    let finalDecision = PolicyDecision.APPROVED;
    let finalReason = null;
    let allModifications = {};
    let allAwaiting = [];
    let maxTimeout = 0;

    // Check if this is a held proposal being completed
    const proposalHash = Hash.hash(ctx.proposal || {});
    const heldProposal = this.holdStore.get(proposalHash);
    if (heldProposal) {
      // Check if all required signatures are present
      const signedBy = ctx.signatures ? Object.keys(ctx.signatures) : [];
      const stillAwaiting = heldProposal.awaiting.filter(s => !signedBy.includes(s));

      if (stillAwaiting.length === 0) {
        // All signatures collected — release hold
        this.holdStore.delete(proposalHash);
        ctx.wasHeld = true;
      } else {
        // Still waiting
        return {
          decision: PolicyDecision.HELD,
          results: [{ policy: 'hold-check', result: { decision: PolicyDecision.HELD, awaiting: stillAwaiting } }],
          awaiting: stillAwaiting,
          timeout: heldProposal.timeout - (Date.now() - heldProposal.heldAt)
        };
      }
    }

    // Evaluate each policy in priority order
    for (const policy of this.policies) {
      // Skip if doesn't apply to this action type
      if (!policy.applies(ctx.type)) {
        continue;
      }

      const result = policy.evaluate(ctx);
      results.push({ policy: policy.name, result, required: policy.required });

      switch (result.decision) {
        case PolicyDecision.REJECTED:
          if (policy.required) {
            finalDecision = PolicyDecision.REJECTED;
            finalReason = result.reason;
            // Short-circuit on required rejection
            return { decision: finalDecision, results, reason: finalReason };
          }
          break;

        case PolicyDecision.CONSTRAINED:
          if (result.modifications) {
            allModifications = { ...allModifications, ...result.modifications };
            if (finalDecision === PolicyDecision.APPROVED) {
              finalDecision = PolicyDecision.CONSTRAINED;
            }
          }
          break;

        case PolicyDecision.HELD:
          if (result.awaiting && result.awaiting.length > 0) {
            allAwaiting = [...new Set([...allAwaiting, ...result.awaiting])];
            maxTimeout = Math.max(maxTimeout, result.timeout || 86400000);
            if (finalDecision !== PolicyDecision.REJECTED) {
              finalDecision = PolicyDecision.HELD;
            }
          }
          break;

        // APPROVED: continue to next policy
      }
    }

    // If held, store the proposal
    if (finalDecision === PolicyDecision.HELD) {
      this.holdStore.set(proposalHash, {
        proposal: ctx.proposal,
        awaiting: allAwaiting,
        timeout: maxTimeout,
        heldAt: Date.now()
      });
    }

    const response = { decision: finalDecision, results };
    if (finalDecision === PolicyDecision.REJECTED) {
      response.reason = finalReason;
    }
    if (finalDecision === PolicyDecision.CONSTRAINED) {
      response.modifications = allModifications;
    }
    if (finalDecision === PolicyDecision.HELD) {
      response.awaiting = allAwaiting;
      response.timeout = maxTimeout;
    }

    return response;
  }

  /**
   * Clean up expired held proposals
   */
  cleanupExpired() {
    const now = Date.now();
    for (const [hash, held] of this.holdStore) {
      if (now - held.heldAt > held.timeout) {
        this.holdStore.delete(hash);
      }
    }
  }

  /**
   * Get held proposal by hash
   */
  getHeld(proposalHash) {
    return this.holdStore.get(proposalHash);
  }

  /**
   * List all held proposals
   */
  listHeld() {
    return Array.from(this.holdStore.entries()).map(([hash, held]) => ({
      hash,
      ...held,
      remainingTime: held.timeout - (Date.now() - held.heldAt)
    }));
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// Built-in Policies
// ══════════════════════════════════════════════════════════════════════════════

/**
 * Rate limiting policy
 * @param {string} name - Policy name
 * @param {Object} opts - { maxActions, windowMs, perField }
 */
export function rateLimitPolicy(name, opts = {}) {
  const maxActions = opts.maxActions || 100;
  const windowMs = opts.windowMs || 3600000;  // 1 hour
  const perField = opts.perField || null;  // e.g., 'from' for per-sender limits

  // Track action counts per window
  const windows = new Map();

  return new Policy(name, {
    priority: opts.priority ?? 10,
    appliesTo: opts.appliesTo,
    evaluate: (ctx) => {
      const now = Date.now();
      const windowStart = now - windowMs;

      // Get key (global or per-field)
      const key = perField && ctx.payload ? ctx.payload[perField] : '_global';

      // Get or create window tracker
      if (!windows.has(key)) {
        windows.set(key, []);
      }
      const actions = windows.get(key);

      // Remove expired entries
      while (actions.length > 0 && actions[0] < windowStart) {
        actions.shift();
      }

      // Check limit
      if (actions.length >= maxActions) {
        return rejected(`Rate limit exceeded: max ${maxActions} actions per ${windowMs / 1000}s`);
      }

      // Record this action
      actions.push(now);

      return approved();
    }
  });
}

/**
 * Multi-signature policy (M-of-N)
 * @param {string} name - Policy name
 * @param {Object} opts - { required, signers, timeout }
 */
export function multiSigPolicy(name, opts = {}) {
  const required = opts.required || 2;
  const signers = opts.signers || [];  // Array of allowed signer IDs
  const timeout = opts.timeout || 86400000;  // 24 hours

  return new Policy(name, {
    priority: opts.priority ?? 50,
    appliesTo: opts.appliesTo,
    evaluate: (ctx) => {
      // Count valid signatures
      const signatures = ctx.signatures || {};
      const validSigners = Object.keys(signatures).filter(s =>
        signers.length === 0 || signers.includes(s)
      );

      if (validSigners.length >= required) {
        return approved();
      }

      // Need more signatures — hold
      const needed = required - validSigners.length;
      const awaiting = signers.length > 0
        ? signers.filter(s => !validSigners.includes(s)).slice(0, needed)
        : [`${needed} more signer(s)`];

      return held(awaiting, timeout);
    }
  });
}

/**
 * Spending limit policy
 * @param {string} name - Policy name
 * @param {Object} opts - { maxAmount, windowMs, field }
 */
export function spendingLimitPolicy(name, opts = {}) {
  const maxAmount = opts.maxAmount || 1000;
  const windowMs = opts.windowMs || 86400000;  // 24 hours
  const field = opts.field || 'amount';

  // Track spending per window
  const spending = new Map();

  return new Policy(name, {
    priority: opts.priority ?? 20,
    appliesTo: opts.appliesTo,
    evaluate: (ctx) => {
      const now = Date.now();
      const windowStart = now - windowMs;
      const amount = ctx.proposal?.[field] || ctx.payload?.[field] || 0;

      // Get key
      const key = ctx.payload?.from || '_global';

      // Get or create spending tracker
      if (!spending.has(key)) {
        spending.set(key, []);
      }
      const entries = spending.get(key);

      // Remove expired entries
      while (entries.length > 0 && entries[0].time < windowStart) {
        entries.shift();
      }

      // Calculate current total
      const currentTotal = entries.reduce((sum, e) => sum + e.amount, 0);

      if (currentTotal + amount > maxAmount) {
        const remaining = maxAmount - currentTotal;
        if (remaining > 0 && opts.allowPartial) {
          // Constrain to remaining limit
          return constrained({ [field]: remaining });
        }
        return rejected(
          `Spending limit exceeded: ${currentTotal + amount} > ${maxAmount} ` +
          `(remaining: ${remaining})`
        );
      }

      // Record this spend
      entries.push({ time: now, amount });

      return approved();
    }
  });
}

/**
 * Balance check policy
 * @param {string} name - Policy name
 * @param {Object} opts - { balanceField, amountField }
 */
export function balancePolicy(name, opts = {}) {
  const balanceField = opts.balanceField || 'balances';
  const amountField = opts.amountField || 'amount';
  const fromField = opts.fromField || 'from';

  return new Policy(name, {
    priority: opts.priority ?? 5,
    appliesTo: opts.appliesTo || ['transfer'],
    evaluate: (ctx) => {
      const from = ctx.payload?.[fromField];
      const amount = ctx.payload?.[amountField] || 0;
      const balances = ctx.state?.[balanceField] || {};
      const balance = balances[from] || 0;

      if (amount <= 0) {
        return rejected('Amount must be positive');
      }

      if (balance < amount) {
        return rejected(`Insufficient balance: ${balance} < ${amount}`);
      }

      return approved();
    }
  });
}

/**
 * Time-window policy (allow actions only during certain hours)
 * @param {string} name - Policy name
 * @param {Object} opts - { startHour, endHour, timezone, days }
 */
export function timeWindowPolicy(name, opts = {}) {
  const startHour = opts.startHour ?? 9;
  const endHour = opts.endHour ?? 17;
  const days = opts.days || [1, 2, 3, 4, 5];  // Mon-Fri

  return new Policy(name, {
    priority: opts.priority ?? 15,
    appliesTo: opts.appliesTo,
    evaluate: (ctx) => {
      const now = new Date();
      const hour = now.getHours();
      const day = now.getDay();

      if (!days.includes(day)) {
        return rejected(`Action not allowed on day ${day}`);
      }

      if (hour < startHour || hour >= endHour) {
        return rejected(`Action only allowed ${startHour}:00-${endHour}:00`);
      }

      return approved();
    }
  });
}

/**
 * Allowlist policy
 * @param {string} name - Policy name
 * @param {Object} opts - { field, allowed }
 */
export function allowlistPolicy(name, opts = {}) {
  const field = opts.field || 'to';
  const allowed = new Set(opts.allowed || []);

  return new Policy(name, {
    priority: opts.priority ?? 25,
    appliesTo: opts.appliesTo,
    evaluate: (ctx) => {
      const value = ctx.payload?.[field];
      if (!value || allowed.has(value)) {
        return approved();
      }
      return rejected(`${field} '${value}' not in allowlist`);
    }
  });
}

/**
 * Blocklist policy
 * @param {string} name - Policy name
 * @param {Object} opts - { field, blocked }
 */
export function blocklistPolicy(name, opts = {}) {
  const field = opts.field || 'to';
  const blocked = new Set(opts.blocked || []);

  return new Policy(name, {
    priority: opts.priority ?? 25,
    appliesTo: opts.appliesTo,
    evaluate: (ctx) => {
      const value = ctx.payload?.[field];
      if (value && blocked.has(value)) {
        return rejected(`${field} '${value}' is blocked`);
      }
      return approved();
    }
  });
}

/**
 * Cooldown policy (minimum time between actions)
 * @param {string} name - Policy name
 * @param {Object} opts - { cooldownMs, perField }
 */
export function cooldownPolicy(name, opts = {}) {
  const cooldownMs = opts.cooldownMs || 60000;  // 1 minute
  const perField = opts.perField || null;

  const lastAction = new Map();

  return new Policy(name, {
    priority: opts.priority ?? 12,
    appliesTo: opts.appliesTo,
    evaluate: (ctx) => {
      const now = Date.now();
      const key = perField && ctx.payload ? ctx.payload[perField] : '_global';

      const last = lastAction.get(key) || 0;
      const elapsed = now - last;

      if (elapsed < cooldownMs) {
        const remaining = Math.ceil((cooldownMs - elapsed) / 1000);
        return rejected(`Cooldown: wait ${remaining}s`);
      }

      lastAction.set(key, now);
      return approved();
    }
  });
}

// ══════════════════════════════════════════════════════════════════════════════
// Default Export
// ══════════════════════════════════════════════════════════════════════════════

export default {
  Policy,
  PolicyEvaluator,
  PolicyDecision,
  approved,
  rejected,
  constrained,
  held,
  // Built-in policies
  rateLimitPolicy,
  multiSigPolicy,
  spendingLimitPolicy,
  balancePolicy,
  timeWindowPolicy,
  allowlistPolicy,
  blocklistPolicy,
  cooldownPolicy
};
