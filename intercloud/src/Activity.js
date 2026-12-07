/**
 * Inter.Activity — Append-only hash-chained log (stream)
 *
 * An Activity is an isolated state machine that:
 *   - Maintains an append-only log of Actions
 *   - Derives state deterministically from the action log
 *   - Links each action via prev hash (hash chain)
 *   - Guarantees no forks (conflicting actions with same prev)
 *   - Communicates with other Activities only via events (event-only coupling)
 *
 * Key invariants:
 *   1. action[n].prev === action[n-1].hash() for all n > 0
 *   2. State is a pure function of the action sequence
 *   3. No action can be modified or removed once appended
 *   4. Fork detection: two actions claiming same prev = proof of corruption
 */

import Hash from './Hash.js';
import { Action } from './Action.js';

export class Activity {
  /**
   * Create a new Activity
   * @param {Object} opts
   * @param {string} opts.id - Unique identifier
   * @param {Object} opts.initialState - Initial state before any actions
   * @param {Function} opts.reducer - State reducer: (state, action) => newState
   * @param {Function} opts.validator - Action validator: (action, state) => boolean
   */
  constructor(opts = {}) {
    this.id = opts.id || Hash.hash({ random: Math.random(), ts: Date.now() });
    this.actions = [];
    this.state = opts.initialState || {};
    this.initialState = JSON.parse(JSON.stringify(opts.initialState || {}));
    this.reducer = opts.reducer || defaultReducer;
    this.validator = opts.validator || (() => true);
    this.headHash = null;
    this.headIndex = -1;

    // Fork detection: map prev hash -> action hash
    this._prevMap = new Map();

    // Subscriptions: other activities that receive our events
    this._subscriptions = new Set();

    // Event handlers: functions called when events are emitted
    this._eventHandlers = [];
  }

  /**
   * Get the current head (latest action)
   * @returns {{hash: string|null, index: number}}
   */
  getHead() {
    return {
      hash: this.headHash,
      index: this.headIndex
    };
  }

  /**
   * Get action by index
   * @param {number} index
   * @returns {Action|null}
   */
  getAction(index) {
    return this.actions[index] || null;
  }

  /**
   * Get action by hash
   * @param {string} hash
   * @returns {Action|null}
   */
  getActionByHash(hash) {
    return this.actions.find(a => a.hash() === hash) || null;
  }

  /**
   * Append a new action to the log
   * @param {Action} action
   * @returns {{success: boolean, error?: string, fork?: {existing: string, new: string}}}
   */
  append(action) {
    // Verify chain link
    const expectedPrev = this.headHash;
    if (action.prev !== expectedPrev) {
      return {
        success: false,
        error: `Chain break: expected prev=${expectedPrev}, got prev=${action.prev}`
      };
    }

    // Fork detection: check if prev was already claimed
    if (action.prev !== null && this._prevMap.has(action.prev)) {
      const existingHash = this._prevMap.get(action.prev);
      const newHash = action.hash();
      if (existingHash !== newHash) {
        return {
          success: false,
          error: 'Fork detected: two actions claim same prev',
          fork: {
            existing: existingHash,
            new: newHash
          }
        };
      }
    }

    // Validate action against current state
    if (!this.validator(action, this.state)) {
      return {
        success: false,
        error: 'Action validation failed'
      };
    }

    // Apply action to state
    const newState = this.reducer(this.state, action);

    // Update activity
    this.actions.push(action);
    this.state = newState;
    this.headHash = action.hash();
    this.headIndex = this.actions.length - 1;

    // Track prev -> hash mapping for fork detection
    if (action.prev !== null) {
      this._prevMap.set(action.prev, action.hash());
    }

    return { success: true };
  }

  /**
   * Create and append a new action
   * @param {string} type
   * @param {Object} payload
   * @param {Uint8Array} secret - Optional: sign the action
   * @param {string} format - Signature format
   * @returns {Promise<{success: boolean, action?: Action, error?: string}>}
   */
  async createAction(type, payload, secret = null, format = 'ES256') {
    const action = this.headIndex >= 0
      ? Action.after(this.actions[this.headIndex], type, payload)
      : Action.genesis(type, payload);

    if (secret) {
      await action.sign(secret, format);
    }

    const result = this.append(action);
    if (result.success) {
      return { success: true, action };
    }
    return result;
  }

  /**
   * Verify the entire hash chain
   * @returns {{valid: boolean, error?: string, brokenAt?: number}}
   */
  verifyChain() {
    for (let i = 0; i < this.actions.length; i++) {
      const action = this.actions[i];
      const prevAction = i > 0 ? this.actions[i - 1] : null;

      if (!action.verifyChain(prevAction)) {
        return {
          valid: false,
          error: `Chain broken at index ${i}`,
          brokenAt: i
        };
      }
    }
    return { valid: true };
  }

