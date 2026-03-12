# Unit Economics: p2p-market

Generated: 2026-03-09T23:59:06.000Z
DOT Price: $1.49

## General Costs

| Component | Unit | DOT | USD | Note |
|-----------|------|----:|----:|------|
| Native transfer | per tx | 0.001547 | $0.0023 |  |
| Storage deposit | per slot | 0.200000 | $0.2980 | refundable |
| Bulletin storage | per KB | 0.006000 | $0.0089 |  |

## P2PMarket (estimated)

| Function | Unit | DOT | USD | Category |
|----------|------|----:|----:|----------|
| createOffer | per call | 0.000012 | $0.0000 | listing |
| getOffer | per call | 0.000003 | $0.0000 | read |
| getAllOffers | per call | 0.000005 | $0.0000 | read |
| getUserOffers | per call | 0.000003 | $0.0000 | read |

> **Note:** Function costs are estimates based on expected storage writes, events, and computation. Actual costs may vary.

## Substrate Pallets

- Revive
- TransactionStorage
- Sudo
