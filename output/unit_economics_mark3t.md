# Unit Economics: mark3t

Generated: 2026-03-10T02:32:55.186Z
DOT Price: $1.51

## General Costs

| Component | Unit | DOT | USD | Note |
|-----------|------|----:|----:|------|
| Native transfer | per tx | 0.001547 | $0.0023 |  |
| Storage deposit | per slot | 0.200000 | $0.3020 | refundable |
| Bulletin storage | per KB | 0.006000 | $0.0091 |  |

## Marketplace (estimated)

| Function | Unit | DOT | USD | Category |
|----------|------|----:|----:|----------|
| registerShop | per call | 0.000008 | $0.0000 | onboarding |
| batchManageItems (1 item) | per call | 0.000015 | $0.0000 | listing |
| batchManageItems (5 items) | per call | 0.000050 | $0.0001 | listing |
| batchManageItems (20 items) | per call | 0.000180 | $0.0003 | listing |
| purchaseItems (1 item) | per call | 0.000018 | $0.0000 | purchase |
| purchaseItems (3 items) | per call | 0.000035 | $0.0001 | purchase |
| confirmDelivery | per call | 0.000006 | $0.0000 | settlement |
| raiseDispute | per call | 0.000015 | $0.0000 | dispute |
| claimDisputeResolution | per call | 0.000012 | $0.0000 | settlement |
| getItem | per call | 0.000003 | $0.0000 | read |
| getActiveItems (10) | per call | 0.000006 | $0.0000 | read |
| getPurchase | per call | 0.000003 | $0.0000 | read |

## MockMobRule (estimated)

| Function | Unit | DOT | USD | Category |
|----------|------|----:|----:|----------|
| createDispute | per call | 0.000010 | $0.0000 | dispute |
| addCounterEvidence | per call | 0.000006 | $0.0000 | dispute |
| resolveCase | per call | 0.000005 | $0.0000 | dispute |
| getVerdict | per call | 0.000002 | $0.0000 | read |
| getCase | per call | 0.000003 | $0.0000 | read |

## Lifecycle Costs

### Marketplace: List → Purchase → Ship → Confirm → Rate

| Step | DOT | USD | Note |
|------|----:|----:|------|
| batchManageItems (1 item) | 0.000015 | $0.0000 | seller |
| Bulletin metadata (~1KB) | 0.006000 | $0.0091 | storage |
| Bulletin image (1 × 30KB) | 0.180000 | $0.2718 | storage |
| Storage deposit | 0.200000 | $0.3020 | locked |
| purchaseItems (1 item) | 0.000018 | $0.0000 | buyer |
| markAsShipped | 0.000005 | $0.0000 | seller |
| confirmDelivery | 0.000006 | $0.0000 | buyer |
| releaseFunds | 0.000008 | $0.0000 | settlement |
| Storage deposit refund | -0.200000 | -$0.3020 | returned |
| rateSeller | 0.000007 | $0.0000 | feedback |
| **NET COST** | **0.186059** | **$0.2809** | |

#### Breakdown by Category

| Category | DOT | USD | % |
|----------|----:|----:|--:|
| Contracts (EVM gas) | 0.000060 | $0.0001 | 0.0% |
| Bulletin (storage) | 0.186000 | $0.2809 | 100.0% |


> **Note:** Function costs are estimates based on expected storage writes, events, and computation. Actual costs may vary.

## Substrate Pallets

- TransactionStorage
- Sudo
