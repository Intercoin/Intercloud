/**
 * Tests for Inter.Rules — SafeScript expression language
 */

import Rules from '../src/Rules.js';

describe('Inter.Rules', () => {
  describe('arithmetic', () => {
    test('evaluates basic math', () => {
      expect(Rules.exec('1 + 2')).toBe(3);
      expect(Rules.exec('5 - 3')).toBe(2);
      expect(Rules.exec('4 * 3')).toBe(12);
      expect(Rules.exec('10 / 2')).toBe(5);
      expect(Rules.exec('7 % 3')).toBe(1);
    });

    test('evaluates exponentiation', () => {
      expect(Rules.exec('2 ** 3')).toBe(8);
      expect(Rules.exec('2 ** 10')).toBe(1024);
    });

    test('respects operator precedence', () => {
      expect(Rules.exec('2 + 3 * 4')).toBe(14);
      expect(Rules.exec('(2 + 3) * 4')).toBe(20);
      expect(Rules.exec('2 ** 3 ** 2')).toBe(512); // Right-associative
    });

    test('evaluates unary operators', () => {
      expect(Rules.exec('-5')).toBe(-5);
      expect(Rules.exec('+5')).toBe(5);
      expect(Rules.exec('- -5')).toBe(5); // Double negative (spaced)
    });
  });

  describe('comparison', () => {
    test('evaluates comparisons', () => {
      expect(Rules.exec('1 < 2')).toBe(true);
      expect(Rules.exec('2 > 1')).toBe(true);
      expect(Rules.exec('2 <= 2')).toBe(true);
      expect(Rules.exec('2 >= 2')).toBe(true);
      expect(Rules.exec('1 == 1')).toBe(true);
      expect(Rules.exec('1 != 2')).toBe(true);
    });

    test('evaluates strict equality', () => {
      expect(Rules.exec('1 === 1')).toBe(true);
      expect(Rules.exec('"1" === 1')).toBe(false);
      expect(Rules.exec('1 !== "1"')).toBe(true);
    });
  });

  describe('logical', () => {
    test('evaluates logical AND', () => {
      expect(Rules.exec('true && true')).toBe(true);
      expect(Rules.exec('true && false')).toBe(false);
      expect(Rules.exec('false && true')).toBe(false);
    });

    test('evaluates logical OR', () => {
      expect(Rules.exec('true || false')).toBe(true);
      expect(Rules.exec('false || true')).toBe(true);
      expect(Rules.exec('false || false')).toBe(false);
    });

    test('evaluates logical NOT', () => {
      expect(Rules.exec('!true')).toBe(false);
      expect(Rules.exec('!false')).toBe(true);
      expect(Rules.exec('!!true')).toBe(true);
    });

    test('short-circuits correctly', () => {
      // If short-circuit fails, this would throw
      expect(Rules.exec('false && x.undefined.prop')).toBe(false);
      expect(Rules.exec('true || x.undefined.prop')).toBe(true);
    });
  });

  describe('ternary', () => {
    test('evaluates ternary expressions', () => {
      expect(Rules.exec('true ? 1 : 2')).toBe(1);
      expect(Rules.exec('false ? 1 : 2')).toBe(2);
      expect(Rules.exec('1 > 0 ? "yes" : "no"')).toBe('yes');
    });

    test('nests ternary expressions', () => {
      expect(Rules.exec('true ? true ? 1 : 2 : 3')).toBe(1);
      expect(Rules.exec('true ? false ? 1 : 2 : 3')).toBe(2);
      expect(Rules.exec('false ? 1 : true ? 2 : 3')).toBe(2);
    });
  });

  describe('null coalescing', () => {
    test('returns left if not nullish', () => {
      expect(Rules.exec('1 ?? 2')).toBe(1);
      expect(Rules.exec('"" ?? "default"')).toBe('');
      expect(Rules.exec('0 ?? 1')).toBe(0);
    });

    test('returns right if left is nullish', () => {
      expect(Rules.exec('null ?? "default"')).toBe('default');
      expect(Rules.exec('undefined ?? "default"')).toBe('default');
    });
  });

  describe('literals', () => {
    test('parses numbers', () => {
      expect(Rules.exec('42')).toBe(42);
      expect(Rules.exec('3.14')).toBe(3.14);
      expect(Rules.exec('.5')).toBe(0.5);
      expect(Rules.exec('1e10')).toBe(1e10);
    });

    test('parses strings', () => {
      expect(Rules.exec('"hello"')).toBe('hello');
      expect(Rules.exec("'world'")).toBe('world');
      expect(Rules.exec('`template`')).toBe('template');
    });

    test('handles escape sequences', () => {
      expect(Rules.exec('"line1\\nline2"')).toBe('line1\nline2');
      expect(Rules.exec('"tab\\there"')).toBe('tab\there');
    });

    test('parses arrays', () => {
      expect(Rules.exec('[1, 2, 3]')).toEqual([1, 2, 3]);
      expect(Rules.exec('[]')).toEqual([]);
      expect(Rules.exec('[1, "two", true]')).toEqual([1, 'two', true]);
    });

    test('parses objects', () => {
      expect(Rules.exec('{a: 1, b: 2}')).toEqual({ a: 1, b: 2 });
      expect(Rules.exec('{}')).toEqual({});
      expect(Rules.exec('{"key": "value"}')).toEqual({ key: 'value' });
    });
  });

  describe('identifiers and context', () => {
    test('resolves context variables', () => {
      expect(Rules.exec('x', { x: 42 })).toBe(42);
      expect(Rules.exec('name', { name: 'Alice' })).toBe('Alice');
    });

    test('resolves nested properties', () => {
      const ctx = { user: { name: 'Bob', age: 30 } };
      expect(Rules.exec('user.name', ctx)).toBe('Bob');
      expect(Rules.exec('user.age', ctx)).toBe(30);
    });

    test('handles optional chaining', () => {
      expect(Rules.exec('user?.name', { user: { name: 'Bob' } })).toBe('Bob');
      expect(Rules.exec('user?.name', { user: null })).toBe(undefined);
      expect(Rules.exec('user?.name', {})).toBe(undefined);
    });

    test('handles computed access', () => {
      const ctx = { arr: [10, 20, 30], obj: { foo: 'bar' } };
      expect(Rules.exec('arr[0]', ctx)).toBe(10);
      expect(Rules.exec('arr[1 + 1]', ctx)).toBe(30);
      expect(Rules.exec('obj["foo"]', ctx)).toBe('bar');
    });
  });

  describe('builtins', () => {
    test('provides Math functions', () => {
      expect(Rules.exec('abs(-5)')).toBe(5);
      expect(Rules.exec('floor(3.7)')).toBe(3);
      expect(Rules.exec('ceil(3.2)')).toBe(4);
      expect(Rules.exec('round(3.5)')).toBe(4);
      expect(Rules.exec('min(1, 2, 3)')).toBe(1);
      expect(Rules.exec('max(1, 2, 3)')).toBe(3);
    });

    test('provides Math namespace', () => {
      expect(Rules.exec('Math.sqrt(16)')).toBe(4);
      expect(Rules.exec('Math.pow(2, 3)')).toBe(8);
      expect(Rules.exec('Math.PI')).toBe(Math.PI);
    });

    test('provides String functions', () => {
      expect(Rules.exec('String.toLowerCase("HELLO")')).toBe('hello');
      expect(Rules.exec('String.includes("hello", "ell")')).toBe(true);
      expect(Rules.exec('String.length("test")')).toBe(4);
    });

    test('provides Array functions', () => {
      expect(Rules.exec('Array.length([1, 2, 3])')).toBe(3);
      expect(Rules.exec('Array.includes([1, 2, 3], 2)')).toBe(true);
      expect(Rules.exec('Array.first([1, 2, 3])')).toBe(1);
      expect(Rules.exec('Array.last([1, 2, 3])')).toBe(3);
    });

    test('provides Object functions', () => {
      expect(Rules.exec('Object.keys({a: 1, b: 2})')).toEqual(['a', 'b']);
      expect(Rules.exec('Object.hasOwn({a: 1}, "a")')).toBe(true);
      expect(Rules.exec('Object.get({a: {b: 1}}, "a.b", 0)')).toBe(1);
    });

    test('provides Type checking', () => {
      expect(Rules.exec('Type.isNumber(42)')).toBe(true);
      expect(Rules.exec('Type.isString("hello")')).toBe(true);
      expect(Rules.exec('Type.isArray([1, 2])')).toBe(true);
      expect(Rules.exec('Type.isNull(null)')).toBe(true);
    });

    test('provides len() helper', () => {
      expect(Rules.exec('len("hello")')).toBe(5);
      expect(Rules.exec('len([1, 2, 3])')).toBe(3);
      expect(Rules.exec('len({a: 1, b: 2})')).toBe(2);
    });

    test('provides includes() helper', () => {
      expect(Rules.exec('includes("hello", "ell")')).toBe(true);
      expect(Rules.exec('includes([1, 2, 3], 2)')).toBe(true);
    });
  });

  describe('security', () => {
    test('blocks prototype pollution', () => {
      const ctx = { obj: {} };
      expect(Rules.exec('obj.__proto__', ctx)).toBe(undefined);
      expect(Rules.exec('obj.constructor', ctx)).toBe(undefined);
      expect(Rules.exec('obj.prototype', ctx)).toBe(undefined);
    });

    test('blocks arbitrary function calls', () => {
      const ctx = { fn: () => 'called' };
      expect(() => Rules.exec('fn()', ctx)).toThrow('not allowed');
    });

    test('undefined variables return undefined', () => {
      expect(Rules.exec('nonexistent')).toBe(undefined);
      expect(Rules.exec('missing.property')).toBe(undefined);
    });
  });

  describe('validate', () => {
    test('validates correct expressions', () => {
      expect(Rules.validate('1 + 2').valid).toBe(true);
      expect(Rules.validate('x > 0 && y < 10').valid).toBe(true);
      expect(Rules.validate('a ? b : c').valid).toBe(true);
    });

    test('rejects invalid expressions', () => {
      expect(Rules.validate('1 +').valid).toBe(false);
      expect(Rules.validate('((').valid).toBe(false);
      expect(Rules.validate('{a:}').valid).toBe(false);
    });
  });

  describe('compile', () => {
    test('compiles reusable rules', () => {
      const rule = Rules.compile('x + y');
      expect(rule.evaluate({ x: 1, y: 2 })).toBe(3);
      expect(rule.evaluate({ x: 10, y: 20 })).toBe(30);
    });

    test('preserves source', () => {
      const rule = Rules.compile('x > 0');
      expect(rule.source).toBe('x > 0');
    });

    test('exposes AST', () => {
      const rule = Rules.compile('1 + 2');
      expect(rule.ast.type).toBe('BinaryExpression');
      expect(rule.ast.operator).toBe('+');
    });
  });

  describe('require', () => {
    test('creates policy rules', () => {
      const rule = Rules.require('balance >= amount');

      expect(rule.check({ balance: 100, amount: 50 })).toBe(true);
      expect(rule.check({ balance: 50, amount: 100 })).toBe(false);
    });

    test('assert throws on failure', () => {
      const rule = Rules.require('x > 0');

      expect(() => rule.assert({ x: 1 })).not.toThrow();
      expect(() => rule.assert({ x: -1 })).toThrow('Policy check failed');
    });
  });

  describe('all (AND combinator)', () => {
    test('passes when all rules pass', () => {
      const policy = Rules.all(
        'balance >= amount',
        'amount > 0',
        'status === "active"'
      );

      expect(policy.check({ balance: 100, amount: 50, status: 'active' })).toBe(true);
    });

    test('fails when any rule fails', () => {
      const policy = Rules.all('x > 0', 'y > 0');

      expect(policy.check({ x: 1, y: 1 })).toBe(true);
      expect(policy.check({ x: 1, y: -1 })).toBe(false);
      expect(policy.check({ x: -1, y: 1 })).toBe(false);
    });

    test('provides detailed check results', () => {
      const policy = Rules.all('x > 0', 'y > 0');
      const result = policy.checkDetailed({ x: 1, y: -1 });

      expect(result[0].passed).toBe(true);
      expect(result[1].passed).toBe(false);
    });
  });

  describe('any (OR combinator)', () => {
    test('passes when any rule passes', () => {
      const policy = Rules.any('role === "admin"', 'owner === user');

      expect(policy.check({ role: 'admin', owner: 'alice', user: 'bob' })).toBe(true);
      expect(policy.check({ role: 'user', owner: 'bob', user: 'bob' })).toBe(true);
    });

    test('fails when all rules fail', () => {
      const policy = Rules.any('x > 0', 'y > 0');

      expect(policy.check({ x: -1, y: -1 })).toBe(false);
    });
  });

  describe('policy scenarios', () => {
    test('evaluates transfer authorization', () => {
      const canTransfer = Rules.require(
        'state.balances[action.payload.from] >= action.payload.amount'
      );

      const ctx = {
        state: { balances: { alice: 100, bob: 50 } },
        action: { payload: { from: 'alice', to: 'bob', amount: 30 } }
      };

      expect(canTransfer.check(ctx)).toBe(true);

      ctx.action.payload.amount = 200;
      expect(canTransfer.check(ctx)).toBe(false);
    });

    test('evaluates multi-sig threshold', () => {
      const hasQuorum = Rules.require(
        'Array.length(action.sig) >= state.policy.threshold'
      );

      const ctx = {
        state: { policy: { threshold: 2 } },
        action: { sig: ['sig1', 'sig2'] }
      };

      expect(hasQuorum.check(ctx)).toBe(true);

      ctx.action.sig = ['sig1'];
      expect(hasQuorum.check(ctx)).toBe(false);
    });

    test('evaluates time-based rule', () => {
      // Intercloud uses block height or action index, not wall time
      const rule = Rules.require('action.ts >= state.lockUntil');

      expect(rule.check({
        state: { lockUntil: 1000 },
        action: { ts: 1500 }
      })).toBe(true);

      expect(rule.check({
        state: { lockUntil: 2000 },
        action: { ts: 1500 }
      })).toBe(false);
    });

    test('evaluates role-based access', () => {
      const canEdit = Rules.any(
        'state.owner === action.key[0]',
        'includes(state.editors, action.key[0])'
      );

      const ctx = {
        state: { owner: 'key:alice', editors: ['key:bob', 'key:carol'] },
        action: { key: ['key:bob'] }
      };

      expect(canEdit.check(ctx)).toBe(true);

      ctx.action.key = ['key:dave'];
      expect(canEdit.check(ctx)).toBe(false);
    });
  });
});
