/**
 * Inter.Crypto — Crypto-agile signing and encryption
 *
 * SPHINCS+-SHA2-128s is the ONLY signature algorithm for Intercloud:
 *   - Stateless, hash-based, quantum-resistant
 *   - ~8KB signatures (smaller than 128f)
 *   - Eternal verifiability — no lattice assumptions to break
 *   - Required for Proof of Corruption that remains valid forever
 *
 * ES256 is available for compatibility but NOT recommended.
 * ML-DSA/Dilithium is EXPLICITLY EXCLUDED — lattice-based schemes
 * may be broken by future quantum algorithms.
 *
 * Encryption:
 *   - AES-256-GCM — symmetric encryption for action payloads
 *
 * Key derivation:
 *   - HKDF-SHA256 for deterministic key derivation
 */

import { createHash, createHmac, createCipheriv, createDecipheriv, randomBytes } from 'crypto';
import Hash from './Hash.js';

// ══════════════════════════════════════════════════════════════════════════════
// Algorithm Registry — crypto agility via format specifiers
// ══════════════════════════════════════════════════════════════════════════════

export const ALGORITHMS = {
  // ═══════════════════════════════════════════════════════════════════════════
  // SPHINCS+-SHA2-128s — THE ONLY RECOMMENDED SIGNATURE ALGORITHM
  // ═══════════════════════════════════════════════════════════════════════════
  'SPHINCS+-SHA2-128s': {
    type: 'signature',
    keySize: 32,          // seed
    publicKeySize: 32,
    secretKeySize: 64,
    sigSize: 7856,        // ~8KB, smaller than 128f
    postQuantum: true,
    recommended: true,    // USE THIS
    description: 'SPHINCS+ SHA2-128s (stateless hash-based, eternal verifiability)'
  },

  // ═══════════════════════════════════════════════════════════════════════════
  // Legacy/compatibility algorithms — NOT RECOMMENDED
  // ═══════════════════════════════════════════════════════════════════════════
  'ES256': {
    type: 'signature',
    keySize: 32,
    sigSize: 64,
    postQuantum: false,
    recommended: false,   // Quantum-vulnerable
    description: 'ECDSA P-256 with SHA-256 (NOT quantum-resistant)'
  },

  // NOTE: ML-DSA/Dilithium is EXPLICITLY NOT SUPPORTED
  // Lattice-based schemes may be broken by future quantum algorithms.
  // For eternal verifiability (Proof of Corruption), only hash-based is acceptable.

  // ═══════════════════════════════════════════════════════════════════════════
  // Encryption algorithms
  // ═══════════════════════════════════════════════════════════════════════════
  'AES-256-GCM': {
    type: 'encryption',
    keySize: 32,
    ivSize: 12,
    tagSize: 16,
    description: 'AES-256 in GCM mode'
  }
};

// ══════════════════════════════════════════════════════════════════════════════
// HKDF — Key derivation (RFC 5869)
// ══════════════════════════════════════════════════════════════════════════════

/**
 * HKDF-Extract: PRK = HMAC-Hash(salt, IKM)
 * @param {Buffer} ikm - Input key material
 * @param {Buffer} salt - Salt (optional, defaults to HashLen zeros)
 * @param {string} hashAlg - 'sha256' or 'sha512'
 * @returns {Buffer} Pseudorandom key
 */
function hkdfExtract(ikm, salt, hashAlg = 'sha256') {
  const hashLen = hashAlg === 'sha512' ? 64 : 32;
  if (!salt || salt.length === 0) {
    salt = Buffer.alloc(hashLen, 0);
  }
  return createHmac(hashAlg, salt).update(ikm).digest();
}

/**
 * HKDF-Expand: OKM = T(1) || T(2) || ... || T(N)
 * @param {Buffer} prk - Pseudorandom key
 * @param {Buffer} info - Context info
 * @param {number} length - Output length
 * @param {string} hashAlg - 'sha256' or 'sha512'
 * @returns {Buffer} Output key material
 */
function hkdfExpand(prk, info, length, hashAlg = 'sha256') {
  const hashLen = hashAlg === 'sha512' ? 64 : 32;
  const n = Math.ceil(length / hashLen);
  const okm = [];
  let t = Buffer.alloc(0);

  for (let i = 1; i <= n; i++) {
    t = createHmac(hashAlg, prk)
      .update(t)
      .update(info)
      .update(Buffer.from([i]))
      .digest();
    okm.push(t);
  }

  return Buffer.concat(okm).subarray(0, length);
}

