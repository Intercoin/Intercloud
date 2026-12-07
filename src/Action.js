/**
 * Inter.Action — A single message/transaction in an Activity's hash chain
 *
 * Actions are the atomic units of state change in Intercloud. Each action:
 *   - Links to the previous action via `prev` hash
 *   - Contains a typed payload
 *   - Can be signed by one or more keys (OCP-compatible multi-sig)
 *   - Has a canonical hash for content addressing
 *
 * Wire format:
 *   {
 *     ocp: 1,              // OCP version
 *     type: "transfer",    // action type
 *     prev: "sha256:...",  // hash of previous action (null for genesis)
 *     payload: {...},      // action-specific data
 *     ts: 1733335000,      // timestamp (seconds)
 *     nonce: "...",        // random bytes for uniqueness
 *     key: [...],          // public key URIs (OCP format)
 *     sig: [...]           // signatures (OCP format)
 *   }
 */

import Hash from './Hash.js';
import Crypto from './Crypto.js';

export class Action {
  /**
   * Create a new Action
   * @param {Object} opts
   * @param {string} opts.type - Action type (e.g., "transfer", "create", "update")
   * @param {Object} opts.payload - Action-specific data
   * @param {string|null} opts.prev - Hash of previous action (null for genesis)
   * @param {number} opts.ts - Timestamp in seconds (defaults to now)
   * @param {Uint8Array} opts.nonce - Random nonce (auto-generated if not provided)
   * @param {string[]} opts.key - Public key URIs
   * @param {string[]} opts.sig - Signatures (base64)
   */
  constructor(opts = {}) {
    this.ocp = 1;
    this.type = opts.type || 'unknown';
    this.prev = opts.prev || null;
    this.payload = opts.payload || {};
    this.ts = opts.ts || Math.floor(Date.now() / 1000);
    this.nonce = opts.nonce || Crypto.generateSecret(16);
    this.key = opts.key || [];
    this.sig = opts.sig || [];
  }

  /**
   * Get the canonical form for hashing/signing (without sig field)
   * @returns {Object}
   */
  toCanonicalObject() {
    return {
      ocp: this.ocp,
      type: this.type,
      prev: this.prev,
      payload: this.payload,
      ts: this.ts,
      nonce: this.nonce,
      key: this.key.slice().sort()
    };
  }

  /**
   * Get canonical JSON string
   * @returns {string}
   */
  canonicalize() {
    return Hash.canonicalize(this.toCanonicalObject());
  }

  /**
   * Compute content hash
   * @returns {string} "sha256:<hex>"
   */
  hash() {
    return Hash.sha256(this.canonicalize());
  }

  /**
   * Compute raw hash bytes
   * @returns {Uint8Array}
   */
  hashRaw() {
    return Hash.sha256Raw(this.canonicalize());
  }

  /**
   * Sign the action with a secret
   * @param {Uint8Array} secret - 32-byte secret
   * @param {string} format - Signature format: 'ES256', 'ML-DSA-65', 'SPHINCS+-SHA2-128f'
   * @returns {Promise<Action>} Returns this for chaining
   */
  async sign(secret, format = 'ES256') {
    // Derive keypair
    const kp = await Crypto.deriveKeypair(secret, format);
    const keyURI = Crypto.encodeKeyURI(kp.publicKey, format);

    // Add key if not present
    if (!this.key.includes(keyURI)) {
      this.key.push(keyURI);
    }

    // Sort keys for determinism
    const sortedKeys = this.key.slice().sort();
    const keyIndex = sortedKeys.indexOf(keyURI);

    // Build sorted state
    const tempSigs = this.sig.slice();
    while (tempSigs.length < sortedKeys.length) {
      tempSigs.push(null);
    }

    // Create sorted pairs
    const pairs = this.key.map((k, i) => ({
      key: k,
      sig: i < this.sig.length ? this.sig[i] : null
    }));
    pairs.sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0);

    // Update keys and sigs to sorted order
    this.key = pairs.map(p => p.key);
    this.sig = pairs.map(p => p.sig);

    // Canonicalize and sign
    const canon = this.canonicalize();
    const sigBytes = await Crypto.sign(canon, kp.privateKey, format);

    // Find index of our key and set signature
    const idx = this.key.indexOf(keyURI);
    this.sig[idx] = Hash.toBase64(sigBytes);

    return this;
  }

  /**
   * Verify all signatures
   * @param {Object} policy - Verification policy
   * @param {number} policy.minValid - Minimum valid signatures required (default: 1)
   * @param {boolean} policy.all - Require all keys to have valid signatures
   * @returns {Promise<boolean>}
   */
  async verify(policy = {}) {
    if (this.key.length === 0) return false;

    const minValid = policy.all ? this.key.length : (policy.minValid || 1);
    let validCount = 0;

    const canon = this.canonicalize();

    for (let i = 0; i < this.key.length; i++) {
      const keyURI = this.key[i];
      const sigB64 = this.sig[i];

      if (!sigB64) continue;

      try {
        const { format, publicKey } = Crypto.decodeKeyURI(keyURI);
        const sigBytes = Hash.fromBase64(sigB64);
        const valid = await Crypto.verify(canon, sigBytes, publicKey, format);
        if (valid) validCount++;
      } catch (e) {
        // Invalid key or signature format
        continue;
      }
    }

    return validCount >= minValid;
  }

  /**
   * Verify chain link to previous action
   * @param {Action|null} prevAction - The previous action
   * @returns {boolean}
   */
  verifyChain(prevAction) {
    if (this.prev === null) {
      // Genesis action — prev must be null and prevAction must be null
      return prevAction === null;
    }

    if (prevAction === null) {
      // Non-genesis action claims prev but no previous provided
      return false;
    }

    // Verify prev matches the hash of prevAction
    return this.prev === prevAction.hash();
  }

  /**
   * Convert to plain object (for JSON serialization)
   * @returns {Object}
   */
  toObject() {
    return {
      ocp: this.ocp,
      type: this.type,
      prev: this.prev,
      payload: this.payload,
      ts: this.ts,
      nonce: Hash.toBase64(this.nonce),  // Encode Uint8Array as base64
      key: this.key,
      sig: this.sig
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
   * Create Action from plain object
   * @param {Object} obj
   * @returns {Action}
   */
  static fromObject(obj) {
    // Handle nonce: could be base64 string (from JSON) or Uint8Array (from raw object)
    let nonce = obj.nonce;
    if (typeof nonce === 'string') {
      nonce = Hash.fromBase64(nonce);
    }

    return new Action({
      type: obj.type,
      prev: obj.prev,
      payload: obj.payload,
      ts: obj.ts,
      nonce: nonce,
      key: obj.key,
      sig: obj.sig
    });
  }

  /**
   * Parse Action from JSON
   * @param {string} json
   * @returns {Action}
   */
  static fromJSON(json) {
    return Action.fromObject(JSON.parse(json));
  }

  /**
   * Create a genesis action (no previous)
   * @param {string} type
   * @param {Object} payload
   * @returns {Action}
   */
  static genesis(type, payload) {
    return new Action({
      type,
      payload,
      prev: null
    });
  }

  /**
   * Create an action that follows another
   * @param {Action} prevAction
   * @param {string} type
   * @param {Object} payload
   * @returns {Action}
   */
  static after(prevAction, type, payload) {
    return new Action({
      type,
      payload,
      prev: prevAction.hash()
    });
  }
}

export default Action;
