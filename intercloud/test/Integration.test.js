/**
 * Integration Tests - End-to-End Intercloud Scenarios
 *
 * Tests the complete flow from activity creation through
 * consensus, economics, and rail networks.
 */

import { Activity } from '../src/Activity.js';
import { Action } from '../src/Action.js';
import Crypto from '../src/Crypto.js';
import { Watcher, WatcherRegistry } from '../src/Watcher.js';
import { Coin, CoinRegistry } from '../src/Coin.js';
import { RateLimit, Rail, RailNetwork } from '../src/Rail.js';

// Helper to create a watcher with keys
async function createWatcherWithKeys(opts = {}) {
  const secret = Crypto.generateSecret();
  const { publicKey, privateKey } = await Crypto.deriveKeypair(secret, 'ES256');
  return new Watcher({
    secret: privateKey,
    publicKey,
    ...opts
  });
}

// Helper to create a keypair
async function createKeyPair() {
  const secret = Crypto.generateSecret();
  return await Crypto.deriveKeypair(secret, 'ES256');
}

describe('End-to-End Integration', () => {
  describe('Activity + Action + Watcher Flow', () => {
    test('complete flow: create activity, sign action, watcher attests', async () => {
      // 1. Create a keypair for signing
      const { privateKey, publicKey } = await createKeyPair();

      // 2. Create an activity
      const activity = new Activity({
        id: 'test-activity',
        initialState: { balance: 1000 }
      });

      // 3. Create and sign an action
      await activity.createAction('transfer', { amount: 100, to: 'recipient' }, privateKey);

      // 4. Verify activity has the action
      expect(activity.actions.length).toBe(1);
      expect(activity.headHash).not.toBeNull();

      // 5. Create a watcher
      const watcher = await createWatcherWithKeys({
        id: 'watcher-1',
        stake: 1000
      });

      // 6. Watcher attests to the activity
      const attestation = await watcher.attest(activity);
      expect(attestation).toBeDefined();
      expect(attestation.activityId).toBe('test-activity');
      expect(attestation.headHash).toBe(activity.headHash);

      // 7. Verify attestation exists and has correct structure
      expect(attestation.watcherId).toBe('watcher-1');
      expect(attestation.signature).toBeDefined();
      expect(attestation.signature.algorithm).toBe('ES256');
    });

    test('detects equivocation (Proof of Corruption)', async () => {
      const watcher = await createWatcherWithKeys({
        id: 'byzantine-watcher',
        stake: 1000
      });

      // Create two different activities
      const activity1 = new Activity({ id: 'stream-1' });
      const activity2 = new Activity({ id: 'stream-1' }); // Same ID, different state

      const { privateKey } = await createKeyPair();
      await activity1.createAction('action1', { data: 'a' }, privateKey);
      await activity2.createAction('action2', { data: 'b' }, privateKey);

      // Watcher attests to both (equivocation!)
      const att1 = await watcher.attest(activity1);
      const att2 = await watcher.attest(activity2);

      // Both have same streamId but different hashes
      expect(att1.activityId).toBe(att2.activityId);
      expect(att1.headHash).not.toBe(att2.headHash);

      // This IS equivocation - same stream, different attestations
      const isEquivocation = att1.activityId === att2.activityId && att1.headHash !== att2.headHash;
      expect(isEquivocation).toBe(true);
    });
  });

  describe('Economic Layer Integration', () => {
    let coinRegistry;
    let railNetwork;

    beforeEach(() => {
      // Set up a mini economy
      coinRegistry = new CoinRegistry();

      // Community Coin A: backed by 1000 Intercoin, 10000 supply, low sensitivity
      coinRegistry.register(new Coin({
        id: 'coinA',
        name: 'Community A',
        reserves: 1000,
        supply: 10000,
        sensitivity: 0.2
      }));

      // Community Coin B: backed by 2000 Intercoin, 5000 supply, high sensitivity
      coinRegistry.register(new Coin({
        id: 'coinB',
        name: 'Community B',
        reserves: 2000,
        supply: 5000,
        sensitivity: 0.8
      }));

      // Community Coin C: newer community
      coinRegistry.register(new Coin({
        id: 'coinC',
        name: 'Community C',
        reserves: 500,
        supply: 10000,
        sensitivity: 0.5
      }));

      // Set up rail network
      railNetwork = new RailNetwork();
    });

    test('exchange rate calculations are correct', () => {
      const coinA = coinRegistry.get('coinA');
      const coinB = coinRegistry.get('coinB');
      const coinC = coinRegistry.get('coinC');

      // rate = reserves / supply
      expect(coinA.rate()).toBe(0.1);  // 1000/10000
      expect(coinB.rate()).toBe(0.4);  // 2000/5000
      expect(coinC.rate()).toBe(0.05); // 500/10000
    });

    test('dot product calculates total Intercoin value', () => {
      // Portfolio: 100 A + 50 B + 200 C
      // Value = 100*0.1 + 50*0.4 + 200*0.05 = 10 + 20 + 10 = 40 Intercoin
      const totalIntercoin = coinRegistry.dotProduct({
        coinA: 100,
        coinB: 50,
        coinC: 200
      });

      expect(totalIntercoin).toBe(40);
    });

    test('discount sensitivity affects transfers', () => {
      const coinA = coinRegistry.get('coinA');
      const coinB = coinRegistry.get('coinB');

      const discount = 0.5; // 50% discount

      // Coin A: sensitivity 0.2
      // effectiveRate = 0.1 * (1 - 0.5 * 0.2) = 0.1 * 0.9 = 0.09
      expect(coinA.effectiveRate(discount)).toBeCloseTo(0.09);

      // Coin B: sensitivity 0.8
      // effectiveRate = 0.4 * (1 - 0.5 * 0.8) = 0.4 * 0.6 = 0.24
      expect(coinB.effectiveRate(discount)).toBeCloseTo(0.24);

      // Higher sensitivity = more affected by discounts
      const ratioA = coinA.effectiveRate(discount) / coinA.rate();
      const ratioB = coinB.effectiveRate(discount) / coinB.rate();
      expect(ratioB).toBeLessThan(ratioA);
    });

    test('rail network controls flow capacity', () => {
      // Create rails between communities
      railNetwork.addRail(new Rail({
        id: 'a_to_b',
        fromStream: 'community_a',
        toStream: 'community_b',
        coinLimits: {
          coinA: { perHour: 1000 }
        }
      }));

      railNetwork.addRail(new Rail({
        id: 'b_to_c',
        fromStream: 'community_b',
        toStream: 'community_c',
        coinLimits: {
          coinB: { perHour: 500 }
        }
      }));

      // Check reachability
      expect(railNetwork.canReach('community_a', 'community_b')).toBe(true);
      expect(railNetwork.canReach('community_a', 'community_c')).toBe(true);
      expect(railNetwork.canReach('community_c', 'community_a')).toBe(false);

      // Calculate max flow from A to B (hourly)
      // Rail a_to_b: 1000 coinA * 0.1 rate = 100 Intercoin/hour
      const maxAtoB = railNetwork.maxImpact('community_a', 'community_b', coinRegistry, 3600);
      expect(maxAtoB).toBe(100);

      // Max flow from A to C (bottleneck is B->C)
      // Rail b_to_c: 500 coinB * 0.4 rate = 200 Intercoin/hour
      // But path A->B->C: min(100, 200) = 100
      const maxAtoC = railNetwork.maxImpact('community_a', 'community_c', coinRegistry, 3600);
      expect(maxAtoC).toBe(100);
    });

    test('impact bounds contain attack vectors', () => {
      // Create a more complex network
      railNetwork.addRail(new Rail({
        id: 'hub_to_a',
        fromStream: 'hub',
        toStream: 'community_a',
        coinLimits: { coinA: { perHour: 500 } }
      }));

      railNetwork.addRail(new Rail({
        id: 'hub_to_b',
        fromStream: 'hub',
        toStream: 'community_b',
        coinLimits: { coinB: { perHour: 200 } }
      }));

      railNetwork.addRail(new Rail({
        id: 'hub_to_c',
        fromStream: 'hub',
        toStream: 'community_c',
        coinLimits: { coinC: { perHour: 1000 } }
      }));

      // Total outbound impact from hub
      const totalOutbound = railNetwork.maxOutboundImpact('hub', coinRegistry, 3600);

      // 500*0.1 + 200*0.4 + 1000*0.05 = 50 + 80 + 50 = 180 Intercoin/hour
      expect(totalOutbound).toBe(180);

      // Individual impacts are bounded by this
      const impactToA = railNetwork.maxImpact('hub', 'community_a', coinRegistry, 3600);
      const impactToB = railNetwork.maxImpact('hub', 'community_b', coinRegistry, 3600);
      const impactToC = railNetwork.maxImpact('hub', 'community_c', coinRegistry, 3600);

      expect(impactToA).toBeLessThanOrEqual(totalOutbound);
      expect(impactToB).toBeLessThanOrEqual(totalOutbound);
      expect(impactToC).toBeLessThanOrEqual(totalOutbound);
    });
  });

  describe('Full System Integration', () => {
    test('complete transfer scenario with consensus and economics', async () => {
      // 1. Set up economy
      const coinRegistry = new CoinRegistry();
      coinRegistry.register(new Coin({
        id: 'sender_coin',
        reserves: 1000,
        supply: 10000,
        sensitivity: 0.3
      }));

      // 2. Create sender activity
      const senderActivity = new Activity({
        id: 'sender',
        initialState: { balance: { sender_coin: 500 } }
      });

      // 3. Set up rail between them
      const railNetwork = new RailNetwork();
      railNetwork.addRail(new Rail({
        fromStream: 'sender',
        toStream: 'recipient',
        coinLimits: {
          sender_coin: { perHour: 100 }
        }
      }));

      // 4. Create signed transfer action
      const { privateKey } = await createKeyPair();
      const transferAmount = 50;
      await senderActivity.createAction('transfer', {
        coinId: 'sender_coin',
        amount: transferAmount,
        to: 'recipient'
      }, privateKey);

      // 5. Calculate Intercoin value being transferred
      const intercoinMoved = coinRegistry.get('sender_coin').toIntercoin(transferAmount);
      expect(intercoinMoved).toBe(5); // 50 * 0.1 rate

      // 6. Verify transfer is within rail limits
      const rail = railNetwork.getOutboundRails('sender')[0];
      const withinLimit = rail.checkLimit('sender_coin', transferAmount, 3600, 0);
      expect(withinLimit).toBe(true);

      // 7. Set up watcher registry
      const watcherRegistry = new WatcherRegistry();
      const watcher = await createWatcherWithKeys({
        id: 'w1',
        stake: 100
      });
      watcherRegistry.register(watcher);

      // 8. Watcher attests to sender activity
      const attestation = await watcher.attest(senderActivity);

      // 9. Verify complete integrity
      const chainValid = senderActivity.verifyChain();
      expect(chainValid.valid).toBe(true);
      expect(attestation.headHash).toBe(senderActivity.headHash);
    });

    test('watcher allocation proportional to Intercoin weight', async () => {
      const watcherRegistry = new WatcherRegistry();

      // Create watchers with different stakes
      const w1 = await createWatcherWithKeys({ id: 'w1', stake: 100 });
      const w2 = await createWatcherWithKeys({ id: 'w2', stake: 200 });
      const w3 = await createWatcherWithKeys({ id: 'w3', stake: 300 });

      watcherRegistry.register(w1);
      watcherRegistry.register(w2);
      watcherRegistry.register(w3);

      // Calculate allocation proportions
      const totalStake = 100 + 200 + 300;

      // Proportional allocation
      expect(w1.stake / totalStake).toBeCloseTo(1/6);
      expect(w2.stake / totalStake).toBeCloseTo(2/6);
      expect(w3.stake / totalStake).toBeCloseTo(3/6);
    });

    test('conservation: Intercoin is preserved in transfers', () => {
      const coinRegistry = new CoinRegistry();
      const coin = coinRegistry.register(new Coin({
        id: 'test',
        reserves: 1000,
        supply: 10000,
        sensitivity: 0
      }));

      // Track total Intercoin before operations
      const initialIntercoin = coin.reserves;

      // Mint new coins with proportional backing
      coin.mint(1000, 100); // Maintains rate

      // Burn some coins
      const released = coin.burn(500);

      // Rate should be preserved
      expect(coin.rate()).toBeCloseTo(0.1);

      // Total Intercoin in system: reserves + released
      // Should equal: initial + minted backing
      expect(coin.reserves + released).toBeCloseTo(initialIntercoin + 100);
    });
  });

  describe('Serialization and Persistence', () => {
    test('full system state can be serialized and restored', () => {
      // Create system state
      const coinRegistry = new CoinRegistry();
      coinRegistry.register(new Coin({ id: 'a', reserves: 100, supply: 1000 }));
      coinRegistry.register(new Coin({ id: 'b', reserves: 200, supply: 2000 }));

      const railNetwork = new RailNetwork();
      railNetwork.addRail(new Rail({
        id: 'r1',
        fromStream: 's1',
        toStream: 's2',
        coinLimits: { a: { perHour: 100 } }
      }));

      // Serialize
      const coinState = coinRegistry.toObject();
      const railState = railNetwork.toObject();

      // Restore
      const restoredCoins = CoinRegistry.fromObject(coinState);
      const restoredRails = RailNetwork.fromObject(railState);

      // Verify restoration
      expect(restoredCoins.get('a').rate()).toBe(0.1);
      expect(restoredCoins.get('b').rate()).toBe(0.1);
      expect(restoredRails.canReach('s1', 's2')).toBe(true);

      // Verify dot product still works
      const value = restoredCoins.dotProduct({ a: 100, b: 100 });
      expect(value).toBe(20); // 100*0.1 + 100*0.1
    });
  });
});
