/**
 * Tests for Inter.Action — Hash-chained transactions with OCP multi-sig
 */

import { Action } from '../src/Action.js';
import Crypto from '../src/Crypto.js';
import Hash from '../src/Hash.js';

describe('Inter.Action', () => {
  describe('construction', () => {
    test('creates action with defaults', () => {
      const action = new Action({ type: 'test', payload: { foo: 'bar' } });
      expect(action.ocp).toBe(1);
      expect(action.type).toBe('test');
      expect(action.payload).toEqual({ foo: 'bar' });
      expect(action.prev).toBeNull();
      expect(action.key).toEqual([]);
      expect(action.sig).toEqual([]);
    });

    test('creates genesis action', () => {
      const action = Action.genesis('init', { balance: 100 });
      expect(action.prev).toBeNull();
      expect(action.type).toBe('init');
      expect(action.payload.balance).toBe(100);
    });

    test('creates chained action', () => {
      const genesis = Action.genesis('init', {});
      const next = Action.after(genesis, 'update', { x: 1 });

      expect(next.prev).toBe(genesis.hash());
      expect(next.type).toBe('update');
    });
  });

  describe('hashing', () => {
    test('produces consistent hash', () => {
      const action = new Action({
        type: 'test',
        payload: { a: 1 },
        ts: 1733335000,
        nonce: new Uint8Array([1, 2, 3, 4])
      });

      const hash1 = action.hash();
      const hash2 = action.hash();
      expect(hash1).toBe(hash2);
    });

    test('hash changes when content changes', () => {
      const a = new Action({ type: 'test', payload: { x: 1 } });
      const b = new Action({ type: 'test', payload: { x: 2 } });
      expect(a.hash()).not.toBe(b.hash());
    });

    test('hash format is sha256:hex', () => {
      const action = new Action({ type: 'test' });
      expect(action.hash()).toMatch(/^sha256:[0-9a-f]{64}$/);
    });
  });

  describe('chain verification', () => {
    test('genesis verifies with null prev', () => {
      const genesis = Action.genesis('init', {});
      expect(genesis.verifyChain(null)).toBe(true);
    });

    test('genesis fails with non-null prev action', () => {
      const genesis = Action.genesis('init', {});
      const other = Action.genesis('other', {});
      expect(genesis.verifyChain(other)).toBe(false);
    });

    test('chained action verifies with correct prev', () => {
      const first = Action.genesis('init', {});
      const second = Action.after(first, 'update', {});
      expect(second.verifyChain(first)).toBe(true);
    });

    test('chained action fails with wrong prev', () => {
      const first = Action.genesis('init', {});
      const second = Action.after(first, 'update', {});
      const wrong = Action.genesis('wrong', {});
      expect(second.verifyChain(wrong)).toBe(false);
    });
  });

  describe('ES256 signing', () => {
    let secret;

    beforeAll(() => {
      secret = Crypto.generateSecret(32);
    });

    test('signs action', async () => {
      const action = Action.genesis('test', {});
      await action.sign(secret, 'ES256');

      expect(action.key.length).toBe(1);
      expect(action.sig.length).toBe(1);
      expect(action.key[0]).toMatch(/^data:key\/es256;base64,/);
    });

    test('verifies signed action', async () => {
      const action = Action.genesis('test', { value: 42 });
      await action.sign(secret, 'ES256');

      const valid = await action.verify();
      expect(valid).toBe(true);
    });

    test('detects tampered payload', async () => {
      const action = Action.genesis('test', { value: 42 });
      await action.sign(secret, 'ES256');

      // Tamper with payload after signing
      action.payload.value = 999;

      const valid = await action.verify();
      expect(valid).toBe(false);
    });
  });

  describe('SPHINCS+-SHA2-128s signing (Post-Quantum)', () => {
    let secret;

    beforeAll(() => {
      secret = Crypto.generateSecret(32);
    });

    test('signs action', async () => {
      const action = Action.genesis('pq-test', {});
      await action.sign(secret, 'SPHINCS+-SHA2-128s');

      expect(action.key[0]).toMatch(/^data:key\/slh-dsa-sha2-128s;base64,/);
    });

    test('verifies signed action', async () => {
      const action = Action.genesis('pq-test', { data: 'quantum-safe' });
      await action.sign(secret, 'SPHINCS+-SHA2-128s');

      const valid = await action.verify();
      expect(valid).toBe(true);
    });
  });

  describe('SPHINCS+ signing (Post-Quantum)', () => {
    let secret;

    beforeAll(() => {
      secret = Crypto.generateSecret(32);
    });

    test('signs action', async () => {
      const action = Action.genesis('sphincs-test', {});
      await action.sign(secret, 'SPHINCS+-SHA2-128s');

      expect(action.key[0]).toMatch(/^data:key\/slh-dsa-sha2-128s;base64,/);
    });

    test('verifies signed action', async () => {
      const action = Action.genesis('sphincs-test', { hash: 'based' });
      await action.sign(secret, 'SPHINCS+-SHA2-128s');

      const valid = await action.verify();
      expect(valid).toBe(true);
    });
  });

  describe('multi-signature', () => {
    let secret1, secret2;

    beforeAll(() => {
      secret1 = Crypto.generateSecret(32);
      secret2 = Crypto.generateSecret(32);
    });

    test('supports multiple signatures', async () => {
      const action = Action.genesis('multi-sig', { amount: 1000 });
      await action.sign(secret1, 'ES256');
      await action.sign(secret2, 'ES256');

      expect(action.key.length).toBe(2);
      expect(action.sig.length).toBe(2);
    });

    test('verifies with minValid policy', async () => {
      // For multi-sig, pre-register all keys first so the canonical form is consistent
      const kp1 = await Crypto.deriveKeypair(secret1, 'ES256');
      const kp2 = await Crypto.deriveKeypair(secret2, 'ES256');

      const action = Action.genesis('multi-sig', {});
      action.key = [
        Crypto.encodeKeyURI(kp1.publicKey, 'ES256'),
        Crypto.encodeKeyURI(kp2.publicKey, 'ES256')
      ].sort();
      action.sig = [null, null];

      // Now sign - each signer signs over the same canonical form
      await action.sign(secret1, 'ES256');
      await action.sign(secret2, 'ES256');

      // Requires at least 2 valid signatures
      const valid = await action.verify({ minValid: 2 });
      expect(valid).toBe(true);
    });

    test('fails when minValid not met', async () => {
      const action = Action.genesis('multi-sig', {});
      await action.sign(secret1, 'ES256');

      // Only 1 signature but requires 2
      const valid = await action.verify({ minValid: 2 });
      expect(valid).toBe(false);
    });

    test('verifies with all policy', async () => {
      // Pre-register all keys for consistent canonical form
      const kp1 = await Crypto.deriveKeypair(secret1, 'ES256');
      const kp2 = await Crypto.deriveKeypair(secret2, 'SPHINCS+-SHA2-128s');

      const action = Action.genesis('all-must-sign', {});
      action.key = [
        Crypto.encodeKeyURI(kp1.publicKey, 'ES256'),
        Crypto.encodeKeyURI(kp2.publicKey, 'SPHINCS+-SHA2-128s')
      ].sort();
      action.sig = [null, null];

      await action.sign(secret1, 'ES256');
      await action.sign(secret2, 'SPHINCS+-SHA2-128s');

      const valid = await action.verify({ all: true });
      expect(valid).toBe(true);
    });

    test('mixed algorithm multi-sig', async () => {
      // Pre-register all keys for consistent canonical form
      const kp1 = await Crypto.deriveKeypair(secret1, 'ES256');
      const kp2 = await Crypto.deriveKeypair(secret2, 'SPHINCS+-SHA2-128s');

      const action = Action.genesis('mixed', {});
      action.key = [
        Crypto.encodeKeyURI(kp1.publicKey, 'ES256'),
        Crypto.encodeKeyURI(kp2.publicKey, 'SPHINCS+-SHA2-128s')
      ].sort();
      action.sig = [null, null];

      await action.sign(secret1, 'ES256');
      await action.sign(secret2, 'SPHINCS+-SHA2-128s');

      // Keys are sorted, check both are present
      expect(action.key.some(k => k.includes('es256'))).toBe(true);
      expect(action.key.some(k => k.includes('slh-dsa-sha2-128s'))).toBe(true);

      const valid = await action.verify({ minValid: 2 });
      expect(valid).toBe(true);
    });
  });

  describe('serialization', () => {
    test('round-trips to object', async () => {
      const secret = Crypto.generateSecret(32);
      const action = Action.genesis('serialize', { foo: 'bar' });
      await action.sign(secret, 'ES256');

      const obj = action.toObject();
      const restored = Action.fromObject(obj);

      expect(restored.hash()).toBe(action.hash());
      expect(restored.type).toBe(action.type);
      expect(restored.payload).toEqual(action.payload);
    });

    test('round-trips to JSON', async () => {
      const action = Action.genesis('json', { num: 42, arr: [1, 2, 3] });

      const json = action.toJSON();
      const restored = Action.fromJSON(json);

      expect(restored.hash()).toBe(action.hash());
    });

    test('preserves signatures through serialization', async () => {
      const secret = Crypto.generateSecret(32);
      const action = Action.genesis('signed', {});
      await action.sign(secret, 'ES256');

      const json = action.toJSON();
      const restored = Action.fromJSON(json);

      const valid = await restored.verify();
      expect(valid).toBe(true);
    });
  });
});
