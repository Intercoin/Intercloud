# Intercloud Academic Materials

## Papers

### intercloud-full-ieee.tex / .pdf
Comprehensive original paper (IEEE format, ~75KB source).
- Rejected from DISC 2026 and FC 2027
- Full treatment: Ripple Identifiers, ZK Extension, Junior Nodes, Vesting, Local Coins, Dot-Product Security, Privacy layers

### intercloud-v2-lipics.tex
Condensed rewrite (LIPIcs format, ~50KB source).
- "Ministry of Truth" framing
- Credit card analogy / user endorsement
- Perfect Storm Theorem
- Safebux tokenomics (0.1% anti-spam fee)
- LEAN proofs in appendix

## LEAN 4 Proofs

The `lean4/` directory contains machine-verified proofs of core theorems.

Build: `cd lean4 && lake build`

### Verified Properties
- Zero-Sum Transfer
- Swarm Security (Hoepman's bound, ~35 watchers)
- Supermajorities Overlap
- Conflict Detection → PoC
- Perfect Storm structure
- Transitive Accountability / Knowledge Chains
- Self-Healing at epoch boundaries
- Fee structure (conflict = both fail)
- Power-of-2 exact change
- Security tracks √value
