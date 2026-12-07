# ⛅️ Intercloud

**Beyond Blockchain.** Move value around the world faster, cheaper, privately, and securely.

Intercloud is a push-based, post-quantum consensus protocol that scales security with value, resolves ambiguities at the edge, and runs as a free public service on existing infrastructure.

---

## 📑 Table of Contents

- [🌍 Why Intercloud?](#-why-intercloud)
- [🔐 Post-Quantum by Default](#-post-quantum-by-default)
- [🎯 Benefits](#-benefits)
- [🚦 Three-Colour Finality](#-three-colour-finality)
- [💰 Fee Model: Anti-Spam, Not Profit](#-fee-model-anti-spam-not-profit)
- [🚂 Push-Based Rails](#-push-based-rails)
- [🔗 IPLD Integration](#-ipld-integration)
- [🏗️ Build On Intercloud](#️-build-on-intercloud)
- [📐 Formal Verification](#-formal-verification)
- [📂 Documentation](#-documentation)
- [🚀 Quick Start](#-quick-start)
- [🌐 Safecloud Integration](#-safecloud-integration)

---

## 🌍 Why Intercloud?

Blockchains were a breakthrough, but they came with fundamental trade-offs:

| Problem | Blockchain | Intercloud |
|---------|------------|------------|
| **Throughput** | Every validator processes every transaction (Bitcoin: ~7 TPS, Ethereum: ~30 TPS) | O(1) per transaction — swarms of ~35 watchers, not global consensus |
| **Privacy** | Every transaction on a public ledger; chain analysis de-anonymises users | Watchers see only hashes — no amounts, no counterparties, no transaction graph |
| **Finality** | Probabilistic; a longer chain could always emerge | Deterministic Green state with two-phase supermajority |
| **Proportionality** | A $1 and $1B transaction get the same security | Security scales with √(value staked) — high-value streams get larger swarms |
| **Cryptography** | ECDSA/secp256k1 — vulnerable to quantum computers | SPHINCS+-SHA2-128s — post-quantum secure by default |

**Intercloud is not a blockchain.** There is no global ledger. No mining. No proof-of-work energy waste. No chain to sync. Each stream is an independent state machine observed by its own randomly-assigned watcher swarm.

---

## 🔐 Post-Quantum by Default

The quantum threat is no longer theoretical:

> **"Immediately accelerate"** — The [NSA urged national security system operators](https://www.networkworld.com/article/4256431/nsa-urges-immediate-post-quantum-shift-after-ai-labs-report-cryptography-breakthroughs-2.html) to begin post-quantum migration in December 2024, citing "recent discoveries disclosed by frontier AI companies" affecting current cryptographic systems.

> NIST finalized post-quantum standards [FIPS 203, 204, and 205](https://www.nsa.gov/Press-Room/Press-Releases-Statements/Press-Release-View/Article/3498776/post-quantum-cryptography-cisa-nist-and-nsa-recommend-how-to-prepare-now/) in August 2024. The CNSA 2.0 timeline aims for all national security systems to be quantum-resistant by 2035.

**Adversaries are already harvesting encrypted data to decrypt later.** Every Bitcoin transaction, every Ethereum signature, every blockchain in production today uses cryptography that quantum computers will break.

Intercloud uses **SPHINCS+-SHA2-128s** — a hash-based signature scheme from NIST's post-quantum portfolio. No elliptic curves. No RSA. No "harvest now, decrypt later" vulnerability.

---

## 🎯 Benefits

### Ambiguities Stay Local

Blockchains aggregate every dispute into a global arbitration. A double-spend attempt in Tokyo and a double-spend attempt in New York both go to the same global consensus. This is a **Ministry of Truth** — a single authority deciding what happened everywhere.

Intercloud keeps ambiguities local:
- Each recipient independently decides finality based on stream colour
- A Yellow stream in Tokyo doesn't affect a Green stream in New York
- No global court for every $5 transaction

### Security Proportional to Value

Why deploy an armoured convoy for a $10 transfer?

```
Swarm size = max(35, c × √(INTER staked))
```

- Base security: ~35 watchers (Hoepman's lower bound for s=30)
- Higher stake → larger swarm → more attestors required → higher cost to corrupt
- A $1M stream gets proportionally more protection than a $100 stream

### Chilling-Effect Consensus

Watchers don't vote between competing hashes. They attest to the **absence of conflicting evidence**:

> "I have seen hash H for stream S at epoch E, and I have seen no Proof of Corruption."

Any two conflicting signatures from the same watcher form a self-certifying **Proof of Corruption (PoC)**. The chilling effect: rational watchers never equivocate, because getting caught is automatic and permanent.

---

## 🚦 Three-Colour Finality

| Colour | Meaning | Action |
|--------|---------|--------|
| 🟢 **Green** | Supermajority seeing supermajority, no PoC detected | Finalized — safe to accept |
| 🟡 **Yellow** | Transaction in progress | Recipient chooses: wait or accept risk |
| 🔴 **Red** | Corruption detected in swarm | Wait for epoch shuffle (~15 min) |

**You decide your finality threshold.** A coffee shop accepts Yellow immediately. A house sale waits for Green. No global process adjudicates your choice.

---

## 💰 Fee Model: Anti-Spam, Not Profit

Intercloud is a **free public service**.

| Aspect | Bitcoin | Intercloud |
|--------|---------|------------|
| **Fee purpose** | Pay miners to secure the network | 0.1% anti-spam rate limiting |
| **Fee currency** | BTC | Safebux (Safecloud infrastructure token) |
| **Watcher compensation** | N/A — miners earn block rewards | None — watchers already run Safecloud Drops |

Watchers run [Safecloud](https://github.com/Safebots/Safecloud) storage infrastructure 24/7. Adding consensus duties costs marginal CPU. The 0.1% Safebux fee prevents spam; it's not a wage.

**Three-token separation:**

| Token | Role |
|-------|------|
| **Safebux** | Infrastructure payments (storage + consensus) |
| **ITR** | Acquire INTER (the reserve currency) |
| **INTER** | SDR-like reserve backing community currencies |

---

## 🚂 Push-Based Rails

Intercloud is **push-based**, not pull-based. You can't just move a billion dollars in 10 seconds.

**Rails** are pre-configured channels that define:
- Maximum flow rate (e.g., $10,000/hour)
- Authorised counterparties
- Required attestation levels
- Cool-down periods

This is intentional:
- Large transfers require setup, not just a signature
- Rate limits prevent flash crashes and anomalous spikes
- Continuous, healthy flows — not sudden billion-dollar movements
- Each rail is paid for proportional to its capacity

A $1B transfer isn't blocked — it flows through a rail configured for that capacity, with proportional security and fees.

See [docs/RAILS.md](docs/RAILS.md) for the full specification.

---

## 🔗 IPLD Integration

Intercloud's "last hash of a stream" can BE a content-addressed identifier (CID) from [IPLD (InterPlanetary Linked Data)](https://github.com/ipld/specs).

**What this means:**
- Proof of storage and proof of observation collapse into one operation
- Any IPLD-compatible system can serve as Intercloud's data layer
- Watchers attest to CIDs without seeing the content

**Compatible systems:**
- [IPFS](https://ipfs.io/) — The original content-addressed filesystem
- [Filecoin](https://filecoin.io/) — Incentivised IPFS storage
- [Safecloud](https://github.com/Safebots/Safecloud) — Safebots' storage layer (recommended)
- Any system producing IPLD CIDs

Intercloud doesn't require any specific storage backend. Use Safecloud for tight integration, or bring your own IPLD-compatible layer.

---

## 🏗️ Build On Intercloud

Intercloud is **open-source infrastructure** for community currencies:

### Anyone Can Join
- No permission needed to run a watcher
- No token presale required to participate
- Stake-weighted swarm assignment via VRF

### Community Currencies
- Launch your own currency backed by INTER reserves
- Define emission, retirement, and exchange rate rules
- Full privacy — only you and your counterparty see amounts

### Smart Contracts via Rules
Streams have deterministic **Rules** programs (SafeScript) that govern state transitions:

```
WHEN action == "transfer"
REQUIRE sender.balance >= params.amount
REQUIRE recipient IN stream.authorised
EFFECT sender.balance -= params.amount
EFFECT recipient.balance += params.amount
```

See [docs/RULES.md](docs/RULES.md) for the SafeScript specification.

---

## 📐 Formal Verification

Unlike most blockchain whitepapers, Intercloud's core theorems are **machine-verified in LEAN 4**:

| Theorem | What It Proves |
|---------|----------------|
| Zero-Sum Transfer | Total INTER is conserved across transfers |
| Swarm Security | ~35 watchers suffice for Hoepman's bound (s=30) |
| Supermajorities Overlap | Two ⅔ supermajorities must share at least one node |
| Perfect Storm | Disagreement requires swarm compromise AND client eclipse |
| Transitive Accountability | Knowledge chains prevent deniability |
| Self-Healing | Epoch shuffle clears corruption |
| Conflict Resolution | Both conflicting transactions fail; fees still paid |

See [academic/lean4/](academic/lean4/) for the full proofs. Build with `lake build`.

**This is not "trust us" security.** The proofs are public, machine-checked, and reproducible.

---

## 📂 Documentation

| Document | Description |
|----------|-------------|
| [docs/RULES.md](docs/RULES.md) | SafeScript rule language specification |
| [docs/RAILS.md](docs/RAILS.md) | Rail configuration and rate limiting |
| [docs/EPOCHS.md](docs/EPOCHS.md) | Epoch timing, VRF seeding, swarm rotation |
| [docs/PRIVACY.md](docs/PRIVACY.md) | Hash-only integrity layer, data layer separation |
| [docs/ATTACKS.md](docs/ATTACKS.md) | Attack analysis and mitigations |
| [academic/PAPERS.md](academic/PAPERS.md) | Academic papers (IEEE + LIPIcs formats) |

Web documentation: [web/docs/](web/docs/)

---

## 🚀 Quick Start

```bash
# Clone and install
git clone https://github.com/intercoin/intercloud
cd intercloud
npm install

# Run tests
npm test

# Start local devnet (10 watchers, 30s epochs)
npm run devnet

# In another terminal
intercloud activity create --name my-ledger --rail basic-ledger
```

See [web/docs/quickstart.html](web/docs/quickstart.html) for the full guide.

---

## 🌐 Safecloud Integration

[Safecloud](https://github.com/Safebots/Safecloud) is the recommended storage layer for Intercloud:

- **Drops** — Storage nodes that also serve as Intercloud watchers
- **Jets** — Edge caches for fast retrieval
- **Safebux** — Unified infrastructure token for storage and consensus

When you run a Safecloud Drop, you're automatically eligible to be an Intercloud watcher. Consensus is a byproduct of running 24/7 storage infrastructure.

**The same cryptographic primitive** — attesting to a hash — serves both proof of storage and proof of observation. This is why Intercloud consensus is effectively free: the infrastructure already exists.

---

## 📄 License

MIT

---

**Intercloud: Edge-resolved consensus for decentralised economies.**
