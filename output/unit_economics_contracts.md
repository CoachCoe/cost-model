# Unit Economics: contracts

Generated: 2026-03-10T01:02:08.698Z
DOT Price: $1.50

## General Costs

| Component | Unit | DOT | USD | Note |
|-----------|------|----:|----:|------|
| Native transfer | per tx | 0.001547 | $0.0023 |  |
| Storage deposit | per slot | 0.200000 | $0.3000 | refundable |

## P2PMarket (estimated)

| Function | Unit | DOT | USD | Category |
|----------|------|----:|----:|----------|
| createOffer | per call | 0.000012 | $0.0000 | listing |
| getOffer | per call | 0.000003 | $0.0000 | read |
| getAllOffers | per call | 0.000005 | $0.0000 | read |
| getUserOffers | per call | 0.000003 | $0.0000 | read |

## Lifecycle Costs

### P2PMarket: Create → Complete → Rate

| Step | DOT | USD | Note |
|------|----:|----:|------|
| createOffer | 0.000012 | $0.0000 | gas |
| Bulletin metadata (~1KB) | 0.006000 | $0.0090 | storage |
| Storage deposit | 0.200000 | $0.3000 | locked |
| Native transfer (settlement) | 0.001547 | $0.0023 | gas |
| Storage deposit refund | -0.200000 | -$0.3000 | returned |
| rateSeller | 0.000007 | $0.0000 | feedback |
| **NET COST** | **0.007566** | **$0.0113** | |

#### Breakdown by Category

| Category | DOT | USD | % |
|----------|----:|----:|--:|
| Contracts (EVM gas) | 0.000019 | $0.0000 | 0.3% |
| Bulletin (storage) | 0.006000 | $0.0090 | 79.3% |
| Native transfers | 0.001547 | $0.0023 | 20.4% |

### P2PMarket: First Offer (New User)

| Step | DOT | USD | Note |
|------|----:|----:|------|
| mapAccount (one-time) | 0.000850 | $0.0013 | new user |
| createOffer | 0.000012 | $0.0000 | gas |
| Bulletin metadata (~1KB) | 0.006000 | $0.0090 | storage |
| Storage deposit | 0.200000 | $0.3000 | locked |
| Native transfer (settlement) | 0.001547 | $0.0023 | gas |
| Storage deposit refund | -0.200000 | -$0.3000 | returned |
| rateSeller | 0.000007 | $0.0000 | feedback |
| **NET COST** | **0.008416** | **$0.0126** | |

#### Breakdown by Category

| Category | DOT | USD | % |
|----------|----:|----:|--:|
| Contracts (EVM gas) | 0.000019 | $0.0000 | 0.2% |
| Bulletin (storage) | 0.006000 | $0.0090 | 71.3% |
| Native transfers | 0.002397 | $0.0036 | 28.5% |


> **Note:** Function costs are estimates based on expected storage writes, events, and computation. Actual costs may vary.
