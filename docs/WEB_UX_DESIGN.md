# Intercloud Web Interface: Full UX Design

## What's Missing for Prime Time

### Critical Gaps

1. **Documentation Site** — No end-to-end docs like Safecloud has
2. **Console/Panel UI** — No management interface for watchers, activities, coins
3. **Network Explorer** — Can't visualize flows, subscriptions, or value movement
4. **RULES Editor** — No way to view/edit SafeScript policies
5. **Watcher Dashboard** — No earnings tracking, attestation history, swarm assignment view
6. **Activity Inspector** — Can't explore activity state, subscriptions, incoming/outgoing rails

### What the Network CAN See (Public Data)

The network has visibility into flows without seeing content:

| Data Type | Visible To | Private |
|-----------|-----------|---------|
| Activity IDs | Everyone | ✗ |
| Hash chain (state hashes) | Everyone | Content hidden |
| Subscription graph (who listens to whom) | Everyone | ✗ |
| Rail definitions (capacity limits) | Everyone | ✗ |
| ❖ flow amounts over rails | Everyone | ✗ |
| Watcher assignments per swarm | Everyone | ✗ |
| Attestations (hash + sequence) | Everyone | ✗ |
| RULES definitions | Activity owner decides | ✗ |
| Actual state content | Only with decryption key | ✓ |

**This is fun stuff to explore** — you can see the economic topology without seeing private data.

---

## Pros and Cons: Making RULES Public

### Pros of Public RULES

1. **Transparency** — Users can audit what an activity will do before interacting
2. **Composability** — Developers can build on existing patterns
3. **Trust** — "Don't trust, verify" — see the actual logic
4. **Debugging** — Community can spot bugs or exploits
5. **Network effects** — Shared RULES library emerges

### Cons of Public RULES

1. **Competitive disadvantage** — Business logic exposed
2. **Gaming** — Attackers study rules to find edge cases
3. **Complexity** — Users don't want to read code, want UX
4. **IP concerns** — Novel mechanisms can be copied
5. **Versioning hell** — Every rule change is public

### Rebuttals to Pros

1. ~~Transparency~~ — Most users won't read code; audits matter more
2. ~~Composability~~ — Works in theory, creates fragile dependencies in practice
3. ~~Trust~~ — Trust comes from reputation + audits, not raw code
4. ~~Debugging~~ — Community rarely reviews other people's rules (too busy)
5. ~~Network effects~~ — Leads to monoculture, single-point-of-failure patterns

### Rebuttals to Cons

1. ~~Competitive disadvantage~~ — RIDICULOUS: the network IS the competitive advantage, not the rules
2. ~~Gaming~~ — RIDICULOUS: if rules can be gamed, they're broken regardless of visibility
3. ~~Complexity~~ — Valid concern, but solvable with UX layer
4. ~~IP concerns~~ — RIDICULOUS: rules are algorithms, should be open like smart contracts
5. ~~Versioning hell~~ — Versioning is already hard, visibility doesn't make it worse

**Verdict**: The rebuttals to cons are more ridiculous. **RULES should be public by default** with optional private mode for sensitive business logic. This matches the Ethereum smart contract model.

---

## Console Architecture: 9 Tabs

Following the Safecloud Panel pattern (11 tabs), Intercloud Console has 9:

```
┌─────────────────────────────────────────────────────────────────────────┐
│  ❖ Intercloud Console                              [Connect Wallet] 🌙  │
├──────────┬──────────────────────────────────────────────────────────────┤
│          │                                                              │
│ Overview │  [Main content area]                                         │
│          │                                                              │
│ Wallet   │                                                              │
│          │                                                              │
│ Watcher  │                                                              │
│          │                                                              │
│ Explorer │                                                              │
│          │                                                              │
│ Rails    │                                                              │
│          │                                                              │
│ RULES    │                                                              │
│          │                                                              │
│ Swarms   │                                                              │
│          │                                                              │
│ Epochs   │                                                              │
│          │                                                              │
│ Settings │                                                              │
│          │                                                              │
└──────────┴──────────────────────────────────────────────────────────────┘
```

### Tab 1: Overview

**Purpose**: Dashboard showing network health and user summary

