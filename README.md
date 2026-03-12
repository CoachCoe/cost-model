# Polkadot Fee Benchmarking Tool

A TypeScript tool for benchmarking transaction fees on Polkadot Asset Hub and related parachains. Designed to help with cost modeling for dApps built on the Polkadot ecosystem.

## Features

- **Substrate Fee Estimation**: Queries `paymentInfo()` for real fee estimates on Asset Hub, People Chain, and Bulletin Chain
- **Variable Payload Testing**: Tests `system.remark` with different payload sizes (100B to 50KB) to understand data storage costs
- **XCM Cross-Chain Fees**: Estimates costs for teleporting and reserve-transferring assets between chains
- **EVM Gas Estimation**: Connects to Asset Hub EVM RPC to get live gas prices
- **Storage Deposit Tracking**: Captures `depositPerByte` and `depositPerItem` from pallet-revive (working capital requirements)
- **Contract Deployment Costs**: Estimates deployment gas based on bytecode size
- **Function Call Costs**: Heuristic-based estimates for smart contract function calls
- **Multi-Price Scenarios**: Outputs costs at $1.50, $3, $5, and $8 DOT prices

## Installation

```bash
npm install
```

## Usage

```bash
npm start
```

The tool will:
1. Fetch live DOT price from CoinGecko
2. Connect to Paseo testnet chains (Asset Hub, People, Bulletin)
3. Query chain constants (existential deposit, storage deposits, block time)
4. Estimate fees for common extrinsics including XCM operations
5. Connect to EVM RPC for gas price
6. Estimate contract deployment and function call costs
7. Output results to console and CSV files
8. Generate comprehensive markdown report for cost modeling

## Output Files

All outputs are written to the `output/` directory:

| File | Description |
|------|-------------|
| `cost_model_report.md` | **Comprehensive report for cost modeling with Claude** |
| `substrate_fees.csv` | All Substrate extrinsic fee estimates |
| `evm_deployments.csv` | Contract deployment cost estimates |
| `evm_function_calls.csv` | Function call gas estimates |
| `constants.csv` | Chain constants (ED, deposits, block time) |
| `pallets.csv` | Available pallets per chain |
| `summary.json` | Benchmark metadata |

## Data Captured

### Substrate Operations
- **Transfers**: `balances.transferKeepAlive`, `balances.transferAllowDeath`
- **Data Storage**: `system.remark` at various payload sizes (9B to 50KB)
- **Batch Operations**: `utility.batch`, `utility.batchAll`
- **Governance**: `multisig.asMulti`, `proxy.proxy`
- **Assets**: `assets.transfer`, `assets.create`, `assets.mint`
- **NFTs**: `nfts.create`
- **Identity**: `identity.setIdentity` (People Chain)

### XCM Cross-Chain Operations
- `polkadotXcm.send` - Raw XCM message
- `polkadotXcm.limitedTeleportAssets` - Teleport to relay chain
- `polkadotXcm.limitedReserveTransferAssets` - Reserve transfer to sibling parachains

### EVM (pallet-revive) Data
- Live gas price from previewnet
- Contract deployment costs (based on bytecode size)
- Function call gas estimates (heuristic-based)
- **Storage deposits** (working capital, refundable):
  - `depositPerByte` - DOT locked per byte of storage
  - `depositPerItem` - DOT locked per storage slot

### Chain Constants
- Existential deposit (minimum account balance)
- Block time
- Storage deposit rates
- Available pallets

## How Estimates Are Calculated

### Substrate Fees (Real RPC Queries)

All Substrate fee estimates use the `paymentInfo()` RPC call, which returns the **actual fee** that would be charged for a transaction:

```typescript
const tx = api.tx.balances.transferKeepAlive(recipient, amount);
const info = await tx.paymentInfo(sender);
const feeInPlanck = info.partialFee; // Actual fee
```

**Fee Formula:**
```
Total Fee = base_fee + (length_fee × transaction_bytes) + (weight_fee × execution_weight)
```

**Unit Conversion:**
- 1 DOT = 10^10 planck
- Fees are queried in planck, converted to DOT, then to USD using live CoinGecko price

**Test Transactions Used:**
- `balances.transferKeepAlive(Alice, 1 DOT)` - Standard transfer
- `system.remark(payload)` - Data storage at 9B, 100B, 1KB, 10KB, 50KB
- `utility.batch([remark, remark])` - Batch of 2 and 5 calls
- `polkadotXcm.limitedTeleportAssets(...)` - XCM with V4 versioned locations

### Chain Constants (Real RPC Queries)

Constants are queried directly from the runtime:

```typescript
const ed = api.consts.balances.existentialDeposit;      // Minimum account balance
const dpb = api.consts.revive.depositPerByte;           // Storage deposit per byte
const dpi = api.consts.revive.depositPerItem;           // Storage deposit per slot
const blockTime = api.consts.timestamp.minimumPeriod * 2; // Block time in ms
```

