/**
 * Tests for Inter.Runtime — Phase-ordered execution engine
 */

import { jest } from '@jest/globals';
import Runtime, {
  Phase,
  RollbackError,
  ExecutionContext,
  EventBus,
  defineHandler,
  StandardHandlers,
  registerStandardHandlers
} from '../src/Runtime.js';
import { Activity } from '../src/Activity.js';
import { Action } from '../src/Action.js';
import Crypto from '../src/Crypto.js';

describe('Inter.Runtime', () => {
  describe('Phase enum', () => {
    test('defines all phases', () => {
      expect(Phase.WHEN).toBe('WHEN');
      expect(Phase.VALIDATE).toBe('VALIDATE');
      expect(Phase.PROPOSE).toBe('PROPOSE');
      expect(Phase.REQUIRE).toBe('REQUIRE');
      expect(Phase.EMIT).toBe('EMIT');
    });

    test('does not include COMMIT phase', () => {
      expect(Phase.COMMIT).toBeUndefined();
    });
  });

  describe('RollbackError', () => {
    test('creates rollback error', () => {
      const err = new RollbackError('insufficient balance', Phase.REQUIRE);
      expect(err.message).toBe('insufficient balance');
      expect(err.phase).toBe(Phase.REQUIRE);
      expect(err.isRollback).toBe(true);
      expect(err.name).toBe('RollbackError');
    });
  });

  describe('ExecutionContext', () => {
    let runtime, activity, action, ctx;

    beforeEach(() => {
      runtime = new Runtime.Runtime();
      activity = new Activity({ id: 'test-activity' });
      action = Action.genesis('test', { foo: 'bar' });
      ctx = new ExecutionContext(runtime, action, activity);
    });

    test('provides access to state', () => {
      activity.state = { balance: 100 };
      expect(ctx.state).toEqual({ balance: 100 });
    });

    test('provides access to payload', () => {
      expect(ctx.payload).toEqual({ foo: 'bar' });
    });

    test('provides access to type', () => {
      expect(ctx.type).toBe('test');
    });

    test('read() stores values in WHEN phase', () => {
      ctx.phase = Phase.WHEN;
      ctx.read('balance', 100);
      expect(ctx.reads.balance).toBe(100);
    });

    test('read() throws outside WHEN phase', () => {
      ctx.phase = Phase.PROPOSE;
      expect(() => ctx.read('x', 1)).toThrow('only allowed in WHEN phase');
    });

    test('setProposal() works in PROPOSE phase', () => {
      ctx.phase = Phase.PROPOSE;
      ctx.setProposal({ delta: 50 });
      expect(ctx.proposal).toEqual({ delta: 50 });
    });

    test('setProposal() throws outside PROPOSE phase', () => {
      ctx.phase = Phase.WHEN;
      expect(() => ctx.setProposal({})).toThrow('only allowed in PROPOSE phase');
    });

    test('emit() queues events in EMIT phase', () => {
      ctx.phase = Phase.EMIT;
      ctx.emit('transfer', { amount: 100 });
      expect(ctx.events).toHaveLength(1);
      expect(ctx.events[0]).toEqual({ type: 'transfer', payload: { amount: 100 } });
    });

    test('emit() throws outside EMIT phase', () => {
      ctx.phase = Phase.REQUIRE;
      expect(() => ctx.emit('test', {})).toThrow('only allowed in EMIT phase');
    });

    test('rollback() throws RollbackError', () => {
      ctx.phase = Phase.REQUIRE;
      expect(() => ctx.rollback('policy violation')).toThrow(RollbackError);
    });

    test('rollback() not allowed in EMIT phase', () => {
      ctx.phase = Phase.EMIT;
      expect(() => ctx.rollback('too late')).toThrow('already committed');
    });

    test('toSummary() returns execution info', () => {
      ctx.phase = Phase.EMIT;
      ctx.validated = true;
      ctx.committed = true;
      ctx.events = [{ type: 'test', payload: {} }];

      const summary = ctx.toSummary();
      expect(summary.actionType).toBe('test');
      expect(summary.validated).toBe(true);
      expect(summary.committed).toBe(true);
      expect(summary.eventCount).toBe(1);
    });
  });

  describe('Runtime.execute()', () => {
    let runtime, activity;

    beforeEach(() => {
      runtime = new Runtime.Runtime();
      activity = new Activity({ id: 'test-activity' });
    });

    test('executes action through all phases', async () => {
      const phases = [];

      runtime.register('test', {
        when: (ctx) => phases.push('when'),
        validate: (ctx) => { phases.push('validate'); return true; },
        propose: (ctx) => { phases.push('propose'); return ctx.payload; },
        require: (ctx) => phases.push('require'),
        commit: (ctx, state) => { phases.push('commit'); return { ...state, done: true }; },
        emit: (ctx) => phases.push('emit')
      });

      const action = Action.genesis('test', { x: 1 });
      const result = await runtime.execute(action, activity);

      expect(phases).toEqual(['when', 'validate', 'propose', 'require', 'commit', 'emit']);
      expect(result.committed).toBe(true);
      expect(activity.state.done).toBe(true);
    });

    test('auto-commits after REQUIRE passes', async () => {
      runtime.register('set', StandardHandlers.set);

      const action = Action.genesis('set', { balance: 100 });
      const result = await runtime.execute(action, activity);

      expect(result.committed).toBe(true);
      expect(activity.state.balance).toBe(100);
      expect(activity.actions).toHaveLength(1);
    });

    test('rollback prevents commit', async () => {
      runtime.register('test', {
        require: (ctx) => ctx.rollback('policy violation')
      });

      const action = Action.genesis('test', {});
      const result = await runtime.execute(action, activity);

      expect(result.committed).toBe(false);
      expect(result.rolledBack).toBe(true);
      expect(result.rollbackReason).toBe('policy violation');
      expect(result.rollbackPhase).toBe(Phase.REQUIRE);
      expect(activity.actions).toHaveLength(0);
    });

    test('validation failure triggers rollback', async () => {
      runtime.register('test', {
        validate: () => false
      });

      const action = Action.genesis('test', {});
      const result = await runtime.execute(action, activity);

      expect(result.committed).toBe(false);
      expect(result.rolledBack).toBe(true);
      expect(result.rollbackReason).toBe('Validation failed');
    });

    test('registered requirements are evaluated', async () => {
      runtime.register('transfer', StandardHandlers.transfer);
      runtime.require('sufficient-balance', 'proposal.newFromBalance >= 0', {
        message: 'Insufficient balance'
      });

      activity.state = { balances: { alice: 100 } };

      // Valid transfer
      const action1 = Action.genesis('transfer', { from: 'alice', to: 'bob', amount: 50 });
      const result1 = await runtime.execute(action1, activity);
      expect(result1.committed).toBe(true);

      // Invalid transfer (insufficient balance)
      const action2 = Action.after(action1, 'transfer', { from: 'alice', to: 'bob', amount: 100 });
      const result2 = await runtime.execute(action2, activity);
      expect(result2.committed).toBe(false);
      expect(result2.rolledBack).toBe(true);
      expect(result2.rollbackReason).toBe('Insufficient balance');
    });

    test('requirements can target specific action types', async () => {
      runtime.register('withdraw', {
        propose: (ctx) => ctx.payload,
        commit: (ctx, state) => ({ ...state, balance: (state.balance || 0) - ctx.proposal.amount })
      });
      runtime.register('deposit', {
        propose: (ctx) => ctx.payload,
        commit: (ctx, state) => ({ ...state, balance: (state.balance || 0) + ctx.proposal.amount })
      });

      runtime.require('no-overdraft', 'state.balance - proposal.amount >= 0', {
        message: 'No overdraft allowed',
        appliesTo: ['withdraw']  // Only applies to withdrawals
      });

      activity.state = { balance: 50 };

      // Large deposit should work (rule doesn't apply)
      const deposit = Action.genesis('deposit', { amount: 100 });
      const r1 = await runtime.execute(deposit, activity);
      expect(r1.committed).toBe(true);

      // Withdrawal within balance should work
      const withdraw1 = Action.after(deposit, 'withdraw', { amount: 50 });
      const r2 = await runtime.execute(withdraw1, activity);
      expect(r2.committed).toBe(true);

      // Withdrawal exceeding balance should fail
      const withdraw2 = Action.after(withdraw1, 'withdraw', { amount: 200 });
      const r3 = await runtime.execute(withdraw2, activity);
      expect(r3.rolledBack).toBe(true);
    });

    test('calls onCommit hook', async () => {
      const commits = [];
      runtime = new Runtime.Runtime({
        onCommit: (ctx) => commits.push(ctx.type)
      });
      runtime.register('test', {});

      const action = Action.genesis('test', {});
      await runtime.execute(action, activity);

      expect(commits).toEqual(['test']);
    });

    test('calls onRollback hook', async () => {
      const rollbacks = [];
      runtime = new Runtime.Runtime({
        onRollback: (ctx) => rollbacks.push(ctx.rollbackReason)
      });
      runtime.register('test', {
        require: (ctx) => ctx.rollback('nope')
      });

      const action = Action.genesis('test', {});
      await runtime.execute(action, activity);

      expect(rollbacks).toEqual(['nope']);
    });

    test('calls onError hook for exceptions', async () => {
      const errors = [];
      runtime = new Runtime.Runtime({
        onError: (ctx) => errors.push(ctx.error.message)
      });
      runtime.register('test', {
        propose: () => { throw new Error('oops'); }
      });

      const action = Action.genesis('test', {});
      await runtime.execute(action, activity);

      expect(errors).toEqual(['oops']);
    });
  });

  describe('Runtime.dispatch()', () => {
    test('creates and executes action', async () => {
      const runtime = new Runtime.Runtime();
      const activity = new Activity({ id: 'test' });

      runtime.register('set', StandardHandlers.set);

      const result = await runtime.dispatch(activity, 'set', { x: 1 });

      expect(result.committed).toBe(true);
      expect(activity.state.x).toBe(1);
    });

    test('chains actions correctly', async () => {
      const runtime = new Runtime.Runtime();
      const activity = new Activity({ id: 'test' });

      runtime.register('set', StandardHandlers.set);

      await runtime.dispatch(activity, 'set', { a: 1 });
      await runtime.dispatch(activity, 'set', { b: 2 });

      expect(activity.actions).toHaveLength(2);
      expect(activity.actions[1].prev).toBe(activity.actions[0].hash());
    });

    test('signs action when secret provided', async () => {
      const runtime = new Runtime.Runtime();
      const activity = new Activity({ id: 'test' });
      const secret = Crypto.generateSecret(32);

      runtime.register('set', StandardHandlers.set);

      const result = await runtime.dispatch(activity, 'set', { x: 1 }, secret, 'ES256');

      expect(result.committed).toBe(true);
      expect(activity.actions[0].key.length).toBe(1);
      expect(activity.actions[0].sig.length).toBe(1);
    });
  });

  describe('middleware', () => {
    test('runs middleware in order', async () => {
      const runtime = new Runtime.Runtime();
      const activity = new Activity({ id: 'test' });
      const log = [];

      runtime.use(Phase.WHEN, () => log.push('mw1'));
      runtime.use(Phase.WHEN, () => log.push('mw2'));
      runtime.register('test', {
        when: () => log.push('handler')
      });

      const action = Action.genesis('test', {});
      await runtime.execute(action, activity);

      expect(log).toEqual(['mw1', 'mw2', 'handler']);
    });

    test('middleware can modify context', async () => {
      const runtime = new Runtime.Runtime();
      const activity = new Activity({ id: 'test' });

      runtime.use(Phase.WHEN, (ctx) => {
        ctx.reads.injected = 'middleware-value';
      });
      runtime.register('test', {
        when: (ctx) => {
          // Phase enforcement is on ctx.read, but reads can be set directly in middleware
        },
        propose: (ctx) => ({ value: ctx.reads.injected })
      });

      const action = Action.genesis('test', {});
      const result = await runtime.execute(action, activity);

      expect(result.proposal.value).toBe('middleware-value');
    });

    test('rejects unknown phase', () => {
      const runtime = new Runtime.Runtime();
      expect(() => runtime.use('INVALID', () => {})).toThrow('unknown phase');
    });
  });

  describe('EventBus', () => {
    let bus;

    beforeEach(() => {
      bus = new EventBus();
    });

    test('subscribes and emits', () => {
      const events = [];
      bus.on('test', (e) => events.push(e));

      bus.emit('test', { x: 1 });
      bus.emit('test', { x: 2 });

      expect(events).toEqual([{ x: 1 }, { x: 2 }]);
    });

    test('unsubscribes correctly', () => {
      const events = [];
      const unsub = bus.on('test', (e) => events.push(e));

      bus.emit('test', { x: 1 });
      unsub();
      bus.emit('test', { x: 2 });

      expect(events).toEqual([{ x: 1 }]);
    });

    test('once() fires only once', () => {
      const events = [];
      bus.once('test', (e) => events.push(e));

      bus.emit('test', { x: 1 });
      bus.emit('test', { x: 2 });

      expect(events).toEqual([{ x: 1 }]);
    });

    test('wildcard handler receives all events', () => {
      const events = [];
      bus.on('*', (e) => events.push(e));

      bus.emit('foo', { a: 1 });
      bus.emit('bar', { b: 2 });

      expect(events).toHaveLength(2);
      expect(events[0].type).toBe('foo');
      expect(events[1].type).toBe('bar');
    });

    test('off() removes all handlers for event type', () => {
      const events = [];
      bus.on('test', (e) => events.push(e));

      bus.emit('test', { x: 1 });
      bus.off('test');
      bus.emit('test', { x: 2 });

      expect(events).toEqual([{ x: 1 }]);
    });

    test('clear() removes all handlers', () => {
      const events = [];
      bus.on('foo', (e) => events.push(e));
      bus.on('bar', (e) => events.push(e));

      bus.clear();
      bus.emit('foo', {});
      bus.emit('bar', {});

      expect(events).toEqual([]);
    });

    test('handler errors are caught', () => {
      const events = [];
      const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

      bus.on('test', () => { throw new Error('oops'); });
      bus.on('test', (e) => events.push(e));

      bus.emit('test', { x: 1 });

      expect(events).toEqual([{ x: 1 }]);  // Second handler still runs
      expect(consoleSpy).toHaveBeenCalled();

      consoleSpy.mockRestore();
    });
  });

  describe('wave propagation', () => {
    test('events propagate to activity handlers', async () => {
      const runtime = new Runtime.Runtime();
      const activity = new Activity({ id: 'account' });
      const received = [];

      activity.onEvent((type, payload) => {
        if (type === 'transfer') received.push(payload);
      });

      runtime.register('transfer', StandardHandlers.transfer);
      activity.state = { balances: { alice: 100, bob: 0 } };

      const action = Action.genesis('transfer', { from: 'alice', to: 'bob', amount: 50 });
      await runtime.execute(action, activity);

      expect(received).toHaveLength(1);
      expect(received[0]).toEqual({ from: 'alice', to: 'bob', amount: 50 });
    });

    test('events propagate to runtime event bus', async () => {
      const bus = new EventBus();
      const runtime = new Runtime.Runtime({ eventBus: bus });
      const activity = new Activity({ id: 'account' });
      const received = [];

      bus.on('transfer', (e) => received.push(e));

      runtime.register('transfer', StandardHandlers.transfer);
      activity.state = { balances: { alice: 100, bob: 0 } };

      const action = Action.genesis('transfer', { from: 'alice', to: 'bob', amount: 50 });
      await runtime.execute(action, activity);

      expect(received).toHaveLength(1);
      expect(received[0].source).toBe('account');
      expect(received[0].payload).toEqual({ from: 'alice', to: 'bob', amount: 50 });
    });

    test('cross-stream event propagation', async () => {
      const bus = new EventBus();
      const runtime = new Runtime.Runtime({ eventBus: bus });

      // Two activities (streams)
      const sender = new Activity({ id: 'sender-account' });
      const receiver = new Activity({ id: 'receiver-account' });
      const receiverLedger = [];

      // Receiver listens for transfers on the bus
      bus.on('transfer', (e) => {
        if (e.payload.to === 'receiver') {
          receiverLedger.push({ from: e.payload.from, amount: e.payload.amount });
        }
      });

      runtime.register('transfer', StandardHandlers.transfer);
      sender.state = { balances: { sender: 100, receiver: 0 } };

      const action = Action.genesis('transfer', { from: 'sender', to: 'receiver', amount: 25 });
      await runtime.execute(action, sender);

      expect(receiverLedger).toEqual([{ from: 'sender', amount: 25 }]);
    });
  });

  describe('StandardHandlers', () => {
    let runtime, activity;

    beforeEach(() => {
      runtime = new Runtime.Runtime();
      registerStandardHandlers(runtime);
      activity = new Activity({ id: 'test' });
    });

    test('set handler', async () => {
      const action = Action.genesis('set', { x: 1, y: 2 });
      await runtime.execute(action, activity);

      expect(activity.state).toEqual({ x: 1, y: 2 });
    });

    test('delete handler', async () => {
      activity.state = { x: 1, y: 2, z: 3 };

      const action = Action.genesis('delete', { x: null, z: null });
      await runtime.execute(action, activity);

      expect(activity.state).toEqual({ y: 2 });
    });

    test('increment handler', async () => {
      activity.state = { counter: 10 };

      const action = Action.genesis('increment', { field: 'counter', by: 5 });
      await runtime.execute(action, activity);

      expect(activity.state.counter).toBe(15);
    });

    test('decrement handler', async () => {
      activity.state = { counter: 10 };

      const action = Action.genesis('decrement', { field: 'counter', by: 3 });
      await runtime.execute(action, activity);

      expect(activity.state.counter).toBe(7);
    });

    test('push handler', async () => {
      activity.state = { items: ['a', 'b'] };

      const action = Action.genesis('push', { field: 'items', value: 'c' });
      await runtime.execute(action, activity);

      expect(activity.state.items).toEqual(['a', 'b', 'c']);
    });

    test('pull handler', async () => {
      activity.state = { items: ['a', 'b', 'c'] };

      const action = Action.genesis('pull', { field: 'items', value: 'b' });
      await runtime.execute(action, activity);

      expect(activity.state.items).toEqual(['a', 'c']);
    });

    test('transfer handler', async () => {
      activity.state = { balances: { alice: 100, bob: 50 } };

      const action = Action.genesis('transfer', { from: 'alice', to: 'bob', amount: 30 });
      await runtime.execute(action, activity);

      expect(activity.state.balances.alice).toBe(70);
      expect(activity.state.balances.bob).toBe(80);
    });
  });

  describe('defineHandler', () => {
    test('provides defaults for missing handlers', () => {
      const handler = defineHandler({});

      expect(handler.when).toBeDefined();
      expect(handler.validate).toBeDefined();
      expect(handler.propose).toBeDefined();
      expect(handler.require).toBeDefined();
      expect(handler.commit).toBeDefined();
      expect(handler.emit).toBeDefined();
    });

    test('validate defaults to true', async () => {
      const handler = defineHandler({});
      const result = await handler.validate({});
      expect(result).toBe(true);
    });

    test('propose defaults to returning payload', () => {
      const handler = defineHandler({});
      const ctx = { payload: { x: 1 } };
      expect(handler.propose(ctx)).toEqual({ x: 1 });
    });
  });

  describe('complex scenarios', () => {
    test('escrow workflow', async () => {
      const runtime = new Runtime.Runtime();
      const escrow = new Activity({ id: 'escrow-123' });

      // Define escrow handlers
      runtime.register('create', {
        validate: (ctx) => ctx.payload.amount > 0,
        propose: (ctx) => ctx.payload,
        commit: (ctx, state) => ({
          ...state,
          buyer: ctx.payload.buyer,
          seller: ctx.payload.seller,
          amount: ctx.payload.amount,
          status: 'pending'
        })
      });

      runtime.register('fund', {
        require: (ctx) => {
          if (ctx.state.status !== 'pending') {
            ctx.rollback('Escrow not pending');
          }
        },
        commit: (ctx, state) => ({ ...state, status: 'funded' })
      });

      runtime.register('release', {
        require: (ctx) => {
          if (ctx.state.status !== 'funded') {
            ctx.rollback('Escrow not funded');
          }
        },
        commit: (ctx, state) => ({ ...state, status: 'released' }),
        emit: (ctx) => {
          ctx.emit('payment', {
            to: ctx.state.seller,
            amount: ctx.state.amount
          });
        }
      });

      const events = [];
      escrow.onEvent((type, payload) => {
        if (type === 'payment') events.push(payload);
      });

      // Create escrow
      const create = Action.genesis('create', { buyer: 'alice', seller: 'bob', amount: 100 });
      const r1 = await runtime.execute(create, escrow);
      expect(r1.committed).toBe(true);
      expect(escrow.state.status).toBe('pending');

      // Can't release before funding
      const prematureRelease = Action.after(create, 'release', {});
      const r2 = await runtime.execute(prematureRelease, escrow);
      expect(r2.rolledBack).toBe(true);

      // Fund escrow
      const fund = Action.after(create, 'fund', {});
      const r3 = await runtime.execute(fund, escrow);
      expect(r3.committed).toBe(true);
      expect(escrow.state.status).toBe('funded');

      // Release payment
      const release = Action.after(fund, 'release', {});
      const r4 = await runtime.execute(release, escrow);
      expect(r4.committed).toBe(true);
      expect(escrow.state.status).toBe('released');
      expect(events).toHaveLength(1);
      expect(events[0]).toEqual({ to: 'bob', amount: 100 });
    });

    test('voting system with quorum', async () => {
      const runtime = new Runtime.Runtime();
      const proposal = new Activity({ id: 'proposal-1' });

      runtime.register('create', {
        commit: (ctx, state) => ({
          ...state,
          title: ctx.payload.title,
          votes: { yes: [], no: [] },
          quorum: ctx.payload.quorum,
          status: 'open'
        })
      });

      runtime.register('vote', {
        when: (ctx) => {
          ctx.read('alreadyVoted',
            ctx.state.votes?.yes.includes(ctx.payload.voter) ||
            ctx.state.votes?.no.includes(ctx.payload.voter)
          );
        },
        require: (ctx) => {
          if (ctx.reads.alreadyVoted) {
            ctx.rollback('Already voted');
          }
          if (ctx.state.status !== 'open') {
            ctx.rollback('Voting closed');
          }
        },
        commit: (ctx, state) => {
          const newVotes = { ...state.votes };
          newVotes[ctx.payload.choice] = [...newVotes[ctx.payload.choice], ctx.payload.voter];
          return { ...state, votes: newVotes };
        }
      });

      runtime.register('close', {
        require: (ctx) => {
          const totalVotes = ctx.state.votes.yes.length + ctx.state.votes.no.length;
          if (totalVotes < ctx.state.quorum) {
            ctx.rollback('Quorum not reached');
          }
        },
        commit: (ctx, state) => {
          const passed = state.votes.yes.length > state.votes.no.length;
          return { ...state, status: passed ? 'passed' : 'failed' };
        }
      });

      // Create proposal
      const create = Action.genesis('create', { title: 'Fund new feature', quorum: 3 });
      await runtime.execute(create, proposal);

      // Vote
      const vote1 = Action.after(create, 'vote', { voter: 'alice', choice: 'yes' });
      await runtime.execute(vote1, proposal);

      const vote2 = Action.after(vote1, 'vote', { voter: 'bob', choice: 'yes' });
      await runtime.execute(vote2, proposal);

      // Can't close yet (quorum not reached)
      const prematureClose = Action.after(vote2, 'close', {});
      const r1 = await runtime.execute(prematureClose, proposal);
      expect(r1.rolledBack).toBe(true);
      expect(r1.rollbackReason).toBe('Quorum not reached');

      // Third vote
      const vote3 = Action.after(vote2, 'vote', { voter: 'carol', choice: 'no' });
      await runtime.execute(vote3, proposal);

      // Now can close
      const close = Action.after(vote3, 'close', {});
      const r2 = await runtime.execute(close, proposal);
      expect(r2.committed).toBe(true);
      expect(proposal.state.status).toBe('passed');  // 2 yes > 1 no

      // Can't vote after close
      const lateVote = Action.after(close, 'vote', { voter: 'dave', choice: 'yes' });
      const r3 = await runtime.execute(lateVote, proposal);
      expect(r3.rolledBack).toBe(true);
      expect(r3.rollbackReason).toBe('Voting closed');
    });
  });
});