**Components**:
- Network stats card: Total ❖, active activities, watchers online, current epoch
- User summary: Your balance, your activities, your watcher status
- Recent activity feed: Latest attestations, transfers, epoch events
- System health: Green/Yellow/Red distribution across network

### Tab 2: Wallet

**Purpose**: Manage your ❖ Intercoin X holdings

**Components**:
- Balance display with QR receive address
- Send/Receive/Swap actions
- Transaction history with Green/Yellow/Red status indicators
- Coin breakdown (power-of-2 denominations you hold)
- Pending transactions awaiting endorsement

**Key UX**: Two-step finalization
1. Transaction turns Green (network consensus)
2. User clicks "Endorse" to commit (or "Decline" to refuse)

### Tab 3: Watcher

**Purpose**: Manage your watcher node and earnings

**Components**:
- **Status card**: Online/offline, stake amount, current swarm assignment
- **Earnings tracker**: ❖ earned this epoch, all-time earnings, pending rewards
- **Attestation log**: Recent attestations you've signed, indexed by activity
- **Gossip stats**: PoCs received/forwarded, knowledge chain depth
- **Swarm position**: Leader or non-leader, spot-check pass rate
- **Register/Stake button**: Become a watcher if not already

**Key UX**: The "lottery ticket" visualization
- Show probability of becoming leader next epoch
- Visualize the VRF shuffle outcome

### Tab 4: Explorer

**Purpose**: Browse the public network graph

**Sub-tabs**:
- **Activities**: List/search all activities by ID, weight, swarm
- **Graph View**: Interactive visualization of subscription relationships
- **Value Flows**: Animated ❖ flowing over rails in real-time
- **Activity Detail**: Click any activity to see:
  - Current state hash
  - Swarm watchers assigned
  - Incoming/outgoing rails
  - Subscription graph (who listens, who it listens to)
  - Recent waves that touched it

**Key UX**: The flow animation
- Thicker edges = more ❖ capacity
- Particle animation shows actual ❖ movement
- Color coding: Green = flowing, Yellow = pending, Red = blocked

### Tab 5: Rails

**Purpose**: Manage pre-declared subscription relationships

**Components**:
- **Your Rails**: Rails where you're the source or destination
- **Create Rail**: Form to propose a new rail (requires counterparty acceptance)
- **Rail Detail**: 
  - Rate limits per coin type (per second/minute/hour/day/week)
  - Current utilization (gauge chart)
  - Transfer history over this rail
- **Capacity Analysis**: Max-flow calculator between any two activities

**Key UX**: The utilization gauge
- Shows how close you are to rate limits
- Projected time until capacity refreshes

### Tab 6: RULES

**Purpose**: View and edit SafeScript policy rules

**Components**:
- **Rule Browser**: List all public rules, search by pattern
- **Rule Editor**: Monaco-style editor with SafeScript syntax highlighting
- **Sandbox**: Test rules against sample state without deploying
- **Validation**: Real-time linting, determinism checks
- **Templates**: Common patterns (transfer rules, threshold rules, time-based)

**Key UX**: The sandbox playground
- Left panel: Rule code
- Right panel: Mock state/action JSON
- Bottom: Evaluation result + step-by-step trace

### Tab 7: Swarms

**Purpose**: Inspect swarm composition and health

**Components**:
- **Swarm List**: All active swarms, their activities, member count
- **Swarm Detail**:
  - Leader identity and tenure
  - Non-leader roster
  - Recent PoCs (if any)
  - Self-healing events (ejections, leader elections)
- **Your Swarms**: Swarms you're assigned to as watcher
- **Swarm Health**: Green/Yellow/Red status per swarm

**Key UX**: The corruption timeline
- Shows PoC events and swarm recovery in timeline view
- Visualizes self-healing: ejection → leader election → consensus restored

### Tab 8: Epochs

**Purpose**: View epoch history and upcoming transitions

**Components**:
- **Current Epoch**: Time remaining, RANDAO commit/reveal status
- **Epoch History**: Past epochs with shuffle seeds, PoCs, bounty distributions
- **Shuffle Preview**: Probabilistic view of next epoch assignments (once seed committed)
- **RANDAO Participation**: Your commit/reveal status if participating
- **Bounty Lottery**: Won bounties, lottery participation history

