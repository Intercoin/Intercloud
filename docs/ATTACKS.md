# ⚔️ Attack Analysis

A systematic analysis of attacks on Intercloud and their mitigations.

## Attacks That Are Fully Prevented

### Equivocation (Double-Signing)

**Attack:** A watcher signs conflicting attestations for the same stream in the same epoch.

**Prevention:** Any two conflicting signatures form a self-certifying **Proof of Corruption (PoC)**. Detection is automatic and permanent.

```
If watcher W signs:
  Attest(W, stream S, hash H1, epoch E)
  Attest(W, stream S, hash H2, epoch E)
Where H1 ≠ H2, then PoC = (signature1, signature2)
```

**Result:** W is slashed and removed from all swarms. No manual intervention needed.

### Eclipse Attack

**Attack:** Isolate a node from the rest of the network to feed it false information.

**Prevention:** Transitive accountability via knowledge chains.

If A hears from B, and B heard from C, then A cannot later deny hearing from C. The signed gossip chain creates an auditable record. Eclipsing a node requires intercepting ALL paths from honest nodes — probability decreases exponentially with gossip rounds.

**Probability of success:** ≤ f_J^(κr) where:
- f_J = fraction of junior nodes controlled
- κ = peers per gossip round
- r = number of rounds

For typical parameters: < 10^(-36)

### VRF Self-Selection

**Attack:** A watcher tries to choose which swarm they're assigned to.

**Prevention:** VRF output is deterministic from pre-committed inputs.

```
Assignment = VRF(epoch_seed, stream_id, watcher_id)
```

The epoch seed is committed before watcher registration closes. The watcher's ID is fixed at registration. There's no input the watcher can manipulate.

## Attacks Where Attackers Always Lose

### Swarm Bribery

**Attack:** Bribe a majority of a swarm to attest to invalid transitions.

**Cost to attacker:**
- Must bribe > ⅔ of swarm (≥ 24 of 35 watchers)
- Each bribed watcher risks their stake
- Swarm is randomly assigned — can't target specific watchers in advance

**Mitigation:**
- Swarm size scales with √(stake)
- Higher-value streams have larger swarms
- Cross-epoch rotation dissolves coalitions
- Bribed watchers who equivocate are caught via PoC

**Result:** Attack cost exceeds potential gain for any rational adversary.

### Sybil Attack

**Attack:** Create many watcher identities to dominate swarm assignment.

**Prevention:** Stake-weighted selection.

Each identity requires stake. Creating N identities requires N × stake. The VRF weights selection by total stake, not identity count. No advantage to splitting.

**Result:** Sybil attack is strictly more expensive than honest participation.

### Liveness Attack (Going Silent)

**Attack:** A watcher refuses to attest, stalling the swarm.

**Cost to attacker:**
- Forfeits attestation rewards (if any)
- May be replaced as leader
- Stream remains Yellow, not permanently stuck

**Mitigation:**
- Maximum Yellow duration is one epoch (~15 minutes)
- Epoch shuffle brings fresh watchers
- Silent watchers lose standing for future leader election

**Result:** Attacker loses more than victim.

### Data Withholding

**Attack:** Stream owner withholds plaintext data.

**Effect:** Owner can't prove their own state to counterparties.

**Who's harmed:** The owner themselves.

**Mitigation:** This is self-harm, not an attack on others. The integrity layer continues operating on hashes. Counterparties simply don't accept transactions from streams that can't prove their state.

### Economic Manipulation

**Attack:** Manipulate exchange rates between currencies.

**Reality:** Requires spending real value.

**Mitigation:**
- Rails enforce rate limits — can't dump instantly
- Large flows require proportional stake
- Exchange rate formulas resist manipulation

**Result:** Market manipulation requires real capital at risk.

## The Perfect Storm

The only way two honest clients can disagree about a stream's state:

**Condition I:** Adversary controls > ⅔ of the assigned swarm
**AND**
**Condition II:** Adversary eclipses both clients from all honest nodes

**Probability:** ≤ e^(-s) + f_J^(κr)

For standard parameters (s=30, κ=5, r=15, f_J=⅓):
- e^(-30) ≈ 10^(-13)
- (⅓)^75 ≈ 10^(-36)
- Total: ≈ 10^(-13)

This is the "perfect storm" — both unlikely events must occur simultaneously.

## Self-Healing Summary

| Attack | Healing Mechanism | Time to Heal |
|--------|-------------------|--------------|
| Corrupt watcher | PoC → slash → remove | Immediate |
| Coalition | Epoch shuffle dissolves | ≤ 1 epoch |
| Silent watcher | Epoch shuffle replaces | ≤ 1 epoch |
| Red stream | Fresh swarm assigned | ≤ 1 epoch |
| Stale leader | Next-in-VRF-sequence takes over | Immediate |

**The only persistent damage is key compromise**, which requires out-of-protocol action and doesn't profit the attacker through the protocol.

## Comparison with Blockchain Attacks

| Attack | Bitcoin | Ethereum | Intercloud |
|--------|---------|----------|------------|
| 51% attack | Possible | Possible | Requires per-stream supermajority |
| Sleeper chain | Possible | Possible | Impossible (epoch-bound) |
| Nothing-at-stake | N/A | Mitigated by slashing | Impossible (any double-sign = PoC) |
| Selfish mining | Possible | Possible | No mining |
| Front-running | Possible | Possible | No mempool (push-based) |
| Flash loans | Possible | Possible | Rails prevent instant large flows |

## Responsible Disclosure

Found a vulnerability? Contact security@intercoin.org.

See [web/docs/bounties.html](../web/docs/bounties.html) for the bug bounty program.
