# ⏱️ Epochs and Swarm Rotation

Epochs are Intercloud's heartbeat — the rhythm of swarm assignment, rotation, and self-healing.

## Epoch Basics

| Parameter | Default | Description |
|-----------|---------|-------------|
| Duration | ~15 minutes | Time between swarm shuffles |
| Seed | VRF output | Unpredictable random value |
| Announcement | 1 minute before | Watchers learn their assignments |

## The Epoch Lifecycle

```
┌─────────────────────────────────────────────────────────┐
│                      EPOCH N                            │
├─────────────────────────────────────────────────────────┤
│  [0:00] Seed committed (from previous epoch's VRF)      │
│  [0:00] Swarm assignments computed and announced        │
│  [0:01] Watchers begin serving their assigned streams   │
│  [0:01-14:00] Normal operation: attestations, finality  │
│  [14:00] Next epoch's seed generated via VRF            │
│  [14:00] Next epoch's assignments computed              │
│  [15:00] EPOCH N+1 begins                               │
└─────────────────────────────────────────────────────────┘
```

## VRF-Based Swarm Assignment

Each epoch, a Verifiable Random Function (VRF) assigns watchers to streams:

```
Assignment = VRF(epoch_seed, stream_id, watcher_pool)
```

### Properties

1. **Unpredictable** — No one knows assignments before the seed is committed
2. **Verifiable** — Anyone can check that assignments are correct
3. **Deterministic** — Same seed always produces same assignments
4. **No self-selection** — Watchers cannot choose their streams

### Why This Matters

- **No collusion setup** — Attackers can't pre-arrange to be on the same swarm
- **Swarm rotation** — Coalitions dissolve at epoch boundaries
- **Fresh start** — Red streams get new swarms automatically

## Epoch Seed Generation

The seed for epoch N+1 is generated during epoch N:

```
seed_{N+1} = VRF(seed_N, contributions_from_watchers)
```

Multiple watchers contribute randomness. As long as one contributor is honest, the seed is unpredictable.

## Self-Healing at Epoch Boundaries

Epochs enable automatic recovery:

| Problem | Resolution |
|---------|------------|
| Red stream (swarm corrupted) | Fresh swarm assigned |
| Corrupt watcher | Removed from pool via PoC |
| Coalition formed | Dissolved by random reassignment |
| Stale leader | New leader elected |

A stream that's Red at the end of epoch N gets a fresh, randomly-drawn swarm in epoch N+1. No manual intervention needed.

## Epoch Parameters

### Duration Trade-offs

| Shorter Epochs | Longer Epochs |
|----------------|---------------|
| Faster self-healing | Less coordination overhead |
| More frequent seed generation | More time for finality |
| Higher churn | More stable swarms |

The ~15-minute default balances these concerns.

### Minimum Epoch

Epochs cannot be shorter than the time needed for:
1. Seed distribution
2. Swarm assignment computation
3. At least one round of attestations

Practical minimum: ~5 minutes.

## Epoch Number

The epoch number is a monotonically increasing counter:

```
epoch_number = floor(unix_timestamp / epoch_duration)
```

All attestations include the epoch number. An attestation from epoch N is invalid in epoch N+1.

## Cross-Epoch Consistency

Streams maintain consistency across epochs:

1. **State persists** — The last Green hash carries forward
2. **Pending transactions** — Yellow transactions continue with new swarm
3. **Rails** — Rate limit counters may reset or carry (configurable)

## Testnet vs Mainnet

| Parameter | Testnet | Mainnet |
|-----------|---------|---------|
| Epoch duration | 30 seconds | ~15 minutes |
| Seed contributors | 10 | 100+ |
| Swarm size (base) | 10 | 35 |

Shorter epochs on testnet enable fast iteration.

## Synchronisation

Watchers don't need perfect clock sync:

- Epochs are defined by block height, not wall clock
- 1-minute announcement window provides buffer
- Attestations include epoch number for disambiguation

Network time protocol (NTP) sync to within a few seconds is sufficient.
