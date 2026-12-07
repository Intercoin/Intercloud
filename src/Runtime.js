/**
 * Inter.Runtime — Phase-ordered execution engine
 *
 * Actions are processed through a strict sequence of phases:
 *
 *   1. WHEN      — Check preconditions and timing constraints
 *   2. VALIDATE  — Verify signatures, format, and structure
 *   3. PROPOSE   — Declare what will change (no side effects yet)
 *   4. REQUIRE   — Evaluate policy rules against state + proposal
 *   5. EMIT      — Propagate events to subscribed streams (wave)
 *
 * Commit happens automatically between REQUIRE and EMIT unless
 * a phase calls rollback(). There is no explicit COMMIT phase.
 *
 * This phased approach enables:
 *   - Deterministic replay (same inputs → same outputs)
 *   - Policy evaluation before state changes
 *   - Automatic commit (all-or-nothing via rollback)
 *   - Event-only coupling between streams (wave propagation)
 *
 * Key invariants:
 *   - WHEN phase is pure — no mutations, only reads
 *   - REQUIRE phase sees proposal but can't modify it
 *   - Commit is automatic — if REQUIRE passes, state changes apply
 *   - EMIT runs after commit — events reflect committed state
 */

import Hash from './Hash.js';
import Rules from './Rules.js';
import { Action } from './Action.js';

// ══════════════════════════════════════════════════════════════════════════════
// Execution Phases
// ══════════════════════════════════════════════════════════════════════════════

export const Phase = {
  WHEN: 'WHEN',
  VALIDATE: 'VALIDATE',
  PROPOSE: 'PROPOSE',
  REQUIRE: 'REQUIRE',
  EMIT: 'EMIT'
};

/**
 * Rollback signal — thrown to abort execution before commit
 */
export class RollbackError extends Error {
  constructor(reason, phase) {
    super(reason);
    this.name = 'RollbackError';
    this.phase = phase;
    this.isRollback = true;
  }
}

/**
 * Execution context passed through phases
 */
export class ExecutionContext {
  constructor(runtime, action, activity) {
    this.runtime = runtime;
    this.action = action;
    this.activity = activity;
    this.phase = null;

    // Phase outputs
    this.reads = {};           // WHEN phase: gathered data
    this.validated = false;    // VALIDATE phase: passed verification
    this.proposal = null;      // PROPOSE phase: proposed changes
    this.requireResults = [];  // REQUIRE phase: rule evaluations
    this.committed = false;    // Auto-commit: success flag
    this.events = [];          // EMIT phase: emitted events

    // Rollback tracking
    this.rolledBack = false;
    this.rollbackReason = null;
    this.rollbackPhase = null;

    // Error tracking
    this.error = null;
    this.failedPhase = null;
  }

  /**
   * Get current state (read-only snapshot)
   */
  get state() {
    return this.activity.state;
  }

  /**
   * Get action payload
   */
  get payload() {
    return this.action.payload;
  }

  /**
   * Get action type
   */
  get type() {
    return this.action.type;
  }

  /**
   * Store a read value (WHEN phase)
   */
  read(key, value) {
    if (this.phase !== Phase.WHEN) {
      throw new Error(`Inter.Runtime: read() only allowed in WHEN phase, current: ${this.phase}`);
    }
    this.reads[key] = value;
    return value;
  }

  /**
   * Set the proposal (PROPOSE phase)
   */
  setProposal(proposal) {
    if (this.phase !== Phase.PROPOSE) {
      throw new Error(`Inter.Runtime: setProposal() only allowed in PROPOSE phase`);
    }
    this.proposal = proposal;
  }

  /**
   * Abort execution and prevent commit
   * Can be called in WHEN, VALIDATE, PROPOSE, or REQUIRE phases
   */
  rollback(reason) {
    if (this.phase === Phase.EMIT) {
      throw new Error(`Inter.Runtime: rollback() not allowed in EMIT phase (already committed)`);
    }
    throw new RollbackError(reason, this.phase);
  }

