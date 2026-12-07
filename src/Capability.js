/**
 * Inter.Capability — Cryptographic delegation and authorization
 *
 * Capabilities enable fine-grained permission delegation:
 *   - Delegate subset of rights to another party
 *   - Time-bounded permissions (expires, not-before)
 *   - Revocable via revocation lists
 *   - Cryptographically signed tokens
 *   - Chain of delegation (Alice → Bob → Carol)
 *
 * Based on OCP (OpenClaiming Protocol) patterns:
 *   - Capability = signed claim of what holder can do
 *   - Verifiable without contacting issuer
 *   - Supports attenuation (can only delegate ≤ own rights)
 *
 * Key invariants:
 *   - Capabilities are unforgeable (cryptographic signatures)
 *   - Delegation cannot escalate privileges
 *   - Revocation is permanent and propagates to children
 */

import Hash from './Hash.js';
import Crypto from './Crypto.js';

// ══════════════════════════════════════════════════════════════════════════════
// Types
// ══════════════════════════════════════════════════════════════════════════════

/**
 * @typedef {Object} Capability
 * @property {string} id - Unique capability identifier
 * @property {string} issuer - Public key URI of issuer
 * @property {string} holder - Public key URI of holder (who can use it)
 * @property {string} resource - Resource identifier (activity ID, path, etc.)
 * @property {string[]} actions - Allowed actions (read, write, execute, delegate, *)
 * @property {Object} constraints - Additional constraints
 * @property {number} [constraints.notBefore] - Valid from timestamp
 * @property {number} [constraints.expiresAt] - Valid until timestamp
 * @property {number} [constraints.maxUses] - Maximum number of uses
 * @property {number} [constraints.maxDelegationDepth] - How many times it can be re-delegated
 * @property {Object} [constraints.rateLimit] - Rate limiting
 * @property {string} [parent] - Parent capability ID (for delegation chains)
 * @property {number} delegationDepth - How many delegations deep (0 = root)
 * @property {number} issuedAt - When capability was created
 * @property {Object} signature - Cryptographic signature
 */

/**
 * @typedef {Object} CapabilityProof
 * @property {Capability} capability - The capability being exercised
 * @property {Capability[]} chain - Delegation chain (root to leaf)
 * @property {string} action - Action being performed
 * @property {Object} context - Action context (resource, params)
 * @property {number} timestamp - When proof was created
 * @property {Object} holderSignature - Holder's signature proving possession
 */

/**
 * @typedef {Object} RevocationEntry
 * @property {string} capabilityId - Revoked capability ID
 * @property {string} revokedBy - Who revoked it
 * @property {number} revokedAt - When it was revoked
 * @property {string} reason - Revocation reason
 * @property {Object} signature - Revoker's signature
 */

// ══════════════════════════════════════════════════════════════════════════════
// Capability Builder
// ══════════════════════════════════════════════════════════════════════════════

export class CapabilityBuilder {
  constructor() {
    this.cap = {
      id: null,
      issuer: null,
      holder: null,
      resource: '*',
      actions: [],
      constraints: {},
      parent: null,
      delegationDepth: 0,
      issuedAt: Date.now(),
      signature: null
    };
  }

  /**
   * Set the issuer (who grants this capability)
   */
  issuer(keyURI) {
    this.cap.issuer = keyURI;
    return this;
  }

  /**
   * Set the holder (who can use this capability)
   */
  holder(keyURI) {
    this.cap.holder = keyURI;
    return this;
  }

  /**
   * Set the resource this capability applies to
   */
  resource(resourceId) {
    this.cap.resource = resourceId;
    return this;
  }

  /**
   * Add allowed actions
   */
  actions(...acts) {
    this.cap.actions.push(...acts);
    return this;
  }

  /**
   * Set expiration time
   */
  expiresAt(timestamp) {
    this.cap.constraints.expiresAt = timestamp;
    return this;
  }

  /**
   * Set expiration duration from now
   */
  expiresIn(ms) {
    this.cap.constraints.expiresAt = Date.now() + ms;
    return this;
  }

  /**
   * Set not-before time
   */
  notBefore(timestamp) {
    this.cap.constraints.notBefore = timestamp;
    return this;
  }

  /**
   * Set maximum uses
   */
  maxUses(count) {
    this.cap.constraints.maxUses = count;
    return this;
  }

