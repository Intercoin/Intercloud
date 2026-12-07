/**
 * Tests for Inter.Crypto — Crypto-agile signatures and encryption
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

  describe('ES256 (P-256 ECDSA)', () => {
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

    test('rejects wrong public key', async () => {
      const otherSecret = Crypto.generateSecret(32);
      const otherKeypair = await Crypto.deriveKeypair(otherSecret, 'ES256');

      const signature = await Crypto.sign('message', keypair.privateKey, 'ES256');
      const valid = await Crypto.verify('message', signature, otherKeypair.publicKey, 'ES256');
      expect(valid).toBe(false);
    });
  });

  describe('ML-DSA-65 (Post-Quantum Lattice)', () => {
    let secret, keypair;

    beforeAll(async () => {
      secret = Crypto.generateSecret(32);
      keypair = await Crypto.deriveKeypair(secret, 'ML-DSA-65');
    });

    test('derives keypair', () => {
      expect(keypair.privateKey).toBeInstanceOf(Uint8Array);
      expect(keypair.publicKey).toBeInstanceOf(Uint8Array);
      expect(keypair.format).toBe('ML-DSA-65');
    });

    test('signs and verifies message', async () => {
      const message = 'Post-quantum secure message';
      const signature = await Crypto.sign(message, keypair.privateKey, 'ML-DSA-65');
      expect(signature).toBeInstanceOf(Uint8Array);
      expect(signature.length).toBe(3309); // ML-DSA-65 signature size

      const valid = await Crypto.verify(message, signature, keypair.publicKey, 'ML-DSA-65');
      expect(valid).toBe(true);
    });

    test('rejects tampered message', async () => {
      const signature = await Crypto.sign('original', keypair.privateKey, 'ML-DSA-65');
      const valid = await Crypto.verify('tampered', signature, keypair.publicKey, 'ML-DSA-65');
      expect(valid).toBe(false);
    });
  });

  describe('SPHINCS+-SHA2-128f (Post-Quantum Hash-based)', () => {
    let secret, keypair;

    beforeAll(async () => {
      secret = Crypto.generateSecret(32);
      keypair = await Crypto.deriveKeypair(secret, 'SPHINCS+-SHA2-128f');
    });

    test('derives keypair', () => {
      expect(keypair.privateKey).toBeInstanceOf(Uint8Array);
      expect(keypair.publicKey).toBeInstanceOf(Uint8Array);
      expect(keypair.format).toBe('SPHINCS+-SHA2-128f');
    });

    test('signs and verifies message', async () => {
      const message = 'Hash-based signature test';
      const signature = await Crypto.sign(message, keypair.privateKey, 'SPHINCS+-SHA2-128f');
      expect(signature).toBeInstanceOf(Uint8Array);
      expect(signature.length).toBe(17088); // SPHINCS+-SHA2-128f signature size

      const valid = await Crypto.verify(message, signature, keypair.publicKey, 'SPHINCS+-SHA2-128f');
      expect(valid).toBe(true);
    });

    test('rejects tampered message', async () => {
      const signature = await Crypto.sign('original', keypair.privateKey, 'SPHINCS+-SHA2-128f');
      const valid = await Crypto.verify('tampered', signature, keypair.publicKey, 'SPHINCS+-SHA2-128f');
      expect(valid).toBe(false);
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
    test('encodes ES256 key URI', async () => {
      const secret = Crypto.generateSecret(32);
      const keypair = await Crypto.deriveKeypair(secret, 'ES256');

      const uri = Crypto.encodeKeyURI(keypair.publicKey, 'ES256');
      expect(uri).toMatch(/^data:key\/es256;base64,/);
    });

    test('encodes ML-DSA-65 key URI', async () => {
      const secret = Crypto.generateSecret(32);
      const keypair = await Crypto.deriveKeypair(secret, 'ML-DSA-65');

      const uri = Crypto.encodeKeyURI(keypair.publicKey, 'ML-DSA-65');
      expect(uri).toMatch(/^data:key\/ml-dsa-65;base64,/);
    });

    test('encodes SPHINCS+ key URI', async () => {
      const secret = Crypto.generateSecret(32);
      const keypair = await Crypto.deriveKeypair(secret, 'SPHINCS+-SHA2-128f');

      const uri = Crypto.encodeKeyURI(keypair.publicKey, 'SPHINCS+-SHA2-128f');
      expect(uri).toMatch(/^data:key\/sphincs\+-sha2-128f;base64,/);
    });

    test('round-trips key URI', async () => {
      const secret = Crypto.generateSecret(32);
      const keypair = await Crypto.deriveKeypair(secret, 'ES256');

      const uri = Crypto.encodeKeyURI(keypair.publicKey, 'ES256');
      const decoded = Crypto.decodeKeyURI(uri);

      expect(decoded.format).toBe('ES256');
      expect(Hash.toHex(decoded.publicKey)).toBe(Hash.toHex(keypair.publicKey));
    });
  });

  describe('Algorithm registry', () => {
    test('lists all supported algorithms', () => {
      const algs = Crypto.listAlgorithms();
      expect(algs).toContain('ES256');
      expect(algs).toContain('ML-DSA-65');
      expect(algs).toContain('SPHINCS+-SHA2-128f');
      expect(algs).toContain('AES-256-GCM');
    });

    test('identifies post-quantum algorithms', () => {
      expect(Crypto.isPostQuantum('ES256')).toBe(false);
      expect(Crypto.isPostQuantum('ML-DSA-65')).toBe(true);
      expect(Crypto.isPostQuantum('SPHINCS+-SHA2-128f')).toBe(true);
    });

    test('rejects unknown algorithm', async () => {
      const secret = Crypto.generateSecret(32);
      await expect(Crypto.deriveKeypair(secret, 'UNKNOWN')).rejects.toThrow();
    });
  });
});
