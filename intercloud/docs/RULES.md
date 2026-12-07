# 📜 SafeScript Rules Language

SafeScript is the deterministic rule language for Intercloud stream state transitions.

## Overview

Every stream has a **Rules program** that defines:
- What actions are valid
- What conditions must be met
- How state changes in response

Rules are deterministic: given the same state and action, they always produce the same result. This is essential for watchers to independently verify state transitions without coordination.

## Syntax

### Basic Structure

```
WHEN <action-condition>
REQUIRE <precondition>
REQUIRE <precondition>
...
EFFECT <state-change>
EFFECT <state-change>
...
```

### Action Matching

```
WHEN action == "transfer"
WHEN action == "mint" AND sender == stream.owner
WHEN action IN ["credit", "debit"]
```

### Preconditions (REQUIRE)

Preconditions must all be true for the action to proceed. If any fails, the action is rejected.

```
REQUIRE sender.balance >= params.amount
REQUIRE params.amount > 0
REQUIRE params.amount <= stream.max_transfer
REQUIRE recipient IN stream.authorised_parties
REQUIRE NOT stream.frozen
REQUIRE block.timestamp > stream.unlock_time
```

### Effects (EFFECT)

Effects describe how state changes. They execute atomically — all or none.

```
EFFECT sender.balance -= params.amount
EFFECT recipient.balance += params.amount
EFFECT stream.last_transfer = block.timestamp
EFFECT stream.transfer_count += 1
```

## Built-in Variables

| Variable | Description |
|----------|-------------|
| `action` | The action name being performed |
| `sender` | The party initiating the action |
| `params` | Action parameters (amount, recipient, etc.) |
| `stream` | The stream's current state |
| `block.timestamp` | Current epoch timestamp |
| `block.epoch` | Current epoch number |

## Example: Simple Ledger

```
# Credit action — add funds
WHEN action == "credit"
REQUIRE params.amount > 0
EFFECT stream.balance += params.amount

# Debit action — remove funds
WHEN action == "debit"
REQUIRE params.amount > 0
REQUIRE stream.balance >= params.amount
EFFECT stream.balance -= params.amount

# Transfer action — move between accounts
WHEN action == "transfer"
REQUIRE params.amount > 0
REQUIRE sender.balance >= params.amount
EFFECT sender.balance -= params.amount
EFFECT recipient.balance += params.amount
```

## Example: Escrow

```
WHEN action == "deposit"
REQUIRE params.amount > 0
REQUIRE stream.state == "open"
EFFECT stream.deposited += params.amount
EFFECT stream.depositor = sender

WHEN action == "release"
REQUIRE sender == stream.arbiter
REQUIRE stream.state == "open"
EFFECT stream.state = "released"
EFFECT recipient.balance += stream.deposited

WHEN action == "refund"
REQUIRE sender == stream.arbiter
REQUIRE stream.state == "open"
EFFECT stream.state = "refunded"
EFFECT stream.depositor.balance += stream.deposited
```

## Example: Rate-Limited Flow

```
WHEN action == "flow"
REQUIRE params.amount > 0
REQUIRE params.amount <= stream.rate_limit
REQUIRE block.timestamp >= stream.last_flow + stream.cooldown
EFFECT stream.total_flowed += params.amount
EFFECT stream.last_flow = block.timestamp
EFFECT recipient.balance += params.amount
```

## Type System

SafeScript is statically typed:

| Type | Description |
|------|-------------|
| `uint` | Unsigned integer (arbitrary precision) |
| `int` | Signed integer |
| `bool` | Boolean (true/false) |
| `address` | Stream or party identifier |
| `timestamp` | Unix timestamp |
| `hash` | 256-bit hash |

## Security Properties

1. **Deterministic** — Same inputs always produce same outputs
2. **Terminating** — No loops; rules always complete
3. **Side-effect free** — Only modifies declared state
4. **Verifiable** — Watchers can independently check any transition

## Compilation

SafeScript compiles to a compact bytecode that watchers execute:

```bash
intercloud rules compile my-rules.safe -o my-rules.bin
```

The bytecode is hashed and stored in the stream's integrity layer. Watchers verify that executed rules match the registered hash.

## Relation to Smart Contracts

SafeScript is intentionally simpler than Solidity or other smart contract languages:

| Feature | Solidity | SafeScript |
|---------|----------|------------|
| Loops | Yes | No |
| Recursion | Yes | No |
| External calls | Yes | No |
| Gas metering | Yes | Not needed (bounded execution) |
| Turing-complete | Yes | No |

This simplicity is a feature: rules are always verifiable in bounded time, with no gas estimation or out-of-gas failures.
