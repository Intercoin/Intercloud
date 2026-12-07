# Intercloud Watcher Incentive Model

A complete, consistent specification of how watchers are incentivized in Intercloud consensus.

## Design Principles

1. **Zero-sum within consensus**: Transaction fees are burned, preventing collusion
2. **Watchers earn from storage, not watching**: Consensus is a byproduct of running Drops/Jets
3. **Equivocation is always irrational**: Expected value of lying is negative
4. **Gossip is incentivized**: PoC bounty lottery rewards spreading proofs

## Token Roles

| Token | Role | Used For |
|-------|------|----------|
| **Safebux** | Infrastructure | Storage fees (Drops, Jets), consensus fees (burned) |
| **ITR** | Investment | Acquiring INTER reserve currency, leader rewards |
| **INTER** | Settlement | Transient reserve currency (SDR-like) |

## Fee Structure

### Transaction Fees (Safebux)

- **Rate**: 0.1% of transaction value
- **Destination**: **Burned** (not redistributed)
- **Purpose**: Spam prevention only

```
Fee = 0.001 × value
Result: Burned (removed from circulation)
```

### Why Burned?

Burning fees prevents collusion attacks:

```
Attack scenario (if fees were redistributed):
  - Alice and Bob are watchers
  - They generate 1000 fake transactions between themselves
  - If fees went to watchers: Alice + Bob profit from their own volume
  - With burning: Alice + Bob lose 0.1% × 1000 = 100% of one transaction's value
```

Watchers cannot profit from fake transactions. The only profitable activity is honest service.

## Watcher Earnings

### Leaders

Leaders coordinate attestation rounds and earn ITR:

```
Leader fee = min(1% × value, 1000 ITR)
```

The 1000 ITR cap prevents excessive extraction on high-value transactions.

### Non-Leaders

Non-leaders earn **nothing per transaction**. Their incentives:

1. **Position for leadership**: When leaders are kicked (via PoC), non-leaders become candidates
2. **Privilege of participation**: Being in a swarm = being in position for real rewards
3. **Spot check survival**: Must respond to queries or lose position

This creates accountability without micropayment complexity.

### Storage Income

Both leaders and non-leaders run Safecloud infrastructure (Drops, Jets). They earn Safebux for storage services. Watching is a **byproduct** of running 24/7 storage infrastructure.

## PoC Bounty Lottery

When an equivocation is detected and proven, the corrupt watcher's stake is forfeited and distributed via lottery.

### Process

```
1. Equivocation detected → PoC created
2. Claim window opens (10 minutes)
   - Any node that knows the PoC submits: H(PoC || watcherId || secret)
3. Claim window closes
4. Nodes reveal their secrets
5. Winner selected using RANDAO from epoch E+2
6. Winner receives entire forfeited stake
```

### Why Future RANDAO?

Using RANDAO from epoch `current + 2`:

- At claim time, the winning random value doesn't exist
- No front-running possible
- Cannot time your claim submission to influence outcome

### Why Lottery?

**Not first-come-first-served** because that incentivizes racing, not gossip.

**Lottery advantages**:
- Incentivizes spreading the PoC (more participants = more evidence)
- Fair distribution regardless of network latency
- Gossip ensures the network learns about corruption

## List of Liars

All gossip is signed. This creates accountability:

```
Scenario:
  1. Bob receives PoC from Alice (signs receipt)
  2. Bob later claims he never knew about the PoC
  3. Alice produces Bob's signed receipt
  4. Bob is caught lying → added to List of Liars → slashed
```

Being on the List of Liars triggers immediate slashing and removal from all swarms.

## Implementation

The incentive model is implemented in `src/Incentive.js`:

```javascript
import { IncentiveManager } from './Incentive.js';

const manager = new IncentiveManager({
  getCurrentEpoch: () => epochManager.currentEpoch,
  getEpochRANDAO: (epoch) => randaoOracle.get(epoch)
});

// Process transaction
const result = manager.processTransaction({
  safebuxValue: 1000,     // Fee burned: 1 Safebux
  intercoinValue: 50000,  // Leader earns: 500 ITR
  leaderId: 'leader123'
});

// Handle equivocation
manager.handleEquivocation(pocHash, forfeitedStake);

// Claim bounty
manager.claimBounty(pocHash, watcherId, secret);

// Award bounty (after reveal and epoch advancement)
const { winnerId, bounty } = manager.awardBounty(pocHash);
```

## Game Theory Summary

| Action | Expected Value | Rational? |
|--------|----------------|-----------|
| Honest attestation | Positive (leader fees + storage income) | ✓ Yes |
| Equivocation | Negative (lose entire stake) | ✗ No |
| Generate fake txs | Negative (fees burned, no income) | ✗ No |
| Gossip PoCs | Positive (lottery tickets) | ✓ Yes |
| Withhold PoCs | Zero (no bounty if not gossiped) | ✗ No |
| Lie about knowing | Very negative (List of Liars) | ✗ No |

## Comparison with Other Systems

| Aspect | Bitcoin | Ethereum | Intercloud |
|--------|---------|----------|------------|
| Who earns? | Miners | Validators | Leaders only |
| Payment token | BTC | ETH | ITR (leaders), Safebux (storage) |
| Fees destination | Miners | Validators | Burned |
| Penalty for cheating | None (PoW) | Slashing | Slashing + bounty |
| Penalty distribution | N/A | To protocol | To PoC submitter (lottery) |

## References

- Paper: Section 7 (Swarm Economics and Incentives)
- Paper: Section 6.5 (PoC Bounty Lottery)
- Implementation: `src/Incentive.js`
- Tests: `test/Incentive.test.js` (19 tests)
