# Intercloud Documentation

**Push-based post-blockchain Layer 1 with chilling-effect consensus**

Intercloud is a decentralized infrastructure where security follows value automatically. No global consensus, no voting rounds, no proof-of-work — just hash attestations under permanent threat of detection.

## Quick Links

- [What is Intercloud?](#overview)
- [Core Protocol](./UNDERSTANDING.md)
- [Web Console Design](./WEB_UX_DESIGN.md)
- [Implementation Plan](./IMPLEMENTATION_PLAN.md)
- [Academic Paper](./paper/intercloud-v2.tex)

---

## Overview

### The Problem

Traditional consensus systems require either:
- **Global agreement** (blockchain): Every node validates everything. Doesn't scale.
- **Voting rounds** (PBFT): Known validator sets, coordination overhead. Governance-heavy.
- **Centralized trust** (databases): Single point of failure. Not decentralized.

### The Solution

Intercloud uses **chilling-effect consensus**:

1. **Watchers attest to hashes** — They sign `(activityId, stateHash, sequence)` without seeing content
2. **Anonymous verification** — Requests arrive through anonymous routing; watchers can't tell who's asking
3. **Proof of Corruption** — Any two conflicting signatures from the same watcher = cryptographic proof of Byzantine behavior
4. **Automatic slashing** — Corrupt watchers forfeit their staked ❖ and are removed

The key insight: **watchers cannot know if they're being tested**. The unknowable probability of detection makes lying irrational.

---

## Architecture

```
┌─────────────────────────────────────────────────────────────────────────┐
│                           INTERCLOUD STACK                              │
├─────────────────────────────────────────────────────────────────────────┤
│                                                                         │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────┐  ┌─────────────┐    │
│  │  Wallet UI  │  │  Console    │  │  Explorer   │  │  RULES IDE  │    │
│  └──────┬──────┘  └──────┬──────┘  └──────┬──────┘  └──────┬──────┘    │
│         │                │                │                │            │
│  ═══════╪════════════════╪════════════════╪════════════════╪════════   │
│         │                │                │                │            │
│  ┌──────┴────────────────┴────────────────┴────────────────┴──────┐    │
│  │                       JavaScript SDK                            │    │
│  │   Action, Activity, Watcher, FinalityTracker, EpochManager     │    │
│  └──────┬────────────────┬────────────────┬────────────────┬──────┘    │
│         │                │                │                │            │
│  ═══════╪════════════════╪════════════════╪════════════════╪════════   │
│         │                │                │                │            │
│  ┌──────┴──────┐  ┌──────┴──────┐  ┌──────┴──────┐  ┌──────┴──────┐    │
│  │  Crypto     │  │  Gossip     │  │  Finality   │  │  Epochs     │    │
│  │  SPHINCS+   │  │  Knowledge  │  │  Green/     │  │  VRF        │    │
│  │  ES256      │  │  Chains     │  │  Yellow/    │  │  Shuffle    │    │
│  │             │  │             │  │  Red        │  │  RANDAO     │    │
│  └─────────────┘  └─────────────┘  └─────────────┘  └─────────────┘    │
│                                                                         │
└─────────────────────────────────────────────────────────────────────────┘
```

---

## Core Modules

### Cryptography

| Module | Purpose | Quantum-Safe |
|--------|---------|--------------|
| **SPHINCS+-SHA2-128s** | Signatures (default) | ✅ Hash-based |
| **ES256 (P-256)** | Signatures (legacy) | ❌ |
| **SHA-256** | Hash chains | ✅ |

**No ML-DSA/Dilithium** — Lattice-based schemes are excluded. Only hash-based post-quantum crypto.

### Finality

| State | Meaning | Action |
|-------|---------|--------|
| 🟢 **Green** | Supermajority seeing supermajority | Endorse to commit |
| 🟡 **Yellow** | Attestations accumulating | Wait |
| 🔴 **Red** | Swarm compromised | Wait for shuffle |

Two-phase finalization:
1. Phase 1: >2/3 of swarm attests to same hash
2. Phase 2: >2/3 of swarm confirms they SAW Phase 1 supermajority

### Economics

| Concept | Description |
|---------|-------------|
| **Intercoin X (❖)** | Base currency backing all community coins |
| **Power-of-2 coins** | Denominations 2^k for exact change |
| **Rails** | Pre-declared subscription relationships with rate limits |
| **Fees** | Paid regardless of outcome; conflicts = both fail, fees kept |

### Watchers

| Role | Reward | Responsibility |
|------|--------|----------------|
| **Leader** | ❖ per attestation | Coordinate swarm consensus |
| **Non-Leader** | Privilege only | Gossip, verify, position for leadership |

---

## Security Model

### What the Chilling Effect Prevents

| Attack | Prevention Mechanism |
|--------|---------------------|
| Equivocation | PoC from conflicting signatures |
| Eclipse | Transitive knowledge chains |
| Collusion | Epoch shuffles break coalitions |
| Selective reveal | Two-phase finalization |
| Sybil | Staking requirement |

### The Perfect Storm Theorem

For forced false commitment, an attacker needs BOTH:
1. >2/3 of target swarm compromised
2. Victim eclipsed from ALL honest nodes

Probability: `P(swarm compromise) × P(eclipse | compromise)` ≈ negligible

Even then, the user can refuse to endorse.

---

## Network Visibility

### Public Data (Explorable)

- Activity IDs and ❖ weights
- Hash chains (state hashes, not content)
- Subscription graph
- Rail definitions and capacities
- Actual ❖ flows over rails
- Watcher assignments per swarm
- Attestation records

### Private Data (Encrypted)

- State content (only hash visible)
- Action payloads (signed by owner)
- User identities (pseudonymous addresses)

---

## RULES Language

SafeScript-compatible expressions for deterministic policy evaluation:

```javascript
// Example: Transfer rule
state.balance >= action.amount
  && action.to.startsWith('inter1')
  && action.amount > 0
  && action.amount <= state.balance * 0.1  // Max 10% per tx
```

**Allowed**: Arithmetic, comparison, logical ops, property access, whitelisted builtins

**Forbidden**: Date.now(), Math.random(), mutation, loops, eval

---

## Version History

### v0.1.0 — Initial Release

- Core protocol implementation
- SPHINCS+-SHA2-128s signatures (no ML-DSA)
- Two-phase finality (Green/Yellow/Red)
- VRF-based swarm assignment
- Knowledge chains for eclipse prevention
- 590 tests passing (574 theorem + 16 e2e)

### Roadmap

| Version | Features |
|---------|----------|
| 0.2.0 | Web Console UI |
| 0.3.0 | Network Explorer, Flow Visualization |
| 0.4.0 | RULES Editor, Documentation Site |
| 1.0.0 | Mainnet Launch |

---

## Getting Started

### Install

```bash
npm install @anthropic/intercloud
```

### Basic Usage

```javascript
import { Watcher, Activity, Action, Crypto } from '@anthropic/intercloud';

// Create a watcher
const watcher = new Watcher({
  id: 'my-watcher',
  secret: Crypto.generateSecret(),
  stake: 100,
  format: 'SPHINCS+-SHA2-128s'
});

// Create an activity
const activity = new Activity('my-activity');

// Attest to current state
const attestation = await watcher.attest(activity);
console.log(attestation.colour); // 'YELLOW' initially
```

### Run Tests

```bash
cd intercloud
npm install
npm test
```

---

## Resources

- [Full Protocol Specification](./UNDERSTANDING.md)
- [Web UX Design](./WEB_UX_DESIGN.md)
- [Implementation Plan](./IMPLEMENTATION_PLAN.md)
- [LaTeX Paper](./paper/intercloud-v2.tex)

---

## License

MIT