/**
 * Full HKDF: derive key material from seed
 * @param {Uint8Array|Buffer} ikm - Input key material (seed)
 * @param {string} info - Context string
 * @param {number} length - Output length
 * @param {Uint8Array|Buffer} salt - Optional salt
 * @returns {Uint8Array} Derived key material
 */
export function hkdf(ikm, info, length, salt = null) {
  const ikmBuf = Buffer.from(ikm);
  const saltBuf = salt ? Buffer.from(salt) : null;
  const infoBuf = Buffer.from(info, 'utf8');

  const prk = hkdfExtract(ikmBuf, saltBuf, 'sha256');
  const okm = hkdfExpand(prk, infoBuf, length, 'sha256');

  return new Uint8Array(okm);
}

// ══════════════════════════════════════════════════════════════════════════════
// Key Generation and Derivation
// ══════════════════════════════════════════════════════════════════════════════

/**
 * Generate a random secret
 * @param {number} length - Number of bytes
 * @returns {Uint8Array}
 */
export function generateSecret(length = 32) {
  return new Uint8Array(randomBytes(length));
}

/**
 * Derive a keypair from a secret for a specific algorithm
 * @param {Uint8Array} secret - 32-byte secret
 * @param {string} format - Algorithm format: 'SPHINCS+-SHA2-128s' (recommended), 'ES256' (legacy)
 * @returns {Promise<{publicKey: Uint8Array, privateKey: Uint8Array}>}
 */
export async function deriveKeypair(secret, format = 'SPHINCS+-SHA2-128s') {
  const alg = ALGORITHMS[format];
  if (!alg || alg.type !== 'signature') {
    throw new Error(`Inter.Crypto: unknown signature format: ${format}`);
  }

  // Derive deterministic seed from secret
  const seed = hkdf(secret, `inter.crypto.keypair.${format}`, 32);

  if (format === 'SPHINCS+-SHA2-128s') {
    return deriveSPHINCSKeypair(seed);
  }

  if (format === 'ES256') {
    return deriveES256Keypair(seed);
  }

  throw new Error(`Inter.Crypto: format ${format} not yet implemented`);
}

/**
 * ES256 keypair derivation (P-256 ECDSA)
 */
async function deriveES256Keypair(seed) {
  const { p256 } = await import('@noble/curves/nist.js');

  // Use seed as private key scalar (mod n)
  const privateKey = seed;
  const publicKey = p256.getPublicKey(privateKey, false); // uncompressed

  return { publicKey, privateKey, format: 'ES256' };
}

/**
 * SPHINCS+-SHA2-128s keypair derivation
 * The 's' variant has smaller signatures (~8KB vs ~17KB for 'f')
 * but slower signing (acceptable for blockchain use)
 */
async function deriveSPHINCSKeypair(seed32) {
  const { slh_dsa_sha2_128s } = await import('@noble/post-quantum/slh-dsa.js');

  // SPHINCS+ keygen requires 48-byte seed, derive from 32-byte input
  const seed48 = hkdf(seed32, 'inter.crypto.sphincs.seed48', 48);

  // SPHINCS+ keygen from 48-byte seed
  const kp = slh_dsa_sha2_128s.keygen(seed48);
  return {
    publicKey: kp.publicKey,
    privateKey: kp.secretKey,
    format: 'SPHINCS+-SHA2-128s'
  };
}

// ══════════════════════════════════════════════════════════════════════════════
// Signing
// ══════════════════════════════════════════════════════════════════════════════

/**
 * Sign data with a private key
 * @param {Uint8Array|string} data - Data to sign
 * @param {Uint8Array} privateKey - Private key
 * @param {string} format - Algorithm format (default: SPHINCS+-SHA2-128s)
 * @returns {Promise<Uint8Array>} Signature bytes
 */
export async function sign(data, privateKey, format = 'SPHINCS+-SHA2-128s') {
  const dataBytes = typeof data === 'string' ? Buffer.from(data, 'utf8') : data;

  if (format === 'SPHINCS+-SHA2-128s') {
    const { slh_dsa_sha2_128s } = await import('@noble/post-quantum/slh-dsa.js');
    // SPHINCS+ API: sign(message, secretKey)
    return slh_dsa_sha2_128s.sign(dataBytes, privateKey);
  }

  if (format === 'ES256') {
    const { p256 } = await import('@noble/curves/nist.js');
    // Hash data first (ES256 = ECDSA-P256-SHA256)
    const digest = Hash.sha256Raw(dataBytes);
    // prehash: true = we already hashed the message
    return p256.sign(digest, privateKey, { prehash: true });
  }

  throw new Error(`Inter.Crypto.sign: unknown format: ${format}`);
}

