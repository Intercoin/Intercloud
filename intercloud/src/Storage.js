/**
 * Inter.Storage — Pluggable storage abstraction with erasure coding
 *
 * Storage in Intercloud is designed for:
 *   - Drops: Browser-tab storage nodes using IndexedDB
 *   - Erasure coding: N+M shards, any N reconstruct the data
 *   - Replication: Minimum 3 copies per chunk by default
 *   - Privacy: Encrypted by default, watchers see only hashes
 *
 * The storage layer is pluggable:
 *   - MemoryStore: In-memory (testing, ephemeral)
 *   - IndexedDBStore: Browser-based persistent storage
 *   - FileStore: Node.js file-based storage
 *   - DistributedStore: Coordinates across multiple Drops
 *
 * Key invariants:
 *   - Content-addressed: hash(data) = key
 *   - Immutable: once written, data cannot change
 *   - Verifiable: reader can verify hash matches content
 */

import Hash from './Hash.js';
import Crypto from './Crypto.js';

// ══════════════════════════════════════════════════════════════════════════════
// Types
// ══════════════════════════════════════════════════════════════════════════════

/**
 * @typedef {Object} StoredChunk
 * @property {string} hash - Content hash (key)
 * @property {Uint8Array} data - Raw data
 * @property {number} size - Data size in bytes
 * @property {number} storedAt - When stored
 * @property {Object} [metadata] - Additional metadata
 */

/**
 * @typedef {Object} Shard
 * @property {number} index - Shard index (0 to N+M-1)
 * @property {Uint8Array} data - Shard data
 * @property {string} hash - Shard hash
 * @property {boolean} isParity - True if this is a parity shard
 */

/**
 * @typedef {Object} ErasureCodingParams
 * @property {number} dataShards - Number of data shards (N)
 * @property {number} parityShards - Number of parity shards (M)
 */

/**
 * Default erasure coding parameters
 */
export const DEFAULT_ERASURE_PARAMS = {
  dataShards: 10,
  parityShards: 3
};

/**
 * Default replication factor
 */
export const DEFAULT_REPLICATION = 3;

// ══════════════════════════════════════════════════════════════════════════════
// Store Interface (Abstract)
// ══════════════════════════════════════════════════════════════════════════════

/**
 * Abstract base class for storage backends
 */
export class Store {
  constructor(opts = {}) {
    this.id = opts.id || Hash.hash({ random: Math.random(), time: Date.now() }).slice(0, 12);
    this.encrypted = opts.encrypted ?? true;
    this.encryptionKey = opts.encryptionKey || null;
  }

  /**
   * Store data and return its hash
   * @param {Uint8Array|string} data
   * @param {Object} [opts]
   * @returns {Promise<{ hash: string, size: number }>}
   */
  async put(data, opts = {}) {
    throw new Error('Store.put() must be implemented by subclass');
  }

  /**
   * Retrieve data by hash
   * @param {string} hash
   * @returns {Promise<Uint8Array|null>}
   */
  async get(hash) {
    throw new Error('Store.get() must be implemented by subclass');
  }

  /**
   * Check if data exists
   * @param {string} hash
   * @returns {Promise<boolean>}
   */
  async has(hash) {
    throw new Error('Store.has() must be implemented by subclass');
  }

  /**
   * Delete data by hash
   * @param {string} hash
   * @returns {Promise<boolean>}
   */
  async delete(hash) {
    throw new Error('Store.delete() must be implemented by subclass');
  }

  /**
   * List all stored hashes
   * @param {Object} [opts]
   * @returns {Promise<string[]>}
   */
  async list(opts = {}) {
    throw new Error('Store.list() must be implemented by subclass');
  }

  /**
   * Get store statistics
   * @returns {Promise<{ count: number, totalSize: number }>}
   */
  async stats() {
    throw new Error('Store.stats() must be implemented by subclass');
  }

