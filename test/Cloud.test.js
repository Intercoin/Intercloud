/**
 * Tests for Inter.Cloud — Event propagation, subscriptions, wave routing
 */

import { jest } from '@jest/globals';
import { Cloud, DEFAULT_RATE_LIMIT, createSignedEvent, verifySignedEvent } from '../src/Cloud.js';
import { Activity } from '../src/Activity.js';
import Hash from '../src/Hash.js';
import Crypto from '../src/Crypto.js';

describe('Cloud', () => {
  let cloud;

  beforeEach(() => {
    cloud = new Cloud();
  });

  // ════════════════════════════════════════════════════════════════════════════
  // Activity Registration
  // ════════════════════════════════════════════════════════════════════════════

  describe('activity registration', () => {
    test('registers an activity', () => {
      const activity = new Activity({ id: 'alice' });
      cloud.register(activity);

      expect(cloud.has('alice')).toBe(true);
      expect(cloud.get('alice')).toBe(activity);
    });

    test('lists registered activities', () => {
      cloud.register(new Activity({ id: 'alice' }));
      cloud.register(new Activity({ id: 'bob' }));
      cloud.register(new Activity({ id: 'carol' }));

      expect(cloud.list()).toEqual(['alice', 'bob', 'carol']);
    });

    test('rejects duplicate registration', () => {
      cloud.register(new Activity({ id: 'alice' }));

      expect(() => cloud.register(new Activity({ id: 'alice' })))
        .toThrow("Activity 'alice' already registered");
    });

    test('unregisters an activity', () => {
      cloud.register(new Activity({ id: 'alice' }));
      cloud.unregister('alice');

      expect(cloud.has('alice')).toBe(false);
    });

    test('unregistering removes related subscriptions', () => {
      cloud.register(new Activity({ id: 'alice' }));
      cloud.register(new Activity({ id: 'bob' }));
      cloud.subscribe('bob', 'alice');

      cloud.unregister('alice');

      expect(cloud.getSubscriptions('alice')).toEqual([]);
    });

    test('unregistering removes as subscriber from other activities', () => {
      cloud.register(new Activity({ id: 'alice' }));
      cloud.register(new Activity({ id: 'bob' }));
      cloud.subscribe('bob', 'alice');

      cloud.unregister('bob');

      const subs = cloud.getSubscriptions('alice');
      expect(subs.filter(s => s.subscriberId === 'bob')).toEqual([]);
    });
  });

  // ════════════════════════════════════════════════════════════════════════════
  // Subscriptions
  // ════════════════════════════════════════════════════════════════════════════

  describe('subscriptions', () => {
    beforeEach(() => {
      cloud.register(new Activity({ id: 'alice' }));
      cloud.register(new Activity({ id: 'bob' }));
      cloud.register(new Activity({ id: 'carol' }));
    });

    test('creates a subscription', () => {
      const sub = cloud.subscribe('bob', 'alice');

      expect(sub.subscriberId).toBe('bob');
      expect(sub.publisherId).toBe('alice');
      expect(sub.eventTypes).toEqual(['*']);
      expect(sub.coinTypes).toEqual(['*']);
    });

    test('creates subscription with specific event types', () => {
      const sub = cloud.subscribe('bob', 'alice', {
        eventTypes: ['transfer.completed', 'balance.updated']
      });

      expect(sub.eventTypes).toEqual(['transfer.completed', 'balance.updated']);
    });

    test('creates subscription with coin types', () => {
      const sub = cloud.subscribe('bob', 'alice', {
        coinTypes: ['USD', 'EUR']
      });

      expect(sub.coinTypes).toEqual(['USD', 'EUR']);
    });

    test('creates subscription with rate limits', () => {
      const sub = cloud.subscribe('bob', 'alice', {
        rateLimit: { maxPerSecond: 10 }
      });

      expect(sub.rateLimit.maxPerSecond).toBe(10);
      expect(sub.rateLimit.maxPerMinute).toBe(DEFAULT_RATE_LIMIT.maxPerMinute);
    });

    test('creates subscription with intercoin weight', () => {
      const sub = cloud.subscribe('bob', 'alice', {
        intercoinWeight: 1000
      });

      expect(sub.intercoinWeight).toBe(1000);
    });

    test('rejects self-subscription', () => {
      expect(() => cloud.subscribe('alice', 'alice'))
        .toThrow('Cannot subscribe to self');
    });

    test('rejects subscription to unregistered publisher', () => {
      expect(() => cloud.subscribe('bob', 'unknown'))
        .toThrow("Publisher 'unknown' not registered");
    });

    test('rejects subscription from unregistered subscriber', () => {
      expect(() => cloud.subscribe('unknown', 'alice'))
        .toThrow("Subscriber 'unknown' not registered");
    });

    test('gets subscriptions for a publisher', () => {
      cloud.subscribe('bob', 'alice');
      cloud.subscribe('carol', 'alice');

      const subs = cloud.getSubscriptions('alice');
      expect(subs).toHaveLength(2);
      expect(subs.map(s => s.subscriberId)).toEqual(['bob', 'carol']);
    });

    test('gets subscriptions where activity is subscriber', () => {
      cloud.subscribe('bob', 'alice');
      cloud.subscribe('bob', 'carol');

      const subs = cloud.getSubscribedTo('bob');
      expect(subs).toHaveLength(2);
      expect(subs.map(s => s.publisherId)).toEqual(['alice', 'carol']);
    });

    test('unsubscribes', () => {
      cloud.subscribe('bob', 'alice');
      cloud.unsubscribe('bob', 'alice');

      expect(cloud.getSubscriptions('alice')).toEqual([]);
    });
  });

  // ════════════════════════════════════════════════════════════════════════════
  // Event Emission
  // ════════════════════════════════════════════════════════════════════════════

  describe('event emission', () => {
    beforeEach(() => {
      cloud.register(new Activity({ id: 'alice' }));
      cloud.register(new Activity({ id: 'bob' }));
    });

    test('emits an event', () => {
      const event = cloud.emit('alice', 'transfer.completed', { amount: 100 });

      expect(event.type).toBe('transfer.completed');
      expect(event.source).toBe('alice');
      expect(event.payload).toEqual({ amount: 100 });
      expect(event.timestamp).toBeDefined();
      expect(event.nonce).toBeDefined();
    });

    test('routes event to subscriber', () => {
      cloud.subscribe('bob', 'alice');

      const received = [];
      cloud.get('bob').on('transfer.completed', (event) => {
        received.push(event);
      });

      cloud.emit('alice', 'transfer.completed', { amount: 100 });

      expect(received).toHaveLength(1);
      expect(received[0].payload).toEqual({ amount: 100 });
    });

    test('filters by event type', () => {
      cloud.subscribe('bob', 'alice', {
        eventTypes: ['transfer.completed']
      });

      const received = [];
      cloud.get('bob').on('*', (event) => {
        received.push(event);
      });

      cloud.emit('alice', 'transfer.completed', { amount: 100 });
      cloud.emit('alice', 'balance.updated', { balance: 500 });

      expect(received).toHaveLength(1);
      expect(received[0].type).toBe('transfer.completed');
    });

    test('supports wildcard event types', () => {
      cloud.subscribe('bob', 'alice', {
        eventTypes: ['*']
      });

      const received = [];
      cloud.get('bob').on('*', (event) => {
        received.push(event);
      });

      cloud.emit('alice', 'transfer.completed', {});
      cloud.emit('alice', 'balance.updated', {});

      expect(received).toHaveLength(2);
    });

    test('supports prefix matching for event types', () => {
      cloud.subscribe('bob', 'alice', {
        eventTypes: ['transfer.*']
      });

      const received = [];
      cloud.get('bob').on('*', (event) => {
        received.push(event);
      });

      cloud.emit('alice', 'transfer.completed', {});
      cloud.emit('alice', 'transfer.pending', {});
      cloud.emit('alice', 'balance.updated', {});

      expect(received).toHaveLength(2);
    });

    test('calls global event hook', () => {
      const events = [];
      cloud.onEvent = (info) => events.push(info);

      cloud.emit('alice', 'test', {});

      expect(events).toHaveLength(1);
      expect(events[0].publisherId).toBe('alice');
    });

    test('rejects emit from unregistered activity', () => {
      expect(() => cloud.emit('unknown', 'test', {}))
        .toThrow("Publisher 'unknown' not registered");
    });
  });

  // ════════════════════════════════════════════════════════════════════════════
  // Rate Limiting
  // ════════════════════════════════════════════════════════════════════════════

  describe('rate limiting', () => {
    beforeEach(() => {
      cloud.register(new Activity({ id: 'alice' }));
      cloud.register(new Activity({ id: 'bob' }));
    });

    test('enforces per-second rate limit', () => {
      cloud.subscribe('bob', 'alice', {
        rateLimit: { maxPerSecond: 2 }
      });

      const received = [];
      cloud.get('bob').on('*', (event) => {
        received.push(event);
      });

      // Emit 5 events rapidly
      for (let i = 0; i < 5; i++) {
        cloud.emit('alice', 'test', { i });
      }

      // Only 2 should get through
      expect(received).toHaveLength(2);
    });

    test('calls error hook on rate limit exceeded', () => {
      const errors = [];
      cloud.onError = (err) => errors.push(err);

      cloud.subscribe('bob', 'alice', {
        rateLimit: { maxPerSecond: 1 }
      });

      cloud.emit('alice', 'test', {});
      cloud.emit('alice', 'test', {});

      expect(errors).toHaveLength(1);
      expect(errors[0].type).toBe('rate_limit');
      expect(errors[0].reason).toBe('Per-second rate limit exceeded');
    });

    test('provides rate limit stats', () => {
      cloud.subscribe('bob', 'alice');

      cloud.emit('alice', 'test', {});
      cloud.emit('alice', 'test', {});

      const stats = cloud.getRateLimitStats('alice', 'bob');
      expect(stats.second.used).toBe(2);
      expect(stats.minute.used).toBe(2);
    });
  });

  // ════════════════════════════════════════════════════════════════════════════
  // Wave Propagation
  // ════════════════════════════════════════════════════════════════════════════

  describe('wave propagation', () => {
    beforeEach(() => {
      cloud.register(new Activity({ id: 'alice' }));
      cloud.register(new Activity({ id: 'bob' }));
      cloud.register(new Activity({ id: 'carol' }));
      cloud.register(new Activity({ id: 'dave' }));
    });

    test('propagates wave through chain', () => {
      // alice -> bob -> carol
      cloud.subscribe('bob', 'alice');
      cloud.subscribe('carol', 'bob');

      const received = { bob: [], carol: [] };
      cloud.get('bob').on('test', (e) => {
        received.bob.push(e);
      });
      cloud.get('carol').on('test', (e) => received.carol.push(e));

      const result = cloud.propagate('alice', {
        type: 'test',
        source: 'alice',
        payload: { original: true }
      });

      // Wave propagates through the chain: alice -> bob -> carol
      expect(result.results.filter(r => r.delivered)).toHaveLength(2);
      expect(received.bob).toHaveLength(1);
      expect(received.carol).toHaveLength(1);

      // Check wave metadata
      expect(received.bob[0].wave.origin).toBe('alice');
      expect(received.bob[0].wave.depth).toBe(0);
      expect(received.carol[0].wave.origin).toBe('alice');
      expect(received.carol[0].wave.depth).toBe(1);
    });

    test('detects and prevents cycles', () => {
      // alice -> bob -> carol -> alice (cycle)
      cloud.subscribe('bob', 'alice');
      cloud.subscribe('carol', 'bob');
      cloud.subscribe('alice', 'carol');

      const result = cloud.propagate('alice', {
        type: 'test',
        source: 'alice',
        payload: {}
      });

      // Should detect cycle and skip
      const cycleSkips = result.results.filter(r => r.reason === 'cycle_detected');
      // The cycle back to alice is prevented
      expect(result.results.filter(r => r.delivered)).toHaveLength(2); // bob, carol
    });

    test('respects max wave depth', () => {
      cloud = new Cloud({ maxWaveDepth: 2 });

      cloud.register(new Activity({ id: 'a' }));
      cloud.register(new Activity({ id: 'b' }));
      cloud.register(new Activity({ id: 'c' }));
      cloud.register(new Activity({ id: 'd' }));

      // Chain: a -> b -> c -> d
      cloud.subscribe('b', 'a');
      cloud.subscribe('c', 'b');
      cloud.subscribe('d', 'c');

      const result = cloud.propagate('a', { type: 'test', source: 'a', payload: {} });

      // Should stop at depth 2
      expect(result.results.filter(r => r.delivered).length).toBeLessThanOrEqual(2);
    });

    test('adds wave metadata to events', () => {
      cloud.subscribe('bob', 'alice');

      let receivedEvent = null;
      cloud.get('bob').on('test', (e) => {
        receivedEvent = e;
      });

      cloud.propagate('alice', {
        type: 'test',
        source: 'alice',
        payload: {}
      });

      expect(receivedEvent.wave).toBeDefined();
      expect(receivedEvent.wave.origin).toBe('alice');
      expect(receivedEvent.wave.depth).toBe(0);
      expect(receivedEvent.wave.path).toContain('alice');
    });

    test('calls wave hook on completion', () => {
      let waveInfo = null;
      cloud.onWave = (info) => {
        waveInfo = info;
      };

      cloud.subscribe('bob', 'alice');
      cloud.subscribe('carol', 'alice');

      cloud.propagate('alice', {
        type: 'test',
        source: 'alice',
        payload: {}
      });

      expect(waveInfo).toBeDefined();
      expect(waveInfo.origin).toBe('alice');
      expect(waveInfo.totalDelivered).toBe(2);
    });

    test('fan-out to multiple subscribers', () => {
      // alice fans out to bob, carol, dave
      cloud.subscribe('bob', 'alice');
      cloud.subscribe('carol', 'alice');
      cloud.subscribe('dave', 'alice');

      const result = cloud.propagate('alice', {
        type: 'test',
        source: 'alice',
        payload: {}
      });

      expect(result.results.filter(r => r.delivered)).toHaveLength(3);
    });
  });

  // ════════════════════════════════════════════════════════════════════════════
  // Statistics
  // ════════════════════════════════════════════════════════════════════════════

  describe('statistics', () => {
    test('provides cloud stats', () => {
      cloud.register(new Activity({ id: 'alice' }));
      cloud.register(new Activity({ id: 'bob' }));
      cloud.subscribe('bob', 'alice', { intercoinWeight: 100 });

      const stats = cloud.stats();

      expect(stats.activityCount).toBe(2);
      expect(stats.subscriptionCount).toBe(1);
      expect(stats.totalIntercoinWeight).toBe(100);
    });
  });

  // ════════════════════════════════════════════════════════════════════════════
  // Action Execution
  // ════════════════════════════════════════════════════════════════════════════

  describe('action execution', () => {
    test('executes action on activity', async () => {
      const secret = Crypto.generateSecret();
      const { privateKey } = await Crypto.deriveKeypair(secret, 'ES256');
      const activity = new Activity({
        id: 'alice',
        secret: privateKey
      });
      cloud.register(activity);

      const result = await cloud.execute('alice', 'test', { data: 123 }, {
        secret: privateKey
      });

      expect(result.action).toBeDefined();
    });

    test('rejects execution on unregistered activity', async () => {
      await expect(cloud.execute('unknown', 'test', {}))
        .rejects.toThrow("Activity 'unknown' not registered");
    });
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// Signed Events
// ══════════════════════════════════════════════════════════════════════════════

describe('Signed Events', () => {
  test('creates unsigned event', async () => {
    const event = await createSignedEvent('alice', 'test', { data: 123 });

    expect(event.type).toBe('test');
    expect(event.source).toBe('alice');
    expect(event.payload).toEqual({ data: 123 });
    expect(event.signature).toBeUndefined();
  });

  test('creates signed event', async () => {
    const secret = Crypto.generateSecret();
    const { privateKey, publicKey } = await Crypto.deriveKeypair(secret, 'ES256');

    const event = await createSignedEvent('alice', 'test', { data: 123 }, privateKey, 'ES256');

    expect(event.signature).toBeDefined();
    expect(event.signature.algorithm).toBe('ES256');
    expect(event.signature.bytes).toBeDefined();
  });

  test('verifies signed event', async () => {
    const secret = Crypto.generateSecret();
    const { privateKey, publicKey } = await Crypto.deriveKeypair(secret, 'ES256');

    const event = await createSignedEvent('alice', 'test', { data: 123 }, privateKey, 'ES256');

    const valid = await verifySignedEvent(event, publicKey);
    expect(valid).toBe(true);
  });

  test('rejects tampered event', async () => {
    const secret = Crypto.generateSecret();
    const { privateKey, publicKey } = await Crypto.deriveKeypair(secret, 'ES256');

    const event = await createSignedEvent('alice', 'test', { data: 123 }, privateKey, 'ES256');
    event.payload.data = 456; // Tamper

    const valid = await verifySignedEvent(event, publicKey);
    expect(valid).toBe(false);
  });

  test('rejects unsigned event in verification', async () => {
    const event = await createSignedEvent('alice', 'test', { data: 123 });

    const valid = await verifySignedEvent(event, new Uint8Array(32));
    expect(valid).toBe(false);
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// Integration: Multi-hop Event Flow
// ══════════════════════════════════════════════════════════════════════════════

describe('Integration: Multi-hop Event Flow', () => {
  test('payment notification chain', async () => {
    const cloud = new Cloud();

    // Setup: Bank -> Merchant -> Customer notification chain
    const bank = new Activity({ id: 'bank' });
    const merchant = new Activity({ id: 'merchant' });
    const customer = new Activity({ id: 'customer' });

    cloud.register(bank);
    cloud.register(merchant);
    cloud.register(customer);

    // Subscriptions
    cloud.subscribe('merchant', 'bank', { eventTypes: ['payment.*'] });
    cloud.subscribe('customer', 'merchant', { eventTypes: ['order.*'] });

    // Track received events
    const events = { merchant: [], customer: [] };
    merchant.on('payment.received', (e) => events.merchant.push(e));
    customer.on('order.confirmed', (e) => events.customer.push(e));

    // Bank emits payment received
    cloud.emit('bank', 'payment.received', {
      orderId: 'ORD-123',
      amount: 50.00,
      currency: 'USD'
    });

    expect(events.merchant).toHaveLength(1);
    expect(events.merchant[0].payload.amount).toBe(50.00);

    // Merchant confirms order
    cloud.emit('merchant', 'order.confirmed', {
      orderId: 'ORD-123',
      status: 'shipped'
    });

    expect(events.customer).toHaveLength(1);
    expect(events.customer[0].payload.status).toBe('shipped');
  });

  test('security weight accumulation', () => {
    const cloud = new Cloud();

    // Create network with varying security weights
    const central = new Activity({ id: 'central-bank' });
    const bank1 = new Activity({ id: 'bank1' });
    const bank2 = new Activity({ id: 'bank2' });
    const bank3 = new Activity({ id: 'bank3' });

    cloud.register(central);
    cloud.register(bank1);
    cloud.register(bank2);
    cloud.register(bank3);

    cloud.subscribe('bank1', 'central-bank', { intercoinWeight: 1000000 });
    cloud.subscribe('bank2', 'central-bank', { intercoinWeight: 500000 });
    cloud.subscribe('bank3', 'central-bank', { intercoinWeight: 250000 });

    const stats = cloud.stats();
    expect(stats.totalIntercoinWeight).toBe(1750000);
  });
});