**Key UX**: The countdown + shuffle preview
- Countdown to next epoch
- Once RANDAO seed is committed: animated preview of probable shuffle

### Tab 9: Settings

**Purpose**: Configuration and preferences

**Components**:
- **Identity**: Public key, address format, key rotation
- **Notifications**: Alerts for Green→Yellow, Yellow→Red, PoC detected, etc.
- **Display**: Dark/light mode, number formatting, timezone
- **Network**: Node connection, RPC endpoints
- **Export**: Backup wallet, export attestation history

---

## Documentation Site Structure

Following Safecloud's pattern with version-by-version documentation:

```
intercloud.network/docs/

├── Overview
│   ├── What is Intercloud?
│   ├── How it differs from blockchain
│   ├── The chilling effect explained
│   └── Quick start (5 min)
│
├── Core Concepts
│   ├── InterActivities and state
│   ├── Attestations and hash chains
│   ├── Proof of Corruption
│   ├── Green/Yellow/Red finality
│   ├── Two-phase supermajority
│   └── The endorsement model
│
├── Watchers
│   ├── Becoming a watcher
│   ├── Staking requirements
│   ├── Leader vs non-leader
│   ├── Earning ❖ rewards
│   ├── Gossip protocol
│   └── Knowledge chains
│
├── Rails & Subscriptions
│   ├── Pre-declared relationships
│   ├── Rate limits
│   ├── Push architecture (waves)
│   ├── Wave deduplication
│   └── Capacity analysis
│
├── RULES Language
│   ├── SafeScript overview
│   ├── Syntax reference
│   ├── Safe builtins
│   ├── Forbidden operations
│   ├── Testing in sandbox
│   └── Common patterns
│
├── Economics
│   ├── Intercoin X (❖)
│   ├── Power-of-2 denominations
│   ├── Fee structure
│   ├── Watcher market
│   ├── Bounty lottery
│   └── RANDAO beacon
│
├── Security
│   ├── Attack analysis
│   ├── Eclipse prevention
│   ├── Collusion breaking (shuffles)
│   ├── Self-healing swarms
│   └── Perfect storm theorem
│
├── API Reference
│   ├── JavaScript SDK
│   ├── REST endpoints
│   ├── WebSocket events
│   └── CLI commands
│
├── Guides
│   ├── Run your own watcher
│   ├── Create an InterActivity
│   ├── Set up rails
│   ├── Write custom RULES
│   └── Migrate from Ethereum
│
└── Versions
    ├── 0.1.0 — Initial release
    │   ├── Core protocol
    │   ├── SPHINCS+-SHA2-128s only
    │   └── Basic finality
    └── Roadmap
        ├── 0.2.0 — Console UI
        ├── 0.3.0 — RULES marketplace
        └── 1.0.0 — Mainnet
```

---

## Key UX Patterns

### 1. The Finality Flow

```
┌─────────────────────────────────────────────────────────────────────────┐
│  Transaction #abc123                                                    │
├─────────────────────────────────────────────────────────────────────────┤
│                                                                         │
│  ○ Submitted ───○ Phase 1 ───○ Phase 2 ───● GREEN ───○ ENDORSED        │
│    10:30 AM      10:30:02     10:30:05     10:30:08    [Endorse Now]   │
│                                                                         │
│  ❖ 100.00 → inter1xyz...789                                            │
│  Fee: ❖ 0.10                                                           │
│                                                                         │
│  Swarm attestations: 7/10 (70%) → 8/10 (80%) ✓                         │
│  Confirmations: 7/10 seeing supermajority ✓                            │
│                                                                         │
└─────────────────────────────────────────────────────────────────────────┘
```

### 2. The Network Graph

Interactive D3/Canvas visualization:

- **Nodes**: Activities (size = ❖ weight)
- **Edges**: Rails (thickness = capacity, color = utilization)
- **Particles**: Value flowing (animated dots moving along edges)
- **Clusters**: Swarms (subtle grouping by color)

Controls:
- Zoom/pan
- Filter by coin type
- Highlight paths between two activities
- Time scrubber (replay historical flows)

