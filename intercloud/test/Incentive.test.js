/**
 * Tests for Inter.Incentive — Zero-sum fee model and PoC bounty lottery
 */

import { describe, test, expect, beforeEach, jest } from '@jest/globals';
import {
  TX_FEE_RATE,
  LEADER_FEE_RATE,
  MAX_LEADER_FEE,
  ZeroSumFeeManager,
  BountyLotteryManager,
  IncentiveManager
} from '../src/Incentive.js';
import Hash from '../src/Hash.js';

describe('ZeroSumFeeManager', () => {
  let feeManager;

  beforeEach(() => {
    feeManager = new ZeroSumFeeManager();
  });

  test('calculates transaction fee at 0.1%', () => {
    const result = feeManager.calculateTransactionFee(1000);
    expect(result.fee).toBe(1);  // 0.1% of 1000
    expect(result.burned).toBe(true);
  });

  test('tracks burned fees', () => {
    feeManager.calculateTransactionFee(1000);
    feeManager.calculateTransactionFee(2000);
    const stats = feeManager.getStats();
    expect(stats.totalBurned).toBe(3);  // 1 + 2
    expect(stats.transactionCount).toBe(2);
  });

  test('calculates leader fee at 1% capped at 1000 ITR', () => {
    // Under cap
    let result = feeManager.calculateLeaderFee(10000);
    expect(result.fee).toBe(100);  // 1% of 10000
    expect(result.capped).toBe(false);

    // At cap
    result = feeManager.calculateLeaderFee(100000);
    expect(result.fee).toBe(1000);  // capped
    expect(result.capped).toBe(false);

    // Over cap
    result = feeManager.calculateLeaderFee(500000);
    expect(result.fee).toBe(1000);  // capped at 1000 ITR
    expect(result.capped).toBe(true);
  });

  test('tracks leader fees separately', () => {
    feeManager.calculateLeaderFee(10000);
    feeManager.calculateLeaderFee(20000);
    const stats = feeManager.getStats();
    expect(stats.totalLeaderFees).toBe(300);  // 100 + 200
    expect(stats.totalBurned).toBe(0);  // leader fees are ITR, not burned
  });
});

