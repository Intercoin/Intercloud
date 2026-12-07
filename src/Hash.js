/**
 * Inter.Hash — RFC 8785 / JCS canonicalization and content-addressing
 *
 * Implements the same canonicalization as Q.Data.canonicalize (Qbix Platform)
 * for OCP compatibility. Uses SHA-256 for content addressing.
 */

import { createHash } from 'crypto';

/**
 * RFC 8785 / JCS canonical JSON serialization
 *
 * Rules:
 *   - Object keys sorted recursively in UTF-16 code unit order
 *   - Array element order preserved
 *   - Numbers via ECMAScript serialization (JSON.stringify algorithm)
 *   - undefined/symbol omitted
 *   - NaN/Infinity throw
 *
 * @param {any} object - Value to canonicalize
 * @returns {string} Canonical JSON string
 */
export function canonicalize(object) {
  let buffer = '';
  serialize(object);
  return buffer;

  function serialize(obj) {
    // Handle BigInt first (typeof returns 'bigint', not 'object')
    if (typeof obj === 'bigint') {
      buffer += JSON.stringify({ $bigint: obj.toString() });
      return;
    }

    if (obj === null || typeof obj !== 'object' || typeof obj.toJSON === 'function') {
      // Primitive, null, or toJSON — delegate to JSON.stringify
      if (typeof obj === 'number') {
        if (Number.isNaN(obj)) {
          throw new Error('Inter.Hash.canonicalize: NaN is not valid in RFC 8785 / I-JSON');
        }
        if (!Number.isFinite(obj)) {
          throw new Error('Inter.Hash.canonicalize: Infinity is not valid in RFC 8785 / I-JSON');
        }
      }
      buffer += JSON.stringify(obj);
    } else if (Array.isArray(obj)) {
      // Array — preserve element order; recurse into each element
      buffer += '[';
      let firstArr = true;
      obj.forEach((element) => {
        if (!firstArr) buffer += ',';
        firstArr = false;
        serialize(element === undefined || typeof element === 'symbol' ? null : element);
      });
      buffer += ']';
    } else if (obj instanceof Uint8Array || Buffer.isBuffer(obj)) {
      // Binary data — encode as base64 with type marker
      buffer += JSON.stringify({ $bytes: Buffer.from(obj).toString('base64') });
    } else if (obj instanceof Date) {
      // Date — ISO string with type marker
      buffer += JSON.stringify({ $date: obj.toISOString() });
    } else if (obj instanceof Map) {
      // Map — convert to sorted object with type marker
      const sorted = {};
      const keys = [...obj.keys()].map(String).sort();
      for (const k of keys) {
        sorted[k] = obj.get(k);
      }
      serialize({ $map: sorted });
    } else if (obj instanceof Set) {
      // Set — sorted array with type marker
      serialize({ $set: [...obj].sort() });
    } else {
      // Object — sort properties in UTF-16 code unit order
      buffer += '{';
      let firstObj = true;
      Object.keys(obj).sort().forEach((key) => {
        const value = obj[key];
        if (value === undefined || typeof value === 'symbol') return;
        if (!firstObj) buffer += ',';
        firstObj = false;
        buffer += JSON.stringify(key);
        buffer += ':';
        serialize(value);
      });
      buffer += '}';
    }
  }
}

/**
 * Parse canonicalized JSON back to original types
 * @param {string} json - Canonicalized JSON string
 * @returns {any} Parsed value with restored types
 */
export function parse(json) {
  return JSON.parse(json, reviver);
}

function reviver(key, value) {
  if (value !== null && typeof value === 'object') {
    if ('$bytes' in value) {
      return Buffer.from(value.$bytes, 'base64');
    }
    if ('$bigint' in value) {
      return BigInt(value.$bigint);
    }
    if ('$date' in value) {
      return new Date(value.$date);
    }
    if ('$map' in value) {
      return new Map(Object.entries(value.$map));
    }
    if ('$set' in value) {
      return new Set(value.$set);
    }
  }
  return value;
}

/**
 * Compute SHA-256 hash of data
 * @param {string|Uint8Array|Buffer} data - Data to hash
 * @returns {string} Hash as "sha256:<hex>" string
 */
