# 🚂 Rails: Push-Based Value Transfer

Rails are pre-configured channels for value flow in Intercloud.

## Why Rails?

Intercloud is **push-based**, not pull-based. This is a fundamental design choice:

| Pull-Based (Blockchain) | Push-Based (Intercloud) |
|-------------------------|-------------------------|
| Anyone can send you tokens | You configure who can reach you |
| Instant billion-dollar transfers | Rate-limited, continuous flows |
| Flash loan attacks possible | Anomalous spikes prevented |
| Security is uniform | Security scales with rail capacity |

You can't just move a billion dollars in 10 seconds. Large transfers require setup.

## Rail Configuration

A rail defines:

```json
{
  "id": "rail-001",
  "source": "stream-alice",
  "destination": "stream-bob",
  "currency": "INTER",
  "rate_limit": {
    "amount": 10000,
    "period": "hour"
  },
  "cooldown": 300,
  "min_attestation": "green",
  "stake": 50000
}
```

### Parameters

| Parameter | Description |
|-----------|-------------|
| `source` | Origin stream |
| `destination` | Destination stream |
| `currency` | Currency type (INTER, community currency, etc.) |
| `rate_limit` | Maximum flow per period |
| `cooldown` | Minimum seconds between transfers |
| `min_attestation` | Required finality level (yellow/green) |
| `stake` | INTER staked for this rail's security |

## Rate Limiting

Rails enforce **continuous, healthy flows**:

```
Maximum flow = rate_limit.amount per rate_limit.period
```

Examples:
- `10,000 INTER/hour` — steady business operations
- `1,000,000 INTER/day` — institutional settlement
- `100 INTER/minute` — retail payments

### Why This Matters

1. **No flash crashes** — Can't dump a billion tokens in one block
2. **Anomaly detection** — Unusual patterns are visible
3. **Proportional security** — High-capacity rails stake more, get larger swarms
4. **Economic friction** — Setting up rails costs time and stake

## Rail Staking

Rail capacity is proportional to stake:

```
Swarm size = max(35, c × √(rail.stake))
```

A rail configured for $1B/day needs proportionally more stake than one for $1K/day. The stake:
- Determines swarm size (security level)
- Is slashed if the rail is used for fraud
- Creates economic commitment to the channel

## Multi-Hop Rails

Rails can chain:

```
Alice → Exchange → Bob
```

Each hop is a separate rail with its own rate limit. The effective rate is the minimum across hops.

## Rail Lifecycle

1. **Proposal** — Source proposes rail to destination
2. **Acceptance** — Destination accepts (or rejects)
3. **Staking** — Required stake is locked
4. **Active** — Transfers flow within limits
5. **Cooldown** — Optional pause before closing
6. **Closed** — Stake returned (minus any slashing)

## Example: Business-to-Business

```json
{
  "source": "acme-corp",
  "destination": "supplier-inc",
  "rate_limit": {"amount": 50000, "period": "day"},
  "cooldown": 3600,
  "min_attestation": "green",
  "stake": 100000,
  "metadata": {
    "purpose": "inventory payments",
    "contract_ref": "PO-2024-001"
  }
}
```

## Example: Retail Point-of-Sale

```json
{
  "source": "customer-wallet",
  "destination": "coffee-shop",
  "rate_limit": {"amount": 500, "period": "day"},
  "cooldown": 0,
  "min_attestation": "yellow",
  "stake": 100
}
```

Low stake, accepts Yellow finality, small rate limit — appropriate for coffee purchases.

## Rail Fees

Rails pay fees proportional to their capacity:

```
Fee = 0.001 × rate_limit × period_in_seconds
```

Paid in Safebux. Higher capacity rails pay more, reflecting the infrastructure they consume.

## Comparison with Lightning Network

| Aspect | Lightning Network | Intercloud Rails |
|--------|-------------------|------------------|
| Channel funding | Lock BTC on-chain | Stake INTER |
| Routing | Multi-hop with fees | Multi-hop with rate limits |
| Capacity | Per-channel liquidity | Per-rail rate limit |
| Failure mode | Channel force-close | Rail cooldown + re-open |
| Privacy | Onion routing | Hash-only integrity layer |

Rails are simpler: no routing puzzles, no HTLC timeouts, no on-chain fallback.