  /**
   * Set maximum delegation depth
   */
  maxDelegationDepth(depth) {
    this.cap.constraints.maxDelegationDepth = depth;
    return this;
  }

  /**
   * Set rate limit
   */
  rateLimit(opts) {
    this.cap.constraints.rateLimit = opts;
    return this;
  }

  /**
   * Set parent capability (for delegation)
   */
  delegatedFrom(parentCap) {
    this.cap.parent = parentCap.id;
    this.cap.delegationDepth = parentCap.delegationDepth + 1;
    return this;
  }

  /**
   * Add custom constraint
   */
  constraint(key, value) {
    this.cap.constraints[key] = value;
    return this;
  }

  /**
   * Build and sign the capability
   * @param {Uint8Array} issuerSecret - Issuer's private key
   * @param {string} [format] - Signature algorithm
   * @returns {Promise<Capability>}
   */
  async sign(issuerSecret, format = 'ES256') {
    // Generate ID from content hash
    const dataForId = {
      issuer: this.cap.issuer,
      holder: this.cap.holder,
      resource: this.cap.resource,
      actions: this.cap.actions,
      constraints: this.cap.constraints,
      parent: this.cap.parent,
      issuedAt: this.cap.issuedAt
    };
    this.cap.id = Hash.hash(dataForId);

    // Sign the capability
    const message = Hash.canonicalize(dataForId);
    const signature = await Crypto.sign(
      new TextEncoder().encode(message),
      issuerSecret,
      format
    );

    this.cap.signature = {
      algorithm: format,
      bytes: Array.from(signature)
    };

    return { ...this.cap };
  }

  /**
   * Build without signing (for testing)
   */
  build() {
    const dataForId = {
      issuer: this.cap.issuer,
      holder: this.cap.holder,
      resource: this.cap.resource,
      actions: this.cap.actions,
      constraints: this.cap.constraints,
      parent: this.cap.parent,
      issuedAt: this.cap.issuedAt
    };
    this.cap.id = Hash.hash(dataForId);
    return { ...this.cap };
  }
}

/**
 * Create a new capability builder
 */
export function capability() {
  return new CapabilityBuilder();
}

// ══════════════════════════════════════════════════════════════════════════════
// Capability Verifier
// ══════════════════════════════════════════════════════════════════════════════

export class CapabilityVerifier {
  constructor(opts = {}) {
    this.keyResolver = opts.keyResolver || null;  // async (keyURI) => publicKey
    this.revocationChecker = opts.revocationChecker || null;  // async (capId) => boolean
    this.now = opts.now || (() => Date.now());
  }

  /**
   * Verify a capability's signature
   * @param {Capability} cap
   * @param {Uint8Array} [issuerPublicKey] - If not provided, uses keyResolver
   * @returns {Promise<boolean>}
   */
  async verifySignature(cap, issuerPublicKey = null) {
    if (!cap.signature) return false;

    // Get issuer's public key
    let pubKey = issuerPublicKey;
    if (!pubKey && this.keyResolver) {
      pubKey = await this.keyResolver(cap.issuer);
    }
    if (!pubKey) return false;

    // Reconstruct signed data
    const dataForId = {
      issuer: cap.issuer,
      holder: cap.holder,
      resource: cap.resource,
      actions: cap.actions,
      constraints: cap.constraints,
      parent: cap.parent,
      issuedAt: cap.issuedAt
    };
    const message = Hash.canonicalize(dataForId);

    return Crypto.verify(
      new TextEncoder().encode(message),
      new Uint8Array(cap.signature.bytes),
      pubKey,
      cap.signature.algorithm
    );
  }

  /**
   * Check if capability is currently valid (time constraints)
   * @param {Capability} cap
   * @returns {{ valid: boolean, reason?: string }}
   */
  checkTimeConstraints(cap) {
    const now = this.now();

    if (cap.constraints.notBefore && now < cap.constraints.notBefore) {
      return { valid: false, reason: 'not_yet_valid' };
    }

    if (cap.constraints.expiresAt && now >= cap.constraints.expiresAt) {
      return { valid: false, reason: 'expired' };
    }

    return { valid: true };
  }