describe('BountyLotteryManager', () => {
  let lotteryManager;
  let currentEpoch;
  let randaoValues;

  beforeEach(() => {
    currentEpoch = 10;
    randaoValues = {
      12: 'randao_epoch_12_abc123'
    };

    lotteryManager = new BountyLotteryManager({
      getCurrentEpoch: () => currentEpoch,
      getEpochRANDAO: (epoch) => randaoValues[epoch] || `randao_${epoch}`
    });
  });

  test('starts a lottery for a PoC', () => {
    const pocHash = 'poc_hash_123';
    const lottery = lotteryManager.startLottery(pocHash, 1000);

    expect(lottery.pocHash).toBe(pocHash);
    expect(lottery.forfeitedStake).toBe(1000);
    expect(lottery.lotteryEpoch).toBe(12);  // current (10) + 2
    expect(lottery.claims).toHaveLength(0);
    expect(lottery.resolved).toBe(false);
  });

  test('prevents duplicate lotteries', () => {
    const pocHash = 'poc_hash_123';
    lotteryManager.startLottery(pocHash, 1000);
    const second = lotteryManager.startLottery(pocHash, 2000);

    // Should return existing, not create new
    expect(second.forfeitedStake).toBe(1000);
  });

  test('accepts claims within window', () => {
    const pocHash = 'poc_hash_123';
    lotteryManager.startLottery(pocHash, 1000);

    const commitmentHash = Hash.hash({ pocHash, watcherId: 'watcher1', secret: 'secret1' });
    const result = lotteryManager.submitClaim(pocHash, 'watcher1', commitmentHash);

    expect(result.accepted).toBe(true);
  });

  test('rejects duplicate claims', () => {
    const pocHash = 'poc_hash_123';
    lotteryManager.startLottery(pocHash, 1000);

    const commitmentHash = Hash.hash({ pocHash, watcherId: 'watcher1', secret: 'secret1' });
    lotteryManager.submitClaim(pocHash, 'watcher1', commitmentHash);
    const result = lotteryManager.submitClaim(pocHash, 'watcher1', commitmentHash);

    expect(result.accepted).toBe(false);
    expect(result.reason).toBe('Duplicate claim');
  });

  test('validates claim reveals', () => {
    const pocHash = 'poc_hash_123';
    const watcherId = 'watcher1';
    const secret = 'my_secret_123';

    lotteryManager.startLottery(pocHash, 1000);

    // Submit claim
    const commitmentHash = Hash.hash({ pocHash, watcherId, secret });
    lotteryManager.submitClaim(pocHash, watcherId, commitmentHash);

    // Close claim window (simulate time passing)
    const lottery = lotteryManager.lotteries.get(pocHash);
    lottery.claimWindowEnd = Date.now() - 1000;

    // Reveal with correct secret
    const result = lotteryManager.revealClaim(pocHash, watcherId, secret);
    expect(result.valid).toBe(true);
  });

  test('rejects invalid reveals', () => {
    const pocHash = 'poc_hash_123';
    const watcherId = 'watcher1';
    const secret = 'my_secret_123';

    lotteryManager.startLottery(pocHash, 1000);

    // Submit claim
    const commitmentHash = Hash.hash({ pocHash, watcherId, secret });
    lotteryManager.submitClaim(pocHash, watcherId, commitmentHash);

    // Close claim window
    const lottery = lotteryManager.lotteries.get(pocHash);
    lottery.claimWindowEnd = Date.now() - 1000;

    // Reveal with wrong secret
    const result = lotteryManager.revealClaim(pocHash, watcherId, 'wrong_secret');
    expect(result.valid).toBe(false);
    expect(result.reason).toBe('Commitment mismatch');

    // Claim should be removed
    expect(lottery.claims).toHaveLength(0);
  });

  test('runs lottery with RANDAO from future epoch', () => {
    const pocHash = 'poc_hash_123';
    const watcherId1 = 'watcher1';
    const watcherId2 = 'watcher2';
    const secret1 = 'secret1';
    const secret2 = 'secret2';

    lotteryManager.startLottery(pocHash, 1000);

    // Submit claims
    lotteryManager.submitClaim(pocHash, watcherId1, Hash.hash({ pocHash, watcherId: watcherId1, secret: secret1 }));
    lotteryManager.submitClaim(pocHash, watcherId2, Hash.hash({ pocHash, watcherId: watcherId2, secret: secret2 }));

    // Close window and reveal
    const lottery = lotteryManager.lotteries.get(pocHash);
    lottery.claimWindowEnd = Date.now() - 1000;
    lotteryManager.revealClaim(pocHash, watcherId1, secret1);
    lotteryManager.revealClaim(pocHash, watcherId2, secret2);

    // Advance to lottery epoch
    currentEpoch = 12;

    // Run lottery
    const result = lotteryManager.runLottery(pocHash);

    expect(result.participants).toBe(2);
    expect(result.bounty).toBe(1000);
    expect([watcherId1, watcherId2]).toContain(result.winnerId);
  });

  test('returns no winner if no revealed claims', () => {
    const pocHash = 'poc_hash_123';
    lotteryManager.startLottery(pocHash, 1000);

    // Submit claim but don't reveal
    lotteryManager.submitClaim(pocHash, 'watcher1', Hash.hash({ pocHash, watcherId: 'watcher1', secret: 'x' }));

    // Close window
    const lottery = lotteryManager.lotteries.get(pocHash);
    lottery.claimWindowEnd = Date.now() - 1000;

    // Advance epoch and run
    currentEpoch = 12;
    const result = lotteryManager.runLottery(pocHash);

    expect(result.winnerId).toBeNull();
    expect(result.participants).toBe(0);
  });

  test('tracks gossip receipts (List of Liars)', () => {
    const receipt = {
      watcherId: 'watcher1',
      contentHash: 'poc_hash_123',
      receivedAt: Date.now(),
      signature: 'sig_123'
    };

    lotteryManager.recordGossipReceipt(receipt);

    expect(lotteryManager.hasSignedReceipt('watcher1', 'poc_hash_123')).toBe(true);
    expect(lotteryManager.hasSignedReceipt('watcher1', 'other_hash')).toBe(false);
    expect(lotteryManager.hasSignedReceipt('watcher2', 'poc_hash_123')).toBe(false);
  });
});

