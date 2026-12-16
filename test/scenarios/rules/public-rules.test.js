/**
 * Public RULES language tests
 * Verifies: compilation, evaluation, arithmetic, logic, strings, arrays,
 * objects, null coalescing, policy helpers, prototype safety, determinism.
 */

import Rules from '../../../src/Rules.js';

describe('Public Rules', () => {
  describe('simple comparisons', () => {
    test('state.balance >= action.payload.amount', () => {
      const rule = Rules.compile('state.balance >= action.payload.amount');
      expect(rule.evaluate({ state: { balance: 100 }, action: { payload: { amount: 50 } } })).toBe(true);
      expect(rule.evaluate({ state: { balance: 30 }, action: { payload: { amount: 50 } } })).toBe(false);
    });

    test('equality check', () => {
      const rule = Rules.compile('state.status == "active"');
      expect(rule.evaluate({ state: { status: 'active' } })).toBe(true);
      expect(rule.evaluate({ state: { status: 'paused' } })).toBe(false);
    });

    test('strict equality', () => {
      const rule = Rules.compile('state.count === 0');
      expect(rule.evaluate({ state: { count: 0 } })).toBe(true);
      expect(rule.evaluate({ state: { count: '0' } })).toBe(false);
    });
  });

  describe('arithmetic', () => {
    test('addition and multiplication', () => {
      expect(Rules.exec('state.a + state.b * 2', { state: { a: 10, b: 5 } })).toBe(20);
    });

    test('subtraction and division', () => {
      expect(Rules.exec('state.total / state.count - 1', { state: { total: 100, count: 10 } })).toBe(9);
    });

    test('modulo', () => {
      expect(Rules.exec('state.n % 3', { state: { n: 10 } })).toBe(1);
    });

    test('exponentiation', () => {
      expect(Rules.exec('state.base ** 3', { state: { base: 2 } })).toBe(8);
    });

    test('unary negation', () => {
      expect(Rules.exec('-state.x', { state: { x: 5 } })).toBe(-5);
    });

    test('parenthesised precedence', () => {
      expect(Rules.exec('(state.a + state.b) * 2', { state: { a: 3, b: 4 } })).toBe(14);
    });
  });

  describe('logical operators', () => {
    test('AND', () => {
      const rule = Rules.compile('state.isAdmin && state.isActive');
      expect(rule.evaluate({ state: { isAdmin: true, isActive: true } })).toBe(true);
      expect(rule.evaluate({ state: { isAdmin: true, isActive: false } })).toBe(false);
    });

    test('OR', () => {
      const rule = Rules.compile('state.isAdmin || state.isOwner');
      expect(rule.evaluate({ state: { isAdmin: false, isOwner: true } })).toBe(true);
      expect(rule.evaluate({ state: { isAdmin: false, isOwner: false } })).toBe(false);
    });

    test('NOT', () => {
      expect(Rules.exec('!state.blocked', { state: { blocked: false } })).toBe(true);
      expect(Rules.exec('!state.blocked', { state: { blocked: true } })).toBe(false);
    });

    test('short-circuit AND', () => {
      // If left is false, right should not be evaluated (no error on undefined)
      expect(Rules.exec('false && state.missing.deep', { state: {} })).toBe(false);
    });

    test('short-circuit OR', () => {
      expect(Rules.exec('true || state.missing.deep', { state: {} })).toBe(true);
    });
  });

  describe('ternary', () => {
    test('basic ternary', () => {
      expect(Rules.exec('state.level > 5 ? "high" : "low"', { state: { level: 10 } })).toBe('high');
      expect(Rules.exec('state.level > 5 ? "high" : "low"', { state: { level: 3 } })).toBe('low');
    });

    test('ternary with computation', () => {
      expect(Rules.exec('state.x > 0 ? state.x * 2 : 0', { state: { x: 5 } })).toBe(10);
      expect(Rules.exec('state.x > 0 ? state.x * 2 : 0', { state: { x: -3 } })).toBe(0);
    });
  });

  describe('string operations', () => {
    test('String.includes', () => {
      expect(Rules.exec('String.includes(state.name, "test")', { state: { name: 'unit test' } })).toBe(true);
      expect(Rules.exec('String.includes(state.name, "test")', { state: { name: 'hello' } })).toBe(false);
    });

    test('String.startsWith', () => {
      expect(Rules.exec('String.startsWith(state.url, "https")', { state: { url: 'https://example.com' } })).toBe(true);
    });

    test('String.length', () => {
      expect(Rules.exec('String.length(state.code)', { state: { code: 'ABC' } })).toBe(3);
    });

    test('String.toLowerCase', () => {
      expect(Rules.exec('String.toLowerCase(state.tag)', { state: { tag: 'HELLO' } })).toBe('hello');
    });
  });

  describe('array operations', () => {
    test('Array.length', () => {
      expect(Rules.exec('Array.length(state.items) > 0', { state: { items: [1, 2, 3] } })).toBe(true);
      expect(Rules.exec('Array.length(state.items) > 0', { state: { items: [] } })).toBe(false);
    });

    test('Array.includes', () => {
      expect(Rules.exec('Array.includes(state.roles, "admin")', { state: { roles: ['user', 'admin'] } })).toBe(true);
      expect(Rules.exec('Array.includes(state.roles, "admin")', { state: { roles: ['user'] } })).toBe(false);
    });

    test('Array.isEmpty', () => {
      expect(Rules.exec('Array.isEmpty(state.queue)', { state: { queue: [] } })).toBe(true);
      expect(Rules.exec('Array.isEmpty(state.queue)', { state: { queue: [1] } })).toBe(false);
    });

    test('Array.first / Array.last', () => {
      expect(Rules.exec('Array.first(state.list)', { state: { list: [10, 20, 30] } })).toBe(10);
      expect(Rules.exec('Array.last(state.list)', { state: { list: [10, 20, 30] } })).toBe(30);
    });
  });

  describe('object operations', () => {
    test('Object.get with dot path', () => {
      expect(Rules.exec('Object.get(state, "deep.nested.value", 0)', {
        state: { deep: { nested: { value: 42 } } }
      })).toBe(42);
    });

    test('Object.get with default', () => {
      expect(Rules.exec('Object.get(state, "missing.path", -1)', { state: {} })).toBe(-1);
    });

    test('Object.hasOwn', () => {
      expect(Rules.exec('Object.hasOwn(state, "name")', { state: { name: 'test' } })).toBe(true);
      expect(Rules.exec('Object.hasOwn(state, "name")', { state: {} })).toBe(false);
    });

    test('Object.keys', () => {
      const result = Rules.exec('Object.keys(state)', { state: { a: 1, b: 2 } });
      expect(result).toEqual(expect.arrayContaining(['a', 'b']));
      expect(result.length).toBe(2);
    });

    test('Object.isEmpty', () => {
      expect(Rules.exec('Object.isEmpty(state.data)', { state: { data: {} } })).toBe(true);
      expect(Rules.exec('Object.isEmpty(state.data)', { state: { data: { x: 1 } } })).toBe(false);
    });
  });

  describe('null coalescing', () => {
    test('?? with null/undefined', () => {
      expect(Rules.exec('state.optional ?? "default"', { state: { optional: null } })).toBe('default');
      expect(Rules.exec('state.optional ?? "default"', { state: {} })).toBe('default');
      expect(Rules.exec('state.optional ?? "default"', { state: { optional: 'value' } })).toBe('value');
    });

    test('?? with 0 and empty string (not nullish)', () => {
      expect(Rules.exec('state.count ?? 99', { state: { count: 0 } })).toBe(0);
      expect(Rules.exec('state.name ?? "anon"', { state: { name: '' } })).toBe('');
    });
  });

  describe('optional chaining', () => {
    test('?.', () => {
      expect(Rules.exec('state.user?.name', { state: { user: { name: 'Alice' } } })).toBe('Alice');
      expect(Rules.exec('state.user?.name', { state: { user: null } })).toBeUndefined();
      expect(Rules.exec('state.user?.name', { state: {} })).toBeUndefined();
    });
  });

  describe('policy rule helpers', () => {
    test('require().check returns boolean', () => {
      const rule = Rules.require('state.balance > 0');
      expect(rule.check({ state: { balance: 100 } })).toBe(true);
      expect(rule.check({ state: { balance: 0 } })).toBe(false);
    });

    test('require().assert throws on failure', () => {
      const rule = Rules.require('state.age >= 18');
      expect(() => rule.assert({ state: { age: 15 } })).toThrow('Policy check failed');
      expect(() => rule.assert({ state: { age: 20 } })).not.toThrow();
    });

    test('require().assert with custom message', () => {
      const rule = Rules.require('state.verified === true');
      expect(() => rule.assert({ state: { verified: false } }, 'Unverified user')).toThrow('Unverified user');
    });

    test('all(): all conditions must pass', () => {
      const policy = Rules.all(
        'state.balance > 0',
        'state.isActive',
        'state.level >= 2'
      );
      expect(policy.check({ state: { balance: 100, isActive: true, level: 3 } })).toBe(true);
      expect(policy.check({ state: { balance: 100, isActive: false, level: 3 } })).toBe(false);
    });

    test('any(): at least one condition passes', () => {
      const policy = Rules.any(
        'state.isAdmin',
        'state.isOwner',
        'state.isOperator'
      );
      expect(policy.check({ state: { isAdmin: false, isOwner: true, isOperator: false } })).toBe(true);
      expect(policy.check({ state: { isAdmin: false, isOwner: false, isOperator: false } })).toBe(false);
    });

    test('all().checkDetailed shows which rules passed/failed', () => {
      const policy = Rules.all('state.a > 0', 'state.b > 0', 'state.c > 0');
      const detail = policy.checkDetailed({ state: { a: 1, b: 0, c: 1 } });
      expect(detail[0].passed).toBe(true);
      expect(detail[1].passed).toBe(false);
      expect(detail[2].passed).toBe(true);
    });
  });

  describe('prototype pollution blocked', () => {
    test('__proto__ returns undefined', () => {
      expect(Rules.exec('state.__proto__', { state: { name: 'test' } })).toBeUndefined();
    });

    test('constructor returns undefined', () => {
      expect(Rules.exec('state.constructor', { state: {} })).toBeUndefined();
    });

    test('prototype returns undefined', () => {
      expect(Rules.exec('state.prototype', { state: {} })).toBeUndefined();
    });
  });

  describe('validation', () => {
    test('valid expression passes', () => {
      expect(Rules.validate('state.x > 0').valid).toBe(true);
    });

    test('invalid expression fails', () => {
      const result = Rules.validate('state.x >');
      expect(result.valid).toBe(false);
      expect(result.error).toBeDefined();
    });

    test('empty expression fails', () => {
      const result = Rules.validate('');
      expect(result.valid).toBe(false);
    });
  });

  describe('determinism', () => {
    test('same expression + same state = same result, 1000 times', () => {
      const rule = Rules.compile('state.x * state.y + floor(state.z / 3)');
      const ctx = { state: { x: 7, y: 13, z: 100 } };
      const expected = rule.evaluate(ctx);
      for (let i = 0; i < 1000; i++) {
        expect(rule.evaluate(ctx)).toBe(expected);
      }
    });

    test('no access to Date.now or Math.random', () => {
      // Date and Math.random are not in the BUILTINS namespace
      expect(Rules.exec('Date', {})).toBeUndefined();
      expect(Rules.exec('Math.random', {})).toBeUndefined();
    });
  });

  describe('builtin math functions', () => {
    test('abs', () => {
      expect(Rules.exec('abs(-5)', {})).toBe(5);
    });

    test('min / max', () => {
      expect(Rules.exec('min(state.a, state.b)', { state: { a: 3, b: 7 } })).toBe(3);
      expect(Rules.exec('max(state.a, state.b)', { state: { a: 3, b: 7 } })).toBe(7);
    });

    test('floor / ceil / round', () => {
      expect(Rules.exec('floor(3.7)', {})).toBe(3);
      expect(Rules.exec('ceil(3.2)', {})).toBe(4);
      expect(Rules.exec('round(3.5)', {})).toBe(4);
    });
  });

  describe('array and object literals', () => {
    test('array literal', () => {
      expect(Rules.exec('[1, 2, 3]', {})).toEqual([1, 2, 3]);
    });

    test('object literal', () => {
      expect(Rules.exec('{a: 1, b: 2}', {})).toEqual({ a: 1, b: 2 });
    });

    test('nested literal', () => {
      expect(Rules.exec('{items: [1, 2], count: 2}', {})).toEqual({ items: [1, 2], count: 2 });
    });
  });

  describe('function call safety', () => {
    test('calling non-builtin function throws', () => {
      expect(() => Rules.exec('state.hack()', { state: { hack: () => 'pwned' } })).toThrow('not allowed');
    });
  });
});
