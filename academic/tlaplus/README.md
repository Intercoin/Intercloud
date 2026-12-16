# Intercloud TLA+ Specifications

Model-checking specifications for the Intercloud finality protocol.

These specs bridge the gap between:
- **Lean 4 proofs** (`../lean4/`) — mathematical properties (supermajority overlap, bonding curve, etc.)
- **Jest test suite** (`../../test/scenarios/`) — 462 scenario tests covering specific attack vectors

TLA+ fills the middle: exhaustive state-space exploration of concurrent protocol behavior,
checking every reachable state under message reordering, crash, and Byzantine faults.

## Specifications

| File | What it models | Key invariants |
|------|---------------|----------------|
| `IntercloudFinality.tla` | Two-phase BFT voting with N watchers, Byzantine faults, equivocation detection | No conflicting Green certificates; PoC forces Red; ejected watchers cannot vote |
| `EpochTransition.tla` | Epoch lifecycle, evidence carry-over, recovery after coin stuck ≥2 epochs | No double finalization; evidence persists; recovery requires 2 epochs; late endorsement rejected |
| `CoordinatorRecovery.tla` | Coordinator crash/restart with SQLite WAL journal | Certificates never lost after crash; no duplicates; attestations survive; quorum required |

## Running with TLC

Install TLA+ tools: https://github.com/tlaplus/tlaplus/releases

```bash
# Check IntercloudFinality (4 watchers, 1 faulty, 2 proposals, 2 epochs)
java -jar tla2tools.jar -config IntercloudFinality.cfg IntercloudFinality.tla

# Check EpochTransition (6 watchers, 2 activities, 3 epochs)
java -jar tla2tools.jar -config EpochTransition.cfg EpochTransition.tla

# Check CoordinatorRecovery (4 watchers, 1 proposal, 2 crashes)
java -jar tla2tools.jar -config CoordinatorRecovery.cfg CoordinatorRecovery.tla
```

## Configuration

Each `.cfg` file defines a small model for fast checking. To explore deeper:

- Increase `MaxEpochs` / `MaxCrashes` for longer runs
- Add more watchers/proposals (exponentially more states)
- Add more `Faulty` watchers (up to floor(n/3)-1)

The default configs are sized to complete in under a minute on a modern machine.

## Coverage matrix

| Property | Lean proof | TLA+ spec | Jest test |
|----------|-----------|-----------|-----------|
| Supermajority overlap | `supermajoritiesOverlap` | `NoConflictingGreen` | `quorum.test.js` |
| PoC → Red | — | `PoCForcesRed` | `finality.test.js` |
| No double finalization | — | `NoDoubleFinalisation` | `epoch-handoff.test.js` |
| Evidence persists | — | `EvidencePersists` | `knowledge-verification.test.js` |
| Recovery after 2 epochs | — | `RecoveryRequiresTwoEpochs` | `shuffle-recovery.test.js` |
| Certificates survive crash | — | `CertificatesNeverLost` | `persistence.test.js` |
| No duplicate certificates | — | `NoDuplicateCertificates` | `persistence.test.js` |
| Bonding curve non-negative | `bondingCurveNonNeg` | — | `exchange-rates.test.js` |
| Mint preserves rate | `mintPreservesRate` | — | `minting-burning.test.js` |
| UBI supply bounded | `ubiTotalSupplyBounded` | — | `exchange-rates.test.js` |