/**
 * Verify a signature
 * @param {Uint8Array|string} data - Original data
 * @param {Uint8Array} signature - Signature bytes
 * @param {Uint8Array} publicKey - Public key
 * @param {string} format - Algorithm format (default: SPHINCS+-SHA2-128s)
 * @returns {Promise<boolean>}
 */
export async function verify(data, signature, publicKey, format = 'SPHINCS+-SHA2-128s') {
  const dataBytes = typeof data === 'string' ? Buffer.from(data, 'utf8') : data;

  try {
    if (format === 'SPHINCS+-SHA2-128s') {
      const { slh_dsa_sha2_128s } = await import('@noble/post-quantum/slh-dsa.js');
      // SPHINCS+ API: verify(signature, message, publicKey)
      return slh_dsa_sha2_128s.verify(signature, dataBytes, publicKey);
    }

    if (format === 'ES256') {
      const { p256 } = await import('@noble/curves/nist.js');
      const digest = Hash.sha256Raw(dataBytes);
      // prehash: true = we already hashed the message
      return p256.verify(signature, digest, publicKey, { prehash: true });
    }

    throw new Error(`Inter.Crypto.verify: unknown format: ${format}`);
  } catch (e) {
    return false;
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// Key URI Encoding (OCP-compatible)
// ══════════════════════════════════════════════════════════════════════════════

/**
 * Encode a public key as a data: URI
 * @param {Uint8Array} publicKey
 * @param {string} format
 * @returns {string} data:key/format;base64,<key>
 */
export function encodeKeyURI(publicKey, format = 'SPHINCS+-SHA2-128s') {
  if (format === 'SPHINCS+-SHA2-128s') {
    return `data:key/slh-dsa-sha2-128s;base64,${Hash.toBase64(publicKey)}`;
  }
  if (format === 'ES256') {
    // For ES256, wrap in SPKI DER format
    const spki = wrapP256PublicKeyAsSPKI(publicKey);
    return `data:key/es256;base64,${Hash.toBase64(spki)}`;
  }
  // For other formats, just base64 the raw key
  const formatLower = format.toLowerCase().replace('_', '-');
  return `data:key/${formatLower};base64,${Hash.toBase64(publicKey)}`;
}

/**
 * Decode a key URI to { format, publicKey }
 * @param {string} uri
 * @returns {{format: string, publicKey: Uint8Array}}
 */
export function decodeKeyURI(uri) {
  if (!uri.startsWith('data:key/')) {
    throw new Error(`Inter.Crypto: invalid key URI: ${uri}`);
  }

  const comma = uri.indexOf(',');
  if (comma < 0) {
    throw new Error(`Inter.Crypto: invalid key URI format: ${uri}`);
  }

  const meta = uri.slice(9, comma); // after "data:key/"
  const data = uri.slice(comma + 1);

  const parts = meta.split(';');
  let formatRaw = parts[0].toLowerCase();
  let encoding = 'raw';

  for (const p of parts.slice(1)) {
    if (p === 'base64') encoding = 'base64';
    if (p === 'base64url') encoding = 'base64url';
  }

  let publicKey;
  if (encoding === 'base64') {
    publicKey = Hash.fromBase64(data);
  } else if (encoding === 'base64url') {
    publicKey = Hash.fromBase64(data.replace(/-/g, '+').replace(/_/g, '/'));
  } else {
    publicKey = Buffer.from(data, 'utf8');
  }

  // Normalize format names from URI to canonical form
  let format;
  if (formatRaw === 'sphincs+-sha2-128s' || formatRaw === 'slh-dsa-sha2-128s') {
    format = 'SPHINCS+-SHA2-128s';
  } else if (formatRaw === 'es256') {
    format = 'ES256';
    publicKey = unwrapSPKIToP256PublicKey(publicKey);
  } else {
    format = formatRaw.toUpperCase();
  }

  return { format, publicKey };
}

// P-256 SPKI helpers
const P256_SPKI_PREFIX = Buffer.from('3059301306072a8648ce3d020106082a8648ce3d030107034200', 'hex');

function wrapP256PublicKeyAsSPKI(rawPublicKey) {
  return Buffer.concat([P256_SPKI_PREFIX, Buffer.from(rawPublicKey)]);
}

function unwrapSPKIToP256PublicKey(spki) {
  // SPKI for P-256 is 91 bytes: 26-byte header + 65-byte uncompressed point
  if (spki.length === 91) {
    return new Uint8Array(spki.subarray(26));
  }
  // Already raw
  return spki;
}

// ══════════════════════════════════════════════════════════════════════════════
// AES-256-GCM Encryption
// ══════════════════════════════════════════════════════════════════════════════

/**
 * Encrypt data with AES-256-GCM
 * @param {Uint8Array|string} plaintext - Data to encrypt
 * @param {Uint8Array} key - 32-byte encryption key
 * @param {Uint8Array} aad - Additional authenticated data (optional)
 * @returns {{ciphertext: Uint8Array, iv: Uint8Array, tag: Uint8Array}}
 */
export function encrypt(plaintext, key, aad = null) {
  const ptBytes = typeof plaintext === 'string' ? Buffer.from(plaintext, 'utf8') : plaintext;
  const iv = randomBytes(12); // 96-bit IV for GCM

  const cipher = createCipheriv('aes-256-gcm', key, iv);
  if (aad) {
    cipher.setAAD(Buffer.from(aad));
  }

  const encrypted = Buffer.concat([cipher.update(ptBytes), cipher.final()]);
  const tag = cipher.getAuthTag();

  return {
    ciphertext: new Uint8Array(encrypted),
    iv: new Uint8Array(iv),
    tag: new Uint8Array(tag)
  };
}

/**
 * Decrypt data with AES-256-GCM
 * @param {Uint8Array} ciphertext
 * @param {Uint8Array} key - 32-byte encryption key
 * @param {Uint8Array} iv - 12-byte IV
 * @param {Uint8Array} tag - 16-byte auth tag
 * @param {Uint8Array} aad - Additional authenticated data (optional)
 * @returns {Uint8Array} Plaintext
 */
export function decrypt(ciphertext, key, iv, tag, aad = null) {
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  if (aad) {
    decipher.setAAD(Buffer.from(aad));
  }

  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return new Uint8Array(decrypted);
}

/**
 * Encrypt and pack into single buffer: iv || tag || ciphertext
 * @param {Uint8Array|string} plaintext
 * @param {Uint8Array} key
 * @param {Uint8Array} aad
 * @returns {Uint8Array} Packed encrypted data
 */
export function encryptPacked(plaintext, key, aad = null) {
  const { ciphertext, iv, tag } = encrypt(plaintext, key, aad);
  return new Uint8Array(Buffer.concat([iv, tag, ciphertext]));
}

/**
 * Unpack and decrypt: iv || tag || ciphertext
 * @param {Uint8Array} packed
 * @param {Uint8Array} key
 * @param {Uint8Array} aad
 * @returns {Uint8Array} Plaintext
 */
export function decryptPacked(packed, key, aad = null) {
  const iv = packed.subarray(0, 12);
  const tag = packed.subarray(12, 28);
  const ciphertext = packed.subarray(28);
  return decrypt(ciphertext, key, iv, tag, aad);
}

// ══════════════════════════════════════════════════════════════════════════════
// Default Export
// ══════════════════════════════════════════════════════════════════════════════

/**
 * Derive a secret for a specific purpose
 * @param {Uint8Array} master - Master secret
 * @param {string} purpose - Purpose string for derivation
 * @param {number} length - Output length (default 32)
 * @returns {Uint8Array}
 */
export function deriveSecret(master, purpose, length = 32) {
  return hkdf(master, purpose, length);
}

/**
 * List all supported algorithm names
 * @returns {string[]}
 */
export function listAlgorithms() {
  return Object.keys(ALGORITHMS);
}

/**
 * Check if an algorithm is post-quantum secure
 * @param {string} format
 * @returns {boolean}
 */
export function isPostQuantum(format) {
  const alg = ALGORITHMS[format];
  return alg ? !!alg.postQuantum : false;
}

// ══════════════════════════════════════════════════════════════════════════════
// Default Export
// ══════════════════════════════════════════════════════════════════════════════

const Crypto = {
  ALGORITHMS,
  hkdf,
  generateSecret,
  deriveSecret,
  deriveKeypair,
  sign,
  verify,
  encodeKeyURI,
  decodeKeyURI,
  encrypt: encryptPacked,  // Use packed format as default
  decrypt: decryptPackedString,  // Convenience that returns string
  encryptRaw: encrypt,
  decryptRaw: decrypt,
  encryptPacked,
  decryptPacked,
  listAlgorithms,
  isPostQuantum
};

/**
 * Decrypt packed data and return as string
 */
function decryptPackedString(packed, key, aad = null) {
  const bytes = decryptPacked(packed, key, aad);
  return Buffer.from(bytes).toString('utf8');
}

export default Crypto;