describe('IncentiveManager', () => {
  let incentiveManager;
  let currentEpoch;
  let randaoValues;

  beforeEach(() => {
    currentEpoch = 10;
    randaoValues = { 12: 'randao_12' };

    incentiveManager = new IncentiveManager({
      getCurrentEpoch: () => currentEpoch,
      getEpochRANDAO: (epoch) => randaoValues[epoch] || `randao_${epoch}`
    });
  });

  test('processes transaction: burns fee, pays leader', () => {
    const result = incentiveManager.processTransaction({
      safebuxValue: 1000,
      intercoinValue: 50000,
      leaderId: 'leader1'
    });

    expect(result.txFeeBurned).toBe(1);  // 0.1% of 1000
    expect(result.leaderFee).toBe(500);  // 1% of 50000

    // Check earnings recorded
    const earnings = incentiveManager.getWatcherEarnings('leader1');
    expect(earnings.itr).toBe(500);
    expect(earnings.bounties).toBe(0);
  });

  test('full bounty lifecycle', () => {
    const pocHash = 'poc_hash_123';
    const forfeitedStake = 1000;

    // 1. Equivocation detected
    incentiveManager.handleEquivocation(pocHash, forfeitedStake);

    // 2. Watchers claim
    const claim1 = incentiveManager.claimBounty(pocHash, 'watcher1', 'secret1');
    const claim2 = incentiveManager.claimBounty(pocHash, 'watcher2', 'secret2');
    expect(claim1.accepted).toBe(true);
    expect(claim2.accepted).toBe(true);

    // 3. Close window
    const lottery = incentiveManager.lotteryManager.lotteries.get(pocHash);
    lottery.claimWindowEnd = Date.now() - 1000;

    // 4. Reveal claims
    incentiveManager.revealBountyClaim(pocHash, 'watcher1', 'secret1');
    incentiveManager.revealBountyClaim(pocHash, 'watcher2', 'secret2');

    // 5. Advance epoch
    currentEpoch = 12;

    // 6. Award bounty
    const result = incentiveManager.awardBounty(pocHash);

    expect(result.participants).toBe(2);
    expect(result.bounty).toBe(1000);
    expect(['watcher1', 'watcher2']).toContain(result.winnerId);

    // Check winner earnings
    const winnerEarnings = incentiveManager.getWatcherEarnings(result.winnerId);
    expect(winnerEarnings.bounties).toBe(1000);
  });

  test('processReadyLotteries handles multiple lotteries', () => {
    // Create two lotteries at slightly different times
    incentiveManager.handleEquivocation('poc1', 500);
    incentiveManager.handleEquivocation('poc2', 700);

    // Submit and reveal claims
    for (const pocHash of ['poc1', 'poc2']) {
      incentiveManager.claimBounty(pocHash, 'watcher1', `secret_${pocHash}`);
      const lottery = incentiveManager.lotteryManager.lotteries.get(pocHash);
      lottery.claimWindowEnd = Date.now() - 1000;
      incentiveManager.revealBountyClaim(pocHash, 'watcher1', `secret_${pocHash}`);
    }

    // Advance epoch
    currentEpoch = 12;

    // Process all ready lotteries
    const results = incentiveManager.processReadyLotteries();

    expect(results).toHaveLength(2);
    expect(results[0].winnerId).toBe('watcher1');
    expect(results[1].winnerId).toBe('watcher1');
  });

  test('tracks statistics', () => {
    // Some transactions
    incentiveManager.processTransaction({ safebuxValue: 1000, intercoinValue: 10000, leaderId: 'leader1' });
    incentiveManager.processTransaction({ safebuxValue: 2000, intercoinValue: 20000, leaderId: 'leader2' });

    // A bounty
    incentiveManager.handleEquivocation('poc1', 500);

    const stats = incentiveManager.getStats();
    expect(stats.fees.totalBurned).toBe(3);  // 1 + 2
    expect(stats.fees.transactionCount).toBe(2);
    expect(stats.pendingLotteries).toBe(1);
    expect(stats.watchersWithEarnings).toBe(2);  // leader1 and leader2
  });
});

describe('Zero-Sum Property', () => {
  test('fees are burned, not redistributed', () => {
    const feeManager = new ZeroSumFeeManager();

    // Process many transactions
    for (let i = 0; i < 100; i++) {
      feeManager.calculateTransactionFee(1000);
    }

    const stats = feeManager.getStats();

    // All fees are burned - no one receives them
    expect(stats.totalBurned).toBe(100);  // 100 * 1 = 100 Safebux burned
    // This prevents collusion to generate fake transactions
  });

  test('only forfeited stakes are redistributed via lottery', () => {
    let currentEpoch = 10;
    const incentiveManager = new IncentiveManager({
      getCurrentEpoch: () => currentEpoch,
      getEpochRANDAO: () => 'fixed_randao'
    });

    // Initial state: no one has anything
    expect(incentiveManager.getWatcherEarnings('watcher1').total).toBe(0);

    // Process transaction - fee is burned, leader earns ITR
    incentiveManager.processTransaction({
      safebuxValue: 1000,
      intercoinValue: 10000,
      leaderId: 'leader1'
    });

    // Leader earned ITR (not from burned fees, from protocol rule)
    expect(incentiveManager.getWatcherEarnings('leader1').itr).toBe(100);

    // Now an equivocation - this is the ONLY source of redistributed value
    incentiveManager.handleEquivocation('poc1', 500);
    incentiveManager.claimBounty('poc1', 'watcher1', 'secret');

    const lottery = incentiveManager.lotteryManager.lotteries.get('poc1');
    lottery.claimWindowEnd = Date.now() - 1000;
    incentiveManager.revealBountyClaim('poc1', 'watcher1', 'secret');

    currentEpoch = 12;
    incentiveManager.awardBounty('poc1');

    // Watcher got the forfeited stake (the only redistributed value)
    expect(incentiveManager.getWatcherEarnings('watcher1').bounties).toBe(500);
  });
});