  /**
   * Check if capability allows an action
   * @param {Capability} cap
   * @param {string} action
   * @returns {boolean}
   */
  checkAction(cap, action) {
    if (cap.actions.includes('*')) return true;
    return cap.actions.includes(action);
  }

  /**
   * Check if capability applies to a resource
   * @param {Capability} cap
   * @param {string} resource
   * @returns {boolean}
   */
  checkResource(cap, resource) {
    if (cap.resource === '*') return true;
    if (cap.resource === resource) return true;

    // Support prefix matching (e.g., /users/* matches /users/123)
    if (cap.resource.endsWith('*')) {
      const prefix = cap.resource.slice(0, -1);
      return resource.startsWith(prefix);
    }

    return false;
  }

  /**
   * Check if capability has been revoked
   * @param {Capability} cap
   * @returns {Promise<boolean>}
   */
  async checkRevocation(cap) {
    if (!this.revocationChecker) return false;
    return this.revocationChecker(cap.id);
  }

  /**
   * Fully verify a capability
   * @param {Capability} cap
   * @param {string} action - Action being performed
   * @param {string} resource - Resource being accessed
   * @param {Uint8Array} [issuerPublicKey]
   * @returns {Promise<{ valid: boolean, reason?: string }>}
   */
  async verify(cap, action, resource, issuerPublicKey = null) {
    // Check signature
    const sigValid = await this.verifySignature(cap, issuerPublicKey);
    if (!sigValid) {
      return { valid: false, reason: 'invalid_signature' };
    }

    // Check time constraints
    const timeCheck = this.checkTimeConstraints(cap);
    if (!timeCheck.valid) {
      return timeCheck;
    }

    // Check action
    if (!this.checkAction(cap, action)) {
      return { valid: false, reason: 'action_not_allowed' };
    }

    // Check resource
    if (!this.checkResource(cap, resource)) {
      return { valid: false, reason: 'resource_not_allowed' };
    }

    // Check revocation
    if (await this.checkRevocation(cap)) {
      return { valid: false, reason: 'revoked' };
    }

    return { valid: true };
  }

