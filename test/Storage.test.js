/**
 * Tests for Inter.Storage — Pluggable storage with erasure coding
 */

import { jest } from '@jest/globals';
import {
  Store,
  MemoryStore,
  FileStore,
  DistributedStore,
  ActivityStore,
  ErasureCoder,
  DEFAULT_ERASURE_PARAMS,
  DEFAULT_REPLICATION
} from '../src/Storage.js';
import { Activity } from '../src/Activity.js';
import Crypto from '../src/Crypto.js';
import Hash from '../src/Hash.js';

// ══════════════════════════════════════════════════════════════════════════════
// Memory Store
// ══════════════════════════════════════════════════════════════════════════════

describe('MemoryStore', () => {
  let store;

  beforeEach(() => {
    store = new MemoryStore({ encrypted: false });
  });

  describe('put and get', () => {
    test('stores and retrieves string data', async () => {
      const { hash } = await store.put('hello world');
      const data = await store.get(hash);

      expect(new TextDecoder().decode(data)).toBe('hello world');
    });

    test('stores and retrieves binary data', async () => {
      const original = new Uint8Array([1, 2, 3, 4, 5]);
      const { hash } = await store.put(original);
      const data = await store.get(hash);

      expect(data).toEqual(original);
    });

    test('returns null for missing hash', async () => {
      const data = await store.get('sha256:nonexistent');
      expect(data).toBeNull();
    });

    test('returns consistent hash for same content', async () => {
      const { hash: h1 } = await store.put('same content');
      const { hash: h2 } = await store.put('same content');

      expect(h1).toBe(h2);
    });

    test('returns different hash for different content', async () => {
      const { hash: h1 } = await store.put('content A');
      const { hash: h2 } = await store.put('content B');

      expect(h1).not.toBe(h2);
    });

    test('returns size in result', async () => {
      const { size } = await store.put('hello');
      expect(size).toBe(5);
    });
  });

  describe('has', () => {
    test('returns true for existing data', async () => {
      const { hash } = await store.put('test data');
      expect(await store.has(hash)).toBe(true);
    });

    test('returns false for missing data', async () => {
      expect(await store.has('sha256:missing')).toBe(false);
    });
  });

  describe('delete', () => {
    test('removes data', async () => {
      const { hash } = await store.put('to delete');
      const deleted = await store.delete(hash);

      expect(deleted).toBe(true);
      expect(await store.has(hash)).toBe(false);
    });

    test('returns false for missing data', async () => {
      const deleted = await store.delete('sha256:missing');
      expect(deleted).toBe(false);
    });
  });

  describe('list', () => {
    test('lists all stored hashes', async () => {
      const { hash: h1 } = await store.put('data 1');
      const { hash: h2 } = await store.put('data 2');
      const { hash: h3 } = await store.put('data 3');

      const list = await store.list();

      expect(list).toContain(h1);
      expect(list).toContain(h2);
      expect(list).toContain(h3);
    });

    test('supports limit and offset', async () => {
      for (let i = 0; i < 10; i++) {
        await store.put(`data ${i}`);
      }

      const page1 = await store.list({ limit: 3, offset: 0 });
      const page2 = await store.list({ limit: 3, offset: 3 });

      expect(page1).toHaveLength(3);
      expect(page2).toHaveLength(3);
      expect(page1).not.toEqual(page2);
    });
  });

  describe('stats', () => {
    test('returns count and total size', async () => {
      await store.put('hello'); // 5 bytes
      await store.put('world'); // 5 bytes

      const stats = await store.stats();

      expect(stats.count).toBe(2);
      expect(stats.totalSize).toBe(10);
    });
  });

  describe('encryption', () => {
    test('encrypts data when enabled', async () => {
      const key = Crypto.generateSecret();
      const encryptedStore = new MemoryStore({
        encrypted: true,
        encryptionKey: key
      });

      const original = 'secret data';
      const { hash } = await encryptedStore.put(original);

      // Data should be encrypted in storage
      const chunk = encryptedStore.chunks.get(hash);
      const storedData = new TextDecoder().decode(chunk.data);
      expect(storedData).not.toBe(original);

      // But retrieval should decrypt
      const retrieved = await encryptedStore.get(hash);
      expect(new TextDecoder().decode(retrieved)).toBe(original);
    });
  });

  describe('clear', () => {
    test('removes all data', async () => {
      await store.put('data 1');
      await store.put('data 2');

      await store.clear();

      const stats = await store.stats();
      expect(stats.count).toBe(0);
    });
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// Erasure Coder
// ══════════════════════════════════════════════════════════════════════════════

describe('ErasureCoder', () => {
  describe('encode', () => {
    test('creates correct number of shards', () => {
      const coder = new ErasureCoder({ dataShards: 4, parityShards: 2 });
      const data = new Uint8Array(100);

      const shards = coder.encode(data);

      expect(shards).toHaveLength(6); // 4 data + 2 parity
      expect(shards.filter(s => !s.isParity)).toHaveLength(4);
      expect(shards.filter(s => s.isParity)).toHaveLength(2);
    });

    test('shards have correct indices', () => {
      const coder = new ErasureCoder({ dataShards: 3, parityShards: 1 });
      const data = new Uint8Array(30);

      const shards = coder.encode(data);

      expect(shards[0].index).toBe(0);
      expect(shards[1].index).toBe(1);
      expect(shards[2].index).toBe(2);
      expect(shards[3].index).toBe(3);
    });

    test('each shard has a hash', () => {
      const coder = new ErasureCoder({ dataShards: 2, parityShards: 1 });
      const data = new Uint8Array(20);

      const shards = coder.encode(data);

      for (const shard of shards) {
        expect(shard.hash).toBeDefined();
        expect(shard.hash.startsWith('sha256:')).toBe(true);
      }
    });
  });

  describe('decode', () => {
    test('reconstructs original data with all shards', () => {
      const coder = new ErasureCoder({ dataShards: 4, parityShards: 2 });
      const original = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);

      const shards = coder.encode(original);
      const decoded = coder.decode(shards, original.length);

      expect(decoded).toEqual(original);
    });

    test('reconstructs with missing parity shards', () => {
      const coder = new ErasureCoder({ dataShards: 4, parityShards: 2 });
      const original = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);

      const shards = coder.encode(original);
      const dataOnly = shards.filter(s => !s.isParity);
      const decoded = coder.decode(dataOnly, original.length);

      expect(decoded).toEqual(original);
    });

    test('throws when insufficient shards', () => {
      const coder = new ErasureCoder({ dataShards: 4, parityShards: 2 });
      const original = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);

      const shards = coder.encode(original);
      const insufficient = shards.slice(0, 2); // Only 2 shards

      expect(() => coder.decode(insufficient, original.length))
        .toThrow('Need 4 shards');
    });
  });

  describe('verifyShard', () => {
    test('returns true for valid shard', () => {
      const coder = new ErasureCoder({ dataShards: 2, parityShards: 1 });
      const data = new Uint8Array([1, 2, 3, 4]);

      const shards = coder.encode(data);

      expect(coder.verifyShard(shards[0])).toBe(true);
    });

    test('returns false for corrupted shard', () => {
      const coder = new ErasureCoder({ dataShards: 2, parityShards: 1 });
      const data = new Uint8Array([1, 2, 3, 4]);

      const shards = coder.encode(data);
      shards[0].data[0] = 99; // Corrupt

      expect(coder.verifyShard(shards[0])).toBe(false);
    });
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// Distributed Store
// ══════════════════════════════════════════════════════════════════════════════

describe('DistributedStore', () => {
  let drops;
  let distStore;

  beforeEach(() => {
    // Create 5 drops (memory stores)
    drops = [];
    for (let i = 0; i < 5; i++) {
      drops.push(new MemoryStore({ id: `drop-${i}`, encrypted: false }));
    }

    distStore = new DistributedStore({
      drops,
      replication: 3,
      erasure: { dataShards: 3, parityShards: 1 },
      encrypted: false
    });
  });

  describe('construction', () => {
    test('creates with drops', () => {
      expect(distStore.getDrops()).toHaveLength(5);
    });

    test('addDrop adds a new drop', () => {
      const newDrop = new MemoryStore({ id: 'new-drop' });
      distStore.addDrop(newDrop);

      expect(distStore.getDrops()).toHaveLength(6);
    });

    test('removeDrop removes a drop', () => {
      distStore.removeDrop('drop-0');

      expect(distStore.getDrops()).toHaveLength(4);
    });
  });

  describe('put and get', () => {
    test('stores and retrieves data', async () => {
      const { hash } = await distStore.put('distributed data');
      const data = await distStore.get(hash);

      expect(new TextDecoder().decode(data)).toBe('distributed data');
    });

    test('distributes shards across drops', async () => {
      const { hash } = await distStore.put('sharded data');

      // Check that shards are stored in multiple drops
      let totalShards = 0;
      for (const drop of drops) {
        const stats = await drop.stats();
        totalShards += stats.count;
      }

      // Should have 4 shards (3 data + 1 parity) × 3 replicas = 12 total
      expect(totalShards).toBe(12);
    });

    test('returns null for missing hash', async () => {
      const data = await distStore.get('sha256:missing');
      expect(data).toBeNull();
    });
  });

  describe('has', () => {
    test('returns true for stored data', async () => {
      const { hash } = await distStore.put('test');
      expect(await distStore.has(hash)).toBe(true);
    });

    test('returns false for missing data', async () => {
      expect(await distStore.has('sha256:missing')).toBe(false);
    });
  });

  describe('delete', () => {
    test('removes data from all drops', async () => {
      const { hash } = await distStore.put('to delete');
      await distStore.delete(hash);

      expect(await distStore.has(hash)).toBe(false);

      // Verify no shards remain
      let totalShards = 0;
      for (const drop of drops) {
        const stats = await drop.stats();
        totalShards += stats.count;
      }
      expect(totalShards).toBe(0);
    });
  });

  describe('list', () => {
    test('lists stored content hashes', async () => {
      const { hash: h1 } = await distStore.put('data 1');
      const { hash: h2 } = await distStore.put('data 2');

      const list = await distStore.list();

      expect(list).toContain(h1);
      expect(list).toContain(h2);
    });
  });

  describe('stats', () => {
    test('returns count and size', async () => {
      await distStore.put('hello'); // 5 bytes
      await distStore.put('world'); // 5 bytes

      const stats = await distStore.stats();

      expect(stats.count).toBe(2);
      expect(stats.totalSize).toBe(10);
      expect(stats.dropCount).toBe(5);
    });
  });

  describe('verify', () => {
    test('reports valid when all shards present', async () => {
      const { hash } = await distStore.put('verify me');

      const result = await distStore.verify(hash);

      expect(result.valid).toBe(true);
      expect(result.issues).toHaveLength(0);
    });

    test('reports issues when drops are missing', async () => {
      const { hash } = await distStore.put('verify me');

      // Clear one drop
      await drops[0].clear();

      const result = await distStore.verify(hash);

      // Some shards will have fewer than replication copies
      expect(result.shardStatus.some(s => s.valid < distStore.replication)).toBe(true);
    });
  });

  describe('error handling', () => {
    test('rejects put when insufficient drops', async () => {
      const tinyStore = new DistributedStore({
        drops: [new MemoryStore()],
        replication: 3
      });

      await expect(tinyStore.put('data'))
        .rejects.toThrow('Need 3 drops, have 1');
    });
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// Activity Store
// ══════════════════════════════════════════════════════════════════════════════

describe('ActivityStore', () => {
  let store;
  let activityStore;

  beforeEach(() => {
    store = new MemoryStore({ encrypted: false });
    activityStore = new ActivityStore(store);
  });

  describe('storeActivity', () => {
    test('stores activity snapshot', async () => {
      const activity = new Activity({ id: 'test-activity' });
      const secret = Crypto.generateSecret();
      const { privateKey } = await Crypto.deriveKeypair(secret, 'ES256');

      await activity.createAction('action-1', { value: 1 }, privateKey);

      const hash = await activityStore.storeActivity(activity);

      expect(hash).toBeDefined();
      expect(activityStore.getIndex('test-activity')).toBeDefined();
    });

    test('loads stored activity', async () => {
      const activity = new Activity({
        id: 'test-activity',
        initialState: { counter: 0 }
      });
      const secret = Crypto.generateSecret();
      const { privateKey } = await Crypto.deriveKeypair(secret, 'ES256');

      await activity.createAction('increment', { value: 1 }, privateKey);

      const hash = await activityStore.storeActivity(activity);
      const loaded = await activityStore.loadActivity(hash);

      expect(loaded.id).toBe('test-activity');
      expect(loaded.actions).toHaveLength(1);
    });
  });

  describe('storeAction', () => {
    test('stores individual action', async () => {
      const activity = new Activity({ id: 'test-activity' });
      const secret = Crypto.generateSecret();
      const { privateKey } = await Crypto.deriveKeypair(secret, 'ES256');

      const result = await activity.createAction('test', { data: 'value' }, privateKey);
      const hash = await activityStore.storeAction(activity, result.action);

      expect(hash).toBeDefined();
    });

    test('updates activity index', async () => {
      const activity = new Activity({ id: 'test-activity' });
      const secret = Crypto.generateSecret();
      const { privateKey } = await Crypto.deriveKeypair(secret, 'ES256');

      const result1 = await activity.createAction('a1', {}, privateKey);
      await activityStore.storeAction(activity, result1.action);

      const result2 = await activity.createAction('a2', {}, privateKey);
      await activityStore.storeAction(activity, result2.action);

      const index = activityStore.getIndex('test-activity');
      expect(index.actionHashes).toHaveLength(2);
      expect(index.headHash).toBe(result2.action.hash());
    });
  });

  describe('getAction', () => {
    test('retrieves stored action', async () => {
      const activity = new Activity({ id: 'test-activity' });
      const secret = Crypto.generateSecret();
      const { privateKey } = await Crypto.deriveKeypair(secret, 'ES256');

      const result = await activity.createAction('test-type', { data: 123 }, privateKey);
      const hash = await activityStore.storeAction(activity, result.action);

      const retrieved = await activityStore.getAction(hash);

      expect(retrieved.type).toBe('test-type');
      expect(retrieved.payload.data).toBe(123);
    });
  });

  describe('listActivities', () => {
    test('lists indexed activities', async () => {
      const secret = Crypto.generateSecret();
      const { privateKey } = await Crypto.deriveKeypair(secret, 'ES256');

      const a1 = new Activity({ id: 'activity-1' });
      await a1.createAction('a', {}, privateKey);
      await activityStore.storeActivity(a1);

      const a2 = new Activity({ id: 'activity-2' });
      await a2.createAction('b', {}, privateKey);
      await activityStore.storeActivity(a2);

      const list = activityStore.listActivities();

      expect(list).toContain('activity-1');
      expect(list).toContain('activity-2');
    });
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// Integration Tests
// ══════════════════════════════════════════════════════════════════════════════

describe('Integration: Storage Layer', () => {
  test('full workflow: store, verify, retrieve with encryption', async () => {
    const key = Crypto.generateSecret();

    // Create distributed store with encryption
    const drops = [];
    for (let i = 0; i < 4; i++) {
      drops.push(new MemoryStore({ id: `drop-${i}`, encrypted: false }));
    }

    const distStore = new DistributedStore({
      drops,
      replication: 2,
      erasure: { dataShards: 2, parityShards: 1 },
      encrypted: true,
      encryptionKey: key
    });

    // Store sensitive data
    const original = 'This is confidential information';
    const { hash } = await distStore.put(original);

    // Verify integrity
    const verifyResult = await distStore.verify(hash);
    expect(verifyResult.valid).toBe(true);

    // Retrieve and decrypt
    const retrieved = await distStore.get(hash);
    expect(new TextDecoder().decode(retrieved)).toBe(original);
  });

  test('survives drop failures', async () => {
    const drops = [];
    for (let i = 0; i < 5; i++) {
      drops.push(new MemoryStore({ id: `drop-${i}`, encrypted: false }));
    }

    const distStore = new DistributedStore({
      drops,
      replication: 3,
      erasure: { dataShards: 2, parityShards: 1 },
      encrypted: false
    });

    // Store data
    const { hash } = await distStore.put('resilient data');

    // Simulate drop failures (clear 2 drops)
    await drops[0].clear();
    await drops[1].clear();

    // Should still be able to retrieve (have enough replicas)
    const retrieved = await distStore.get(hash);
    expect(new TextDecoder().decode(retrieved)).toBe('resilient data');
  });

  test('activity persistence across store instances', async () => {
    // First instance stores activity
    const store1 = new MemoryStore({ encrypted: false });
    const activityStore1 = new ActivityStore(store1);

    const secret = Crypto.generateSecret();
    const { privateKey } = await Crypto.deriveKeypair(secret, 'ES256');

    const activity = new Activity({
      id: 'persistent-activity',
      initialState: { value: 0 }
    });

    await activity.createAction('set', { value: 42 }, privateKey);
    const snapshotHash = await activityStore1.storeActivity(activity);

    // Simulate serializing the store (in real scenario, this would be persisted)
    const hashes = await store1.list();
    const serialized = new Map();
    for (const h of hashes) {
      serialized.set(h, await store1.get(h));
    }

    // Second instance loads from "persisted" data
    const store2 = new MemoryStore({ encrypted: false });
    for (const [h, data] of serialized) {
      await store2.put(data);
    }

    const activityStore2 = new ActivityStore(store2);
    const loaded = await activityStore2.loadActivity(snapshotHash);

    expect(loaded.id).toBe('persistent-activity');
    expect(loaded.actions).toHaveLength(1);
  });
});
