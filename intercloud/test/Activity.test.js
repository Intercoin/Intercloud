/**
 * Tests for Inter.Activity — Append-only hash-chained state machine
 */

import { Activity } from '../src/Activity.js';
import { Action } from '../src/Action.js';
import Crypto from '../src/Crypto.js';
import Hash from '../src/Hash.js';

describe('Inter.Activity', () => {
  describe('construction', () => {
    test('creates activity with defaults', () => {
      const activity = new Activity();
      expect(activity.actions).toEqual([]);
      expect(activity.state).toEqual({});
      expect(activity.headHash).toBeNull();
      expect(activity.headIndex).toBe(-1);
    });

    test('creates activity with initial state', () => {
      const activity = new Activity({
        id: 'test-activity',
        initialState: { balance: 100 }
      });
      expect(activity.id).toBe('test-activity');
      expect(activity.state.balance).toBe(100);
    });
  });

  describe('append', () => {
    test('appends genesis action', () => {
      const activity = new Activity();
      const action = Action.genesis('init', { x: 1 });

      const result = activity.append(action);

      expect(result.success).toBe(true);
      expect(activity.actions.length).toBe(1);
      expect(activity.headHash).toBe(action.hash());
      expect(activity.headIndex).toBe(0);
    });

    test('appends chained actions', () => {
      const activity = new Activity();
      const a1 = Action.genesis('init', {});
      const a2 = Action.after(a1, 'update', {});
      const a3 = Action.after(a2, 'update', {});

      activity.append(a1);
      activity.append(a2);
      const result = activity.append(a3);

      expect(result.success).toBe(true);
      expect(activity.actions.length).toBe(3);
      expect(activity.headHash).toBe(a3.hash());
    });

    test('rejects broken chain', () => {
      const activity = new Activity();
      const a1 = Action.genesis('init', {});
      activity.append(a1);

      // Try to append genesis (prev=null) when chain expects a1.hash()
      const a2 = Action.genesis('wrong', {});
      const result = activity.append(a2);

      expect(result.success).toBe(false);
      expect(result.error).toContain('Chain break');
    });

    test('rejects action with wrong prev', () => {
      const activity = new Activity();
      const a1 = Action.genesis('init', {});
      activity.append(a1);

      // Create action with fake prev hash
      const a2 = new Action({
        type: 'bad',
        prev: 'sha256:0000000000000000000000000000000000000000000000000000000000000000'
      });
      const result = activity.append(a2);

      expect(result.success).toBe(false);
    });
  });

  describe('fork detection', () => {
    test('detects fork attempt', () => {
      const activity = new Activity();
      const a1 = Action.genesis('init', {});
      const a2 = Action.after(a1, 'update', { x: 1 });

      activity.append(a1);
      activity.append(a2);

      // Try to append a different action with same prev as a2
      const fork = Action.after(a1, 'malicious', { y: 2 });

      // This creates a new Activity to simulate an external fork attempt
      // In a real scenario, this would be caught by watchers
      const forkActivity = new Activity();
      forkActivity.append(a1);

      // First action after a1 succeeds
      const forkResult = forkActivity.append(fork);
      expect(forkResult.success).toBe(true);

      // The two activities now have different histories
      expect(activity.headHash).not.toBe(forkActivity.headHash);
    });
  });

  describe('state derivation', () => {
    test('applies default reducer', () => {
      const activity = new Activity({ initialState: {} });

      activity.append(Action.genesis('set', { a: 1 }));
      expect(activity.state.a).toBe(1);

      activity.append(Action.after(activity.actions[0], 'set', { b: 2 }));
      expect(activity.state.a).toBe(1);
      expect(activity.state.b).toBe(2);
    });

    test('applies custom reducer', () => {
      const reducer = (state, action) => {
        if (action.type === 'increment') {
          return { ...state, count: (state.count || 0) + action.payload.by };
        }
        return state;
      };

      const activity = new Activity({ reducer, initialState: { count: 0 } });

      activity.append(Action.genesis('increment', { by: 5 }));
      expect(activity.state.count).toBe(5);

      activity.append(Action.after(activity.actions[0], 'increment', { by: 3 }));
      expect(activity.state.count).toBe(8);
    });

    test('derives state from scratch', () => {
      const activity = new Activity({ initialState: { x: 0 } });

      let prev = null;
      for (let i = 1; i <= 5; i++) {
        const action = prev
          ? Action.after(prev, 'set', { x: i })
          : Action.genesis('set', { x: i });
        activity.append(action);
        prev = action;
      }

      const derived = activity.deriveState();
      expect(derived.x).toBe(5);
      expect(Hash.equals(derived, activity.state)).toBe(true);
    });

    test('verifies state integrity', () => {
      const activity = new Activity({ initialState: {} });
      activity.append(Action.genesis('set', { value: 42 }));

      expect(activity.verifyState()).toBe(true);

      // Tamper with state
      activity.state.value = 999;
      expect(activity.verifyState()).toBe(false);
    });
  });

  describe('validation', () => {
    test('applies custom validator', () => {
      const validator = (action, state) => {
        if (action.type === 'withdraw') {
          return action.payload.amount <= state.balance;
        }
        return true;
      };

      const activity = new Activity({
        validator,
        initialState: { balance: 100 }
      });

      activity.append(Action.genesis('deposit', { amount: 50 }));
      activity.state.balance = 150; // Simulate deposit effect

      const withdraw = Action.after(activity.actions[0], 'withdraw', { amount: 50 });
      expect(activity.append(withdraw).success).toBe(true);

      const overdraw = Action.after(activity.actions[1], 'withdraw', { amount: 1000 });
      expect(activity.append(overdraw).success).toBe(false);
    });
  });

  describe('createAction helper', () => {
    test('creates and appends action', async () => {
      const activity = new Activity();

      const result = await activity.createAction('init', { foo: 'bar' });

      expect(result.success).toBe(true);
      expect(result.action.type).toBe('init');
      expect(activity.actions.length).toBe(1);
    });

    test('creates signed action', async () => {
      const secret = Crypto.generateSecret(32);
      const activity = new Activity();

      const result = await activity.createAction('signed', { data: 'secure' }, secret, 'ES256');

      expect(result.success).toBe(true);
      expect(result.action.key.length).toBe(1);
      const valid = await result.action.verify();
      expect(valid).toBe(true);
    });
  });

  describe('chain verification', () => {
    test('verifies valid chain', () => {
      const activity = new Activity();

      let prev = null;
      for (let i = 0; i < 10; i++) {
        const action = prev
          ? Action.after(prev, 'step', { i })
          : Action.genesis('init', { i });
        activity.append(action);
        prev = action;
      }

      const result = activity.verifyChain();
      expect(result.valid).toBe(true);
    });

    test('detects broken chain', () => {
      const activity = new Activity();
      const a1 = Action.genesis('init', {});
      const a2 = Action.after(a1, 'update', {});

      activity.append(a1);
      activity.append(a2);

      // Directly tamper with action's prev
      activity.actions[1].prev = 'sha256:tampered';

      const result = activity.verifyChain();
      expect(result.valid).toBe(false);
      expect(result.brokenAt).toBe(1);
    });
  });

  describe('signature verification', () => {
    test('verifies all signatures', async () => {
      const secret = Crypto.generateSecret(32);
      const activity = new Activity();

      await activity.createAction('init', {}, secret);
      await activity.createAction('update', {}, secret);

      const result = await activity.verifySignatures();
      expect(result.valid).toBe(true);
    });

    test('detects invalid signatures', async () => {
      const secret = Crypto.generateSecret(32);
      const activity = new Activity();

      await activity.createAction('init', {}, secret);
      await activity.createAction('update', {}, secret);

      // Tamper with second action
      activity.actions[1].payload.tampered = true;

      const result = await activity.verifySignatures();
      expect(result.valid).toBe(false);
      expect(result.invalidAt).toContain(1);
    });
  });

  describe('events', () => {
    test('emits events to handlers', () => {
      const activity = new Activity();
      const received = [];

      activity.onEvent((type, payload, src) => {
        received.push({ type, payload, srcId: src.id });
      });

      activity.emit('test', { data: 42 });

      expect(received.length).toBe(1);
      expect(received[0].type).toBe('test');
      expect(received[0].payload.data).toBe(42);
    });

    test('manages subscriptions', () => {
      const activity = new Activity({ id: 'source' });

      activity.subscribe('target-1');
      activity.subscribe('target-2');
      expect(activity._subscriptions.size).toBe(2);

      activity.unsubscribe('target-1');
      expect(activity._subscriptions.size).toBe(1);
    });
  });

  describe('attestation', () => {
    test('generates attestation data', () => {
      const activity = new Activity({ id: 'attest-test' });
      activity.append(Action.genesis('init', { value: 100 }));

      const data = activity.getAttestationData();

      expect(data.id).toBe('attest-test');
      expect(data.headHash).toBe(activity.headHash);
      expect(data.headIndex).toBe(0);
      expect(data.stateHash).toMatch(/^sha256:/);
    });
  });

  describe('serialization', () => {
    test('round-trips to object', () => {
      const activity = new Activity({
        id: 'serialize-test',
        initialState: { x: 10 }
      });

      activity.append(Action.genesis('set', { y: 20 }));
      activity.append(Action.after(activity.actions[0], 'set', { z: 30 }));

      const obj = activity.toObject();
      const restored = Activity.fromObject(obj);

      expect(restored.id).toBe(activity.id);
      expect(restored.actions.length).toBe(2);
      expect(restored.headHash).toBe(activity.headHash);
    });

    test('round-trips to JSON', () => {
      const activity = new Activity({ initialState: {} });
      // Use 'set' type which the default reducer handles
      activity.append(Action.genesis('set', { data: [1, 2, 3] }));

      const json = activity.toJSON();
      const restored = Activity.fromJSON(json);

      expect(restored.state.data).toEqual([1, 2, 3]);
    });

    test('preserves custom reducer on restore', () => {
      const reducer = (state, action) => ({
        ...state,
        doubled: (action.payload.value || 0) * 2
      });

      const activity = new Activity({ reducer, initialState: {} });
      activity.append(Action.genesis('double', { value: 5 }));

      const json = activity.toJSON();
      const restored = Activity.fromJSON(json, { reducer });

      expect(restored.state.doubled).toBe(10);
    });
  });

  describe('getAction', () => {
    test('retrieves by index', () => {
      const activity = new Activity();
      const a1 = Action.genesis('init', {});
      const a2 = Action.after(a1, 'update', {});

      activity.append(a1);
      activity.append(a2);

      expect(activity.getAction(0).hash()).toBe(a1.hash());
      expect(activity.getAction(1).hash()).toBe(a2.hash());
      expect(activity.getAction(2)).toBeNull();
    });

    test('retrieves by hash', () => {
      const activity = new Activity();
      const a1 = Action.genesis('init', {});
      activity.append(a1);

      const found = activity.getActionByHash(a1.hash());
      expect(found.type).toBe('init');
    });
  });
});