export function sha256(data) {
  const hash = createHash('sha256');
  if (typeof data === 'string') {
    hash.update(data, 'utf8');
  } else {
    hash.update(data);
  }
  return 'sha256:' + hash.digest('hex');
}

/**
 * Compute SHA-256 hash, return raw bytes
 * @param {string|Uint8Array|Buffer} data
 * @returns {Uint8Array} Raw hash bytes (32 bytes)
 */
export function sha256Raw(data) {
  const hash = createHash('sha256');
  if (typeof data === 'string') {
    hash.update(data, 'utf8');
  } else {
    hash.update(data);
  }
  return new Uint8Array(hash.digest());
}

/**
 * Compute SHA-512 hash of data (for SPHINCS+)
 * @param {string|Uint8Array|Buffer} data
 * @returns {string} Hash as "sha512:<hex>" string
 */
export function sha512(data) {
  const hash = createHash('sha512');
  if (typeof data === 'string') {
    hash.update(data, 'utf8');
  } else {
    hash.update(data);
  }
  return 'sha512:' + hash.digest('hex');
}

/**
 * Compute SHA-512 hash, return raw bytes
 * @param {string|Uint8Array|Buffer} data
 * @returns {Uint8Array} Raw hash bytes (64 bytes)
 */
export function sha512Raw(data) {
  const hash = createHash('sha512');
  if (typeof data === 'string') {
    hash.update(data, 'utf8');
  } else {
    hash.update(data);
  }
  return new Uint8Array(hash.digest());
}

/**
 * Canonicalize and hash an object
 * @param {any} obj - Object to hash
 * @returns {string} Hash as "sha256:<hex>" string
 */
export function hash(obj) {
  return sha256(canonicalize(obj));
}

/**
 * Canonicalize and hash an object, return raw bytes
 * @param {any} obj
 * @returns {Uint8Array} Raw hash bytes (32 bytes)
 */
export function hashRaw(obj) {
  return sha256Raw(canonicalize(obj));
}

/**
 * Check if two objects have the same canonical representation
 * @param {any} a
 * @param {any} b
 * @returns {boolean}
 */
export function equals(a, b) {
  return canonicalize(a) === canonicalize(b);
}

/**
 * Extract the hex portion from a prefixed hash string
 * @param {string} hashStr - Hash string like "sha256:abc123..."
 * @returns {string} Just the hex portion
 */
export function extractHex(hashStr) {
  const idx = hashStr.indexOf(':');
  return idx >= 0 ? hashStr.slice(idx + 1) : hashStr;
}

/**
 * Check if a string is a valid hash format
 * @param {string} hashStr
 * @returns {boolean}
 */
export function isValidHash(hashStr) {
  if (typeof hashStr !== 'string') return false;
  if (hashStr.startsWith('sha256:')) {
    const hex = hashStr.slice(7);
    return hex.length === 64 && /^[0-9a-f]+$/.test(hex);
  }
  if (hashStr.startsWith('sha512:')) {
    const hex = hashStr.slice(7);
    return hex.length === 128 && /^[0-9a-f]+$/.test(hex);
  }
  return false;
}

/**
 * Convert bytes to hex string
 * @param {Uint8Array} bytes
 * @returns {string}
 */
export function toHex(bytes) {
  return Buffer.from(bytes).toString('hex');
}

/**
 * Convert hex string to bytes
 * @param {string} hex
 * @returns {Uint8Array}
 */
export function fromHex(hex) {
  return new Uint8Array(Buffer.from(hex, 'hex'));
}

/**
 * Convert bytes to base64 string
 * @param {Uint8Array} bytes
 * @returns {string}
 */
export function toBase64(bytes) {
  return Buffer.from(bytes).toString('base64');
}

/**
 * Convert base64 string to bytes
 * @param {string} b64
 * @returns {Uint8Array}
 */
export function fromBase64(b64) {
  return new Uint8Array(Buffer.from(b64, 'base64'));
}

const Hash = {
  canonicalize,
  parse,
  sha256,
  sha256Raw,
  sha512,
  sha512Raw,
  hash,
  hashRaw,
  equals,
  extractHex,
  isValidHash,
  toHex,
  fromHex,
  toBase64,
  fromBase64
};

export default Hash;
