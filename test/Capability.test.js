/**
 * Tests for Inter.Capability — Cryptographic delegation
 */

import { jest } from '@jest/globals';
import {
  CapabilityBuilder,
  CapabilityVerifier,
  CapabilityStore,
  capability,
  createRootCapability,
  delegate,
  toToken,
  fromToken
} from '../src/Capability.js';
import Crypto from '../src/Crypto.js';

// ══════════════════════════════════════════════════════════════════════════════
// Test Utilities
// ══════════════════════════════════════════════════════════════════════════════

async function createTestKeypair(name = 'test') {
  const secret = Crypto.generateSecret();
  const keypair = await Crypto.deriveKeypair(secret, 'ES256');
  return {
    name,
    secret: keypair.privateKey,  // Use derived privateKey, not raw secret
    publicKey: keypair.publicKey,
    keyURI: `did:key:${name}`
  };
}

// ══════════════════════════════════════════════════════════════════════════════
// CapabilityBuilder Tests
// ══════════════════════════════════════════════════════════════════════════════

describe('CapabilityBuilder', () => {
  let alice;

  beforeEach(async () => {
    alice = await createTestKeypair('alice');
  });

  test('should build basic capability', () => {
    const cap = capability()
      .issuer(alice.keyURI)
      .holder('did:key:bob')
      .resource('/activities/123')
      .actions('read', 'write')
      .build();

    expect(cap.id).toBeDefined();
    expect(cap.issuer).toBe(alice.keyURI);
    expect(cap.holder).toBe('did:key:bob');
    expect(cap.resource).toBe('/activities/123');
    expect(cap.actions).toEqual(['read', 'write']);
    expect(cap.delegationDepth).toBe(0);
  });

  test('should set expiration time', () => {
    const expiry = Date.now() + 3600000;
    const cap = capability()
      .issuer(alice.keyURI)
      .holder('did:key:bob')
      .expiresAt(expiry)
      .build();

    expect(cap.constraints.expiresAt).toBe(expiry);
  });

  test('should set expiration duration', () => {
    const before = Date.now();
    const cap = capability()
      .issuer(alice.keyURI)
      .holder('did:key:bob')
      .expiresIn(3600000)
      .build();

    expect(cap.constraints.expiresAt).toBeGreaterThanOrEqual(before + 3600000);
  });

  test('should set notBefore constraint', () => {
    const notBefore = Date.now() + 1000;
    const cap = capability()
      .issuer(alice.keyURI)
      .holder('did:key:bob')
      .notBefore(notBefore)
      .build();

    expect(cap.constraints.notBefore).toBe(notBefore);
  });

  test('should set maxUses constraint', () => {
    const cap = capability()
      .issuer(alice.keyURI)
      .holder('did:key:bob')
      .maxUses(10)
      .build();

    expect(cap.constraints.maxUses).toBe(10);
  });

  test('should set maxDelegationDepth', () => {
    const cap = capability()
      .issuer(alice.keyURI)
      .holder('did:key:bob')
      .maxDelegationDepth(3)
      .build();

    expect(cap.constraints.maxDelegationDepth).toBe(3);
  });

  test('should set custom constraints', () => {
    const cap = capability()
      .issuer(alice.keyURI)
      .holder('did:key:bob')
      .constraint('ipAllowlist', ['192.168.1.0/24'])
      .build();

    expect(cap.constraints.ipAllowlist).toEqual(['192.168.1.0/24']);
  });

  test('should sign capability', async () => {
    const cap = await capability()
      .issuer(alice.keyURI)
      .holder('did:key:bob')
      .resource('/test')
      .actions('read')
      .sign(alice.secret, 'ES256');

    expect(cap.signature).toBeDefined();
    expect(cap.signature.algorithm).toBe('ES256');
    expect(cap.signature.bytes.length).toBeGreaterThan(0);
  });

  test('should track delegation depth', () => {
    const parentCap = capability()
      .issuer(alice.keyURI)
      .holder('did:key:bob')
      .build();

    const childCap = capability()
      .issuer('did:key:bob')
      .holder('did:key:carol')
      .delegatedFrom(parentCap)
      .build();

    expect(parentCap.delegationDepth).toBe(0);
    expect(childCap.delegationDepth).toBe(1);
    expect(childCap.parent).toBe(parentCap.id);
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// CapabilityVerifier Tests
// ══════════════════════════════════════════════════════════════════════════════

describe('CapabilityVerifier', () => {
  let alice, bob;
  let verifier;

  beforeEach(async () => {
    alice = await createTestKeypair('alice');
    bob = await createTestKeypair('bob');

    verifier = new CapabilityVerifier({
      keyResolver: async (uri) => {
        if (uri === alice.keyURI) return alice.publicKey;
        if (uri === bob.keyURI) return bob.publicKey;
        return null;
      }
    });
  });

  describe('signature verification', () => {
    test('should verify valid signature', async () => {
      const cap = await capability()
        .issuer(alice.keyURI)
        .holder(bob.keyURI)
        .resource('/test')
        .actions('read')
        .sign(alice.secret, 'ES256');

      const valid = await verifier.verifySignature(cap);
      expect(valid).toBe(true);
    });

    test('should reject invalid signature', async () => {
      const cap = await capability()
        .issuer(alice.keyURI)
        .holder(bob.keyURI)
        .resource('/test')
        .actions('read')
        .sign(alice.secret, 'ES256');

      // Tamper with signature
      cap.signature.bytes[0] ^= 0xFF;

      const valid = await verifier.verifySignature(cap);
      expect(valid).toBe(false);
    });

    test('should reject unsigned capability', async () => {
      const cap = capability()
        .issuer(alice.keyURI)
        .holder(bob.keyURI)
        .build();

      const valid = await verifier.verifySignature(cap);
      expect(valid).toBe(false);
    });
  });

  describe('time constraints', () => {
    test('should accept valid time window', () => {
      const cap = capability()
        .issuer(alice.keyURI)
        .holder(bob.keyURI)
        .notBefore(Date.now() - 1000)
        .expiresAt(Date.now() + 1000)
        .build();

      const result = verifier.checkTimeConstraints(cap);
      expect(result.valid).toBe(true);
    });

    test('should reject not-yet-valid capability', () => {
      const cap = capability()
        .issuer(alice.keyURI)
        .holder(bob.keyURI)
        .notBefore(Date.now() + 10000)
        .build();

      const result = verifier.checkTimeConstraints(cap);
      expect(result.valid).toBe(false);
      expect(result.reason).toBe('not_yet_valid');
    });

    test('should reject expired capability', () => {
      const cap = capability()
        .issuer(alice.keyURI)
        .holder(bob.keyURI)
        .expiresAt(Date.now() - 1000)
        .build();

      const result = verifier.checkTimeConstraints(cap);
      expect(result.valid).toBe(false);
      expect(result.reason).toBe('expired');
    });
  });

  describe('action checking', () => {
    test('should allow specified action', () => {
      const cap = capability()
        .issuer(alice.keyURI)
        .holder(bob.keyURI)
        .actions('read', 'write')
        .build();

      expect(verifier.checkAction(cap, 'read')).toBe(true);
      expect(verifier.checkAction(cap, 'write')).toBe(true);
    });

    test('should reject unspecified action', () => {
      const cap = capability()
        .issuer(alice.keyURI)
        .holder(bob.keyURI)
        .actions('read')
        .build();

      expect(verifier.checkAction(cap, 'write')).toBe(false);
    });

    test('should allow wildcard action', () => {
      const cap = capability()
        .issuer(alice.keyURI)
        .holder(bob.keyURI)
        .actions('*')
        .build();

      expect(verifier.checkAction(cap, 'anything')).toBe(true);
    });
  });

  describe('resource checking', () => {
    test('should match exact resource', () => {
      const cap = capability()
        .issuer(alice.keyURI)
        .holder(bob.keyURI)
        .resource('/activities/123')
        .build();

      expect(verifier.checkResource(cap, '/activities/123')).toBe(true);
      expect(verifier.checkResource(cap, '/activities/456')).toBe(false);
    });

    test('should match wildcard resource', () => {
      const cap = capability()
        .issuer(alice.keyURI)
        .holder(bob.keyURI)
        .resource('*')
        .build();

      expect(verifier.checkResource(cap, '/anything')).toBe(true);
    });

    test('should match prefix resource', () => {
      const cap = capability()
        .issuer(alice.keyURI)
        .holder(bob.keyURI)
        .resource('/activities/*')
        .build();

      expect(verifier.checkResource(cap, '/activities/123')).toBe(true);
      expect(verifier.checkResource(cap, '/activities/456/actions')).toBe(true);
      expect(verifier.checkResource(cap, '/users/123')).toBe(false);
    });
  });

  describe('full verification', () => {
    test('should fully verify valid capability', async () => {
      const cap = await capability()
        .issuer(alice.keyURI)
        .holder(bob.keyURI)
        .resource('/test')
        .actions('read', 'write')
        .sign(alice.secret, 'ES256');

      const result = await verifier.verify(cap, 'read', '/test');
      expect(result.valid).toBe(true);
    });

    test('should reject capability for wrong action', async () => {
      const cap = await capability()
        .issuer(alice.keyURI)
        .holder(bob.keyURI)
        .resource('/test')
        .actions('read')
        .sign(alice.secret, 'ES256');

      const result = await verifier.verify(cap, 'write', '/test');
      expect(result.valid).toBe(false);
      expect(result.reason).toBe('action_not_allowed');
    });

    test('should reject capability for wrong resource', async () => {
      const cap = await capability()
        .issuer(alice.keyURI)
        .holder(bob.keyURI)
        .resource('/test')
        .actions('read')
        .sign(alice.secret, 'ES256');

      const result = await verifier.verify(cap, 'read', '/other');
      expect(result.valid).toBe(false);
      expect(result.reason).toBe('resource_not_allowed');
    });
  });

  describe('chain verification', () => {
    test('should verify valid delegation chain', async () => {
      const carol = await createTestKeypair('carol');
      verifier = new CapabilityVerifier({
        keyResolver: async (uri) => {
          if (uri === alice.keyURI) return alice.publicKey;
          if (uri === bob.keyURI) return bob.publicKey;
          if (uri === carol.keyURI) return carol.publicKey;
          return null;
        }
      });

      // Alice -> Bob -> Carol
      const rootCap = await capability()
        .issuer(alice.keyURI)
        .holder(bob.keyURI)
        .resource('/test/*')
        .actions('read', 'write', 'delegate')
        .sign(alice.secret, 'ES256');

      const childCap = await capability()
        .issuer(bob.keyURI)
        .holder(carol.keyURI)
        .resource('/test/*')
        .actions('read')
        .delegatedFrom(rootCap)
        .sign(bob.secret, 'ES256');

      const chain = [rootCap, childCap];
      const result = await verifier.verifyChain(chain, 'read', '/test/123');
      expect(result.valid).toBe(true);
    });

    test('should reject broken chain', async () => {
      const carol = await createTestKeypair('carol');
      verifier = new CapabilityVerifier({
        keyResolver: async (uri) => {
          if (uri === alice.keyURI) return alice.publicKey;
          if (uri === bob.keyURI) return bob.publicKey;
          if (uri === carol.keyURI) return carol.publicKey;
          return null;
        }
      });

      const rootCap = await capability()
        .issuer(alice.keyURI)
        .holder(bob.keyURI)
        .resource('/test')
        .actions('read', 'delegate')
        .sign(alice.secret, 'ES256');

      // Carol claims to be delegated by Bob but doesn't link properly
      // (parent is correct but issuer != parent.holder creates delegation mismatch)
      const fakeChild = await capability()
        .issuer(carol.keyURI)  // Wrong! Should be bob (the parent's holder)
        .holder('did:key:dave')
        .resource('/test')
        .actions('read')
        .delegatedFrom(rootCap)
        .sign(carol.secret, 'ES256');  // Valid signature by carol

      const chain = [rootCap, fakeChild];
      const result = await verifier.verifyChain(chain, 'read', '/test');
      expect(result.valid).toBe(false);
      expect(result.reason).toBe('delegation_mismatch');  // parent.holder (bob) != child.issuer (carol)
    });

    test('should reject empty chain', async () => {
      const result = await verifier.verifyChain([], 'read', '/test');
      expect(result.valid).toBe(false);
      expect(result.reason).toBe('empty_chain');
    });
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// CapabilityStore Tests
// ══════════════════════════════════════════════════════════════════════════════

describe('CapabilityStore', () => {
  let store;
  let alice, bob;

  beforeEach(async () => {
    store = new CapabilityStore();
    alice = await createTestKeypair('alice');
    bob = await createTestKeypair('bob');
  });

  test('should store and retrieve capability', () => {
    const cap = capability()
      .issuer(alice.keyURI)
      .holder(bob.keyURI)
      .resource('/test')
      .actions('read')
      .build();

    store.add(cap);
    expect(store.get(cap.id)).toEqual(cap);
  });

  test('should index by holder', () => {
    const cap1 = capability()
      .issuer(alice.keyURI)
      .holder(bob.keyURI)
      .resource('/test1')
      .build();

    const cap2 = capability()
      .issuer(alice.keyURI)
      .holder(bob.keyURI)
      .resource('/test2')
      .build();

    store.add(cap1).add(cap2);

    const caps = store.getForHolder(bob.keyURI);
    expect(caps.length).toBe(2);
  });

  test('should index by resource', () => {
    const cap = capability()
      .issuer(alice.keyURI)
      .holder(bob.keyURI)
      .resource('/activities/123')
      .build();

    store.add(cap);

    const caps = store.getForResource('/activities/123');
    expect(caps.length).toBe(1);
    expect(caps[0].id).toBe(cap.id);
  });

  test('should find capabilities by criteria', () => {
    const cap1 = capability()
      .issuer(alice.keyURI)
      .holder(bob.keyURI)
      .resource('/test')
      .actions('read')
      .build();

    const cap2 = capability()
      .issuer(alice.keyURI)
      .holder(bob.keyURI)
      .resource('/test')
      .actions('write')
      .build();

    store.add(cap1).add(cap2);

    const readCaps = store.find({ action: 'read' });
    expect(readCaps.length).toBe(1);
    expect(readCaps[0].id).toBe(cap1.id);
  });

  test('should revoke capability', async () => {
    const cap = capability()
      .issuer(alice.keyURI)
      .holder(bob.keyURI)
      .resource('/test')
      .build();

    store.add(cap);
    await store.revoke(cap.id, alice.secret, alice.keyURI, 'test revocation');

    expect(store.isRevoked(cap.id)).toBe(true);

    const revocation = store.getRevocation(cap.id);
    expect(revocation.revokedBy).toBe(alice.keyURI);
    expect(revocation.reason).toBe('test revocation');
  });

  test('should cascade revocation to children', async () => {
    const parentCap = capability()
      .issuer(alice.keyURI)
      .holder(bob.keyURI)
      .resource('/test')
      .build();

    const childCap = capability()
      .issuer(bob.keyURI)
      .holder('did:key:carol')
      .resource('/test')
      .delegatedFrom(parentCap)
      .build();

    store.add(parentCap).add(childCap);
    await store.revoke(parentCap.id, alice.secret, alice.keyURI, 'revoked');

    expect(store.isRevoked(parentCap.id)).toBe(true);
    expect(store.isRevoked(childCap.id)).toBe(true);
  });

  test('should track usage count', () => {
    const cap = capability()
      .issuer(alice.keyURI)
      .holder(bob.keyURI)
      .build();

    store.add(cap);

    expect(store.getUsageCount(cap.id)).toBe(0);
    store.recordUsage(cap.id);
    expect(store.getUsageCount(cap.id)).toBe(1);
    store.recordUsage(cap.id);
    expect(store.getUsageCount(cap.id)).toBe(2);
  });

  test('should detect exceeded max uses', () => {
    const cap = capability()
      .issuer(alice.keyURI)
      .holder(bob.keyURI)
      .maxUses(2)
      .build();

    store.add(cap);

    expect(store.hasExceededMaxUses(cap.id)).toBe(false);
    store.recordUsage(cap.id);
    expect(store.hasExceededMaxUses(cap.id)).toBe(false);
    store.recordUsage(cap.id);
    expect(store.hasExceededMaxUses(cap.id)).toBe(true);
  });

  test('should build delegation chain', async () => {
    const carol = await createTestKeypair('carol');

    const rootCap = capability()
      .issuer(alice.keyURI)
      .holder(bob.keyURI)
      .resource('/test')
      .build();

    const childCap = capability()
      .issuer(bob.keyURI)
      .holder(carol.keyURI)
      .delegatedFrom(rootCap)
      .build();

    store.add(rootCap).add(childCap);

    const chain = store.buildChain(childCap.id);
    expect(chain.length).toBe(2);
    expect(chain[0].id).toBe(rootCap.id);
    expect(chain[1].id).toBe(childCap.id);
  });

  test('should filter by multiple criteria', () => {
    const cap1 = capability()
      .issuer(alice.keyURI)
      .holder(bob.keyURI)
      .resource('/test')
      .actions('read')
      .expiresAt(Date.now() + 10000)
      .build();

    const cap2 = capability()
      .issuer(alice.keyURI)
      .holder(bob.keyURI)
      .resource('/test')
      .actions('read')
      .expiresAt(Date.now() - 1000)  // Expired
      .build();

    store.add(cap1).add(cap2);

    const validCaps = store.find({
      holder: bob.keyURI,
      action: 'read',
      excludeExpired: true
    });

    expect(validCaps.length).toBe(1);
    expect(validCaps[0].id).toBe(cap1.id);
  });

  test('should report statistics', () => {
    const cap1 = capability()
      .issuer(alice.keyURI)
      .holder(bob.keyURI)
      .resource('/test1')
      .build();

    const cap2 = capability()
      .issuer(alice.keyURI)
      .holder('did:key:carol')
      .resource('/test2')
      .build();

    store.add(cap1).add(cap2);

    const stats = store.stats();
    expect(stats.totalCapabilities).toBe(2);
    expect(stats.uniqueHolders).toBe(2);
    expect(stats.uniqueResources).toBe(2);
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// Token Serialization Tests
// ══════════════════════════════════════════════════════════════════════════════

describe('Token Serialization', () => {
  test('should serialize and deserialize capability', async () => {
    const alice = await createTestKeypair('alice');

    const cap = await capability()
      .issuer(alice.keyURI)
      .holder('did:key:bob')
      .resource('/test')
      .actions('read', 'write')
      .expiresIn(3600000)
      .sign(alice.secret, 'ES256');

    const token = toToken(cap);
    expect(typeof token).toBe('string');

    const restored = fromToken(token);
    expect(restored.id).toBe(cap.id);
    expect(restored.issuer).toBe(cap.issuer);
    expect(restored.holder).toBe(cap.holder);
    expect(restored.actions).toEqual(cap.actions);
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// Convenience Function Tests
// ══════════════════════════════════════════════════════════════════════════════

describe('createRootCapability', () => {
  test('should create signed root capability', async () => {
    const alice = await createTestKeypair('alice');

    const cap = await createRootCapability({
      issuer: alice.keyURI,
      holder: 'did:key:bob',
      resource: '/activities/*',
      actions: ['read', 'write'],
      secret: alice.secret,
      expiresIn: 3600000,
      maxDelegationDepth: 3
    });

    expect(cap.id).toBeDefined();
    expect(cap.signature).toBeDefined();
    expect(cap.delegationDepth).toBe(0);
    expect(cap.constraints.maxDelegationDepth).toBe(3);
    expect(cap.actions).toEqual(['read', 'write']);
  });
});

describe('delegate', () => {
  let alice, bob;

  beforeEach(async () => {
    alice = await createTestKeypair('alice');
    bob = await createTestKeypair('bob');
  });

  test('should create delegated capability', async () => {
    const parentCap = await createRootCapability({
      issuer: alice.keyURI,
      holder: bob.keyURI,
      resource: '/test/*',
      actions: ['read', 'write', 'delegate'],
      secret: alice.secret
    });

    const childCap = await delegate(parentCap, {
      holder: 'did:key:carol',
      secret: bob.secret,
      actions: ['read']
    });

    expect(childCap.issuer).toBe(bob.keyURI);
    expect(childCap.holder).toBe('did:key:carol');
    expect(childCap.parent).toBe(parentCap.id);
    expect(childCap.delegationDepth).toBe(1);
    expect(childCap.actions).toEqual(['read']);
  });

  test('should inherit parent expiration', async () => {
    const expiry = Date.now() + 3600000;
    const parentCap = await createRootCapability({
      issuer: alice.keyURI,
      holder: bob.keyURI,
      resource: '/test',
      actions: ['read', 'delegate'],
      secret: alice.secret,
      expiresAt: expiry
    });

    const childCap = await delegate(parentCap, {
      holder: 'did:key:carol',
      secret: bob.secret
    });

    expect(childCap.constraints.expiresAt).toBe(expiry);
  });

  test('should constrain to shorter expiration', async () => {
    const parentExpiry = Date.now() + 7200000;
    const childExpiry = Date.now() + 3600000;

    const parentCap = await createRootCapability({
      issuer: alice.keyURI,
      holder: bob.keyURI,
      resource: '/test',
      actions: ['read', 'delegate'],
      secret: alice.secret,
      expiresAt: parentExpiry
    });

    const childCap = await delegate(parentCap, {
      holder: 'did:key:carol',
      secret: bob.secret,
      expiresAt: childExpiry
    });

    expect(childCap.constraints.expiresAt).toBe(childExpiry);
  });

  test('should not allow longer expiration than parent', async () => {
    const parentExpiry = Date.now() + 3600000;
    const longerExpiry = Date.now() + 7200000;

    const parentCap = await createRootCapability({
      issuer: alice.keyURI,
      holder: bob.keyURI,
      resource: '/test',
      actions: ['read', 'delegate'],
      secret: alice.secret,
      expiresAt: parentExpiry
    });

    const childCap = await delegate(parentCap, {
      holder: 'did:key:carol',
      secret: bob.secret,
      expiresAt: longerExpiry
    });

    // Should be capped to parent's expiration
    expect(childCap.constraints.expiresAt).toBe(parentExpiry);
  });

  test('should reject escalating actions', async () => {
    const parentCap = await createRootCapability({
      issuer: alice.keyURI,
      holder: bob.keyURI,
      resource: '/test',
      actions: ['read', 'delegate'],  // No 'write'
      secret: alice.secret
    });

    await expect(
      delegate(parentCap, {
        holder: 'did:key:carol',
        secret: bob.secret,
        actions: ['read', 'write']  // Trying to add 'write'
      })
    ).rejects.toThrow(/Cannot grant action 'write'/);
  });

  test('should reject delegation without delegate permission', async () => {
    const parentCap = await createRootCapability({
      issuer: alice.keyURI,
      holder: bob.keyURI,
      resource: '/test',
      actions: ['read'],  // No 'delegate'
      secret: alice.secret
    });

    await expect(
      delegate(parentCap, {
        holder: 'did:key:carol',
        secret: bob.secret
      })
    ).rejects.toThrow(/does not allow delegation/);
  });

  test('should reject exceeding max delegation depth', async () => {
    const parentCap = await createRootCapability({
      issuer: alice.keyURI,
      holder: bob.keyURI,
      resource: '/test',
      actions: ['read', 'delegate'],
      secret: alice.secret,
      maxDelegationDepth: 0  // Cannot delegate further
    });

    await expect(
      delegate(parentCap, {
        holder: 'did:key:carol',
        secret: bob.secret
      })
    ).rejects.toThrow(/Maximum delegation depth exceeded/);
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// Revocation Integration Tests
// ══════════════════════════════════════════════════════════════════════════════

describe('Revocation with Verifier', () => {
  test('should reject revoked capability during verification', async () => {
    const alice = await createTestKeypair('alice');
    const store = new CapabilityStore();

    const cap = await capability()
      .issuer(alice.keyURI)
      .holder('did:key:bob')
      .resource('/test')
      .actions('read')
      .sign(alice.secret, 'ES256');

    store.add(cap);

    const verifier = new CapabilityVerifier({
      keyResolver: async (uri) => uri === alice.keyURI ? alice.publicKey : null,
      revocationChecker: async (capId) => store.isRevoked(capId)
    });

    // Verify before revocation
    let result = await verifier.verify(cap, 'read', '/test');
    expect(result.valid).toBe(true);

    // Revoke
    await store.revoke(cap.id, alice.secret, alice.keyURI, 'test');

    // Verify after revocation
    result = await verifier.verify(cap, 'read', '/test');
    expect(result.valid).toBe(false);
    expect(result.reason).toBe('revoked');
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// SPHINCS+ Algorithm Tests
// ══════════════════════════════════════════════════════════════════════════════

describe('Capability with SPHINCS+', () => {
  test('should sign capability with SPHINCS+', async () => {
    const secret = Crypto.generateSecret();
    const keypair = await Crypto.deriveKeypair(secret, 'SPHINCS+-SHA2-128s');

    // For SPHINCS+, we need to use the full privateKey (secretKey), not the seed
    const cap = await capability()
      .issuer('did:key:sphincs-alice')
      .holder('did:key:bob')
      .resource('/quantum-safe')
      .actions('read')
      .sign(keypair.privateKey, 'SPHINCS+-SHA2-128s');

    expect(cap.signature).toBeDefined();
    expect(cap.signature.algorithm).toBe('SPHINCS+-SHA2-128s');

    // Verify with SPHINCS+
    const verifier = new CapabilityVerifier();
    const valid = await verifier.verifySignature(cap, keypair.publicKey);
    expect(valid).toBe(true);
  });
});