### 3. The Watcher Earnings View

```
┌─────────────────────────────────────────────────────────────────────────┐
│  Your Watcher: inter1watcher...                                         │
├─────────────────────────────────────────────────────────────────────────┤
│                                                                         │
│  Stake: ❖ 1,000.00          Status: 🟢 Online                          │
│  Role: Non-Leader           Swarm: swarm_7a3b2c                        │
│                                                                         │
│  ┌─ This Epoch ────────────────────────────────────────────────────┐   │
│  │  Attestations signed: 1,247                                      │   │
│  │  Gossip messages forwarded: 3,891                                │   │
│  │  Spot checks passed: 42/42 (100%)                                │   │
│  │  Earnings: ❖ 0.00 (non-leaders earn privilege only)             │   │
│  └──────────────────────────────────────────────────────────────────┘   │
│                                                                         │
│  ┌─ Leader Lottery ────────────────────────────────────────────────┐   │
│  │  Current leader: inter1leader... (tenure: 3 epochs)             │   │
│  │  Your position: #4 of 10 candidates                              │   │
│  │  Next shuffle: 2h 34m                                            │   │
│  │  P(becoming leader): ~10% if current leader is removed           │   │
│  └──────────────────────────────────────────────────────────────────┘   │
│                                                                         │
│  ┌─ All-Time Stats ────────────────────────────────────────────────┐   │
│  │  Total attestations: 847,291                                     │   │
│  │  Epochs as leader: 12                                            │   │
│  │  Total earned: ❖ 42.17                                          │   │
│  │  PoCs submitted: 3 (bounties won: 2)                             │   │
│  └──────────────────────────────────────────────────────────────────┘   │
│                                                                         │
└─────────────────────────────────────────────────────────────────────────┘
```

### 4. The RULES Sandbox

```
┌─────────────────────────────────────────────────────────────────────────┐
│  RULES Sandbox                                           [Deploy] [Save]│
├───────────────────────────────────┬─────────────────────────────────────┤
│                                   │                                     │
│  // Transfer rule                 │  State:                             │
│  state.balance >= action.amount   │  {                                  │
│    && action.to.startsWith(       │    "balance": 1000,                 │
│         'inter1'                  │    "owner": "inter1abc..."         │
│       )                           │  }                                  │
│    && action.amount > 0           │                                     │
│    && action.amount <=            │  Action:                            │
│         state.balance * 0.1       │  {                                  │
│                                   │    "type": "transfer",              │
│                                   │    "amount": 50,                    │
│                                   │    "to": "inter1xyz..."             │
│                                   │  }                                  │
│                                   │                                     │
├───────────────────────────────────┴─────────────────────────────────────┤
│  Result: ✓ true                                                         │
│                                                                         │
│  Trace:                                                                 │
│    state.balance >= action.amount  →  1000 >= 50  →  true              │
│    action.to.startsWith('inter1')  →  true                             │
│    action.amount > 0               →  50 > 0  →  true                  │
│    action.amount <= state.balance * 0.1  →  50 <= 100  →  true        │
│    Final: true && true && true && true  →  true                        │
│                                                                         │
└─────────────────────────────────────────────────────────────────────────┘
```

---

## Mobile Responsive Design

The Console follows the standard Qbix pattern:
- **Desktop**: Fixed left sidebar with tabs
- **Mobile**: Hamburger menu, tabs become full-screen views

Key mobile optimizations:
- Swipe gestures for tab navigation
- Condensed graph view (list mode as alternative)
- Touch-friendly attestation approval
- Push notifications for status changes

---

## Implementation Priority

### Phase 1: Core Console (v0.2.0)
1. Overview dashboard
2. Wallet tab (send/receive)
3. Basic watcher status
4. Settings

### Phase 2: Explorer (v0.3.0)
1. Activity browser
2. Network graph visualization
3. Rail management
4. Flow animation

### Phase 3: Advanced (v0.4.0)
1. RULES editor with sandbox
2. Swarm inspector
3. Epoch timeline
4. Full documentation site

### Phase 4: Production (v1.0.0)
1. Performance optimization
2. Mobile apps (PWA first)
3. Advanced analytics
4. Third-party integrations