  /**
   * Queue an event for the EMIT phase
   */
  emit(eventType, payload) {
    if (this.phase !== Phase.EMIT) {
      throw new Error(`Inter.Runtime: emit() only allowed in EMIT phase`);
    }
    this.events.push({ type: eventType, payload });
  }

  /**
   * Get execution summary
   */
  toSummary() {
    return {
      actionType: this.type,
      actionHash: this.action.hash(),
      phase: this.phase,
      validated: this.validated,
      committed: this.committed,
      rolledBack: this.rolledBack,
      rollbackReason: this.rollbackReason,
      rollbackPhase: this.rollbackPhase,
      error: this.error ? this.error.message : null,
      failedPhase: this.failedPhase,
      requireResults: this.requireResults,
      eventCount: this.events.length
    };
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// Handler Registry — action type → phase handlers
// ══════════════════════════════════════════════════════════════════════════════

/**
 * Action handler definition
 * @typedef {Object} ActionHandler
 * @property {Function} when - (ctx) => void — check preconditions
 * @property {Function} validate - (ctx) => boolean — verify structure
 * @property {Function} propose - (ctx) => Object — compute state changes
 * @property {Function} require - (ctx) => void — evaluate policies (can rollback)
 * @property {Function} commit - (ctx, state) => Object — apply changes, return new state
 * @property {Function} emit - (ctx) => void — emit events
 */

/**
 * Create a handler definition
 */
export function defineHandler(opts) {
  return {
    when: opts.when || (() => {}),
    validate: opts.validate || (() => true),
    propose: opts.propose || ((ctx) => ctx.payload),
    require: opts.require || (() => {}),
    commit: opts.commit || defaultCommit,
    emit: opts.emit || (() => {})
  };
}

/**
 * Default commit: merge proposal into state
 */
function defaultCommit(ctx, state) {
  if (!ctx.proposal) return state;

  if (ctx.type === 'set' || ctx.type === 'update') {
    return { ...state, ...ctx.proposal };
  }

  if (ctx.type === 'delete') {
    const newState = { ...state };
    for (const key of Object.keys(ctx.proposal)) {
      delete newState[key];
    }
    return newState;
  }

  // Default: store in _actions log
  return {
    ...state,
    _actions: [...(state._actions || []), { type: ctx.type, payload: ctx.proposal }]
  };
}

// ══════════════════════════════════════════════════════════════════════════════
// Runtime Engine
// ══════════════════════════════════════════════════════════════════════════════

export class Runtime {
  constructor(opts = {}) {
    this.handlers = new Map();
    this.requirements = [];  // REQUIRE phase rules
    this.middleware = {
      [Phase.WHEN]: [],
      [Phase.VALIDATE]: [],
      [Phase.PROPOSE]: [],
      [Phase.REQUIRE]: [],
      [Phase.EMIT]: []
    };

    // Event bus for cross-stream communication (wave propagation)
    this.eventBus = opts.eventBus || null;

    // Execution hooks
    this.onExecute = opts.onExecute || null;
    this.onCommit = opts.onCommit || null;
    this.onRollback = opts.onRollback || null;
    this.onError = opts.onError || null;
  }

  /**
   * Register a handler for an action type
   * @param {string} type - Action type
   * @param {ActionHandler} handler - Handler definition
   */
  register(type, handler) {
    this.handlers.set(type, defineHandler(handler));
    return this;
  }

  /**
   * Register a REQUIRE rule (policy)
   * @param {string} name - Rule name
   * @param {string} rule - Rules expression
   * @param {Object} opts - Options (message, severity)
   */
  require(name, rule, opts = {}) {
    this.requirements.push({
      name,
      rule: Rules.compile(rule),
      message: opts.message || `Requirement '${name}' not satisfied`,
      severity: opts.severity || 'error',  // 'error' | 'warning'
      appliesTo: opts.appliesTo || null    // null = all types, or array of types
    });
    return this;
  }

  /**
   * Add middleware for a phase
   * @param {string} phase - Phase name
   * @param {Function} fn - (ctx) => void
   */
  use(phase, fn) {
    if (!this.middleware[phase]) {
      throw new Error(`Inter.Runtime: unknown phase '${phase}'`);
    }
    this.middleware[phase].push(fn);
    return this;
  }

  /**
   * Execute an action against an activity (stream)
   * @param {Action} action
   * @param {Activity} activity
   * @returns {Promise<ExecutionContext>}
   */
  async execute(action, activity) {
    const ctx = new ExecutionContext(this, action, activity);

    try {
      // Get handler for this action type
      const handler = this.handlers.get(action.type) || defineHandler({});

      // ─── Phase 1: WHEN ───
      ctx.phase = Phase.WHEN;
      await this.runMiddleware(Phase.WHEN, ctx);
      await handler.when(ctx);

      // ─── Phase 2: VALIDATE ───
      ctx.phase = Phase.VALIDATE;
      await this.runMiddleware(Phase.VALIDATE, ctx);
      ctx.validated = await handler.validate(ctx);

      if (!ctx.validated) {
        ctx.rollback('Validation failed');
      }

      // ─── Phase 3: PROPOSE ───
      ctx.phase = Phase.PROPOSE;
      await this.runMiddleware(Phase.PROPOSE, ctx);
      ctx.proposal = await handler.propose(ctx);

      // ─── Phase 4: REQUIRE ───
      ctx.phase = Phase.REQUIRE;
      await this.runMiddleware(Phase.REQUIRE, ctx);

      // Evaluate registered requirements
      const requireResult = this.evaluateRequirements(ctx);
      if (!requireResult.satisfied) {
        ctx.rollback(requireResult.message);
      }

      // Run handler's require phase (can call ctx.rollback)
      await handler.require(ctx);

      // ─── AUTO-COMMIT ───
      // If we reach here, no rollback was called — commit automatically
      const newState = await handler.commit(ctx, activity.state);

      // Append action to activity
      const appendResult = activity.append(action);
      if (!appendResult.success) {
        throw new Error(appendResult.error);
      }

      // Update state
      activity.state = newState;
      ctx.committed = true;

      if (this.onCommit) this.onCommit(ctx);

      // ─── Phase 5: EMIT ───
      ctx.phase = Phase.EMIT;
      await this.runMiddleware(Phase.EMIT, ctx);
      await handler.emit(ctx);

      // Dispatch events (wave propagation)
      this.dispatchEvents(ctx);

      if (this.onExecute) this.onExecute(ctx);

    } catch (err) {
      if (err.isRollback) {
        // Rollback was called — no commit, no error
        ctx.rolledBack = true;
        ctx.rollbackReason = err.message;
        ctx.rollbackPhase = err.phase;
        if (this.onRollback) this.onRollback(ctx);
      } else {
        // Actual error
        ctx.error = err;
        ctx.failedPhase = ctx.phase;
        if (this.onError) this.onError(ctx);
      }
    }

    return ctx;
  }

  /**
   * Run middleware for a phase
   */
  async runMiddleware(phase, ctx) {
    for (const fn of this.middleware[phase]) {
      await fn(ctx);
    }
  }

  /**
   * Evaluate all applicable REQUIRE rules
   */
  evaluateRequirements(ctx) {
    const results = [];
    let satisfied = true;
    let message = null;

    // Build context for rule evaluation
    const ruleCtx = {
      state: ctx.state,
      action: ctx.action,
      payload: ctx.payload,
      type: ctx.type,
      reads: ctx.reads,
      proposal: ctx.proposal,
      prev: ctx.activity.headHash
    };

    for (const req of this.requirements) {
      // Check if requirement applies to this action type
      if (req.appliesTo && !req.appliesTo.includes(ctx.type)) {
        continue;
      }

      try {
        const passed = req.rule.evaluate(ruleCtx);
        results.push({
          name: req.name,
          passed: Boolean(passed),
          severity: req.severity
        });

        if (!passed && req.severity === 'error') {
          satisfied = false;
          message = req.message;
        }
      } catch (err) {
        results.push({
          name: req.name,
          passed: false,
          error: err.message,
          severity: req.severity
        });

        if (req.severity === 'error') {
          satisfied = false;
          message = `Requirement '${req.name}' error: ${err.message}`;
        }
      }
    }

    ctx.requireResults = results;
    return { satisfied, message, results };
  }

  /**
   * Dispatch events from EMIT phase (wave propagation)
   */
  dispatchEvents(ctx) {
    for (const event of ctx.events) {
      // Emit on the activity's event handlers
      ctx.activity.emit(event.type, event.payload);

      // Emit on the runtime's event bus (cross-stream)
      if (this.eventBus) {
        this.eventBus.emit(event.type, {
          source: ctx.activity.id,
          payload: event.payload,
          actionHash: ctx.action.hash()
        });
      }
    }
  }

  /**
   * Create and execute an action in one call
   * @param {Activity} activity
   * @param {string} type
   * @param {Object} payload
   * @param {Uint8Array} secret - Optional: sign the action
   * @param {string} format - Signature format
   * @returns {Promise<ExecutionContext>}
   */
  async dispatch(activity, type, payload, secret = null, format = 'ES256') {
    // Create action chained to current head
    const action = activity.headIndex >= 0
      ? Action.after(activity.actions[activity.headIndex], type, payload)
      : Action.genesis(type, payload);

    // Sign if secret provided
    if (secret) {
      const Crypto = (await import('./Crypto.js')).default;
      await action.sign(secret, format);
    }

    // Execute
    return this.execute(action, activity);
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// Event Bus — cross-stream wave propagation
// ══════════════════════════════════════════════════════════════════════════════

export class EventBus {
  constructor() {
    this.handlers = new Map();
    this.subscriptions = new Map();  // streamId -> Set of event types
  }

  /**
   * Subscribe to an event type
   * @param {string} eventType
   * @param {Function} handler - (event) => void
   * @returns {Function} Unsubscribe function
   */
  on(eventType, handler) {
    if (!this.handlers.has(eventType)) {
      this.handlers.set(eventType, new Set());
    }
    this.handlers.get(eventType).add(handler);

    return () => {
      this.handlers.get(eventType).delete(handler);
    };
  }

  /**
   * Subscribe once
   */
  once(eventType, handler) {
    const unsubscribe = this.on(eventType, (event) => {
      unsubscribe();
      handler(event);
    });
    return unsubscribe;
  }

  /**
   * Emit an event (wave)
   * @param {string} eventType
   * @param {Object} event
   */
  emit(eventType, event) {
    const handlers = this.handlers.get(eventType);
    if (handlers) {
      for (const handler of handlers) {
        try {
          handler(event);
        } catch (err) {
          console.error(`EventBus: handler error for '${eventType}':`, err);
        }
      }
    }

    // Also emit to wildcard handlers
    const wildcardHandlers = this.handlers.get('*');
    if (wildcardHandlers) {
      for (const handler of wildcardHandlers) {
        try {
          handler({ type: eventType, ...event });
        } catch (err) {
          console.error('EventBus: wildcard handler error:', err);
        }
      }
    }
  }

  /**
   * Remove all handlers for an event type
   */
  off(eventType) {
    this.handlers.delete(eventType);
  }

  /**
   * Clear all handlers
   */
  clear() {
    this.handlers.clear();
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// Built-in Handlers
// ══════════════════════════════════════════════════════════════════════════════

/**
 * Standard handlers for common action types
 */
export const StandardHandlers = {
  /**
   * Set/update state fields
   */
  set: defineHandler({
    propose: (ctx) => ctx.payload,
    commit: (ctx, state) => ({ ...state, ...ctx.proposal })
  }),

  /**
   * Delete state fields
   */
  delete: defineHandler({
    propose: (ctx) => ctx.payload,
    commit: (ctx, state) => {
      const newState = { ...state };
      for (const key of Object.keys(ctx.proposal)) {
        delete newState[key];
      }
      return newState;
    }
  }),

  /**
   * Increment a numeric field
   */
  increment: defineHandler({
    when: (ctx) => {
      const field = ctx.payload.field;
      ctx.read('currentValue', ctx.state[field] || 0);
    },
    propose: (ctx) => ({
      field: ctx.payload.field,
      by: ctx.payload.by || 1,
      newValue: ctx.reads.currentValue + (ctx.payload.by || 1)
    }),
    commit: (ctx, state) => ({
      ...state,
      [ctx.proposal.field]: ctx.proposal.newValue
    })
  }),

  /**
   * Decrement a numeric field
   */
  decrement: defineHandler({
    when: (ctx) => {
      const field = ctx.payload.field;
      ctx.read('currentValue', ctx.state[field] || 0);
    },
    propose: (ctx) => ({
      field: ctx.payload.field,
      by: ctx.payload.by || 1,
      newValue: ctx.reads.currentValue - (ctx.payload.by || 1)
    }),
    commit: (ctx, state) => ({
      ...state,
      [ctx.proposal.field]: ctx.proposal.newValue
    })
  }),

  /**
   * Push to an array field
   */
  push: defineHandler({
    when: (ctx) => {
      const field = ctx.payload.field;
      ctx.read('currentArray', ctx.state[field] || []);
    },
    propose: (ctx) => ({
      field: ctx.payload.field,
      value: ctx.payload.value,
      newArray: [...ctx.reads.currentArray, ctx.payload.value]
    }),
    commit: (ctx, state) => ({
      ...state,
      [ctx.proposal.field]: ctx.proposal.newArray
    })
  }),

  /**
   * Remove from an array field
   */
  pull: defineHandler({
    when: (ctx) => {
      const field = ctx.payload.field;
      ctx.read('currentArray', ctx.state[field] || []);
    },
    propose: (ctx) => ({
      field: ctx.payload.field,
      value: ctx.payload.value,
      newArray: ctx.reads.currentArray.filter(x => x !== ctx.payload.value)
    }),
    commit: (ctx, state) => ({
      ...state,
      [ctx.proposal.field]: ctx.proposal.newArray
    })
  }),

  /**
   * Transfer value between accounts
   */
  transfer: defineHandler({
    when: (ctx) => {
      const { from, to } = ctx.payload;
      ctx.read('fromBalance', (ctx.state.balances || {})[from] || 0);
      ctx.read('toBalance', (ctx.state.balances || {})[to] || 0);
    },
    propose: (ctx) => ({
      from: ctx.payload.from,
      to: ctx.payload.to,
      amount: ctx.payload.amount,
      newFromBalance: ctx.reads.fromBalance - ctx.payload.amount,
      newToBalance: ctx.reads.toBalance + ctx.payload.amount
    }),
    commit: (ctx, state) => ({
      ...state,
      balances: {
        ...(state.balances || {}),
        [ctx.proposal.from]: ctx.proposal.newFromBalance,
        [ctx.proposal.to]: ctx.proposal.newToBalance
      }
    }),
    emit: (ctx) => {
      ctx.emit('transfer', {
        from: ctx.proposal.from,
        to: ctx.proposal.to,
        amount: ctx.proposal.amount
      });
    }
  })
};

/**
 * Register all standard handlers on a runtime
 */
export function registerStandardHandlers(runtime) {
  for (const [type, handler] of Object.entries(StandardHandlers)) {
    runtime.register(type, handler);
  }
  return runtime;
}

// ══════════════════════════════════════════════════════════════════════════════
// Default Export
// ══════════════════════════════════════════════════════════════════════════════

export default {
  Phase,
  RollbackError,
  ExecutionContext,
  Runtime,
  EventBus,
  defineHandler,
  StandardHandlers,
  registerStandardHandlers
};