### EVM Gas Price (Real RPC Query)

Gas price is queried from the live EVM RPC:

```typescript
const client = createPublicClient({ transport: http(rpcUrl) });
const gasPrice = await client.getGasPrice(); // Returns wei
```

**RPC Priority:**
1. `https://previewnet.substrate.dev/eth-rpc` (primary)
2. `https://paseo-asset-hub-eth-rpc.polkadot.io` (fallback)
3. 1 gwei estimate (last resort)

**Unit Conversion:**
- 1 DOT = 10^18 wei on Asset Hub EVM
- Gas cost = gasUsed × gasPrice (in wei), converted to DOT

### Contract Deployment (Heuristic + Bytecode Size)

Deployment gas is estimated from compiled bytecode:

```typescript
const artifact = JSON.parse(fs.readFileSync(contractPath));
const bytecodeSize = (artifact.bytecode.length - 2) / 2; // Hex to bytes, minus 0x

const deploymentGas = 21000    // Base transaction
                    + 32000    // Contract creation overhead
                    + (200 × bytecodeSize);  // Per-byte deployment cost
```

**Where bytecode comes from:**
- Hardhat compilation artifacts at `artifacts/contracts/Contract.sol/Contract.json`
- The `bytecode` field contains the deployment bytecode (constructor + runtime)

### Function Call Gas (Heuristic Estimates)

Function gas is estimated based on typical EVM execution patterns:

| Operation | Gas Cost | Notes |
|-----------|----------|-------|
| Base transaction | 21,000 | Every transaction |
| SSTORE (new slot) | ~20,000 | Writing to empty storage |
| SSTORE (update) | ~5,000 | Updating existing storage |
| SLOAD | ~2,100 | Reading storage |
| Event emission | ~375 + 375/topic + 8/byte | Logging |
| Calldata | 16/non-zero, 4/zero byte | Input data |
| Memory expansion | Quadratic | Large arrays |

**Example Calculation - `createOffer`:**
```
Base tx:           21,000
Offer struct write: 20,000 (new slot)
Array push:         20,000 (userOffers mapping)
Counter increment:   5,000 (update)
Event emission:     ~4,000 (OfferCreated with 3 indexed params)
Validation logic:  ~10,000 (conditionals, memory)
Buffer:            ~40,000 (safety margin)
─────────────────────────
Total:            ~120,000 gas
```

Estimates are configured per-function in `CONFIG.contracts[].functions`:

```typescript
{
  name: 'createOffer',
  description: 'Create a new P2P offer listing',
  category: 'listing',
  gasEstimate: 120000,  // Based on analysis above
}
```

### Storage Deposits (Real RPC Queries)

Storage deposits are **working capital** separate from gas fees. Queried from pallet-revive:

```typescript
const depositPerByte = api.consts.revive.depositPerByte;  // ~0.00001 DOT
const depositPerItem = api.consts.revive.depositPerItem;  // ~0.2 DOT
```

**Calculation:**
```
Storage Deposit = (num_slots × depositPerItem) + (total_bytes × depositPerByte)
```

**Example - Marketplace contract with 50 active listings:**
```
50 Item structs × 0.2 DOT        = 10.0 DOT
50 × 256 bytes × 0.00001 DOT     =  0.128 DOT
Purchase mappings (est. 20)      =  4.0 DOT
─────────────────────────────────────────────
Working capital required:        ~14.1 DOT (refundable)
```

### XCM Fees (Real RPC Queries)

XCM operation fees are estimated using `paymentInfo()` with properly formatted XCM messages:

```typescript
// Teleport to relay chain
const dest = { V4: { parents: 1, interior: 'Here' } };
const beneficiary = { V4: { parents: 0, interior: { X1: [{ AccountId32: { ... } }] } } };
const assets = { V4: [{ id: { parents: 1, interior: 'Here' }, fun: { Fungible: amount } }] };

const tx = api.tx.polkadotXcm.limitedTeleportAssets(dest, beneficiary, assets, 0, 'Unlimited');
const fee = await tx.paymentInfo(sender);
```

**Important:** These fees are for the **sending chain only**. The receiving chain may charge additional execution fees.

### Price Scenarios

All costs are calculated at multiple DOT price points:
- $1.50 (bear market)
- $3.00 (moderate)
- $5.00 (current baseline)
- $8.00 (bull market)

Plus the live price from CoinGecko for real-time estimates.

## Contracts Benchmarked

### P2PMarket
Simple peer-to-peer offer registry for cash-to-crypto exchange.
- **Source**: `/Users/shawncoe/Documents/dev/p2p-market`
- **Key functions**: createOffer, getOffer, getAllOffers, getUserOffers

