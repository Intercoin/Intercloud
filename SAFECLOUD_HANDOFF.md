# Intercloud ↔ Safecloud Integration Handoff

This document describes how Safecloud integrates with Intercloud, the RULES DSL, SafeScript execution, and the primitives Safecloud exposes to trigger Intercloud operations.

## Key References

- **Hoepman (2008)**: [Distributed Double Spending Prevention](https://arxiv.org/abs/0802.0832) — proves O(log N) swarm size suffices for double-spending prevention when dishonest fraction is bounded. This is the theoretical foundation for Intercloud's sub-linear scaling.
- **[RULES_SPEC.md](RULES_SPEC.md)**: Full RULES DSL specification with constraints and compilation target.

## Architecture Overview

```
┌─────────────────────────────────────────────────────────┐
│                      SAFECLOUD                          │
│  ┌─────────────────────────────────────────────────┐   │
│  │  RULES DSL                                       │   │
│  │  WHEN / VALIDATE / UPDATE / REQUIRE / clauses   │   │
│  └─────────────────────────────────────────────────┘   │
│                         ↓ compiles to                   │
│  ┌─────────────────────────────────────────────────┐   │
│  │  SafeScript                                      │   │
│  │  Safe JS subset, auto-async, deterministic       │   │
│  └─────────────────────────────────────────────────┘   │
│                         ↓ calls                         │
│  ┌─────────────────────────────────────────────────┐   │
│  │  Inter.* Primitives                              │   │
│  │  fork(), emit(), transfer(), keys.*              │   │
│  └─────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────┘
                          ↓
┌─────────────────────────────────────────────────────────┐
│                      INTERCLOUD                         │
│  - InterActivities (hash chains)                        │
│  - InterActions (signed, action.type visible)           │
│  - M-of-N signature verification                        │
│  - Coin flow tracking                                   │
│  - Watchers (verify sigs, see hashes only)              │
│  - Protocol constraints (supermajority, rate limits)    │
└─────────────────────────────────────────────────────────┘
```

## Layer Responsibilities

| Layer | Handles | Does NOT Handle |
|-------|---------|-----------------|
| **Intercloud** | Signatures, hash chains, coin flows, protocol constraints | RULES, SafeScript, encryption, content |
| **Safecloud** | RULES, SafeScript, encryption, key trees, content | Consensus, signature verification |
| **Watchers** | Verify M-of-N, track coin flows, see hashes | Content, RULES, business logic |
| **Clients** | Run RULES, decrypt content, sign actions | Consensus (just participate) |

## RULES DSL Specification

### Syntax

RULES are line-based. Each line is a clause. Clauses can repeat. SafeScript expressions follow the keyword.

```
WHEN <expression>
VALIDATE <expression>
UPDATE <statement>
REQUIRE <expression>
TRANSFER <CoinType> <amount> TO <recipient>
EMIT <EventType> <object>
FORK
KEYS ADD <keyExpression>
KEYS REMOVE <keyExpression>
KEYS REQUIRE <M> OF <N>
```

### Clause Semantics

| Clause | When Evaluated | Failure Behavior |
|--------|----------------|------------------|
| `WHEN` | First | No match → rule skipped (not an error) |
| `VALIDATE` | After WHEN matches | Throws → action rejected |
| `UPDATE` | After VALIDATE passes | Mutates `this` state |
| `REQUIRE` | After UPDATE | Throws → action rejected, state rolled back |
| `TRANSFER` | After REQUIRE passes | Triggers Intercloud coin flow |
| `EMIT` | After TRANSFER | Triggers wave to other InterActivities |
| `FORK` | After EMIT | Creates new InterActivity |
| `KEYS *` | Special | Triggers Intercloud key management |

### Multiple Clauses

- Multiple `WHEN` → AND'd (all must match)
- Multiple `VALIDATE` → all must pass
- Multiple `UPDATE` → executed in order
- Multiple `REQUIRE` → all must pass
- Multiple `TRANSFER` → all executed (atomic within InterActivity)
- Multiple `EMIT` → all emitted

### Rules Accumulate

InterActivities can add rules but never remove them. Rules are append-only.

```javascript
InterActivity {
  rules: [rule1, rule2, rule3]  // Can only grow
}
```

To escape a rule, fork the InterActivity from before that rule was added. Forking creates a new InterActivity.

## SafeScript Execution Context

### Exposed Variables

Safecloud injects these into the SafeScript scope:

| Variable | Available When | Contains |
|----------|----------------|----------|
| `action` | Signed action arrives | `type`, payload fields, `signer` |
| `wave` | Wave arrives from another InterActivity | `type`, payload fields, `source`, `signer` |
| `this` | Always | Current InterActivity state, balances, signers |

### Example: action

```javascript
action = {
  type: "transfer",           // Visible to watchers
  amount: 100,                // Encrypted, only clients see
  recipient: "pubkey_xyz",    // Encrypted
  memo: "Payment",            // Encrypted
  signer: "pubkey_abc"        // The key that signed this action
}
```

### Example: wave

```javascript
wave = {
  type: "escrow_release",
  source: "interactivity_escrow_001",
  signer: "escrow_pubkey",
  payload: {
    coinId: "coin_001",
    newOwner: "pubkey_recipient"
  }
}
```

### Example: this

```javascript
this = {
  // State fields (defined by rules)
  owner: "pubkey_current_owner",
  balance: 500,
  lastTransfer: 1733590800000,
  
  // Intercloud-managed (read-only in RULES)
  signers: ["pubkey1", "pubkey2"],
  requiredSignatures: 1,
  rules: [rule1, rule2]
}
```

## Intercloud Primitives

Safecloud injects `Inter.*` functions that trigger Intercloud operations.

### Inter.transfer(coin, amount, to)

Moves coins between InterActivities. Intercloud tracks the flow visibly.

```javascript
// In compiled SafeScript
Inter.transfer("USD", action.amount, action.recipient);
```

**What Intercloud does:**
- Records coin flow: `this.id → recipient`
- Visible to watchers (amount is NOT visible, just flow)
- Updates coin's signer set to recipient's key

### Inter.emit(eventType, payload)

Sends a wave to other InterActivities.

```javascript
Inter.emit("escrow_release", {
  coinId: "coin_001",
  newOwner: action.recipient
});
```

**What Intercloud does:**
- Propagates wave through the network
- Other InterActivities receive it as `wave` variable
- Their RULES can respond to it

### Inter.fork(atVersion?)

Creates a new InterActivity forked from this one.

```javascript
// Fork from current state
Inter.fork();

// Fork from earlier version (to escape a rule)
Inter.fork(5);  // Fork from version 5
```

**What Intercloud does:**
- Creates new InterActivity with new ID
- Copies state (and rules up to atVersion if specified)
- Original continues unchanged

### Inter.keys.add(key)

Adds a signer key. Subject to Intercloud protocol constraints.

```javascript
Inter.keys.add(action.newKey);
```

**What Intercloud enforces:**
- Supermajority of current signers must have signed this action
- Rate limit: max N key changes per time period
- Returns error if constraints not met

### Inter.keys.remove(key)

Removes a signer key. Subject to Intercloud protocol constraints.

```javascript
Inter.keys.remove(action.keyToRemove);
```

**What Intercloud enforces:**
- Supermajority of current signers must have signed
- Cannot remove last key (InterActivity must have ≥1 signer)
- Rate limit applies

### Inter.keys.setThreshold(m, n)

Changes the M-of-N signature requirement.

```javascript
Inter.keys.setThreshold(2, 3);  // Now requires 2-of-3
```

**What Intercloud enforces:**
- Supermajority must have signed
- m ≤ n
- m ≥ 1
- Rate limit applies

## Intercloud Protocol Constraints

These are global constants enforced by Intercloud, not configurable per InterActivity.

| Constraint | Value | Description |
|------------|-------|-------------|
| `MIN_SUPERMAJORITY` | 75% (3/4) | Key changes require ≥75% of current signers |
| `KEY_CHANGE_RATE_LIMIT` | TBD per epoch | Max key changes per epoch (not time-based) |
| `EPOCH_DURATION` | Protocol-defined | Epochs, not wall-clock time (avoids clock sync) |
| `WAVE_EXPIRY` | 2 epochs | Waves expire after 2 epochs if not finalized |
| `SWARM_SIZE` | ~35 nodes | Per Hoepman's O(log N) bound (arXiv:0802.0832) |

### Epoch-Based Rate Limiting (Not Time-Based)

Rate limits use epochs, not wall-clock time:
- Avoids clock synchronization problems
- Predictable: "max 3 key changes per epoch"
- Simple to verify: count operations in current epoch

### Visible vs Hidden

| Visible to Watchers | Hidden from Watchers |
|---------------------|----------------------|
| `action.type` | `action.*` (other fields) |
| Coin flows (A → B) | Amounts, memos |
| Public keys (signers) | Who controls keys |
| Hash transitions | Content inside hash |
| Signature validity | Business logic |

## RULES → SafeScript Compilation

### Example Rule

```
WHEN action.type == "transfer"
WHEN action.amount > 0
VALIDATE action.signer == this.owner
UPDATE this.lastTransfer = Date.now()
REQUIRE this.balance >= action.amount
TRANSFER USD action.amount TO action.recipient
EMIT Transfer { from: this.owner, to: action.recipient, amount: action.amount }
```

### Compiled SafeScript

```javascript
/**
 * @safescript 0.4
 * @needs Inter: IntercloudPrimitives
 */

// Rule: transfer
if (action.type === "transfer" && action.amount > 0) {
  
  // VALIDATE
  if (!(action.signer === this.owner)) {
    throw "VALIDATE failed: signer must be owner";
  }
  
  // UPDATE
  this.lastTransfer = Date.now();
  
  // REQUIRE
  if (!(this.balance >= action.amount)) {
    throw "REQUIRE failed: insufficient balance";
  }
  
  // TRANSFER
  Inter.transfer("USD", action.amount, action.recipient);
  
  // EMIT
  Inter.emit("Transfer", { 
    from: this.owner, 
    to: action.recipient, 
    amount: action.amount 
  });
}
```

## Coin Model

### Coins ARE InterActivities

Each coin is its own InterActivity, created by a Coin Issuer InterActivity.

```
Coin Issuer InterActivity (controls supply)
├── Creates Coin InterActivity (coin_001)
├── Creates Coin InterActivity (coin_002)
├── Creates Coin InterActivity (coin_003)
└── ...
```

### Coin Ownership = Signer Set

```javascript
// coin_001 InterActivity
{
  id: "coin_001",
  signers: [owner_pubkey],
  requiredSignatures: 1,
  denomination: 100,
  coinType: "USD"
}
```

Transfer changes the signer:

```
WHEN action.type == "transfer"
VALIDATE action.signer == this.signers[0]
KEYS REMOVE this.signers[0]
KEYS ADD action.newOwner
EMIT Transfer { coin: this.id, to: action.newOwner }
```

### Circulation Model

Coin Issuer InterActivity controls minting/burning:

```
exchange_rate = (reserves / supply) ^ sensitivity
```

- Deposit reserves → mint coins
- Redeem coins → withdraw reserves

## Privacy Model

### Fresh Keys for Privacy

Users can derive fresh keys for each coin/action:

```javascript
// Client-side key derivation
identityRoot = SPHINCS_keygen()
key_for_coin_1 = HKDF(identityRoot, "coin.001")
key_for_coin_2 = HKDF(identityRoot, "coin.002")
```

Watchers see different pubkeys, cannot link them.

### Privacy is User Choice

| Behavior | Privacy Level |
|----------|---------------|
| Reuse keys | Low — coins linkable |
| Fresh key per coin | Medium — coins unlinkable |
| Fresh key per action | High — maximum privacy |

## Wave-Based Coordination

### Escrow Example

**Escrow InterActivity RULES:**
```
WHEN action.type == "deposit"
UPDATE this.deposits[action.party] = action.amount

WHEN this.deposits.alice >= 100
WHEN this.deposits.bob >= 80
EMIT Release { 
  aliceCoin: "coin_001", 
  bobCoin: "coin_002",
  swap: true 
}
```

**Coin InterActivity RULES (listening):**
```
WHEN wave.type == "Release"
WHEN wave.source == this.trustedEscrow
WHEN wave.aliceCoin == this.id
KEYS REMOVE this.signers[0]
KEYS ADD wave.newOwner
```

The escrow waits for both deposits, then emits a wave. The coins respond to the wave by transferring ownership. Atomic swap achieved through coordination, not locking.

## Security Model

### Why RULES Are Secure

1. Action arrives with M-of-N signatures
2. Intercloud verifies signatures before RULES execute
3. RULES run on clients who have decryption keys
4. If client cheats → honest signers refuse to sign
5. M-of-N can't be reached for invalid transitions

### What Prevents Malicious RULES?

- Current signers must approve any state change
- Including changes to signers
- You can't transfer without current owner's signature
- Same security model as Bitcoin UTXO

## Implementation Checklist for Safecloud Team

### Compiler (see [RULES_SPEC.md](RULES_SPEC.md))

- [ ] RULES parser (line-based, clause recognition)
- [ ] **Constraint validator** (enforces RULES subset):
  - [ ] No loop constructs (while, for, do-while, for-in, for-of)
  - [ ] No recursion (direct or indirect)
  - [ ] No non-deterministic calls (Date.now, Math.random, new Date)
  - [ ] Bounded collections
- [ ] SafeScript code generator
- [ ] `action`, `wave`, `this` context injection
- [ ] `Inter.*` primitive injection

### Runtime

- [ ] SafeScript executor (existing)
- [ ] Hook `Inter.*` calls to Intercloud protocol
- [ ] Handle `throw` as action rejection
- [ ] Manage rule accumulation

### Intercloud Integration

- [ ] Wire `Inter.transfer()` to coin flow tracking
- [ ] Wire `Inter.emit()` to wave propagation
- [ ] Wire `Inter.fork()` to InterActivity creation
- [ ] Wire `Inter.keys.*` to key management with constraints

### Testing

- [ ] Unit tests for each clause type
- [ ] Integration tests for Intercloud primitives
- [ ] Multi-InterActivity wave tests
- [ ] Key management constraint tests

## Resolved Protocol Decisions

| Question | Decision |
|----------|----------|
| **Supermajority threshold** | 75% (3/4) — provides stronger security margin |
| **Rate limiting** | Epoch-based, not time-based (avoids clock sync) |
| **Wave delivery** | At-least-once; waves have IDs for deduplication |
| **Wave expiry** | 2 epochs — allows retry after shuffle |
| **Fork semantics** | History preserved, not just recent versions |
| **Coin denomination** | Power-of-2: for each N, also mint N/2, N/4... (~10 levels) |

## Coin Storage Model

**Unlike gold — no rent required. Attestation happens at transfer time.**

### Key Insight: Latest Attestation Suffices

```
Transfer chain:
  Alice → Bob (swarm attests H1)
  Bob → Carol (swarm attests H2)
  Carol → Dave (swarm attests H3)
  
Dave only needs H3 — the latest attestation.
That proves the entire chain up to that point.
No periodic fees. No ongoing attestations.
```

### Cost Model

| When | Cost | Notes |
|------|------|-------|
| **At transfer** | 0.1% Safebux | Spam prevention, not watcher payment |
| **While holding** | **Zero** | No periodic attestations needed |
| **Optional** | Recovery agent | Cents/month insurance |

### The Recovery Agent (Optional)

The only scenario requiring action from a dormant holder:

1. Swarm goes Red (corrupt)
2. Epoch shuffles → new swarm takes over
3. New swarm broadcasts "history reconstruction call"
4. Participants must submit history within window

**Recovery agent** = cheap background service that:
- Watches for reconstruction calls (rare)
- Submits your history if triggered
- Costs: minimal (just notification watching)

**Without agent:** You watch yourself. Risk = missing the window.

### Comparison with Other Systems

| System | Per-Transaction Cost | Holding Cost |
|--------|---------------------|--------------|
| Bitcoin | Transaction fee | Full nodes store entire chain |
| Ethereum | Gas fees | Full nodes store entire state |
| Gold | Transaction costs | Vault rent (ongoing) |
| **Intercloud** | **0.1% Safebux** | **Zero** |

### Scaling: O(log N) per Coin

Per Hoepman (arXiv:0802.0832), swarm size scales logarithmically:
- More InterActivities → larger swarm pool needed
- Each watcher handles multiple InterActivities
- Per-coin cost: O(log N) messages, not O(N) like Bitcoin

## Fork Resolution and History

### Why Forks Are Rare

Since attestation happens at transfer time:
- Each transfer creates a new checkpoint
- Active coins always have recent attestations
- Fork risk only exists for dormant coins after swarm corruption

### Fork Resolution Rules

1. **Most recent swarm attestation wins** — checkpoint proves state at time
2. **If no attestation difference, longer chain wins** — like Bitcoin
3. **Attestations are unforgeable** — would require swarm collusion at that time

### Recovery After Shuffle (Rare Event)

When a swarm goes Red and gets shuffled:

```
1. New swarm broadcasts "history reconstruction call"
2. Window opens for submissions
3. Anyone with valid history submits:
   - Signers (M-of-N) — they signed the actions
   - Coin owners — have their transfer proofs
   - Recovery agents — holding history for clients
4. New swarm validates and reconstructs
5. After window: finalize proven history, discard unproven
```

### Who Keeps History?

| Party | Has History? | Incentive |
|-------|--------------|-----------|
| Current owner | Yes — received attestation | Owns the coin |
| Previous owners | Maybe — might have deleted | None after transfer |
| Signers (M-of-N) | Yes — they signed | Prove their actions |
| Recovery agents | Yes — paid to hold | Service fee |

**Key insight:** The current owner always has the latest attestation. That's proof enough. Recovery agents are insurance for the rare case of swarm corruption during dormancy.

## Transparent Mode (Coin Issuers)

For Coin Issuers (critical infrastructure), use **transparent mode**:

### Watchers in Transparent Mode

| Capability | Encrypted Mode | Transparent Mode |
|------------|----------------|------------------|
| See hashes | ✓ | ✓ |
| Verify signatures | ✓ | ✓ |
| See content | ✗ | ✓ |
| Verify RULES | ✗ | ✓ |
| Detect corruption | Via PoC only | Via content + RULES |

### Corruption Detection and Recovery

1. **Watchers verify RULES** — not just signatures
2. **Invalid transitions detected** — even without conflicting sigs
3. **After shuffle** — new swarm attempts recovery
4. **Throw away unconfirmed** — yellow/red transitions discarded
5. **Reconstruct from honest history** — participants submit

### Risk: Accepting Yellow/Red

- Yellow coin: pending, not fully confirmed
- Red coin: conflict detected, swarm compromised
- **Accepting yellow/red = accepting shuffle risk**
- After shuffle, new swarm may reject the history
- Green with recent attestation = maximum safety
