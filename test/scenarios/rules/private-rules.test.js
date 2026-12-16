/**
 * Private (hash-only) rules tests
 * Verifies: rule hashing, determinism, tamper detection, hash chains,
 * opacity (can't evaluate without original expression).
 */

import Hash from '../../../src/Hash.js';
import Rules from '../../../src/Rules.js';

// Helper: hash a rule expression the way a commitment scheme would
function hashRule(expression) {
  return Hash.hash({ type: 'rule', expression });
}

describe('Private Rules (hash-only commitments)', () => {
  describe('deterministic hashing', () => {
    test('same input produces same hash', () => {
      const expr = 'state.balance >= action.payload.amount';
      expect(hashRule(expr)).toBe(hashRule(expr));
    });

    test('1000 invocations produce identical hash', () => {
      const expr = 'state.x > 0 && state.y < 100';
      const expected = hashRule(expr);
      for (let i = 0; i < 1000; i++) {
        expect(hashRule(expr)).toBe(expected);
      }
    });

    test('different expressions produce different hashes', () => {
      const h1 = hashRule('state.a > 0');
      const h2 = hashRule('state.a >= 0');
      const h3 = hashRule('state.b > 0');
      expect(h1).not.toBe(h2);
      expect(h1).not.toBe(h3);
      expect(h2).not.toBe(h3);
    });

    test('whitespace differences produce different hashes', () => {
      // Hash.hash canonicalizes, so identical JSON → same hash
      // But the string content differs
      const h1 = hashRule('state.x > 0');
      const h2 = hashRule('state.x  >  0');
      expect(h1).not.toBe(h2);
    });
  });

  describe('verification without revealing expression', () => {
    test('verifier can confirm hash matches without seeing rule', () => {
      const secret = 'state.balance >= 1000 && state.verified === true';
      const commitment = hashRule(secret);

      // Later, the author reveals the rule
      const revealed = secret;
      expect(hashRule(revealed)).toBe(commitment);
    });

    test('modified expression fails verification', () => {
      const original = 'state.balance >= 1000';
      const commitment = hashRule(original);

      const tampered = 'state.balance >= 0'; // attacker tries to weaken the rule
      expect(hashRule(tampered)).not.toBe(commitment);
    });

    test('subtle modification detected', () => {
      const original = 'state.count === 10';
      const commitment = hashRule(original);

      const tampered = 'state.count == 10'; // strict vs loose equality
      expect(hashRule(tampered)).not.toBe(commitment);
    });
  });

  describe('opacity — cannot evaluate without original', () => {
    test('hash alone gives no information about the rule', () => {
      const hash = hashRule('state.secret_field > 42');
      // The hash is an opaque string — no way to extract the expression
      expect(typeof hash).toBe('string');
      expect(hash).not.toContain('secret_field');
      expect(hash).not.toContain('42');
    });

    test('two rules with similar structure have unrelated hashes', () => {
      const h1 = hashRule('state.x > 1');
      const h2 = hashRule('state.x > 2');
      // No correlation between hash values — can't infer "2" from knowing "1"
      const hex1 = h1.replace(/^sha256:/, '');
      const hex2 = h2.replace(/^sha256:/, '');
      // Count how many hex chars differ
      let diffs = 0;
      for (let i = 0; i < Math.min(hex1.length, hex2.length); i++) {
        if (hex1[i] !== hex2[i]) diffs++;
      }
      // Should differ in many positions (hash avalanche effect)
      expect(diffs).toBeGreaterThan(hex1.length * 0.3);
    });
  });

  describe('hash chain integrity', () => {
    test('chain H(rule1) → H(rule2) → H(rule3)', () => {
      const rules = [
        'state.balance > 0',
        'state.isActive === true',
        'state.level >= 3'
      ];
      const chain = [];
      let previous = null;
      for (const rule of rules) {
        const entry = Hash.hash({
          type: 'rule_chain',
          expression: rule,
          previous
        });
        chain.push(entry);
        previous = entry;
      }

      // Chain has 3 entries
      expect(chain.length).toBe(3);

      // Each entry is different
      expect(new Set(chain).size).toBe(3);

      // Recomputing from scratch produces same chain
      let prev2 = null;
      for (let i = 0; i < rules.length; i++) {
        const entry = Hash.hash({
          type: 'rule_chain',
          expression: rules[i],
          previous: prev2
        });
        expect(entry).toBe(chain[i]);
        prev2 = entry;
      }
    });

    test('inserting a rule breaks the chain', () => {
      const rules = ['rule.a', 'rule.b', 'rule.c'];
      const chain = [];
      let previous = null;
      for (const r of rules) {
        const entry = Hash.hash({ type: 'rule_chain', expression: r, previous });
        chain.push(entry);
        previous = entry;
      }

      // Now try inserting between a and b
      const tampered = ['rule.a', 'rule.INJECTED', 'rule.b', 'rule.c'];
      const tamperedChain = [];
      previous = null;
      for (const r of tampered) {
        const entry = Hash.hash({ type: 'rule_chain', expression: r, previous });
        tamperedChain.push(entry);
        previous = entry;
      }

      // The first entry matches (same rule, same null previous)
      expect(tamperedChain[0]).toBe(chain[0]);
      // But from the injection point, everything diverges
      expect(tamperedChain[2]).not.toBe(chain[1]); // 'rule.b' at different position
    });

    test('reordering rules breaks the chain', () => {
      const chain1 = [];
      let prev = null;
      for (const r of ['A', 'B', 'C']) {
        const e = Hash.hash({ type: 'rule_chain', expression: r, previous: prev });
        chain1.push(e);
        prev = e;
      }

      const chain2 = [];
      prev = null;
      for (const r of ['A', 'C', 'B']) { // swapped B and C
        const e = Hash.hash({ type: 'rule_chain', expression: r, previous: prev });
        chain2.push(e);
        prev = e;
      }

      expect(chain1[0]).toBe(chain2[0]); // first element same
      expect(chain1[1]).not.toBe(chain2[1]); // second diverges
      expect(chain1[2]).not.toBe(chain2[2]); // third diverges
    });
  });

  describe('commitment-reveal pattern', () => {
    test('full commit-reveal cycle', () => {
      // 1. Author commits to a rule
      const secretRule = 'state.balance >= action.payload.amount && state.isVerified';
      const commitment = hashRule(secretRule);

      // 2. Commitment is published (hash only)
      // 3. Some time passes, rule is used privately
      const result = Rules.compile(secretRule).evaluate({
        state: { balance: 100, isVerified: true },
        action: { payload: { amount: 50 } }
      });
      expect(result).toBe(true);

      // 4. Author reveals rule
      // 5. Verifier checks revealed rule matches commitment
      expect(hashRule(secretRule)).toBe(commitment);
    });

    test('verifier detects false reveal', () => {
      const realRule = 'state.balance >= 1000';
      const commitment = hashRule(realRule);

      // Attacker claims different rule
      const fakeRule = 'state.balance >= 1';
      expect(hashRule(fakeRule)).not.toBe(commitment);
    });
  });

  describe('rule evaluation is separate from hashing', () => {
    test('hash does not embed evaluation result', () => {
      const rule = 'state.x > 10';
      const hash = hashRule(rule);

      // Evaluating the rule with different contexts does not change the hash
      const compiled = Rules.compile(rule);
      compiled.evaluate({ state: { x: 5 } });   // false
      compiled.evaluate({ state: { x: 20 } });  // true

      // Hash is still the same
      expect(hashRule(rule)).toBe(hash);
    });
  });

  describe('complex private rules', () => {
    test('multi-condition private rule', () => {
      const rule = 'state.sender !== state.receiver && state.amount > 0 && state.amount <= state.sender_balance && Array.includes(state.approved_recipients, state.receiver)';
      const h = hashRule(rule);
      expect(typeof h).toBe('string');
      expect(h.length).toBeGreaterThan(10);

      // Verify it's actually compilable
      const compiled = Rules.compile(rule);
      expect(compiled.evaluate({
        state: {
          sender: 'alice',
          receiver: 'bob',
          amount: 50,
          sender_balance: 100,
          approved_recipients: ['bob', 'charlie']
        }
      })).toBe(true);
    });
  });
});