  /**
   * Verify all signatures on all actions
   * @param {Object} policy
   * @returns {Promise<{valid: boolean, invalidAt?: number[]}>}
   */
  async verifySignatures(policy = {}) {
    const invalid = [];

    for (let i = 0; i < this.actions.length; i++) {
      const valid = await this.actions[i].verify(policy);
      if (!valid) {
        invalid.push(i);
      }
    }

    return {
      valid: invalid.length === 0,
      invalidAt: invalid.length > 0 ? invalid : undefined
    };
  }

  /**
   * Recompute state from action log
   * @returns {Object} Recomputed state
   */
  deriveState() {
    let state = JSON.parse(JSON.stringify(this.initialState));
    for (const action of this.actions) {
      state = this.reducer(state, action);
    }
    return state;
  }

  /**
   * Verify state matches derived state
   * @returns {boolean}
   */
  verifyState() {
    const derived = this.deriveState();
    return Hash.equals(this.state, derived);
  }

  /**
   * Subscribe another activity to receive events
   * @param {string} activityId
   */
  subscribe(activityId) {
    this._subscriptions.add(activityId);
  }

  /**
   * Unsubscribe an activity
   * @param {string} activityId
   */
  unsubscribe(activityId) {
    this._subscriptions.delete(activityId);
  }

  /**
   * Add event handler (universal - receives all events)
   * @param {Function} handler - (eventType, payload, activity) => void
   */
  onEvent(handler) {
    this._eventHandlers.push(handler);
  }

  /**
   * Add typed event listener (event-emitter style)
   * @param {string} eventType - Event type to listen for ('*' for all)
   * @param {Function} handler - (eventData) => void
   */
  on(eventType, handler) {
    this._eventHandlers.push((type, payload, activity) => {
      if (eventType === '*' || eventType === type) {
        // Pass event object for compatibility with Cloud routing
        handler(typeof payload === 'object' && payload !== null && payload.type
          ? payload
          : { type, payload, source: activity.id, timestamp: Date.now() });
      }
    });
    return this;
  }

  /**
   * Emit an event to subscribers
   * @param {string} eventType
   * @param {Object} payload
   */
  emit(eventType, payload) {
    for (const handler of this._eventHandlers) {
      handler(eventType, payload, this);
    }
  }

  /**
   * Get a compact representation for attestation
   * @returns {{id: string, headHash: string, headIndex: number, stateHash: string}}
   */
  getAttestationData() {
    return {
      id: this.id,
      headHash: this.headHash,
      headIndex: this.headIndex,
      stateHash: Hash.hash(this.state)
    };
  }

  /**
   * Serialize the activity
   * @returns {Object}
   */
  toObject() {
    return {
      id: this.id,
      initialState: this.initialState,
      actions: this.actions.map(a => a.toObject()),
      headHash: this.headHash,
      headIndex: this.headIndex
    };
  }

  /**
   * Serialize to JSON
   * @returns {string}
   */
  toJSON() {
    return JSON.stringify(this.toObject());
  }

  /**
   * Restore from object
   * @param {Object} obj
   * @param {Object} opts - Additional options (reducer, validator)
   * @returns {Activity}
   */
  static fromObject(obj, opts = {}) {
    const activity = new Activity({
      id: obj.id,
      initialState: obj.initialState,
      reducer: opts.reducer,
      validator: opts.validator
    });

    // Replay actions
    for (const actionObj of obj.actions) {
      const action = Action.fromObject(actionObj);
      const result = activity.append(action);
      if (!result.success) {
        throw new Error(`Failed to restore activity: ${result.error}`);
      }
    }

    return activity;
  }

  /**
   * Parse from JSON
   * @param {string} json
   * @param {Object} opts
   * @returns {Activity}
   */
  static fromJSON(json, opts = {}) {
    return Activity.fromObject(JSON.parse(json), opts);
  }
}

/**
 * Default reducer: merges action payload into state
 */
function defaultReducer(state, action) {
  if (action.type === 'set') {
    return { ...state, ...action.payload };
  }
  if (action.type === 'delete') {
    const newState = { ...state };
    for (const key of Object.keys(action.payload)) {
      delete newState[key];
    }
    return newState;
  }
  // For unknown types, store action in a log
  return {
    ...state,
    _actions: [...(state._actions || []), { type: action.type, payload: action.payload }]
  };
}

export default Activity;