  /**
   * Encrypt data if encryption is enabled
   * @param {Uint8Array} data
   * @returns {Promise<Uint8Array>}
   */
  async maybeEncrypt(data) {
    if (!this.encrypted || !this.encryptionKey) {
      return data;
    }
    // Use encryptPacked for binary data (returns Uint8Array)
    return Crypto.encryptPacked(data, this.encryptionKey);
  }

  /**
   * Decrypt data if encryption is enabled
   * @param {Uint8Array} data
   * @returns {Promise<Uint8Array>}
   */
  async maybeDecrypt(data) {
    if (!this.encrypted || !this.encryptionKey) {
      return data;
    }
    // Use decryptPacked for binary data (returns Uint8Array)
    return Crypto.decryptPacked(data, this.encryptionKey);
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// Memory Store
// ══════════════════════════════════════════════════════════════════════════════

/**
 * In-memory storage (for testing and ephemeral use)
 */
export class MemoryStore extends Store {
  constructor(opts = {}) {
    super(opts);
    this.chunks = new Map();  // hash -> StoredChunk
  }

  async put(data, opts = {}) {
    // Normalize to Uint8Array
    const bytes = typeof data === 'string'
      ? new TextEncoder().encode(data)
      : data;

    // Compute hash before encryption (content-addressed)
    const hash = Hash.hash(bytes);

    // Encrypt if enabled
    const stored = await this.maybeEncrypt(bytes);

    this.chunks.set(hash, {
      hash,
      data: stored,
      size: bytes.length,
      storedAt: Date.now(),
      metadata: opts.metadata || {}
    });

    return { hash, size: bytes.length };
  }

  async get(hash) {
    const chunk = this.chunks.get(hash);
    if (!chunk) return null;

    // Decrypt if enabled
    return this.maybeDecrypt(chunk.data);
  }

  async has(hash) {
    return this.chunks.has(hash);
  }

  async delete(hash) {
    return this.chunks.delete(hash);
  }

  async list(opts = {}) {
    const hashes = Array.from(this.chunks.keys());
    const limit = opts.limit || Infinity;
    const offset = opts.offset || 0;
    return hashes.slice(offset, offset + limit);
  }

  async stats() {
    let totalSize = 0;
    for (const chunk of this.chunks.values()) {
      totalSize += chunk.size;
    }
    return {
      count: this.chunks.size,
      totalSize
    };
  }

  /**
   * Clear all data
   */
  async clear() {
    this.chunks.clear();
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// File Store (Node.js)
// ══════════════════════════════════════════════════════════════════════════════

/**
 * File-based storage for Node.js environments
 */
export class FileStore extends Store {
  constructor(opts = {}) {
    super(opts);
    this.basePath = opts.basePath || './intercloud-storage';
    this.fs = null;
    this.path = null;
    this.initialized = false;
  }

  async init() {
    if (this.initialized) return;

    // Dynamic import for Node.js modules
    const fsModule = await import('fs/promises');
    const pathModule = await import('path');
    this.fs = fsModule;
    this.path = pathModule;

    // Ensure base directory exists
    await this.fs.mkdir(this.basePath, { recursive: true });

    this.initialized = true;
  }

  /**
   * Get file path for a hash
   */
  getFilePath(hash) {
    // Use first 2 chars as subdirectory for better filesystem performance
    const prefix = hash.slice(7, 9);  // Skip "sha256:" prefix
    return this.path.join(this.basePath, prefix, hash);
  }

  async put(data, opts = {}) {
    await this.init();

    const bytes = typeof data === 'string'
      ? new TextEncoder().encode(data)
      : data;

    const hash = Hash.hash(bytes);
    const stored = await this.maybeEncrypt(bytes);

    const filePath = this.getFilePath(hash);
    const dirPath = this.path.dirname(filePath);

    await this.fs.mkdir(dirPath, { recursive: true });
    await this.fs.writeFile(filePath, stored);

    // Store metadata in separate file
    const metaPath = filePath + '.meta';
    await this.fs.writeFile(metaPath, JSON.stringify({
      hash,
      size: bytes.length,
      storedAt: Date.now(),
      metadata: opts.metadata || {}
    }));

    return { hash, size: bytes.length };
  }

  async get(hash) {
    await this.init();

    const filePath = this.getFilePath(hash);
    try {
      const stored = await this.fs.readFile(filePath);
      return this.maybeDecrypt(new Uint8Array(stored));
    } catch (err) {
      if (err.code === 'ENOENT') return null;
      throw err;
    }
  }

  async has(hash) {
    await this.init();

    const filePath = this.getFilePath(hash);
    try {
      await this.fs.access(filePath);
      return true;
    } catch {
      return false;
    }
  }

  async delete(hash) {
    await this.init();

    const filePath = this.getFilePath(hash);
    const metaPath = filePath + '.meta';
    try {
      await this.fs.unlink(filePath);
      await this.fs.unlink(metaPath).catch(() => {});
      return true;
    } catch {
      return false;
    }
  }

  async list(opts = {}) {
    await this.init();

    const hashes = [];
    try {
      const dirs = await this.fs.readdir(this.basePath);
      for (const dir of dirs) {
        const dirPath = this.path.join(this.basePath, dir);
        const stat = await this.fs.stat(dirPath);
        if (stat.isDirectory()) {
          const files = await this.fs.readdir(dirPath);
          for (const file of files) {
            if (!file.endsWith('.meta')) {
              hashes.push(file);
            }
          }
        }
      }
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
    }

    const limit = opts.limit || Infinity;
    const offset = opts.offset || 0;
    return hashes.slice(offset, offset + limit);
  }

  async stats() {
    const hashes = await this.list();
    let totalSize = 0;

    for (const hash of hashes) {
      const metaPath = this.getFilePath(hash) + '.meta';
      try {
        const metaStr = await this.fs.readFile(metaPath, 'utf8');
        const meta = JSON.parse(metaStr);
        totalSize += meta.size;
      } catch {
        // Ignore missing metadata
      }
    }

    return { count: hashes.length, totalSize };
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// Erasure Coding (Simple XOR-based for MVP)
// ══════════════════════════════════════════════════════════════════════════════

/**
 * Simple erasure coding using XOR parity
 * For production, use Reed-Solomon (e.g., via WASM library)
 */
export class ErasureCoder {
  constructor(params = DEFAULT_ERASURE_PARAMS) {
    this.dataShards = params.dataShards;
    this.parityShards = params.parityShards;
    this.totalShards = this.dataShards + this.parityShards;
  }

  /**
   * Encode data into shards
   * @param {Uint8Array} data
   * @returns {Shard[]}
   */
  encode(data) {
    // Pad data to be divisible by dataShards
    const shardSize = Math.ceil(data.length / this.dataShards);
    const paddedSize = shardSize * this.dataShards;
    const padded = new Uint8Array(paddedSize);
    padded.set(data);

    const shards = [];

    // Create data shards
    for (let i = 0; i < this.dataShards; i++) {
      const shardData = padded.slice(i * shardSize, (i + 1) * shardSize);
      shards.push({
        index: i,
        data: shardData,
        hash: Hash.hash(shardData),
        isParity: false
      });
    }

    // Create parity shards (simple XOR of all data shards)
    for (let p = 0; p < this.parityShards; p++) {
      const parityData = new Uint8Array(shardSize);

      // XOR all data shards together, with rotation based on parity index
      for (let i = 0; i < this.dataShards; i++) {
        const sourceIdx = (i + p) % this.dataShards;
        for (let j = 0; j < shardSize; j++) {
          parityData[j] ^= shards[sourceIdx].data[j];
        }
      }

      shards.push({
        index: this.dataShards + p,
        data: parityData,
        hash: Hash.hash(parityData),
        isParity: true
      });
    }

    return shards;
  }

  /**
   * Decode data from shards (requires at least dataShards)
   * @param {Shard[]} shards
   * @param {number} originalSize
   * @returns {Uint8Array}
   */
  decode(shards, originalSize) {
    // Sort by index
    const sorted = [...shards].sort((a, b) => a.index - b.index);

    // For simple XOR parity, we can only recover if all data shards are present
    // A full Reed-Solomon implementation would allow recovery from any N shards
    const dataShards = sorted.filter(s => !s.isParity);

    if (dataShards.length < this.dataShards) {
      // Try to recover using parity (simple case: one missing data shard)
      const missing = this.findMissingDataShards(sorted);
      if (missing.length === 1 && sorted.some(s => s.isParity)) {
        const recovered = this.recoverShard(sorted, missing[0]);
        if (recovered) {
          dataShards.push(recovered);
          dataShards.sort((a, b) => a.index - b.index);
        }
      }
    }

    if (dataShards.length < this.dataShards) {
      throw new Error(`ErasureCoder: Need ${this.dataShards} shards, have ${dataShards.length}`);
    }

    // Concatenate data shards
    const shardSize = dataShards[0].data.length;
    const result = new Uint8Array(this.dataShards * shardSize);

    for (const shard of dataShards) {
      result.set(shard.data, shard.index * shardSize);
    }

    // Trim to original size
    return result.slice(0, originalSize);
  }

  /**
   * Find missing data shard indices
   */
  findMissingDataShards(shards) {
    const present = new Set(shards.filter(s => !s.isParity).map(s => s.index));
    const missing = [];
    for (let i = 0; i < this.dataShards; i++) {
      if (!present.has(i)) {
        missing.push(i);
      }
    }
    return missing;
  }

  /**
   * Recover a single missing data shard using parity
   */
  recoverShard(shards, missingIndex) {
    const parityShard = shards.find(s => s.isParity);
    if (!parityShard) return null;

    const shardSize = shards[0].data.length;
    const recovered = new Uint8Array(shardSize);

    // Start with parity
    recovered.set(parityShard.data);

    // XOR all present data shards
    const parityIdx = parityShard.index - this.dataShards;
    for (let i = 0; i < this.dataShards; i++) {
      if (i === missingIndex) continue;

      const sourceIdx = (i + parityIdx) % this.dataShards;
      const shard = shards.find(s => s.index === sourceIdx && !s.isParity);
      if (shard) {
        for (let j = 0; j < shardSize; j++) {
          recovered[j] ^= shard.data[j];
        }
      }
    }

    return {
      index: missingIndex,
      data: recovered,
      hash: Hash.hash(recovered),
      isParity: false
    };
  }

  /**
   * Verify shard integrity
   */
  verifyShard(shard) {
    const computed = Hash.hash(shard.data);
    return computed === shard.hash;
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// Distributed Store
// ══════════════════════════════════════════════════════════════════════════════

/**
 * Coordinates storage across multiple Drops (storage nodes)
 */
export class DistributedStore extends Store {
  /**
   * @param {Object} opts
   * @param {Store[]} opts.drops - Array of storage backends (Drops)
   * @param {number} [opts.replication] - Minimum replicas per shard
   * @param {ErasureCodingParams} [opts.erasure] - Erasure coding params
   */
  constructor(opts = {}) {
    super(opts);

    this.drops = opts.drops || [];
    this.replication = opts.replication ?? DEFAULT_REPLICATION;
    this.erasure = opts.erasure ?? DEFAULT_ERASURE_PARAMS;
    this.coder = new ErasureCoder(this.erasure);

    // Track shard locations: hash -> { shardHashes: string[], locations: Map<shardHash, dropId[]> }
    this.manifest = new Map();
  }

  /**
   * Add a Drop to the network
   */
  addDrop(drop) {
    this.drops.push(drop);
    return this;
  }

  /**
   * Remove a Drop from the network
   */
  removeDrop(dropId) {
    const idx = this.drops.findIndex(d => d.id === dropId);
    if (idx >= 0) {
      this.drops.splice(idx, 1);
    }
    return this;
  }

  /**
   * Get available Drops
   */
  getDrops() {
    return this.drops;
  }

  /**
   * Store data with erasure coding and replication
   */
  async put(data, opts = {}) {
    if (this.drops.length < this.replication) {
      throw new Error(`DistributedStore: Need ${this.replication} drops, have ${this.drops.length}`);
    }

    const bytes = typeof data === 'string'
      ? new TextEncoder().encode(data)
      : data;

    // Compute content hash
    const hash = Hash.hash(bytes);

    // Encrypt before sharding
    const encrypted = await this.maybeEncrypt(bytes);

    // Create shards
    const shards = this.coder.encode(encrypted);

    // Store shards across drops
    const locations = new Map();

    for (const shard of shards) {
      // Select drops for this shard (stake-weighted or round-robin)
      const selectedDrops = this.selectDropsForShard(shard, this.replication);

      for (const drop of selectedDrops) {
        await drop.put(shard.data, { metadata: { parentHash: hash, shardIndex: shard.index } });

        if (!locations.has(shard.hash)) {
          locations.set(shard.hash, []);
        }
        locations.get(shard.hash).push(drop.id);
      }
    }

    // Store manifest
    this.manifest.set(hash, {
      size: bytes.length,
      encryptedSize: encrypted.length,
      shardCount: shards.length,
      shardHashes: shards.map(s => s.hash),
      shardIndices: shards.map(s => s.index),
      locations,
      storedAt: Date.now()
    });

    return { hash, size: bytes.length };
  }

  /**
   * Retrieve data, reconstructing from shards
   */
  async get(hash) {
    const manifest = this.manifest.get(hash);
    if (!manifest) return null;

    // Collect shards from drops
    const shards = [];

    for (let i = 0; i < manifest.shardHashes.length; i++) {
      const shardHash = manifest.shardHashes[i];
      const shardIndex = manifest.shardIndices[i];
      const dropIds = manifest.locations.get(shardHash) || [];

      let shardData = null;
      for (const dropId of dropIds) {
        const drop = this.drops.find(d => d.id === dropId);
        if (drop) {
          shardData = await drop.get(shardHash);
          if (shardData) break;
        }
      }

      if (shardData) {
        shards.push({
          index: shardIndex,
          data: shardData,
          hash: shardHash,
          isParity: shardIndex >= this.coder.dataShards
        });
      }
    }

    // Decode shards
    try {
      const encrypted = this.coder.decode(shards, manifest.encryptedSize);
      return this.maybeDecrypt(encrypted);
    } catch (err) {
      return null;
    }
  }

  async has(hash) {
    return this.manifest.has(hash);
  }

  async delete(hash) {
    const manifest = this.manifest.get(hash);
    if (!manifest) return false;

    // Delete shards from all drops
    for (const shardHash of manifest.shardHashes) {
      const dropIds = manifest.locations.get(shardHash) || [];
      for (const dropId of dropIds) {
        const drop = this.drops.find(d => d.id === dropId);
        if (drop) {
          await drop.delete(shardHash);
        }
      }
    }

    this.manifest.delete(hash);
    return true;
  }

  async list(opts = {}) {
    const hashes = Array.from(this.manifest.keys());
    const limit = opts.limit || Infinity;
    const offset = opts.offset || 0;
    return hashes.slice(offset, offset + limit);
  }

  async stats() {
    let totalSize = 0;
    for (const manifest of this.manifest.values()) {
      totalSize += manifest.size;
    }
    return {
      count: this.manifest.size,
      totalSize,
      dropCount: this.drops.length,
      erasureParams: this.erasure,
      replication: this.replication
    };
  }

  /**
   * Select drops for storing a shard
   */
  selectDropsForShard(shard, count) {
    // Simple round-robin based on shard index
    // Could be enhanced with stake-weighting, latency, capacity
    const selected = [];
    const startIdx = shard.index % this.drops.length;

    for (let i = 0; i < count && i < this.drops.length; i++) {
      const idx = (startIdx + i) % this.drops.length;
      selected.push(this.drops[idx]);
    }

    return selected;
  }

  /**
   * Check data integrity and repair if needed
   */
  async verify(hash) {
    const manifest = this.manifest.get(hash);
    if (!manifest) return { valid: false, reason: 'not_found' };

    const issues = [];
    const shardStatus = [];

    for (let i = 0; i < manifest.shardHashes.length; i++) {
      const shardHash = manifest.shardHashes[i];
      const dropIds = manifest.locations.get(shardHash) || [];

      let found = 0;
      let valid = 0;

      for (const dropId of dropIds) {
        const drop = this.drops.find(d => d.id === dropId);
        if (drop) {
          const data = await drop.get(shardHash);
          if (data) {
            found++;
            if (Hash.hash(data) === shardHash) {
              valid++;
            }
          }
        }
      }

      shardStatus.push({ shardHash, found, valid, expected: this.replication });

      if (valid < this.replication) {
        issues.push({ shard: i, shardHash, found, valid });
      }
    }

    return {
      valid: issues.length === 0,
      issues,
      shardStatus
    };
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// Activity Store (Specialized for Activity logs)
// ══════════════════════════════════════════════════════════════════════════════

/**
 * Specialized storage for Activity action logs
 */
export class ActivityStore {
  /**
   * @param {Store} store - Underlying storage backend
   */
  constructor(store) {
    this.store = store;
    this.activityIndex = new Map();  // activityId -> { headHash, actionHashes: string[] }
  }

  /**
   * Store an action from an activity
   * @param {Object} activity
   * @param {Object} action
   */
  async storeAction(activity, action) {
    const actionData = new TextEncoder().encode(JSON.stringify(action.toObject()));
    const { hash } = await this.store.put(actionData);

    // Update index
    if (!this.activityIndex.has(activity.id)) {
      this.activityIndex.set(activity.id, {
        headHash: null,
        actionHashes: []
      });
    }

    const index = this.activityIndex.get(activity.id);
    index.actionHashes.push(hash);
    index.headHash = action.hash();

    return hash;
  }

  /**
   * Store entire activity state
   * @param {Object} activity
   */
  async storeActivity(activity) {
    const activityData = new TextEncoder().encode(activity.toJSON());
    const { hash } = await this.store.put(activityData, {
      metadata: { type: 'activity', id: activity.id }
    });

    // Update index
    this.activityIndex.set(activity.id, {
      headHash: activity.headHash,
      actionHashes: activity.actions.map(a => a.hash()),
      snapshotHash: hash
    });

    return hash;
  }

  /**
   * Load activity from storage
   * @param {string} hash - Snapshot hash
   */
  async loadActivity(hash) {
    const data = await this.store.get(hash);
    if (!data) return null;

    const json = new TextDecoder().decode(data);
    return JSON.parse(json);
  }

  /**
   * Get action by hash
   * @param {string} hash
   */
  async getAction(hash) {
    const data = await this.store.get(hash);
    if (!data) return null;

    const json = new TextDecoder().decode(data);
    return JSON.parse(json);
  }

  /**
   * Get activity index
   * @param {string} activityId
   */
  getIndex(activityId) {
    return this.activityIndex.get(activityId) || null;
  }

  /**
   * List indexed activities
   */
  listActivities() {
    return Array.from(this.activityIndex.keys());
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// Default Export
// ══════════════════════════════════════════════════════════════════════════════

export default {
  Store,
  MemoryStore,
  FileStore,
  DistributedStore,
  ActivityStore,
  ErasureCoder,
  DEFAULT_ERASURE_PARAMS,
  DEFAULT_REPLICATION
};
