# 🔒 Privacy: Hash-Only Integrity

Intercloud achieves privacy through architectural separation: watchers see only hashes, never content.

## Two-Layer Architecture

```
┌─────────────────────────────────────────────────────────┐
│                   INTEGRITY LAYER                       │
│           (Watchers, Swarms, Attestations)              │
│                                                         │
│   What watchers see:                                    │
│   • Stream ID                                           │
│   • State hash: H(state)                                │
│   • Stake amount (for swarm sizing)                     │
│   • Rules hash: H(rules)                                │
│                                                         │
│   What watchers NEVER see:                              │
│   • Actual state content                                │
│   • Transaction amounts                                 │
│   • Counterparty identities                             │
│   • Rule logic                                          │
└─────────────────────────────────────────────────────────┘
                          │
                          │ Hash only
                          ▼
┌─────────────────────────────────────────────────────────┐
│                     DATA LAYER                          │
│            (Stream owners, Authorised parties)          │
│                                                         │
│   What owners control:                                  │
│   • Full state plaintext                                │
│   • Transaction history                                 │
│   • Rule source code                                    │
│   • Access permissions                                  │
└─────────────────────────────────────────────────────────┘
```

## Privacy Guarantee

**A fully compromised watcher learns nothing.**

| Compromised Component | Information Leaked |
|-----------------------|-------------------|
| One watcher | Nothing — they only have hashes |
| Entire swarm | Nothing — still only hashes |
| All watchers globally | Nothing — no plaintext anywhere in integrity layer |

This is strictly stronger than:
- **Monero** — Transaction graph structure is visible
- **Zcash** — Shielded pool entry/exit events are visible
- **Bitcoin/Ethereum** — Everything is visible

## No Transaction Graph

Blockchains create a permanent, public transaction graph:
- Address A sent to Address B at time T
- Chain analysis firms de-anonymise users
- Patterns reveal identities over time

Intercloud has **no transaction graph**:
- Watchers see `H(state_new)` replaced `H(state_old)`
- They don't know what changed
- They don't know who was involved
- There's no global ledger to analyse

## Selective Disclosure

Stream owners control who sees what:

```json
{
  "stream": "my-business",
  "permissions": {
    "accountant": ["balance", "transactions"],
    "auditor": ["transactions", "rules"],
    "public": []
  }
}
```

Share with your accountant without exposing to the world.

## Regulatory Compliance

Privacy doesn't mean unaccountability:

1. **Owner accountability** — Stream owners can prove their state to regulators
2. **Audit trails** — Owners maintain their own transaction history
3. **Selective disclosure** — Share specific data with specific parties
4. **Zero-knowledge proofs** — Prove properties without revealing values

The integrity layer ensures the owner can't lie about their state (the hash must match), while the data layer keeps details private.

## Comparison

| System | What Validators See |
|--------|---------------------|
| Bitcoin | Everything: amounts, addresses, full history |
| Ethereum | Everything: amounts, addresses, contract state |
| Monero | Transaction graph structure, timing |
| Zcash | Shielded pool size, entry/exit events |
| **Intercloud** | Only hashes — no amounts, no addresses, no graph |

## Implementation

### State Hashing

```javascript
const stateHash = sha256(JSON.stringify(state));
```

Watchers store only `stateHash`. They can verify that a claimed state matches the hash, but they can't reverse the hash to learn the state.

### Rule Hashing

```javascript
const rulesHash = sha256(rulesSource);
```

Watchers verify that executed rules produce the claimed state transition, without knowing what the rules actually do.

### Attestation Content

```
Attestation = Sign(watcherKey, {
  streamId: "stream-123",
  stateHash: "0xabc...",
  epoch: 4821,
  noPoCSeen: true
})
```

No amounts. No counterparties. Just a hash.

## Threat Model

### What's Protected

- Transaction amounts
- Counterparty identities
- Balance information
- Business logic (rules)
- Transaction history

### What's NOT Hidden

- Stream existence (stream IDs are public)
- Stake levels (determines swarm size)
- Timing (when hashes change)
- Activity patterns (hash update frequency)

Traffic analysis can reveal activity patterns. For maximum privacy, consider constant-rate dummy updates.

## Encryption at Rest

The data layer should encrypt state at rest:

```javascript
const encryptedState = encrypt(state, ownerKey);
const stateHash = sha256(state);  // Hash of plaintext
store(encryptedState);
```

Even if data layer storage is compromised, only the owner can decrypt.
