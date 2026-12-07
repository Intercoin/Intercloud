/**
 * Tests for Inter.Policy — Write-queue evaluation and authorization
 */

import {
  Policy,
  PolicyEvaluator,
  PolicyDecision,
  approved,
  rejected,
  constrained,
  held,
  rateLimitPolicy,
  multiSigPolicy,
  spendingLimitPolicy,
  balancePolicy,
  timeWindowPolicy,
  allowlistPolicy,
  blocklistPolicy,
  cooldownPolicy
} from '../src/Policy.js';

// ══════════════════════════════════════════════════════════════════════════════
// Helper Functions
// ══════════════════════════════════════════════════════════════════════════════

function makeContext(overrides = {}) {
  return {
    type: 'transfer',
    payload: { from: 'alice', to: 'bob', amount: 100 },
    proposal: { from: 'alice', to: 'bob', amount: 100 },
    state: { balances: { alice: 1000, bob: 500 } },
    signatures: {},
    ...overrides
  };
}

// ══════════════════════════════════════════════════════════════════════════════
// PolicyResult Helpers
// ══════════════════════════════════════════════════════════════════════════════

describe('PolicyResult helpers', () => {
  test('approved() creates approval result', () => {
    const result = approved();
    expect(result.decision).toBe(PolicyDecision.APPROVED);
  });

  test('rejected() creates rejection result', () => {
    const result = rejected('Not enough funds');
    expect(result.decision).toBe(PolicyDecision.REJECTED);
    expect(result.reason).toBe('Not enough funds');
  });

  test('constrained() creates constraint result', () => {
    const result = constrained({ amount: 50 });
    expect(result.decision).toBe(PolicyDecision.CONSTRAINED);
    expect(result.modifications).toEqual({ amount: 50 });
  });

  test('held() creates hold result', () => {
    const result = held(['CFO', 'CEO'], 3600000);
    expect(result.decision).toBe(PolicyDecision.HELD);
    expect(result.awaiting).toEqual(['CFO', 'CEO']);
    expect(result.timeout).toBe(3600000);
  });

  test('held() has default timeout', () => {
    const result = held(['admin']);
    expect(result.timeout).toBe(86400000);
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// Policy Class
// ══════════════════════════════════════════════════════════════════════════════

describe('Policy', () => {
  test('creates policy with name', () => {
    const policy = new Policy('test-policy');
    expect(policy.name).toBe('test-policy');
  });

  test('default policy approves', () => {
    const policy = new Policy('default');
    const result = policy.evaluate(makeContext());
    expect(result.decision).toBe(PolicyDecision.APPROVED);
  });

  test('policy with custom evaluate function', () => {
    const policy = new Policy('custom', {
      evaluate: (ctx) => {
        if (ctx.payload.amount > 500) {
          return rejected('Amount too high');
        }
        return approved();
      }
    });

    expect(policy.evaluate(makeContext({ payload: { amount: 100 } })).decision)
      .toBe(PolicyDecision.APPROVED);
    expect(policy.evaluate(makeContext({ payload: { amount: 600 } })).decision)
      .toBe(PolicyDecision.REJECTED);
  });

  test('policy applies to specific action types', () => {
    const policy = new Policy('transfer-only', {
      appliesTo: ['transfer', 'withdraw'],
      evaluate: () => approved()
    });

    expect(policy.applies('transfer')).toBe(true);
    expect(policy.applies('withdraw')).toBe(true);
    expect(policy.applies('deposit')).toBe(false);
  });

  test('policy with null appliesTo applies to all', () => {
    const policy = new Policy('all-actions');
    expect(policy.applies('anything')).toBe(true);
  });

  test('policy catches errors and returns rejection', () => {
    const policy = new Policy('error-prone', {
      evaluate: () => { throw new Error('Oops'); }
    });

    const result = policy.evaluate(makeContext());
    expect(result.decision).toBe(PolicyDecision.REJECTED);
    expect(result.reason).toContain('Oops');
  });

  test('policy priority defaults to 100', () => {
    const policy = new Policy('default-priority');
    expect(policy.priority).toBe(100);
  });

  test('policy required defaults to true', () => {
    const policy = new Policy('required');
    expect(policy.required).toBe(true);
  });

  test('policy fromRule creates policy from Rules expression', () => {
    const policy = Policy.fromRule('amount-check', 'payload.amount > 0');

    expect(policy.evaluate(makeContext({ payload: { amount: 100 } })).decision)
      .toBe(PolicyDecision.APPROVED);
    expect(policy.evaluate(makeContext({ payload: { amount: -10 } })).decision)
      .toBe(PolicyDecision.REJECTED);
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// PolicyEvaluator
// ══════════════════════════════════════════════════════════════════════════════

describe('PolicyEvaluator', () => {
  test('evaluator with no policies approves', () => {
    const evaluator = new PolicyEvaluator();
    const result = evaluator.evaluate(makeContext());
    expect(result.decision).toBe(PolicyDecision.APPROVED);
  });

  test('add and remove policies', () => {
    const evaluator = new PolicyEvaluator();
    const policy = new Policy('test');

    evaluator.add(policy);
    expect(evaluator.get('test')).toBe(policy);

    evaluator.remove('test');
    expect(evaluator.get('test')).toBeUndefined();
  });

  test('policies evaluated in priority order', () => {
    const order = [];
    const evaluator = new PolicyEvaluator();

    evaluator.add(new Policy('third', { priority: 30, evaluate: () => { order.push(3); return approved(); } }));
    evaluator.add(new Policy('first', { priority: 10, evaluate: () => { order.push(1); return approved(); } }));
    evaluator.add(new Policy('second', { priority: 20, evaluate: () => { order.push(2); return approved(); } }));

    evaluator.evaluate(makeContext());
    expect(order).toEqual([1, 2, 3]);
  });

  test('required rejection short-circuits evaluation', () => {
    const evaluator = new PolicyEvaluator();
    let thirdCalled = false;

    evaluator.add(new Policy('first', { priority: 10, evaluate: () => approved() }));
    evaluator.add(new Policy('second', { priority: 20, evaluate: () => rejected('blocked') }));
    evaluator.add(new Policy('third', { priority: 30, evaluate: () => { thirdCalled = true; return approved(); } }));

    const result = evaluator.evaluate(makeContext());
    expect(result.decision).toBe(PolicyDecision.REJECTED);
    expect(result.reason).toBe('blocked');
    expect(thirdCalled).toBe(false);
  });

  test('non-required rejection does not short-circuit', () => {
    const evaluator = new PolicyEvaluator();
    let thirdCalled = false;

    evaluator.add(new Policy('first', { priority: 10, required: false, evaluate: () => rejected('warning') }));
    evaluator.add(new Policy('second', { priority: 20, evaluate: () => approved() }));
    evaluator.add(new Policy('third', { priority: 30, evaluate: () => { thirdCalled = true; return approved(); } }));

    const result = evaluator.evaluate(makeContext());
    expect(result.decision).toBe(PolicyDecision.APPROVED);
    expect(thirdCalled).toBe(true);
  });

  test('constrained results accumulate modifications', () => {
    const evaluator = new PolicyEvaluator();

    evaluator.add(new Policy('cap-amount', { priority: 10, evaluate: () => constrained({ amount: 50 }) }));
    evaluator.add(new Policy('add-fee', { priority: 20, evaluate: () => constrained({ fee: 5 }) }));

    const result = evaluator.evaluate(makeContext());
    expect(result.decision).toBe(PolicyDecision.CONSTRAINED);
    expect(result.modifications).toEqual({ amount: 50, fee: 5 });
  });

  test('held results accumulate awaiting signers', () => {
    const evaluator = new PolicyEvaluator();

    evaluator.add(new Policy('need-cfo', { priority: 10, evaluate: () => held(['CFO']) }));
    evaluator.add(new Policy('need-ceo', { priority: 20, evaluate: () => held(['CEO']) }));

    const result = evaluator.evaluate(makeContext());
    expect(result.decision).toBe(PolicyDecision.HELD);
    expect(result.awaiting).toContain('CFO');
    expect(result.awaiting).toContain('CEO');
  });

  test('held proposals can be released with signatures', () => {
    const evaluator = new PolicyEvaluator();
    evaluator.add(multiSigPolicy('multisig', { required: 2, signers: ['alice', 'bob', 'charlie'] }));

    const ctx = makeContext();

    // First evaluation — held
    const held1 = evaluator.evaluate(ctx);
    expect(held1.decision).toBe(PolicyDecision.HELD);

    // Second evaluation with one signature — still held
    ctx.signatures = { alice: true };
    const held2 = evaluator.evaluate(ctx);
    expect(held2.decision).toBe(PolicyDecision.HELD);

    // Third evaluation with two signatures — approved
    ctx.signatures = { alice: true, bob: true };
    const released = evaluator.evaluate(ctx);
    expect(released.decision).toBe(PolicyDecision.APPROVED);
  });

  test('listHeld returns held proposals', () => {
    const evaluator = new PolicyEvaluator();
    evaluator.add(new Policy('hold-all', { evaluate: () => held(['admin']) }));

    evaluator.evaluate(makeContext({ proposal: { id: 1 } }));
    evaluator.evaluate(makeContext({ proposal: { id: 2 } }));

    const heldList = evaluator.listHeld();
    expect(heldList.length).toBe(2);
    expect(heldList[0]).toHaveProperty('hash');
    expect(heldList[0]).toHaveProperty('awaiting');
    expect(heldList[0]).toHaveProperty('remainingTime');
  });

  test('cleanupExpired removes expired held proposals', async () => {
    const evaluator = new PolicyEvaluator();
    evaluator.add(new Policy('short-hold', { evaluate: () => held(['admin'], 10) }));  // 10ms timeout

    evaluator.evaluate(makeContext());
    expect(evaluator.listHeld().length).toBe(1);

    await new Promise(r => setTimeout(r, 20));
    evaluator.cleanupExpired();

    expect(evaluator.listHeld().length).toBe(0);
  });

  test('skips policies that do not apply to action type', () => {
    const evaluator = new PolicyEvaluator();
    let transferCalled = false;
    let depositCalled = false;

    evaluator.add(new Policy('transfer-only', {
      appliesTo: ['transfer'],
      evaluate: () => { transferCalled = true; return approved(); }
    }));
    evaluator.add(new Policy('deposit-only', {
      appliesTo: ['deposit'],
      evaluate: () => { depositCalled = true; return approved(); }
    }));

    evaluator.evaluate(makeContext({ type: 'transfer' }));
    expect(transferCalled).toBe(true);
    expect(depositCalled).toBe(false);
  });

  test('results include all evaluated policies', () => {
    const evaluator = new PolicyEvaluator();
    evaluator.add(new Policy('p1', { priority: 10, evaluate: () => approved() }));
    evaluator.add(new Policy('p2', { priority: 20, evaluate: () => approved() }));

    const result = evaluator.evaluate(makeContext());
    expect(result.results.length).toBe(2);
    expect(result.results[0].policy).toBe('p1');
    expect(result.results[1].policy).toBe('p2');
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// Built-in Policies
// ══════════════════════════════════════════════════════════════════════════════

describe('rateLimitPolicy', () => {
  test('approves within limit', () => {
    const policy = rateLimitPolicy('rate', { maxActions: 3, windowMs: 1000 });

    expect(policy.evaluate(makeContext()).decision).toBe(PolicyDecision.APPROVED);
    expect(policy.evaluate(makeContext()).decision).toBe(PolicyDecision.APPROVED);
    expect(policy.evaluate(makeContext()).decision).toBe(PolicyDecision.APPROVED);
  });

  test('rejects after limit exceeded', () => {
    const policy = rateLimitPolicy('rate', { maxActions: 2, windowMs: 10000 });

    expect(policy.evaluate(makeContext()).decision).toBe(PolicyDecision.APPROVED);
    expect(policy.evaluate(makeContext()).decision).toBe(PolicyDecision.APPROVED);
    expect(policy.evaluate(makeContext()).decision).toBe(PolicyDecision.REJECTED);
  });

  test('per-field rate limiting', () => {
    const policy = rateLimitPolicy('per-sender', { maxActions: 2, windowMs: 10000, perField: 'from' });

    // Alice can do 2
    expect(policy.evaluate(makeContext({ payload: { from: 'alice' } })).decision).toBe(PolicyDecision.APPROVED);
    expect(policy.evaluate(makeContext({ payload: { from: 'alice' } })).decision).toBe(PolicyDecision.APPROVED);
    expect(policy.evaluate(makeContext({ payload: { from: 'alice' } })).decision).toBe(PolicyDecision.REJECTED);

    // Bob can still do 2
    expect(policy.evaluate(makeContext({ payload: { from: 'bob' } })).decision).toBe(PolicyDecision.APPROVED);
    expect(policy.evaluate(makeContext({ payload: { from: 'bob' } })).decision).toBe(PolicyDecision.APPROVED);
    expect(policy.evaluate(makeContext({ payload: { from: 'bob' } })).decision).toBe(PolicyDecision.REJECTED);
  });

  test('window resets after expiry', async () => {
    const policy = rateLimitPolicy('rate', { maxActions: 1, windowMs: 50 });

    expect(policy.evaluate(makeContext()).decision).toBe(PolicyDecision.APPROVED);
    expect(policy.evaluate(makeContext()).decision).toBe(PolicyDecision.REJECTED);

    await new Promise(r => setTimeout(r, 60));

    expect(policy.evaluate(makeContext()).decision).toBe(PolicyDecision.APPROVED);
  });
});

describe('multiSigPolicy', () => {
  test('approves with enough signatures', () => {
    const policy = multiSigPolicy('multisig', { required: 2, signers: ['alice', 'bob', 'charlie'] });

    const ctx = makeContext({
      signatures: { alice: true, bob: true }
    });

    expect(policy.evaluate(ctx).decision).toBe(PolicyDecision.APPROVED);
  });

  test('holds with insufficient signatures', () => {
    const policy = multiSigPolicy('multisig', { required: 2, signers: ['alice', 'bob', 'charlie'] });

    const ctx = makeContext({
      signatures: { alice: true }
    });

    const result = policy.evaluate(ctx);
    expect(result.decision).toBe(PolicyDecision.HELD);
    expect(result.awaiting.length).toBeGreaterThan(0);
  });

  test('holds with no signatures', () => {
    const policy = multiSigPolicy('multisig', { required: 2, signers: ['alice', 'bob'] });

    const result = policy.evaluate(makeContext());
    expect(result.decision).toBe(PolicyDecision.HELD);
    expect(result.awaiting).toContain('alice');
    expect(result.awaiting).toContain('bob');
  });

  test('ignores signatures from non-signers', () => {
    const policy = multiSigPolicy('multisig', { required: 2, signers: ['alice', 'bob'] });

    const ctx = makeContext({
      signatures: { alice: true, eve: true }  // eve is not an allowed signer
    });

    const result = policy.evaluate(ctx);
    expect(result.decision).toBe(PolicyDecision.HELD);
  });
});

describe('spendingLimitPolicy', () => {
  test('approves within limit', () => {
    const policy = spendingLimitPolicy('limit', { maxAmount: 1000, windowMs: 10000 });

    const ctx = makeContext({ payload: { amount: 500 }, proposal: { amount: 500 } });
    expect(policy.evaluate(ctx).decision).toBe(PolicyDecision.APPROVED);
  });

  test('rejects when limit exceeded', () => {
    const policy = spendingLimitPolicy('limit', { maxAmount: 100, windowMs: 10000 });

    expect(policy.evaluate(makeContext({ payload: { amount: 50 }, proposal: { amount: 50 } })).decision).toBe(PolicyDecision.APPROVED);
    expect(policy.evaluate(makeContext({ payload: { amount: 60 }, proposal: { amount: 60 } })).decision).toBe(PolicyDecision.REJECTED);
  });

  test('tracks cumulative spending', () => {
    const policy = spendingLimitPolicy('limit', { maxAmount: 100, windowMs: 10000 });

    expect(policy.evaluate(makeContext({ payload: { amount: 30 }, proposal: { amount: 30 } })).decision).toBe(PolicyDecision.APPROVED);
    expect(policy.evaluate(makeContext({ payload: { amount: 30 }, proposal: { amount: 30 } })).decision).toBe(PolicyDecision.APPROVED);
    expect(policy.evaluate(makeContext({ payload: { amount: 30 }, proposal: { amount: 30 } })).decision).toBe(PolicyDecision.APPROVED);
    expect(policy.evaluate(makeContext({ payload: { amount: 20 }, proposal: { amount: 20 } })).decision).toBe(PolicyDecision.REJECTED);
  });

  test('per-sender spending limits', () => {
    const policy = spendingLimitPolicy('limit', { maxAmount: 100, windowMs: 10000 });

    // Alice spends 80
    expect(policy.evaluate(makeContext({ payload: { from: 'alice', amount: 80 }, proposal: { amount: 80 } })).decision).toBe(PolicyDecision.APPROVED);

    // Bob can still spend 80
    expect(policy.evaluate(makeContext({ payload: { from: 'bob', amount: 80 }, proposal: { amount: 80 } })).decision).toBe(PolicyDecision.APPROVED);

    // Alice can only spend 20 more
    expect(policy.evaluate(makeContext({ payload: { from: 'alice', amount: 30 }, proposal: { amount: 30 } })).decision).toBe(PolicyDecision.REJECTED);
  });
});

describe('balancePolicy', () => {
  test('approves with sufficient balance', () => {
    const policy = balancePolicy('balance');

    const ctx = makeContext({
      payload: { from: 'alice', amount: 100 },
      state: { balances: { alice: 1000 } }
    });

    expect(policy.evaluate(ctx).decision).toBe(PolicyDecision.APPROVED);
  });

  test('rejects with insufficient balance', () => {
    const policy = balancePolicy('balance');

    const ctx = makeContext({
      payload: { from: 'alice', amount: 2000 },
      state: { balances: { alice: 1000 } }
    });

    const result = policy.evaluate(ctx);
    expect(result.decision).toBe(PolicyDecision.REJECTED);
    expect(result.reason).toContain('Insufficient balance');
  });

  test('rejects zero or negative amount', () => {
    const policy = balancePolicy('balance');

    expect(policy.evaluate(makeContext({ payload: { from: 'alice', amount: 0 } })).decision)
      .toBe(PolicyDecision.REJECTED);
    expect(policy.evaluate(makeContext({ payload: { from: 'alice', amount: -10 } })).decision)
      .toBe(PolicyDecision.REJECTED);
  });

  test('handles missing balance as zero', () => {
    const policy = balancePolicy('balance');

    const ctx = makeContext({
      payload: { from: 'unknown', amount: 1 },
      state: { balances: {} }
    });

    expect(policy.evaluate(ctx).decision).toBe(PolicyDecision.REJECTED);
  });
});

describe('timeWindowPolicy', () => {
  // Note: These tests depend on the current time, which is hard to control
  // In a real implementation, we'd inject a clock

  test('policy has correct defaults', () => {
    const policy = timeWindowPolicy('hours');
    expect(policy.priority).toBe(15);
  });
});

describe('allowlistPolicy', () => {
  test('approves allowed values', () => {
    const policy = allowlistPolicy('allowed', {
      field: 'to',
      allowed: ['treasury', 'payroll']
    });

    expect(policy.evaluate(makeContext({ payload: { to: 'treasury' } })).decision)
      .toBe(PolicyDecision.APPROVED);
    expect(policy.evaluate(makeContext({ payload: { to: 'payroll' } })).decision)
      .toBe(PolicyDecision.APPROVED);
  });

  test('rejects non-allowed values', () => {
    const policy = allowlistPolicy('allowed', {
      field: 'to',
      allowed: ['treasury', 'payroll']
    });

    const result = policy.evaluate(makeContext({ payload: { to: 'unknown' } }));
    expect(result.decision).toBe(PolicyDecision.REJECTED);
    expect(result.reason).toContain('not in allowlist');
  });

  test('approves if field is missing', () => {
    const policy = allowlistPolicy('allowed', {
      field: 'to',
      allowed: ['treasury']
    });

    expect(policy.evaluate(makeContext({ payload: {} })).decision)
      .toBe(PolicyDecision.APPROVED);
  });
});

describe('blocklistPolicy', () => {
  test('approves non-blocked values', () => {
    const policy = blocklistPolicy('blocked', {
      field: 'to',
      blocked: ['blackhole', 'scammer']
    });

    expect(policy.evaluate(makeContext({ payload: { to: 'alice' } })).decision)
      .toBe(PolicyDecision.APPROVED);
  });

  test('rejects blocked values', () => {
    const policy = blocklistPolicy('blocked', {
      field: 'to',
      blocked: ['blackhole', 'scammer']
    });

    const result = policy.evaluate(makeContext({ payload: { to: 'scammer' } }));
    expect(result.decision).toBe(PolicyDecision.REJECTED);
    expect(result.reason).toContain('is blocked');
  });
});

describe('cooldownPolicy', () => {
  test('approves first action', () => {
    const policy = cooldownPolicy('cooldown', { cooldownMs: 100 });
    expect(policy.evaluate(makeContext()).decision).toBe(PolicyDecision.APPROVED);
  });

  test('rejects action within cooldown', () => {
    const policy = cooldownPolicy('cooldown', { cooldownMs: 1000 });

    expect(policy.evaluate(makeContext()).decision).toBe(PolicyDecision.APPROVED);

    const result = policy.evaluate(makeContext());
    expect(result.decision).toBe(PolicyDecision.REJECTED);
    expect(result.reason).toContain('Cooldown');
  });

  test('approves after cooldown expires', async () => {
    const policy = cooldownPolicy('cooldown', { cooldownMs: 50 });

    expect(policy.evaluate(makeContext()).decision).toBe(PolicyDecision.APPROVED);

    await new Promise(r => setTimeout(r, 60));

    expect(policy.evaluate(makeContext()).decision).toBe(PolicyDecision.APPROVED);
  });

  test('per-field cooldown', () => {
    const policy = cooldownPolicy('cooldown', { cooldownMs: 1000, perField: 'from' });

    // Alice goes
    expect(policy.evaluate(makeContext({ payload: { from: 'alice' } })).decision)
      .toBe(PolicyDecision.APPROVED);

    // Alice on cooldown
    expect(policy.evaluate(makeContext({ payload: { from: 'alice' } })).decision)
      .toBe(PolicyDecision.REJECTED);

    // Bob can still go
    expect(policy.evaluate(makeContext({ payload: { from: 'bob' } })).decision)
      .toBe(PolicyDecision.APPROVED);
  });
});

// ══════════════════════════════════════════════════════════════════════════════
// Integration Tests
// ══════════════════════════════════════════════════════════════════════════════

describe('Policy Integration', () => {
  test('complete transfer authorization flow', () => {
    const evaluator = new PolicyEvaluator();

    // Add policies in a realistic order
    evaluator.add(balancePolicy('balance-check'));
    evaluator.add(rateLimitPolicy('rate-limit', { maxActions: 10, windowMs: 60000 }));
    evaluator.add(spendingLimitPolicy('daily-limit', { maxAmount: 5000, windowMs: 86400000 }));
    evaluator.add(blocklistPolicy('blocklist', { field: 'to', blocked: ['scammer'] }));

    // Valid transfer
    const ctx1 = makeContext({
      type: 'transfer',
      payload: { from: 'alice', to: 'bob', amount: 100 },
      state: { balances: { alice: 1000 } }
    });
    expect(evaluator.evaluate(ctx1).decision).toBe(PolicyDecision.APPROVED);

    // Transfer to blocked address
    const ctx2 = makeContext({
      type: 'transfer',
      payload: { from: 'alice', to: 'scammer', amount: 100 },
      state: { balances: { alice: 1000 } }
    });
    expect(evaluator.evaluate(ctx2).decision).toBe(PolicyDecision.REJECTED);

    // Transfer exceeding balance
    const ctx3 = makeContext({
      type: 'transfer',
      payload: { from: 'alice', to: 'bob', amount: 2000 },
      state: { balances: { alice: 1000 } }
    });
    expect(evaluator.evaluate(ctx3).decision).toBe(PolicyDecision.REJECTED);
  });

  test('multi-sig treasury transfer', () => {
    const evaluator = new PolicyEvaluator();

    evaluator.add(balancePolicy('balance'));
    evaluator.add(multiSigPolicy('treasury-multisig', {
      required: 2,
      signers: ['CFO', 'CEO', 'Treasurer'],
      appliesTo: ['transfer']
    }));

    const ctx = makeContext({
      type: 'transfer',
      payload: { from: 'treasury', to: 'vendor', amount: 10000 },
      state: { balances: { treasury: 100000 } }
    });

    // No signatures — held
    const result1 = evaluator.evaluate(ctx);
    expect(result1.decision).toBe(PolicyDecision.HELD);
    expect(result1.awaiting.length).toBe(2);

    // One signature — still held
    ctx.signatures = { CFO: true };
    const result2 = evaluator.evaluate(ctx);
    expect(result2.decision).toBe(PolicyDecision.HELD);

    // Two signatures — approved
    ctx.signatures = { CFO: true, CEO: true };
    const result3 = evaluator.evaluate(ctx);
    expect(result3.decision).toBe(PolicyDecision.APPROVED);
  });
});
