/**
 * Tests for Inter.Crypto — SPHINCS+ signatures and AES encryption
 *
 * SPHINCS+-SHA2-128s is the ONLY recommended signature algorithm for Intercloud:
 * - Stateless, hash-based, quantum-resistant
 * - ~8KB signatures (smaller than 128f)
 * - Eternal verifiability — no lattice assumptions to break
 */

import Crypto from '../src/Crypto.js';
import Hash from '../src/Hash.js';

describe('Inter.Crypto', () => {
  describe('generateSecret', () => {
    test('generates bytes of specified length', () => {
      const secret = Crypto.generateSecret(32);
      expect(secret).toBeInstanceOf(Uint8Array);
      expect(secret.length).toBe(32);
    });

    test('generates unique values', () => {
      const a = Crypto.generateSecret(32);
      const b = Crypto.generateSecret(32);
      expect(Hash.toHex(a)).not.toBe(Hash.toHex(b));
    });
  });

  describe('deriveSecret', () => {
    test('produces deterministic output', async () => {
      const master = Crypto.generateSecret(32);
      const a = await Crypto.deriveSecret(master, 'test-purpose');
      const b = await Crypto.deriveSecret(master, 'test-purpose');
      expect(Hash.toHex(a)).toBe(Hash.toHex(b));
    });

    test('different purposes produce different secrets', async () => {
      const master = Crypto.generateSecret(32);
      const a = await Crypto.deriveSecret(master, 'purpose-a');
      const b = await Crypto.deriveSecret(master, 'purpose-b');
      expect(Hash.toHex(a)).not.toBe(Hash.toHex(b));
    });
  });

  describe('SPHINCS+-SHA2-128s (DEFAULT - Quantum-resistant Hash-based)', () => {
    let secret, keypair;

    beforeAll(async () => {
      secret = Crypto.generateSecret(32);
      // Default format is now SPHINCS+-SHA2-128s
      keypair = await Crypto.deriveKeypair(secret);
    });

    test('derives keypair', () => {
      expect(keypair.privateKey).toBeInstanceOf(Uint8Array);
      expect(keypair.publicKey).toBeInstanceOf(Uint8Array);
      expect(keypair.format).toBe('SPHINCS+-SHA2-128s');
    });

    test('signs and verifies message', async () => {
      const message = 'Hash-based signature test for eternal verifiability';
      // Default format is SPHINCS+-SHA2-128s
      const signature = await Crypto.sign(message, keypair.privateKey);
      expect(signature).toBeInstanceOf(Uint8Array);
      expect(signature.length).toBe(7856); // SPHINCS+-SHA2-128s signature size

      const valid = await Crypto.verify(message, signature, keypair.publicKey);
      expect(valid).toBe(true);
    });

    test('rejects tampered message', async () => {
      const signature = await Crypto.sign('original', keypair.privateKey);
      const valid = await Crypto.verify('tampered', signature, keypair.publicKey);
      expect(valid).toBe(false);
    });

    test('rejects wrong public key', async () => {
      const otherSecret = Crypto.generateSecret(32);
      const otherKeypair = await Crypto.deriveKeypair(otherSecret);

      const signature = await Crypto.sign('message', keypair.privateKey);
      const valid = await Crypto.verify('message', signature, otherKeypair.publicKey);
      expect(valid).toBe(false);
    });

    test('both signatures verify (randomized is acceptable)', async () => {
      const message = 'Randomized test';
      const sig1 = await Crypto.sign(message, keypair.privateKey);
      const sig2 = await Crypto.sign(message, keypair.privateKey);

      // Both signatures should be valid, even if different (randomized)
      const valid1 = await Crypto.verify(message, sig1, keypair.publicKey);
      const valid2 = await Crypto.verify(message, sig2, keypair.publicKey);
      expect(valid1).toBe(true);
      expect(valid2).toBe(true);
    });
  });

  describe('ES256 (Legacy - NOT recommended)', () => {
    let secret, keypair;

    beforeAll(async () => {
      secret = Crypto.generateSecret(32);
      keypair = await Crypto.deriveKeypair(secret, 'ES256');
    });

    test('derives keypair', () => {
      expect(keypair.privateKey).toBeInstanceOf(Uint8Array);
      expect(keypair.publicKey).toBeInstanceOf(Uint8Array);
      expect(keypair.format).toBe('ES256');
    });

    test('signs and verifies message', async () => {
      const message = 'Hello, Intercloud!';
      const signature = await Crypto.sign(message, keypair.privateKey, 'ES256');
      expect(signature).toBeInstanceOf(Uint8Array);

      const valid = await Crypto.verify(message, signature, keypair.publicKey, 'ES256');
      expect(valid).toBe(true);
    });

    test('rejects tampered message', async () => {
      const signature = await Crypto.sign('original', keypair.privateKey, 'ES256');
      const valid = await Crypto.verify('tampered', signature, keypair.publicKey, 'ES256');
      expect(valid).toBe(false);
    });

    test('ES256 is NOT post-quantum', () => {
      expect(Crypto.isPostQuantum('ES256')).toBe(false);
    });
  });

  describe('AES-256-GCM', () => {
    test('encrypts and decrypts', () => {
      const key = Crypto.generateSecret(32);
      const plaintext = 'Secret message';

      const encrypted = Crypto.encrypt(plaintext, key);
      expect(encrypted).toBeInstanceOf(Uint8Array);

      const decrypted = Crypto.decrypt(encrypted, key);
      expect(decrypted).toBe(plaintext);
    });

    test('encryption is not deterministic (random IV)', () => {
      const key = Crypto.generateSecret(32);
      const plaintext = 'Secret message';

      const enc1 = Crypto.encrypt(plaintext, key);
      const enc2 = Crypto.encrypt(plaintext, key);

      expect(Hash.toHex(enc1)).not.toBe(Hash.toHex(enc2));
    });

    test('decryption fails with wrong key', () => {
      const key1 = Crypto.generateSecret(32);
      const key2 = Crypto.generateSecret(32);

      const encrypted = Crypto.encrypt('Secret', key1);

      expect(() => Crypto.decrypt(encrypted, key2)).toThrow();
    });
  });

  describe('Key URI encoding (OCP format)', () => {
    test('encodes SPHINCS+ key URI (default)', async () => {
      const secret = Crypto.generateSecret(32);
      const keypair = await Crypto.deriveKeypair(secret);

      const uri = Crypto.encodeKeyURI(keypair.publicKey);
      expect(uri).toMatch(/^data:key\/slh-dsa-sha2-128s;base64,/);
    });

    test('encodes ES256 key URI', async () => {
      const secret = Crypto.generateSecret(32);
      const keypair = await Crypto.deriveKeypair(secret, 'ES256');

      const uri = Crypto.encodeKeyURI(keypair.publicKey, 'ES256');
      expect(uri).toMatch(/^data:key\/es256;base64,/);
    });

    test('round-trips SPHINCS+ key URI', async () => {
      const secret = Crypto.generateSecret(32);
      const keypair = await Crypto.deriveKeypair(secret);

      const uri = Crypto.encodeKeyURI(keypair.publicKey, 'SPHINCS+-SHA2-128s');
      const decoded = Crypto.decodeKeyURI(uri);

      expect(decoded.format).toBe('SPHINCS+-SHA2-128s');
      expect(Hash.toHex(decoded.publicKey)).toBe(Hash.toHex(keypair.publicKey));
    });

    test('round-trips ES256 key URI', async () => {
      const secret = Crypto.generateSecret(32);
      const keypair = await Crypto.deriveKeypair(secret, 'ES256');

      const uri = Crypto.encodeKeyURI(keypair.publicKey, 'ES256');
      const decoded = Crypto.decodeKeyURI(uri);

      expect(decoded.format).toBe('ES256');
      expect(Hash.toHex(decoded.publicKey)).toBe(Hash.toHex(keypair.publicKey));
    });
  });

  describe('Algorithm registry', () => {
    test('lists supported algorithms', () => {
      const algs = Crypto.listAlgorithms();
      expect(algs).toContain('SPHINCS+-SHA2-128s');
      expect(algs).toContain('ES256');
      expect(algs).toContain('AES-256-GCM');
    });

    test('ML-DSA is NOT supported (lattice-based)', () => {
      const algs = Crypto.listAlgorithms();
      expect(algs).not.toContain('ML-DSA-65');
    });

    test('identifies post-quantum algorithms', () => {
      expect(Crypto.isPostQuantum('ES256')).toBe(false);
      expect(Crypto.isPostQuantum('SPHINCS+-SHA2-128s')).toBe(true);
    });

    test('SPHINCS+ is recommended', () => {
      const sphincs = Crypto.ALGORITHMS['SPHINCS+-SHA2-128s'];
      expect(sphincs.recommended).toBe(true);

      const es256 = Crypto.ALGORITHMS['ES256'];
      expect(es256.recommended).toBe(false);
    });

    test('rejects unknown algorithm', async () => {
      const secret = Crypto.generateSecret(32);
      await expect(Crypto.deriveKeypair(secret, 'UNKNOWN')).rejects.toThrow();
    });

    test('rejects ML-DSA explicitly', async () => {
      const secret = Crypto.generateSecret(32);
      await expect(Crypto.deriveKeypair(secret, 'ML-DSA-65')).rejects.toThrow();
    });
  });
});