### Marketplace
Full marketplace with escrow, disputes, and batch operations.
- **Source**: `/Users/shawncoe/Documents/dev/mark3t`
- **Key functions**: registerShop, batchManageItems, purchaseItems, raiseDispute, confirmDelivery, claimDisputeResolution

### MockMobRule
Dispute resolution contract (mock for MobRule pallet).
- **Source**: `/Users/shawncoe/Documents/dev/mark3t`
- **Key functions**: createDispute, addCounterEvidence, resolveCase, getVerdict

## Configuration

Edit `src/index.ts` to modify:
- `CONFIG.chains` - RPC endpoints for Substrate chains
- `CONFIG.evmRpcEndpoints` - EVM RPC endpoints (previewnet, paseo)
- `CONFIG.contracts` - Contract artifacts and function definitions
- `CONFIG.payloadSizes` - Payload sizes to test for system.remark

## Adding New Contracts

1. Add artifact path to `CONFIG.contracts`
2. Define functions with heuristic gas estimates:

```typescript
{
  name: 'MyContract',
  path: '/path/to/artifacts/MyContract.json',
  functions: [
    {
      name: 'myFunction',
      description: 'Does something',
      category: 'action',
      gasEstimate: 100000, // Based on storage writes, events, etc.
    },
  ],
}
```

## Networks

| Network | Type | RPC |
|---------|------|-----|
| Asset Hub Paseo | Substrate | `wss://sys.ibp.network/asset-hub-paseo` |
| People Paseo | Substrate | `wss://people-paseo.rpc.amforc.com` |
| Bulletin | Substrate | `wss://bulletin.dotspark.app` |
| Previewnet EVM | EVM | `https://previewnet.substrate.dev/eth-rpc` |

## Known Limitations

- **Bulletin Chain**: `paymentInfo()` fails - uses custom fee model (likely free for authorized relayers)
- **EVM Function Calls**: Heuristic estimates only - no deployed contracts available for live measurement
- **XCM Fees**: Captures sending chain fees only - receiving chain may charge additional execution fees
- **Testnet Data**: All estimates from Paseo testnet - mainnet fees may vary

## Unit Economics Analyzer

In addition to benchmarking, this tool includes a repo analyzer that generates unit economics for detected contracts:

```bash
npm run analyze /path/to/repo
```

### Key Insight: Complexity ≠ Cost

A critical finding from our analysis is that **product complexity does not correlate with transaction cost**. Here's why:

| Cost Component | Per-Unit Cost | Impact |
|----------------|---------------|--------|
| Contract calls (EVM gas) | ~0.000005-0.00002 DOT | **Negligible** |
| Native transfers | ~0.0015 DOT | Moderate |
| Bulletin storage | ~0.006 DOT/KB | **Dominant** |
| Storage deposits | ~0.2 DOT/slot | Working capital (refundable) |

**Real-world comparison:**

| Product | Contract Calls | Native Transfers | Net Cost |
|---------|----------------|------------------|----------|
| P2PMarket (simple) | 2 calls | 1 transfer | 0.0076 DOT |
| Mark3t (complex) | 6 calls | 0 transfers | 0.0061 DOT |

Despite Mark3t having 3x more contract calls, it costs **less** because:
1. Contract calls are extremely cheap (~0.00001 DOT each)
2. P2PMarket uses a separate native transfer for settlement (~0.0015 DOT)
3. Bulletin storage dominates both (~79-99% of total cost)

**What actually drives cost:**
- **Bulletin storage** - Storing metadata on-chain is the biggest cost
- **Native transfers** - More expensive than contract calls
- **Storage deposits** - Working capital requirement (but refundable)
- **Contract complexity** - Almost irrelevant to cost

### Lifecycle Cost Analysis

The analyzer shows complete transaction lifecycles with category breakdowns:

```
P2PMARKET: CREATE → COMPLETE → RATE
------------------------------------------------------------
createOffer                      0.000012    $0.0000  gas
Bulletin metadata (~1KB)         0.006000    $0.0090  storage
Storage deposit                  0.200000    $0.3000  locked
Native transfer (settlement)     0.001547    $0.0023  gas
Storage deposit refund          -0.200000   -$0.3000  returned
rateSeller                       0.000007    $0.0000  feedback
------------------------------------------------------------
NET COST                         0.007566 $   0.0113

BREAKDOWN BY CATEGORY
Contracts (EVM gas)          0.000019    $0.0000  0.3%
Bulletin (storage)           0.006000    $0.0090  79.3%
Native transfers             0.001547    $0.0023  20.4%
```

## Using with Claude

The `output/cost_model_report.md` file is designed to be fed directly to Claude for cost modeling. It includes:
- All fee data in markdown tables
- Price scenario matrices
- Methodology explanations
- Available pallets for reference

## License

MIT
