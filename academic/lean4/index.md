# Intercloud formal proofs

Lean 4 theorems verified by the Lean type checker. Source: [Basic.lean](Intercloud/Basic.lean) · [Economics.lean](Intercloud/Economics.lean)

**31 theorems** · **2 source files** · ✓ All verified

---

## Zero-sum transfers

**`zeroSumTransfer`** — Moving Intercoin from one stream to another doesn't create or destroy any. The sender's loss equals the recipient's gain, so the total across both is unchanged. *(Basic.lean)*

**`intercoinNonNegative`** — A stream's Intercoin balance can never go negative. The transfer function requires the sender to have at least the amount being sent. *(Basic.lean)*

## Swarm security

**`supermajoritiesOverlap`** — Any two groups that each contain at least ⅔ of the swarm must share at least one member. This is the foundation of BFT safety: two conflicting decisions can't both reach quorum. *(Basic.lean)*

**`supermajoritiesOverlap`** *(strengthened, 5.4)* — Uses `floor(2n/3) + 1`. The old `ceil(2n/3)` was unsafe when *n* is divisible by 3 — two non-overlapping sets of size 24 can exist in a 36-member swarm. The floor-plus-one formula guarantees `s1 + s2 > n` for all *n* ≥ 4. *(Economics.lean)*

**`overlapAtLeastOne`** *(5.4)* — Any two quorums of size `floor(2n/3) + 1` share at least one member. Under the BFT assumption (< ⅓ corrupt), this shared member is honest. *(Economics.lean)*

**`vrfDeterministic`** — The same seed and watcher ID always produce the same swarm assignment. A watcher can't reroll to get a different swarm. *(Basic.lean)*

**`honestSupermajorityExists`** — If fewer than ⅓ of members are adversarial, the remaining honest members are enough to form a supermajority. *(Basic.lean)*

## Conflict detection

**`conflictingFormsPoC`** — Two attestations from the same watcher, for the same stream and epoch, with different hashes, constitute a valid Proof of Corruption. The PoC object carries proofs of same-watcher, same-stream, same-epoch, and different-hash. *(Basic.lean)*

## Finality (Green / Yellow / Red)

**`pocForcesRed`** — If a Proof of Corruption has been detected, the stream is Red regardless of how many attestations it has. PoC always overrides. *(Basic.lean)*

**`noPocNotRed`** — Without a PoC, a stream is never Red. It's either Yellow (waiting for attestations) or Green (two-phase finality achieved). *(Basic.lean)*

## The perfect storm

**`noDisagreementIfBothFalse`** — If the swarm is not compromised and clients are not eclipsed, no disagreement is possible. Both conditions must hold for an attack to succeed. *(Basic.lean)*

**`perfectStormRequiresBoth`** — A successful attack requires both a compromised swarm and eclipsed clients simultaneously. If either defense holds, the system is safe. *(Basic.lean)*

## Accountability

**`transitiveKnowledge`** — Knowledge propagates through gossip chains. If Alice includes Bob's attestation, and Bob included Carol's, then Alice's chain proves she was aware of Carol's view. *(Basic.lean)*

**`inconsistentChainsAreFraud`** — Two knowledge chains from the same watcher that claim the same state hash but carry different provenance links are evidence of fraud. Someone in the chain lied. *(Basic.lean)*

**`signedReceiptCreatesLiability`** *(5.4)* — Once a watcher signs a receipt for an observation, they can't deny having received it. The signed receipt is permanent evidence. *(Economics.lean)*

**`liarListAppendOnly`** *(5.4)* — The List of Liars only grows. Entries can be added but never removed — a watcher caught lying stays on the list permanently. *(Economics.lean)*

## Self-healing

**`swarmSelfHeals`** — Ejecting corrupt members doesn't break the swarm as long as fewer than ⅓ were corrupt. The remaining honest members can still reach consensus. *(Basic.lean)*

**`electionDeterministic`** — Leader election is deterministic given the VRF seed. If a leader is ejected, the same seed always selects the same replacement. *(Basic.lean)*

**`epochClearsCorruption`** — An epoch shuffle resets the finality state. A stream that was Red in one epoch starts Yellow in the next with a fresh swarm — corruption doesn't carry over. *(Basic.lean)*

## Fees and conflict

**`conflictMeansBothFail`** — When two conflicting transactions are detected, both are rejected. Neither side benefits from a double-spend attempt. *(Basic.lean)*

**`noFreeSpam`** — Fees are collected at submission, before finality. Even if a transaction is later rejected (for conflict or any other reason), the fee is kept. Spamming the network always costs. *(Basic.lean)*

**`zeroSumTransfers`** *(5.4)* — The total across all balances is preserved when coins move from sender to recipient and fee collector. No value is created or destroyed. *(Economics.lean)*

## Economics (5.4)

**`ubiTotalSupplyBounded`** — Total UBI issuance never exceeds the cap (1 billion tokens). The smooth exponential decay function approaches but never reaches the ceiling. *(Economics.lean)*

**`ubiIssuanceMonotonic`** — Once tokens are issued, they can't be un-issued. The total issuance at time *t*₁ is always ≤ the total at any later time *t*₂. *(Economics.lean)*

**`bondingCurveNonNeg`** — The exchange rate (reserves ÷ supply) is always non-negative. No community coin can have a negative price. *(Economics.lean)*

**`mintPreservesRate`** — Minting new coins with proportional backing preserves the exchange rate. If you add 10% more coins with 10% more reserves, the rate stays the same. *(Economics.lean)*

**`implicitStakeGrowth`** — A watcher's implicit stake (their INTER balance) grows with tenure via UBI. Longer service means a larger balance at risk if they're caught cheating — the penalty for misbehavior increases over time without any explicit staking mechanism. *(Economics.lean)*

**`pocBurnsAll`** — A Proof of Corruption burns the watcher's entire INTER balance. The penalty equals however much they've accumulated — longer tenure, bigger loss. *(Economics.lean)*

## Denominations

**`exactChange`** — Any amount can be represented exactly using power-of-2 denomination coins. This is the binary representation theorem applied to the coin system. *(Basic.lean)*

**`minSwarmSize`** — The swarm size formula always returns at least 35 members, the minimum from Hoepman's bound for the target security parameter. *(Basic.lean)*

---

Each theorem is mechanically checked by the Lean 4 type checker. "Verified" means the proof term type-checks — the statement is a logical consequence of the definitions above it. The proofs use Mathlib tactics where needed. Run `lake build` from this directory to re-verify.
