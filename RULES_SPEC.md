# RULES DSL Specification

**Version 1.0**

RULES is a domain-specific language for defining state transition rules on InterActivities. It compiles to SafeScript, which is a safe subset of JavaScript.

RULES is **stricter than SafeScript** — it enforces additional constraints to guarantee termination and determinism for consensus verification.

## Syntax

RULES are line-based. Each line is a clause. Clauses can repeat.

```
WHEN <expression>
VALIDATE <expression>
UPDATE <statement>
REQUIRE <expression>
TRANSFER <CoinType> <amount> TO <recipient>
EMIT <EventType> <object>
FORK [<version>]
KEYS ADD <keyExpression>
KEYS REMOVE <keyExpression>
KEYS REQUIRE <M> OF <N>
```

## Clause Semantics

| Clause | When Evaluated | Failure Behavior |
|--------|----------------|------------------|
| `WHEN` | First | No match → rule skipped (not error) |
| `VALIDATE` | After WHEN matches | Throws → action rejected |
| `UPDATE` | After VALIDATE passes | Mutates `this` state |
| `REQUIRE` | After UPDATE | Throws → action rejected |
| `TRANSFER` | After REQUIRE passes | Triggers coin flow |
| `EMIT` | After TRANSFER | Triggers wave |
| `FORK` | After EMIT | Creates new InterActivity |
| `KEYS *` | Special | Triggers key management |

## Compilation Target

RULES compiles to SafeScript with `deterministic: true` semantics.

```
RULES DSL → RULES Compiler → SafeScript (deterministic subset)
```

## Constraints (Beyond SafeScript)

RULES enforces these additional constraints at compile time:

### 1. No Loop Constructs

| Blocked | Reason |
|---------|--------|
| `while` | Could be infinite |
| `do-while` | Could be infinite |
| `for` | Could be infinite |
| `for-in` | Could be infinite |
| `for-of` | Could be infinite |

**Allowed:** `forEach`, `map`, `filter`, `reduce` on bounded collections.

### 2. No Recursion

Direct and indirect recursion are detected and rejected.

```javascript
// Blocked — direct recursion
function factorial(n) {
  return n <= 1 ? 1 : n * factorial(n - 1);
}

// Blocked — indirect recursion
function a() { b(); }
function b() { a(); }
```

### 3. No Non-Deterministic Calls

| Blocked | Reason |
|---------|--------|
| `Date.now()` | Returns current time |
| `new Date()` | Captures current time |
| `Math.random()` | Random number |
| `performance.now()` | High-res timer |

**Instead use:** `action.timestamp` or `wave.timestamp` (signed, deterministic).

### 4. No Unbounded Growth

- Array sizes bounded by protocol constant
- String lengths bounded by protocol constant
- Object property counts bounded

## Exposed Context

RULES clauses have access to:

| Variable | Type | Description |
|----------|------|-------------|
| `action` | Object | The signed action being processed |
| `action.type` | String | Action type (visible to watchers) |
| `action.signer` | String | Public key that signed |
| `action.timestamp` | Number | Signed timestamp (deterministic) |
| `wave` | Object | Incoming wave (if triggered by wave) |
| `wave.type` | String | Wave type |
| `wave.source` | String | Source InterActivity ID |
| `wave.signer` | String | Source signer |
| `wave.timestamp` | Number | Wave timestamp (deterministic) |
| `this` | Object | Current InterActivity state |
| `this.signers` | Array | Current signer set |
| `this.requiredSignatures` | Number | M-of-N threshold |

## Inter.* Primitives

RULES can call these primitives to trigger Intercloud operations:

### Inter.transfer(coinType, amount, recipient)

Moves coins. Intercloud tracks flow visibly.

```javascript
Inter.transfer("USD", action.amount, action.recipient);
```

### Inter.emit(eventType, payload)

Sends wave to other InterActivities.

```javascript
Inter.emit("escrow_release", { coinId: "coin_001" });
```

### Inter.fork(atVersion?)

Creates new InterActivity from current state (or historical version).

```javascript
Inter.fork();      // Fork from current
Inter.fork(5);     // Fork from version 5
```

### Inter.keys.add(key)

Adds signer key. Subject to supermajority + rate limits.

### Inter.keys.remove(key)

Removes signer key. Cannot remove last key.

### Inter.keys.setThreshold(m, n)

Changes M-of-N requirement.

## Example

```
WHEN action.type == "transfer"
WHEN action.amount > 0
VALIDATE action.signer == this.owner
UPDATE this.lastTransfer = action.timestamp
REQUIRE this.balance >= action.amount
TRANSFER USD action.amount TO action.recipient
EMIT Transfer { from: this.owner, to: action.recipient }
```

Compiles to:

```javascript
if (action.type === "transfer" && action.amount > 0) {
  if (!(action.signer === this.owner)) {
    throw "VALIDATE failed: signer must be owner";
  }
  this.lastTransfer = action.timestamp;
  if (!(this.balance >= action.amount)) {
    throw "REQUIRE failed: insufficient balance";
  }
  Inter.transfer("USD", action.amount, action.recipient);
  Inter.emit("Transfer", { from: this.owner, to: action.recipient });
}
```

## Guarantees

If RULES compilation succeeds:

1. **Termination** — the rule executes in bounded time
2. **Determinism** — same inputs → same outputs
3. **Verifiability** — watchers can verify execution matches RULES

## Transparent Mode

For transparent InterActivities (e.g., Coin Issuers):
- Watchers see RULES source
- Watchers verify state transitions match RULES
- Invalid transitions detected even without conflicting signatures

## Implementation

The RULES compiler lives in Safecloud (with Intercloud as subrepo):

```
safecloud/
├── intercloud/           # Subrepo — protocol, RULES spec
│   ├── RULES_SPEC.md     # This file
│   └── ...
├── rules/
│   ├── parser.js         # RULES → AST
│   ├── validator.js      # Constraint checking
│   └── codegen.js        # AST → SafeScript
└── ...
```

The validator enforces all constraints from this spec before code generation.
