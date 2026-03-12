# Cost Model Report: Polkadot Asset Hub dApps

Generated: 2026-03-10
DOT Price: $1.51

## Executive Summary

| Product | Description | Net Cost per Transaction |
|---------|-------------|--------------------------|
| **P2PMarket** | Simple P2P offer registry | 0.0076 DOT (~$0.01) |
| **Mark3t** | Full marketplace with escrow | 0.186 DOT (~$0.28) |

**Key Finding:** Bulletin storage dominates costs (99%+). Contract complexity is irrelevant to cost.

---

## Why Complexity Does Not Equal Cost

| Component | Per-Unit Cost | Impact |
|-----------|---------------|--------|
| Bulletin storage | ~0.006 DOT/KB | **Dominant (99%+)** |
| Native transfers | ~0.0015 DOT | Moderate |
| Contract calls (EVM) | ~0.00001 DOT | **Negligible (<1%)** |
| Storage deposits | ~0.2 DOT/slot | Working capital (refundable) |

---

## P2PMarket: Cost Analysis

### Lifecycle: Create -> Complete -> Rate

| Step | DOT | USD | Note |
|------|----:|----:|------|
| createOffer | 0.000012 | $0.0000 | gas |
| Bulletin metadata (~1KB) | 0.006000 | $0.0091 | storage |
| Storage deposit | 0.200000 | $0.3020 | locked |
| Native transfer (settlement) | 0.001547 | $0.0023 | gas |
| Storage deposit refund | -0.200000 | -$0.3020 | returned |
| rateSeller | 0.000007 | $0.0000 | feedback |
| **NET COST** | **0.007566** | **$0.0114** | |

### Breakdown by Category

| Category | DOT | % |
|----------|----:|--:|
| Contracts (EVM gas) | 0.000019 | 0.3% |
| Bulletin (storage) | 0.006000 | 79.3% |
| Native transfers | 0.001547 | 20.4% |

### First Offer (New User)

New users pay additional 0.00085 DOT for `mapAccount` (one-time).

| Lifecycle | Net Cost |
|-----------|----------|
| Returning user | 0.0076 DOT ($0.01) |
| New user | 0.0084 DOT ($0.01) |

---

## Mark3t: Cost Analysis

### Assumptions
- 1 image per listing (items have quantity > 1)
- 30KB per image (compressed WebP)
- Image compression **required** (currently not implemented)

### Lifecycle: List -> Purchase -> Ship -> Confirm -> Rate

| Step | DOT | USD | Note |
|------|----:|----:|------|
| batchManageItems (1 item) | 0.000015 | $0.0000 | seller |
| Bulletin metadata (~1KB) | 0.006000 | $0.0091 | storage |
| Bulletin image (1 x 30KB) | 0.180000 | $0.2718 | storage |
| Storage deposit | 0.200000 | $0.3020 | locked |
| purchaseItems (1 item) | 0.000018 | $0.0000 | buyer |
| markAsShipped | 0.000005 | $0.0000 | seller |
| confirmDelivery | 0.000006 | $0.0000 | buyer |
| releaseFunds | 0.000008 | $0.0000 | settlement |
| Storage deposit refund | -0.200000 | -$0.3020 | returned |
| rateSeller | 0.000007 | $0.0000 | feedback |
| **NET COST** | **0.186059** | **$0.2809** | |

### Breakdown by Category

| Category | DOT | % |
|----------|----:|--:|
| Contracts (EVM gas) | 0.000060 | 0.0% |
| Bulletin (storage) | 0.186000 | 100.0% |

### Unit Costs - All Functions

| Function | Category | DOT |
|----------|----------|----:|
| registerShop | onboarding | 0.000008 |
| batchManageItems (1 item) | listing | 0.000015 |
| batchManageItems (5 items) | listing | 0.000050 |
| batchManageItems (20 items) | listing | 0.000180 |
| purchaseItems (1 item) | purchase | 0.000018 |
| purchaseItems (3 items) | purchase | 0.000035 |
| updateItem | listing | 0.000010 |
| updateItemSupply | listing | 0.000006 |
| markAsShipped | fulfillment | 0.000005 |
| confirmDelivery | settlement | 0.000006 |
| releaseFunds | settlement | 0.000008 |
| rateSeller | feedback | 0.000007 |
| raiseDispute | dispute | 0.000015 |
| claimDisputeResolution | settlement | 0.000012 |

---

## Comparison

| Product | Contract Calls | Bulletin Storage | Net Cost |
|---------|----------------|------------------|----------|
| P2PMarket | 2 | 1KB metadata | 0.0076 DOT ($0.01) |
| Mark3t | 6 | 1KB + 30KB image | 0.186 DOT ($0.28) |

Mark3t is ~25x more expensive due to image storage on bulletin.

---

## Critical: Image Compression Required

Mark3t currently has **no image compression**. Users can upload raw images up to 10MB each.

| User Behavior | Avg Size | 1 Image | Cost |
|---------------|----------|---------|------|
| With compression (target) | 30KB | 30KB | $0.28 |
| Phone photo (typical) | 2MB | 2MB | $18.12 |
| Max allowed | 10MB | 10MB | $90.60 |

**Action Required:** Add client-side image compression (800px max, WebP q75) before production.

---

## Working Capital Requirements

Storage deposits are locked while data exists on-chain but fully refundable.

| Active Listings | Deposit Required |
|-----------------|------------------|
| 10 | 2.0 DOT ($3.02) |
| 50 | 10.0 DOT ($15.10) |
| 100 | 20.0 DOT ($30.20) |
| 500 | 100.0 DOT ($151.00) |

---

## Assumptions and Estimates

| Item | Value | Source |
|------|-------|--------|
| Bulletin storage | 0.006 DOT/KB | Working estimate (similar to Asset Hub system.remark) |
| EVM gas costs | Heuristic | Based on storage writes, events, computation |
| Image size (compressed) | 30KB | Target with WebP q75 compression |
| Images per listing | 1 | Items have quantity > 1 |
| DOT price | $1.51 | CoinGecko live |

> **Note:** Bulletin storage rate is a working estimate based on comparable Substrate chain costs. Actual rate may vary.

---

## Price Sensitivity

| DOT Price | P2PMarket | Mark3t |
|-----------|-----------|--------|
| $1.50 | $0.01 | $0.28 |
| $3.00 | $0.02 | $0.56 |
| $5.00 | $0.04 | $0.93 |
| $8.00 | $0.06 | $1.49 |

---

*Generated by Polkadot Cost Model Analyzer*