  /**
   * Verify a delegation chain
   * @param {Capability[]} chain - From root to leaf
   * @param {string} action
   * @param {string} resource
   * @returns {Promise<{ valid: boolean, reason?: string, failedAt?: number }>}
   */
  async verifyChain(chain, action, resource) {
    if (chain.length === 0) {
      return { valid: false, reason: 'empty_chain' };
    }

    for (let i = 0; i < chain.length; i++) {
      const cap = chain[i];

      // Verify signature (each cap signed by its issuer)
      const sigValid = await this.verifySignature(cap);
      if (!sigValid) {
        return { valid: false, reason: 'invalid_signature', failedAt: i };
      }

      // Verify time constraints
      const timeCheck = this.checkTimeConstraints(cap);
      if (!timeCheck.valid) {
        return { ...timeCheck, failedAt: i };
      }

      // Verify revocation
      if (await this.checkRevocation(cap)) {
        return { valid: false, reason: 'revoked', failedAt: i };
      }

      // Verify chain linkage (except for root)
      if (i > 0) {
        const parent = chain[i - 1];
        if (cap.parent !== parent.id) {
          return { valid: false, reason: 'chain_broken', failedAt: i };
        }
        // Verify holder of parent = issuer of child
        if (parent.holder !== cap.issuer) {
          return { valid: false, reason: 'delegation_mismatch', failedAt: i };
        }
      }

      // Verify delegation depth
      if (cap.constraints.maxDelegationDepth !== undefined) {
        if (cap.delegationDepth > cap.constraints.maxDelegationDepth) {
          return { valid: false, reason: 'max_delegation_depth_exceeded', failedAt: i };
        }
      }
    }

    // Check final capability for action/resource
    const leaf = chain[chain.length - 1];
    if (!this.checkAction(leaf, action)) {
      return { valid: false, reason: 'action_not_allowed' };
    }
    if (!this.checkResource(leaf, resource)) {
      return { valid: false, reason: 'resource_not_allowed' };
    }

    return { valid: true };
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// Capability Store
// ══════════════════════════════════════════════════════════════════════════════

export class CapabilityStore {
  constructor() {
    this.capabilities = new Map();  // id -> Capability
    this.byHolder = new Map();      // holderURI -> Set<id>
    this.byResource = new Map();    // resource -> Set<id>
    this.revocations = new Map();   // id -> RevocationEntry
    this.usageCounts = new Map();   // id -> number
  }

  /**
   * Store a capability
   */
  add(cap) {
    this.capabilities.set(cap.id, cap);

    // Index by holder
    if (!this.byHolder.has(cap.holder)) {
      this.byHolder.set(cap.holder, new Set());
    }
    this.byHolder.get(cap.holder).add(cap.id);

    // Index by resource
    if (!this.byResource.has(cap.resource)) {
      this.byResource.set(cap.resource, new Set());
    }
    this.byResource.get(cap.resource).add(cap.id);

    return this;
  }

  /**
   * Get capability by ID
   */
  get(id) {
    return this.capabilities.get(id) || null;
  }

  /**
   * Get all capabilities for a holder
   */
  getForHolder(holderURI) {
    const ids = this.byHolder.get(holderURI);
    if (!ids) return [];
    return Array.from(ids).map(id => this.capabilities.get(id)).filter(Boolean);
  }

  /**
   * Get all capabilities for a resource
   */
  getForResource(resource) {
    const ids = this.byResource.get(resource);
    if (!ids) return [];
    return Array.from(ids).map(id => this.capabilities.get(id)).filter(Boolean);
  }

  /**
   * Find capabilities matching criteria
   */
  find(opts = {}) {
    let results = Array.from(this.capabilities.values());

    if (opts.holder) {
      results = results.filter(c => c.holder === opts.holder);
    }
    if (opts.resource) {
      results = results.filter(c =>
        c.resource === opts.resource ||
        c.resource === '*' ||
        (c.resource.endsWith('*') && opts.resource.startsWith(c.resource.slice(0, -1)))
      );
    }
    if (opts.action) {
      results = results.filter(c =>
        c.actions.includes('*') || c.actions.includes(opts.action)
      );
    }
    if (opts.issuer) {
      results = results.filter(c => c.issuer === opts.issuer);
    }
    if (opts.excludeRevoked) {
      results = results.filter(c => !this.revocations.has(c.id));
    }
    if (opts.excludeExpired) {
      const now = Date.now();
      results = results.filter(c =>
        !c.constraints.expiresAt || c.constraints.expiresAt > now
      );
    }

    return results;
  }

  /**
   * Revoke a capability
   */
  async revoke(capId, revokerSecret, revokerURI, reason = '') {
    const cap = this.capabilities.get(capId);
    if (!cap) return false;

    const entry = {
      capabilityId: capId,
      revokedBy: revokerURI,
      revokedAt: Date.now(),
      reason
    };

    // Sign the revocation
    const message = Hash.canonicalize(entry);
    const signature = await Crypto.sign(
      new TextEncoder().encode(message),
      revokerSecret,
      'ES256'
    );

    entry.signature = {
      algorithm: 'ES256',
      bytes: Array.from(signature)
    };

    this.revocations.set(capId, entry);

    // Revoke all child capabilities
    await this.revokeChildren(capId, revokerSecret, revokerURI, 'parent_revoked');

    return true;
  }

  /**
   * Revoke all capabilities delegated from a parent
   */
  async revokeChildren(parentId, revokerSecret, revokerURI, reason) {
    for (const [id, cap] of this.capabilities) {
      if (cap.parent === parentId && !this.revocations.has(id)) {
        await this.revoke(id, revokerSecret, revokerURI, reason);
      }
    }
  }

  /**
   * Check if a capability is revoked
   */
  isRevoked(capId) {
    return this.revocations.has(capId);
  }

  /**
   * Get revocation entry
   */
  getRevocation(capId) {
    return this.revocations.get(capId) || null;
  }

  /**
   * Record capability usage
   */
  recordUsage(capId) {
    const count = (this.usageCounts.get(capId) || 0) + 1;
    this.usageCounts.set(capId, count);
    return count;
  }

  /**
   * Get usage count
   */
  getUsageCount(capId) {
    return this.usageCounts.get(capId) || 0;
  }

  /**
   * Check if capability has exceeded max uses
   */
  hasExceededMaxUses(capId) {
    const cap = this.capabilities.get(capId);
    if (!cap || !cap.constraints.maxUses) return false;
    return this.getUsageCount(capId) >= cap.constraints.maxUses;
  }

  /**
   * Build delegation chain from leaf to root
   */
  buildChain(leafCapId) {
    const chain = [];
    let current = this.capabilities.get(leafCapId);

    while (current) {
      chain.unshift(current);  // Add to front
      if (!current.parent) break;
      current = this.capabilities.get(current.parent);
    }

    return chain;
  }

  /**
   * Get store statistics
   */
  stats() {
    return {
      totalCapabilities: this.capabilities.size,
      totalRevocations: this.revocations.size,
      uniqueHolders: this.byHolder.size,
      uniqueResources: this.byResource.size
    };
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// Capability Token (Compact Serialization)
// ══════════════════════════════════════════════════════════════════════════════

/**
 * Serialize capability to compact token format
 * @param {Capability} cap
 * @returns {string}
 */
export function toToken(cap) {
  const json = JSON.stringify(cap);
  return Hash.toBase64(new TextEncoder().encode(json));
}

/**
 * Deserialize capability from token
 * @param {string} token
 * @returns {Capability}
 */
export function fromToken(token) {
  const bytes = Hash.fromBase64(token);
  const json = new TextDecoder().decode(bytes);
  return JSON.parse(json);
}

// ══════════════════════════════════════════════════════════════════════════════
// Convenience Functions
// ══════════════════════════════════════════════════════════════════════════════

/**
 * Create a root capability (no parent)
 */
export async function createRootCapability(opts) {
  const builder = capability()
    .issuer(opts.issuer)
    .holder(opts.holder)
    .resource(opts.resource || '*')
    .actions(...(opts.actions || ['*']));

  if (opts.expiresAt) builder.expiresAt(opts.expiresAt);
  if (opts.expiresIn) builder.expiresIn(opts.expiresIn);
  if (opts.maxDelegationDepth !== undefined) builder.maxDelegationDepth(opts.maxDelegationDepth);

  return builder.sign(opts.secret, opts.format || 'ES256');
}

/**
 * Delegate a capability to another holder
 */
export async function delegate(parentCap, opts) {
  // Validate attenuation (cannot escalate privileges)
  if (opts.actions) {
    for (const action of opts.actions) {
      if (action !== '*' && !parentCap.actions.includes('*') && !parentCap.actions.includes(action)) {
        throw new Error(`Capability.delegate: Cannot grant action '${action}' - not in parent capability`);
      }
    }
  }

  // Check delegation depth
  const parentMaxDepth = parentCap.constraints.maxDelegationDepth;
  if (parentMaxDepth !== undefined && parentCap.delegationDepth >= parentMaxDepth) {
    throw new Error('Capability.delegate: Maximum delegation depth exceeded');
  }

  // Check if delegate action is allowed
  if (!parentCap.actions.includes('*') && !parentCap.actions.includes('delegate')) {
    throw new Error('Capability.delegate: Parent capability does not allow delegation');
  }

  const builder = capability()
    .issuer(parentCap.holder)  // Holder becomes issuer
    .holder(opts.holder)
    .resource(opts.resource || parentCap.resource)
    .actions(...(opts.actions || parentCap.actions.filter(a => a !== 'delegate')))
    .delegatedFrom(parentCap);

  // Inherit or narrow constraints
  if (opts.expiresAt) {
    const parentExpiry = parentCap.constraints.expiresAt || Infinity;
    builder.expiresAt(Math.min(opts.expiresAt, parentExpiry));
  } else if (parentCap.constraints.expiresAt) {
    builder.expiresAt(parentCap.constraints.expiresAt);
  }

  if (opts.maxDelegationDepth !== undefined) {
    const inherited = parentMaxDepth !== undefined ? parentMaxDepth : Infinity;
    builder.maxDelegationDepth(Math.min(opts.maxDelegationDepth, inherited));
  } else if (parentMaxDepth !== undefined) {
    builder.maxDelegationDepth(parentMaxDepth);
  }

  return builder.sign(opts.secret, opts.format || 'ES256');
}

// ══════════════════════════════════════════════════════════════════════════════
// Default Export
// ══════════════════════════════════════════════════════════════════════════════

export default {
  CapabilityBuilder,
  CapabilityVerifier,
  CapabilityStore,
  capability,
  createRootCapability,
  delegate,
  toToken,
  fromToken
};
