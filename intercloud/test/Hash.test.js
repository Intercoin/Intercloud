/**
 * Tests for Inter.Hash — RFC 8785 canonicalization and content addressing
 */

import Hash from '../src/Hash.js';

describe('Inter.Hash', () => {
  describe('canonicalize', () => {
    test('sorts object keys alphabetically', () => {
      const obj = { z: 1, a: 2, m: 3 };
      const canon = Hash.canonicalize(obj);
      expect(canon).toBe('{"a":2,"m":3,"z":1}');
    });

    test('sorts nested object keys', () => {
      const obj = { b: { z: 1, a: 2 }, a: 1 };
      const canon = Hash.canonicalize(obj);
      expect(canon).toBe('{"a":1,"b":{"a":2,"z":1}}');
    });

    test('preserves array order', () => {
      const obj = { arr: [3, 1, 2] };
      const canon = Hash.canonicalize(obj);
      expect(canon).toBe('{"arr":[3,1,2]}');
    });

    test('handles null', () => {
      expect(Hash.canonicalize(null)).toBe('null');
      expect(Hash.canonicalize({ a: null })).toBe('{"a":null}');
    });

    test('omits undefined values', () => {
      const obj = { a: 1, b: undefined, c: 3 };
      const canon = Hash.canonicalize(obj);
      expect(canon).toBe('{"a":1,"c":3}');
    });

    test('handles Uint8Array as $bytes', () => {
      const obj = { data: new Uint8Array([1, 2, 3]) };
      const canon = Hash.canonicalize(obj);
      expect(canon).toContain('"$bytes"');
    });

    test('handles BigInt as $bigint', () => {
      const obj = { big: BigInt('12345678901234567890') };
      const canon = Hash.canonicalize(obj);
      expect(canon).toContain('"$bigint":"12345678901234567890"');
    });

    test('throws on NaN', () => {
      expect(() => Hash.canonicalize({ x: NaN })).toThrow('NaN');
    });

    test('throws on Infinity', () => {
      expect(() => Hash.canonicalize({ x: Infinity })).toThrow('Infinity');
    });

    test('produces identical output for equivalent objects', () => {
      const a = { x: 1, y: 2 };
      const b = { y: 2, x: 1 };
      expect(Hash.canonicalize(a)).toBe(Hash.canonicalize(b));
    });
  });

  describe('parse', () => {
    test('restores $bytes to Uint8Array', () => {
      const original = { data: new Uint8Array([1, 2, 3]) };
      const canon = Hash.canonicalize(original);
      const parsed = Hash.parse(canon);
      expect(parsed.data).toBeInstanceOf(Buffer);
      expect([...parsed.data]).toEqual([1, 2, 3]);
    });

    test('restores $bigint to BigInt', () => {
      const original = { big: BigInt('12345678901234567890') };
      const canon = Hash.canonicalize(original);
      const parsed = Hash.parse(canon);
      expect(parsed.big).toBe(BigInt('12345678901234567890'));
    });
  });

  describe('sha256', () => {
    test('produces consistent hash', () => {
      const hash1 = Hash.sha256('hello');
      const hash2 = Hash.sha256('hello');
      expect(hash1).toBe(hash2);
    });

    test('returns prefixed format', () => {
      const hash = Hash.sha256('test');
      expect(hash).toMatch(/^sha256:[0-9a-f]{64}$/);
    });

    test('different inputs produce different hashes', () => {
      const hash1 = Hash.sha256('hello');
      const hash2 = Hash.sha256('world');
      expect(hash1).not.toBe(hash2);
    });
  });

  describe('hash (canonicalize + sha256)', () => {
    test('produces consistent hash for objects', () => {
      const obj = { a: 1, b: 2 };
      const hash1 = Hash.hash(obj);
      const hash2 = Hash.hash({ b: 2, a: 1 });
      expect(hash1).toBe(hash2);
    });

    test('different objects produce different hashes', () => {
      const hash1 = Hash.hash({ a: 1 });
      const hash2 = Hash.hash({ a: 2 });
      expect(hash1).not.toBe(hash2);
    });
  });

  describe('equals', () => {
    test('returns true for equivalent objects', () => {
      expect(Hash.equals({ a: 1, b: 2 }, { b: 2, a: 1 })).toBe(true);
    });

    test('returns false for different objects', () => {
      expect(Hash.equals({ a: 1 }, { a: 2 })).toBe(false);
    });
  });

  describe('isValidHash', () => {
    test('validates sha256 format', () => {
      const hash = Hash.sha256('test');
      expect(Hash.isValidHash(hash)).toBe(true);
    });

    test('rejects invalid format', () => {
      expect(Hash.isValidHash('invalid')).toBe(false);
      expect(Hash.isValidHash('sha256:xyz')).toBe(false);
      expect(Hash.isValidHash('sha256:' + 'a'.repeat(63))).toBe(false);
    });
  });

  describe('hex/base64 conversion', () => {
    test('round-trips hex', () => {
      const original = new Uint8Array([1, 2, 3, 255]);
      const hex = Hash.toHex(original);
      const restored = Hash.fromHex(hex);
      expect([...restored]).toEqual([...original]);
    });

    test('round-trips base64', () => {
      const original = new Uint8Array([1, 2, 3, 255]);
      const b64 = Hash.toBase64(original);
      const restored = Hash.fromBase64(b64);
      expect([...restored]).toEqual([...original]);
    });
  });
});
