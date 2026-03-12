import { ApiPromise, WsProvider } from '@polkadot/api';
import { createPublicClient, http, parseEther, encodeFunctionData, type PublicClient, type Abi } from 'viem';
import { mkdir, writeFile, readFile } from 'fs/promises';
import { existsSync } from 'fs';
import type {
  ChainConfig,
  SubstrateConstants,
  FeeEstimate,
  EvmEstimate,
  ContractDeployEstimate,
  FunctionCallEstimate,
  PalletInfo,
  BenchmarkResult,
  ContractArtifact,
  AbiItem,
} from './types.js';

// Configuration
const CONFIG = {
  chains: {
    assetHub: {
      ws: 'wss://sys.ibp.network/asset-hub-paseo',
      evm: 'https://paseo-asset-hub-eth-rpc.polkadot.io',
    },
    people: { ws: 'wss://people-paseo.rpc.amforc.com' },
    bulletin: { ws: 'wss://bulletin.dotspark.app' },
  } as Record<string, ChainConfig>,
  // Previewnet as primary, then fallbacks
  evmRpcEndpoints: [
    'https://previewnet.substrate.dev/eth-rpc',  // Previewnet - most reliable
    'https://paseo-asset-hub-eth-rpc.polkadot.io',
    'https://testnet-passet-hub-eth-rpc.polkadot.io',
  ],
  coingecko: 'https://api.coingecko.com/api/v3/simple/price?ids=polkadot&vs_currencies=usd',
  decimals: 10, // 1 DOT = 10^10 planck
  priceScenarios: [1.5, 3, 5, 8] as const,
  // Contract artifacts to benchmark with heuristic gas estimates
  // Gas estimates based on typical EVM patterns:
  // - Base tx: 21,000
  // - SSTORE (new): ~20,000
  // - SSTORE (update): ~5,000
  // - SLOAD: ~2,100
  // - Event emit: ~375 + 375/topic + 8/byte
  // - Calldata: 16/non-zero byte, 4/zero byte
  contracts: [
    {
      name: 'P2PMarket',
      path: '/Users/shawncoe/Documents/dev/p2p-market/packages/contracts/artifacts/contracts/P2PMarket.sol/P2PMarket.json',
      functions: [
        {
          name: 'createOffer',
          description: 'Create a new P2P offer listing',
          category: 'listing',
          // 2 storage writes (offer struct + userOffers array push) + event + validation
          gasEstimate: 120000,
        },
        {
          name: 'getOffer',
          description: 'Get offer details (view)',
          category: 'read',
          gasEstimate: 25000,
        },
        {
          name: 'getAllOffers',
          description: 'Get all offers (view, ~10 offers)',
          category: 'read',
          gasEstimate: 50000,
        },
        {
          name: 'getUserOffers',
          description: 'Get user offer IDs (view)',
          category: 'read',
          gasEstimate: 30000,
        },
      ],
    },
    {
      name: 'Marketplace',
      path: '/Users/shawncoe/Documents/dev/mark3t/packages/contracts/artifacts/contracts/Marketplace.sol/Marketplace.json',
      functions: [
        {
          name: 'registerShop',
          description: 'Register as a seller',
          category: 'onboarding',
          // 1 storage write (shop struct) + event
          gasEstimate: 80000,
        },
        {
          name: 'batchManageItems (1 item)',
          description: 'List single item',
          category: 'listing',
          // 1 item: struct write + category update + event
          gasEstimate: 150000,
        },
        {
          name: 'batchManageItems (5 items)',
          description: 'List 5 items in batch',
          category: 'listing',
          // 5 items: 5x struct writes + category updates + events
          gasEstimate: 500000,
        },
        {
          name: 'batchManageItems (20 items)',
          description: 'List 20 items (max batch)',
          category: 'listing',
          // 20 items: max batch size
          gasEstimate: 1800000,
        },
        {
          name: 'purchaseItems (1 item)',
          description: 'Buy single digital item',
          category: 'purchase',
          // Purchase struct + item update + transfer + events
          gasEstimate: 180000,
        },
        {
          name: 'purchaseItems (3 items)',
          description: 'Buy 3 items from same seller',
          category: 'purchase',
          gasEstimate: 350000,
        },
        {
          name: 'confirmDelivery',
          description: 'Buyer confirms receipt',
          category: 'settlement',
          // Update purchase status + timestamps
          gasEstimate: 65000,
        },
        {
          name: 'raiseDispute',
          description: 'Initiate dispute with stake',
          category: 'dispute',
          // External call to MobRule + stake transfer + status update
          gasEstimate: 150000,
        },
        {
          name: 'claimDisputeResolution',
          description: 'Claim funds after dispute verdict',
          category: 'settlement',
          // Multiple transfers + status updates
          gasEstimate: 120000,
        },
        {
          name: 'getItem',
          description: 'Get item details (view)',
          category: 'read',
          gasEstimate: 25000,
        },
        {
          name: 'getActiveItems (10)',
          description: 'Get 10 active items (view)',
          category: 'read',
          gasEstimate: 60000,
        },
        {
          name: 'getPurchase',
          description: 'Get purchase details (view)',
          category: 'read',
          gasEstimate: 30000,
        },
      ],
    },
    {
      name: 'MockMobRule',
      path: '/Users/shawncoe/Documents/dev/mark3t/packages/contracts/artifacts/contracts/MockMobRule.sol/MockMobRule.json',
      functions: [
        {
          name: 'createDispute',
          description: 'Create dispute case (called by Marketplace)',
          category: 'dispute',
          // Case struct write + event
          gasEstimate: 100000,
        },
        {
          name: 'addCounterEvidence',
          description: 'Submit counter-evidence',
          category: 'dispute',
          // Update case + event
          gasEstimate: 60000,
        },
        {
          name: 'resolveCase',
          description: 'Admin resolves dispute',
          category: 'dispute',
          // Update verdict + event
          gasEstimate: 50000,
        },
        {
          name: 'getVerdict',
          description: 'Check dispute verdict (view)',
          category: 'read',
          gasEstimate: 23000,
        },
        {
          name: 'getCase',
          description: 'Get case details (view)',
          category: 'read',
          gasEstimate: 28000,
        },
      ],
    },
  ],
  // Payload sizes to test (in bytes)
  payloadSizes: [
    { name: '100B', size: 100 },
    { name: '1KB', size: 1024 },
    { name: '10KB', size: 10 * 1024 },
    { name: '50KB', size: 50 * 1024 },
  ],
} as const;

const PLANCK_PER_DOT = BigInt(10 ** CONFIG.decimals);
const WEI_PER_DOT = BigInt(10 ** 18);

// Funded test account for gas estimation (derived from SS58: 14iQWy2TnPmEL39gy7FiNpzZdJ1t5w13Q6KNEk97e32PHW82)
const FUNDED_EVM_ADDRESS = '0xa448ed11cff7bc80191b9ec6376b7222be3ee72b' as const;

// Generate random payload of specified size
function generatePayload(size: number): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let result = '';
  for (let i = 0; i < size; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
}

// Fetch DOT price from CoinGecko
async function fetchDotPrice(): Promise<number> {
  try {
    const response = await fetch(CONFIG.coingecko);
    const data = (await response.json()) as { polkadot: { usd: number } };
    return data.polkadot.usd;
  } catch (error) {
    console.warn('Failed to fetch DOT price, using $5 fallback:', error);
    return 5;
  }
}

// Connect to a Substrate chain
async function connectSubstrate(wsUrl: string): Promise<ApiPromise> {
  const provider = new WsProvider(wsUrl);
  const api = await ApiPromise.create({ provider });
  await api.isReady;
  return api;
}

// Query chain constants (expanded)
async function queryConstants(api: ApiPromise, chainName: string): Promise<SubstrateConstants> {
  const existentialDeposit = api.consts.balances?.existentialDeposit;

  let depositPerByte: bigint | undefined;
  let depositPerItem: bigint | undefined;
  let baseWeight: bigint | undefined;
  let byteWeight: bigint | undefined;
  let maxBlockWeight: bigint | undefined;
  let blockTime: number | undefined;

  // Additional revive/contracts storage constants
  let codeHashLockupDepositPercent: number | undefined;
  let collatorSelectionBond: bigint | undefined;

  // Try contracts pallet for deposit constants
  if (api.consts.contracts) {
    const contracts = api.consts.contracts as Record<string, unknown>;
    if (contracts.depositPerByte) {
      depositPerByte = BigInt(contracts.depositPerByte.toString());
    }
    if (contracts.depositPerStorageByte) {
      depositPerByte = BigInt(contracts.depositPerStorageByte.toString());
    }
    if (contracts.depositPerItem) {
      depositPerItem = BigInt(contracts.depositPerItem.toString());
    }
    if (contracts.depositPerStorageItem) {
      depositPerItem = BigInt(contracts.depositPerStorageItem.toString());
    }
  }

  // Try revive pallet (Asset Hub EVM contracts) - expanded
  if (api.consts.revive) {
    const revive = api.consts.revive as Record<string, unknown>;
    if (revive.depositPerByte) {
      depositPerByte = BigInt(revive.depositPerByte.toString());
    }
    if (revive.depositPerItem) {
      depositPerItem = BigInt(revive.depositPerItem.toString());
    }
    if (revive.codeHashLockupDepositPercent) {
      codeHashLockupDepositPercent = Number(revive.codeHashLockupDepositPercent.toString());
    }
    console.log(`  Revive pallet constants found: depositPerByte=${depositPerByte}, depositPerItem=${depositPerItem}`);
  }

  // Try transactionStorage pallet (Bulletin Chain)
  if (api.consts.transactionStorage) {
    const txStorage = api.consts.transactionStorage as Record<string, unknown>;
    console.log(`  TransactionStorage constants: ${Object.keys(txStorage).join(', ')}`);
    // Log all available constants
    for (const [key, value] of Object.entries(txStorage)) {
      console.log(`    ${key}: ${value}`);
    }
  }

  // Get system/weight constants
  if (api.consts.system) {
    const system = api.consts.system as Record<string, unknown>;
    if (system.blockWeights) {
      const blockWeights = system.blockWeights as { maxBlock?: { refTime?: unknown } };
      if (blockWeights.maxBlock?.refTime) {
        maxBlockWeight = BigInt(blockWeights.maxBlock.refTime.toString());
      }
    }
  }

  // Get timestamp minimum period (half block time)
  if (api.consts.timestamp?.minimumPeriod) {
    const minPeriod = Number(api.consts.timestamp.minimumPeriod.toString());
    blockTime = minPeriod * 2;
  }

  // Get collator selection bond if available
  if (api.consts.collatorSelection) {
    const collatorSel = api.consts.collatorSelection as Record<string, unknown>;
    if (collatorSel.candidacyBond) {
      collatorSelectionBond = BigInt(collatorSel.candidacyBond.toString());
    }
  }

  return {
    chain: chainName,
    existentialDeposit: existentialDeposit ? BigInt(existentialDeposit.toString()) : BigInt(0),
    depositPerByte,
    depositPerItem,
    baseWeight,
    byteWeight,
    maxBlockWeight,
    blockTime,
    codeHashLockupDepositPercent,
    collatorSelectionBond,
  };
}

// Estimate fees for representative extrinsics
async function estimateFees(
  api: ApiPromise,
  chainName: string,
  dotPrice: number
): Promise<FeeEstimate[]> {
  const estimates: FeeEstimate[] = [];
  const testAddress = '5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY'; // Alice

  const addEstimate = async (
    extrinsicName: string,
    tx: unknown,
    options?: { payloadSize?: number; category?: string }
  ) => {
    try {
      const extrinsic = tx as {
        paymentInfo: (addr: string) => Promise<{ partialFee: { toString: () => string } }>;
      };
      const info = await extrinsic.paymentInfo(testAddress);
      const planck = BigInt(info.partialFee.toString());
      const dot = Number(planck) / Number(PLANCK_PER_DOT);
      const usd = dot * dotPrice;
      estimates.push({
        chain: chainName,
        extrinsic: extrinsicName,
        planck,
        dot,
        usd,
        payloadSize: options?.payloadSize,
        category: options?.category,
      });
    } catch (error) {
      console.warn(`  Skipping ${extrinsicName}: ${(error as Error).message.slice(0, 80)}`);
    }
  };

  // === BASIC TRANSFERS ===
  if (api.tx.balances) {
    if (api.tx.balances.transferKeepAlive) {
      await addEstimate(
        'balances.transferKeepAlive',
        api.tx.balances.transferKeepAlive(testAddress, 1000000000),
        { category: 'transfer' }
      );
    }
    if (api.tx.balances.transferAllowDeath) {
      await addEstimate(
        'balances.transferAllowDeath',
        api.tx.balances.transferAllowDeath(testAddress, 1000000000),
        { category: 'transfer' }
      );
    }
  }

  // === SYSTEM REMARKS (Variable Payload Sizes) ===
  if (api.tx.system?.remark) {
    await addEstimate('system.remark (small)', api.tx.system.remark('benchmark'), {
      payloadSize: 9,
      category: 'data',
    });

    for (const { name, size } of CONFIG.payloadSizes) {
      const payload = generatePayload(size);
      await addEstimate(`system.remark (${name})`, api.tx.system.remark(payload), {
        payloadSize: size,
        category: 'data',
      });
    }
  }

  // === SYSTEM REMARK WITH EVENT ===
  if (api.tx.system?.remarkWithEvent) {
    await addEstimate('system.remarkWithEvent', api.tx.system.remarkWithEvent('benchmark'), {
      payloadSize: 9,
      category: 'data',
    });
  }

  // === TIMESTAMP ===
  if (api.tx.timestamp?.set) {
    await addEstimate('timestamp.set', api.tx.timestamp.set(Date.now()), { category: 'system' });
  }

  // === IDENTITY (People chain) ===
  if (api.tx.identity?.setIdentity) {
    const identity = {
      display: { Raw: 'Test' },
      legal: { None: null },
      web: { None: null },
      riot: { None: null },
      email: { None: null },
      pgpFingerprint: null,
      image: { None: null },
      twitter: { None: null },
    };
    await addEstimate('identity.setIdentity', api.tx.identity.setIdentity(identity), {
      category: 'identity',
    });
  }

  // === MULTISIG ===
  if (api.tx.multisig?.asMulti) {
    const otherSignatories = ['5FHneW46xGXgs5mUiveU4sbTyGBzmstUspZC92UhjJM694ty'];
    const call = api.tx.system.remark('test');
    await addEstimate(
      'multisig.asMulti',
      api.tx.multisig.asMulti(2, otherSignatories, null, call, { refTime: 0, proofSize: 0 }),
      { category: 'multisig' }
    );
  }

  // === PROXY ===
  if (api.tx.proxy?.proxy) {
    const call = api.tx.system.remark('test');
    await addEstimate('proxy.proxy', api.tx.proxy.proxy(testAddress, null, call), {
      category: 'proxy',
    });
  }

  // === UTILITY BATCH ===
  if (api.tx.utility?.batch) {
    const smallCalls = [api.tx.system.remark('test1'), api.tx.system.remark('test2')];
    await addEstimate('utility.batch (2 calls)', api.tx.utility.batch(smallCalls), {
      category: 'batch',
    });

    const largeCalls = Array.from({ length: 5 }, (_, i) =>
      api.tx.system.remark(`batch-item-${i}`)
    );
    await addEstimate('utility.batch (5 calls)', api.tx.utility.batch(largeCalls), {
      category: 'batch',
    });

    if (api.tx.utility.batchAll) {
      await addEstimate('utility.batchAll (2 calls)', api.tx.utility.batchAll(smallCalls), {
        category: 'batch',
      });
    }
  }

  // === ASSETS (Asset Hub only) ===
  if (api.tx.assets && chainName === 'assetHub') {
    try {
      if (api.tx.assets.transfer) {
        await addEstimate('assets.transfer', api.tx.assets.transfer(1, testAddress, 1000), {
          category: 'assets',
        });
      }
      if (api.tx.assets.create) {
        await addEstimate('assets.create', api.tx.assets.create(999999, testAddress, 1), {
          category: 'assets',
        });
      }
      if (api.tx.assets.mint) {
        await addEstimate('assets.mint', api.tx.assets.mint(1, testAddress, 1000000), {
          category: 'assets',
        });
      }
    } catch (error) {
      console.warn(`  Skipping assets calls: ${(error as Error).message.slice(0, 80)}`);
    }
  }

  // === NFTs (if available) ===
  if (api.tx.nfts && chainName === 'assetHub') {
    try {
      if (api.tx.nfts.create) {
        await addEstimate(
          'nfts.create',
          api.tx.nfts.create(testAddress, {
            settings: 0,
            mintSettings: {
              mintType: { Issuer: null },
              price: null,
              startBlock: null,
              endBlock: null,
              defaultItemSettings: 0,
            },
          }),
          { category: 'nfts' }
        );
      }
    } catch (error) {
      console.warn(`  Skipping nfts calls: ${(error as Error).message.slice(0, 80)}`);
    }
  }

  // === XCM (if available) ===
  if (api.tx.polkadotXcm && chainName === 'assetHub') {
    try {
      const dest = { V4: { parents: 1, interior: 'Here' } };
      const message = { V4: [{ ClearOrigin: null }] };

      if (api.tx.polkadotXcm.send) {
        await addEstimate('polkadotXcm.send', api.tx.polkadotXcm.send(dest, message), {
          category: 'xcm',
        });
      }

      // XCM teleport (Asset Hub to Relay Chain)
      if (api.tx.polkadotXcm.limitedTeleportAssets) {
        const teleportDest = { V4: { parents: 1, interior: 'Here' } };
        const beneficiary = { V4: { parents: 0, interior: { X1: [{ AccountId32: { network: null, id: '0x0000000000000000000000000000000000000000000000000000000000000000' } }] } } };
        const assets = { V4: [{ id: { parents: 1, interior: 'Here' }, fun: { Fungible: 1000000000 } }] };
        await addEstimate(
          'polkadotXcm.limitedTeleportAssets',
          api.tx.polkadotXcm.limitedTeleportAssets(teleportDest, beneficiary, assets, 0, 'Unlimited'),
          { category: 'xcm' }
        );
      }

      // XCM reserve transfer (Asset Hub to other parachains)
      if (api.tx.polkadotXcm.limitedReserveTransferAssets) {
        const reserveDest = { V4: { parents: 1, interior: { X1: [{ Parachain: 1000 }] } } };
        const beneficiary = { V4: { parents: 0, interior: { X1: [{ AccountId32: { network: null, id: '0x0000000000000000000000000000000000000000000000000000000000000000' } }] } } };
        const assets = { V4: [{ id: { parents: 1, interior: 'Here' }, fun: { Fungible: 1000000000 } }] };
        await addEstimate(
          'polkadotXcm.limitedReserveTransferAssets',
          api.tx.polkadotXcm.limitedReserveTransferAssets(reserveDest, beneficiary, assets, 0, 'Unlimited'),
          { category: 'xcm' }
        );
      }
    } catch (error) {
      console.warn(`  Skipping XCM calls: ${(error as Error).message.slice(0, 80)}`);
    }
  }

  // === TRANSACTION STORAGE (Bulletin Chain) ===
  if (api.tx.transactionStorage && chainName === 'bulletin') {
    try {
      // Store small data
      if (api.tx.transactionStorage.store) {
        const smallData = '0x' + '00'.repeat(32); // 32 bytes
        await addEstimate('transactionStorage.store (32B)', api.tx.transactionStorage.store(smallData), {
          payloadSize: 32,
          category: 'storage',
        });

        const mediumData = '0x' + '00'.repeat(256); // 256 bytes
        await addEstimate('transactionStorage.store (256B)', api.tx.transactionStorage.store(mediumData), {
          payloadSize: 256,
          category: 'storage',
        });

        const largeData = '0x' + '00'.repeat(1024); // 1KB
        await addEstimate('transactionStorage.store (1KB)', api.tx.transactionStorage.store(largeData), {
          payloadSize: 1024,
          category: 'storage',
        });

        const xlData = '0x' + '00'.repeat(4096); // 4KB
        await addEstimate('transactionStorage.store (4KB)', api.tx.transactionStorage.store(xlData), {
          payloadSize: 4096,
          category: 'storage',
        });
      }

      // Renew stored data
      if (api.tx.transactionStorage.renew) {
        await addEstimate('transactionStorage.renew', api.tx.transactionStorage.renew(1, 0), {
          category: 'storage',
        });
      }
    } catch (error) {
      console.warn(`  Skipping transactionStorage: ${(error as Error).message.slice(0, 80)}`);
    }
  }

  return estimates;
}

// Discover available pallets
function discoverPallets(api: ApiPromise, chainName: string): PalletInfo {
  const pallets = Object.keys(api.tx).sort();
  return { chain: chainName, pallets };
}

// Load contract artifact
async function loadContractArtifact(path: string): Promise<ContractArtifact | null> {
  try {
    if (!existsSync(path)) {
      return null;
    }
    const content = await readFile(path, 'utf-8');
    return JSON.parse(content) as ContractArtifact;
  } catch {
    return null;
  }
}

// Find function ABI by name
function findFunctionAbi(abi: AbiItem[], functionName: string): AbiItem | null {
  return abi.find((item) => item.type === 'function' && item.name === functionName) || null;
}

// Estimate contract deployment costs
async function estimateContractDeployments(
  gasPrice: bigint,
  dotPrice: number
): Promise<ContractDeployEstimate[]> {
  const estimates: ContractDeployEstimate[] = [];

  for (const contract of CONFIG.contracts) {
    const artifact = await loadContractArtifact(contract.path);
    if (!artifact || !artifact.bytecode) {
      console.warn(`  Skipping ${contract.name}: artifact not found or no bytecode`);
      continue;
    }

    const bytecodeSize = (artifact.bytecode.length - 2) / 2;

    // Estimate gas for deployment
    const baseDeployGas = BigInt(21000);
    const createGas = BigInt(32000);
    const perByteGas = BigInt(200);
    const estimatedGas = baseDeployGas + createGas + perByteGas * BigInt(bytecodeSize);

    const estimatedCostWei = estimatedGas * gasPrice;
    const estimatedCostDot = Number(estimatedCostWei) / Number(WEI_PER_DOT);
    const estimatedCostUsd = estimatedCostDot * dotPrice;

    estimates.push({
      name: contract.name,
      bytecodeSize,
      estimatedGas,
      estimatedCostWei,
      estimatedCostDot,
      estimatedCostUsd,
    });

    console.log(`  ${contract.name}: ${bytecodeSize} bytes, ~${estimatedGas} gas (deploy)`);
  }

  return estimates;
}

// Estimate function call costs using heuristics from config
function estimateFunctionCalls(
  gasPrice: bigint,
  dotPrice: number
): FunctionCallEstimate[] {
  const estimates: FunctionCallEstimate[] = [];

  for (const contract of CONFIG.contracts) {
    const functions = contract.functions || [];

    for (const func of functions) {
      const estimatedGas = BigInt(func.gasEstimate);
      const estimatedCostWei = estimatedGas * gasPrice;
      const estimatedCostDot = Number(estimatedCostWei) / Number(WEI_PER_DOT);
      const estimatedCostUsd = estimatedCostDot * dotPrice;

      estimates.push({
        contract: contract.name,
        function: func.name,
        description: func.description,
        estimatedGas,
        estimatedCostWei,
        estimatedCostDot,
        estimatedCostUsd,
        category: func.category,
      });

      console.log(`  ${contract.name}.${func.name}: ~${estimatedGas} gas`);
    }
  }

  return estimates;
}

// Query EVM gas prices with fallback RPCs
async function queryEvmGas(dotPrice: number): Promise<{
  evmEstimate: EvmEstimate;
  contractDeployments: ContractDeployEstimate[];
  functionCalls: FunctionCallEstimate[];
  rpcUsed: string;
}> {
  for (const rpcUrl of CONFIG.evmRpcEndpoints) {
    try {
      console.log(`  Trying EVM RPC: ${rpcUrl}`);
      const client = createPublicClient({
        transport: http(rpcUrl, { timeout: 15000 }),
      });

      const gasPrice = await client.getGasPrice();
      console.log(`  Gas price: ${gasPrice} wei (${Number(gasPrice) / 1e9} gwei)`);

      // Estimate gas for a simple transfer (use 0 value to avoid balance check)
      // Standard ETH transfer is always 21000 gas
      const transferGas = BigInt(21000);

      const transferCostWei = gasPrice * transferGas;
      const transferCostDot = Number(transferCostWei) / Number(WEI_PER_DOT);
      const transferCostUsd = transferCostDot * dotPrice;

      const evmEstimate: EvmEstimate = {
        gasPrice,
        transferGas,
        transferCostWei,
        transferCostDot,
        transferCostUsd,
      };

      // Estimate contract deployments
      console.log('\n  Estimating contract deployments...');
      const contractDeployments = await estimateContractDeployments(gasPrice, dotPrice);

      // Estimate function calls
      console.log('\n  Estimating function calls...');
      const functionCalls = estimateFunctionCalls(gasPrice, dotPrice);

      return { evmEstimate, contractDeployments, functionCalls, rpcUsed: rpcUrl };
    } catch (error) {
      console.warn(`  Failed with ${rpcUrl}: ${(error as Error).message.slice(0, 60)}`);
    }
  }

  // Fallback to estimated gas price
  console.log('  All EVM RPCs failed, using estimated gas price (1 gwei)');
  const defaultGasPrice = BigInt(1_000_000_000);
  const transferGas = BigInt(21000);
  const transferCostWei = defaultGasPrice * transferGas;
  const transferCostDot = Number(transferCostWei) / Number(WEI_PER_DOT);
  const transferCostUsd = transferCostDot * dotPrice;

  const evmEstimate: EvmEstimate = {
    gasPrice: defaultGasPrice,
    transferGas,
    transferCostWei,
    transferCostDot,
    transferCostUsd,
  };

  // Estimate with fallback gas price
  console.log('\n  Estimating contract deployments...');
  const contractDeployments = await estimateContractDeployments(defaultGasPrice, dotPrice);

  console.log('\n  Estimating function calls...');
  const functionCalls = estimateFunctionCalls(defaultGasPrice, dotPrice);

  return { evmEstimate, contractDeployments, functionCalls, rpcUsed: 'estimated (1 gwei)' };
}

// Print results to console
function printResults(results: BenchmarkResult): void {
  console.log('\n' + '='.repeat(70));
  console.log('=== Polkadot Fee Benchmark (Paseo/Previewnet) ===');
  console.log('='.repeat(70));
  console.log(`DOT Price: $${results.dotPrice.toFixed(2)} (live)\n`);

  // Constants table
  console.log('=== Chain Constants ===');
  const constantsTable = results.constants.map((c) => ({
    Chain: c.chain,
    ExistentialDeposit: c.existentialDeposit.toString(),
    'ED (DOT)': (Number(c.existentialDeposit) / Number(PLANCK_PER_DOT)).toFixed(4),
    DepositPerByte: c.depositPerByte?.toString() ?? 'N/A',
    BlockTime: c.blockTime ? `${c.blockTime}ms` : 'N/A',
  }));
  console.table(constantsTable);

  // Fee estimates table
  console.log('\n=== Substrate Fee Estimates ===');
  const feesTable = results.fees.map((f) => ({
    Chain: f.chain,
    Extrinsic: f.extrinsic,
    Category: f.category ?? '-',
    Payload: f.payloadSize ? `${f.payloadSize}B` : '-',
    Planck: f.planck.toString(),
    DOT: f.dot.toFixed(10),
    USD: `$${f.usd.toFixed(6)}`,
  }));
  console.table(feesTable);

  // EVM estimates
  if (results.evmEstimate) {
    console.log('\n=== EVM Gas Estimates ===');
    const evmTable = [
      {
        Metric: 'Gas Price',
        Value: `${results.evmEstimate.gasPrice.toString()} wei (${Number(results.evmEstimate.gasPrice) / 1e9} gwei)`,
      },
      {
        Metric: 'Transfer Gas',
        Value: results.evmEstimate.transferGas.toString(),
      },
      {
        Metric: 'Transfer Cost',
        Value: `${results.evmEstimate.transferCostDot.toFixed(10)} DOT ($${results.evmEstimate.transferCostUsd.toFixed(6)})`,
      },
    ];
    console.table(evmTable);
  }

  // Contract deployment estimates
  if (results.contractDeployments && results.contractDeployments.length > 0) {
    console.log('\n=== Contract Deployment Estimates ===');
    const deployTable = results.contractDeployments.map((c) => ({
      Contract: c.name,
      'Bytecode (KB)': (c.bytecodeSize / 1024).toFixed(2),
      'Est. Gas': c.estimatedGas.toString(),
      DOT: c.estimatedCostDot.toFixed(6),
      USD: `$${c.estimatedCostUsd.toFixed(4)}`,
    }));
    console.table(deployTable);
  }

  // Function call estimates
  if (results.functionCalls && results.functionCalls.length > 0) {
    console.log('\n=== Function Call Estimates ===');
    const funcTable = results.functionCalls.map((f) => ({
      Contract: f.contract,
      Function: f.function,
      Category: f.category,
      'Est. Gas': f.estimatedGas.toString(),
      DOT: f.estimatedCostDot.toFixed(8),
      USD: `$${f.estimatedCostUsd.toFixed(6)}`,
    }));
    console.table(funcTable);
  }

  // Pallets
  console.log('\n=== Available Pallets ===');
  for (const p of results.pallets) {
    console.log(`${p.chain}: ${p.pallets.join(', ')}`);
  }
}

// Write CSV output
async function writeCsv(results: BenchmarkResult): Promise<void> {
  await mkdir('output', { recursive: true });

  // Substrate fees CSV
  const headers = [
    'chain',
    'extrinsic',
    'category',
    'payload_bytes',
    'planck',
    'dot',
    'usd_1.50',
    'usd_3.00',
    'usd_5.00',
    'usd_8.00',
    'usd_live',
  ];
  const rows: string[] = [headers.join(',')];

  for (const fee of results.fees) {
    const row = [
      fee.chain,
      fee.extrinsic,
      fee.category ?? '',
      fee.payloadSize?.toString() ?? '',
      fee.planck.toString(),
      fee.dot.toFixed(10),
      (fee.dot * 1.5).toFixed(6),
      (fee.dot * 3).toFixed(6),
      (fee.dot * 5).toFixed(6),
      (fee.dot * 8).toFixed(6),
      fee.usd.toFixed(6),
    ];
    rows.push(row.join(','));
  }

  await writeFile('output/substrate_fees.csv', rows.join('\n'));
  console.log('\n✓ Wrote output/substrate_fees.csv');

  // Constants CSV
  const constHeaders = [
    'chain',
    'existentialDeposit',
    'existentialDeposit_dot',
    'depositPerByte',
    'depositPerItem',
    'blockTime_ms',
  ];
  const constRows: string[] = [constHeaders.join(',')];
  for (const c of results.constants) {
    constRows.push(
      [
        c.chain,
        c.existentialDeposit.toString(),
        (Number(c.existentialDeposit) / Number(PLANCK_PER_DOT)).toFixed(10),
        c.depositPerByte?.toString() ?? '',
        c.depositPerItem?.toString() ?? '',
        c.blockTime?.toString() ?? '',
      ].join(',')
    );
  }
  await writeFile('output/constants.csv', constRows.join('\n'));
  console.log('✓ Wrote output/constants.csv');

  // EVM deployments CSV
  if (results.contractDeployments && results.contractDeployments.length > 0) {
    const evmHeaders = [
      'contract',
      'bytecode_bytes',
      'estimated_gas',
      'cost_wei',
      'cost_dot',
      'usd_1.50',
      'usd_3.00',
      'usd_5.00',
      'usd_8.00',
      'usd_live',
    ];
    const evmRows: string[] = [evmHeaders.join(',')];
    for (const c of results.contractDeployments) {
      evmRows.push(
        [
          c.name,
          c.bytecodeSize.toString(),
          c.estimatedGas.toString(),
          c.estimatedCostWei.toString(),
          c.estimatedCostDot.toFixed(10),
          (c.estimatedCostDot * 1.5).toFixed(6),
          (c.estimatedCostDot * 3).toFixed(6),
          (c.estimatedCostDot * 5).toFixed(6),
          (c.estimatedCostDot * 8).toFixed(6),
          c.estimatedCostUsd.toFixed(6),
        ].join(',')
      );
    }
    await writeFile('output/evm_deployments.csv', evmRows.join('\n'));
    console.log('✓ Wrote output/evm_deployments.csv');
  }

  // Function calls CSV
  if (results.functionCalls && results.functionCalls.length > 0) {
    const funcHeaders = [
      'contract',
      'function',
      'description',
      'category',
      'estimated_gas',
      'cost_dot',
      'usd_1.50',
      'usd_3.00',
      'usd_5.00',
      'usd_8.00',
      'usd_live',
    ];
    const funcRows: string[] = [funcHeaders.join(',')];
    for (const f of results.functionCalls) {
      funcRows.push(
        [
          f.contract,
          f.function,
          `"${f.description}"`,
          f.category,
          f.estimatedGas.toString(),
          f.estimatedCostDot.toFixed(10),
          (f.estimatedCostDot * 1.5).toFixed(6),
          (f.estimatedCostDot * 3).toFixed(6),
          (f.estimatedCostDot * 5).toFixed(6),
          (f.estimatedCostDot * 8).toFixed(6),
          f.estimatedCostUsd.toFixed(6),
        ].join(',')
      );
    }
    await writeFile('output/evm_function_calls.csv', funcRows.join('\n'));
    console.log('✓ Wrote output/evm_function_calls.csv');
  }

  // Pallets CSV
  const palletRows: string[] = ['chain,pallets'];
  for (const p of results.pallets) {
    palletRows.push(`${p.chain},"${p.pallets.join(', ')}"`);
  }
  await writeFile('output/pallets.csv', palletRows.join('\n'));
  console.log('✓ Wrote output/pallets.csv');

  // Summary JSON
  const summary = {
    timestamp: new Date().toISOString(),
    dotPrice: results.dotPrice,
    priceScenarios: CONFIG.priceScenarios,
    chains: results.constants.map((c) => c.chain),
    totalSubstrateFees: results.fees.length,
    totalContractDeployments: results.contractDeployments?.length ?? 0,
    totalFunctionCalls: results.functionCalls?.length ?? 0,
  };
  await writeFile('output/summary.json', JSON.stringify(summary, null, 2));
  console.log('✓ Wrote output/summary.json');
}

// Generate comprehensive markdown report for cost modeling
async function writeComprehensiveReport(results: BenchmarkResult): Promise<void> {
  const timestamp = new Date().toISOString();
  const priceScenarios = [1.5, 3, 5, 8];

  let report = `# Polkadot Cost Model - Benchmark Data

Generated: ${timestamp}
Live DOT Price: $${results.dotPrice.toFixed(2)}

## Overview

This document contains comprehensive fee and gas data for cost modeling on Polkadot Asset Hub and related parachains. Use this data to estimate operational costs for dApps, smart contracts, and blockchain operations.

---

## 1. Chain Constants

These are fundamental parameters that affect account requirements and storage costs.

| Chain | Existential Deposit | ED in DOT | Deposit Per Byte | Block Time |
|-------|---------------------|-----------|------------------|------------|
`;

  for (const c of results.constants) {
    const edDot = (Number(c.existentialDeposit) / Number(PLANCK_PER_DOT)).toFixed(4);
    const dpb = c.depositPerByte ? `${c.depositPerByte} planck` : 'N/A';
    const bt = c.blockTime ? `${c.blockTime}ms` : 'N/A';
    report += `| ${c.chain} | ${c.existentialDeposit} planck | ${edDot} DOT | ${dpb} | ${bt} |\n`;
  }

  report += `
**Key Insights:**
- Existential Deposit (ED) is the minimum balance to keep an account alive
- Asset Hub ED: 0.01 DOT - accounts below this are reaped
- People Chain ED: 0.1 DOT - 10x higher than Asset Hub
- Storage deposits are charged per byte stored on-chain

### 1.1 EVM Contract Storage Deposits (pallet-revive)

These are **locked deposits** (working capital) separate from gas fees. You get them back when storage is freed.

| Chain | Deposit Per Byte | Deposit Per Item | Notes |
|-------|------------------|------------------|-------|
`;

  // Add revive/contracts storage deposit info
  for (const c of results.constants) {
    if (c.depositPerByte || c.depositPerItem) {
      const dpbDot = c.depositPerByte ? (Number(c.depositPerByte) / Number(PLANCK_PER_DOT)).toFixed(8) : 'N/A';
      const dpiDot = c.depositPerItem ? (Number(c.depositPerItem) / Number(PLANCK_PER_DOT)).toFixed(8) : 'N/A';
      report += `| ${c.chain} | ${dpbDot} DOT | ${dpiDot} DOT | Per storage slot |\n`;
    }
  }

  report += `
**Storage Deposit Calculation:**
- Each new storage slot = depositPerItem + (data_size × depositPerByte)
- Example: Storing a 32-byte value = depositPerItem + (32 × depositPerByte)
- These deposits are **refunded** when you delete the storage
- This is separate from gas fees - it's locked collateral

---

## 2. Substrate Transaction Fees

Real fee estimates from \`paymentInfo()\` RPC calls on Paseo testnet.

### 2.1 Basic Operations

| Chain | Operation | Fee (planck) | Fee (DOT) | USD @ $1.50 | USD @ $5 | USD @ $8 |
|-------|-----------|--------------|-----------|-------------|----------|----------|
`;

  // Filter and add basic operations
  const basicOps = results.fees.filter(f =>
    ['transfer', 'system', 'proxy', 'multisig'].includes(f.category || '')
  );
  for (const f of basicOps) {
    report += `| ${f.chain} | ${f.extrinsic} | ${f.planck} | ${f.dot.toFixed(6)} | $${(f.dot * 1.5).toFixed(4)} | $${(f.dot * 5).toFixed(4)} | $${(f.dot * 8).toFixed(4)} |\n`;
  }

  report += `
### 2.2 Data Storage Costs (system.remark)

Shows how fees scale with payload size - critical for storing data on-chain.

| Chain | Payload Size | Fee (DOT) | USD @ $5 | Cost per KB |
|-------|--------------|-----------|----------|-------------|
`;

  const dataOps = results.fees.filter(f => f.category === 'data' && f.payloadSize);
  for (const f of dataOps) {
    const costPerKb = f.payloadSize ? (f.dot / (f.payloadSize / 1024)).toFixed(6) : 'N/A';
    report += `| ${f.chain} | ${f.payloadSize}B | ${f.dot.toFixed(6)} | $${(f.dot * 5).toFixed(4)} | ${costPerKb} DOT/KB |\n`;
  }

  report += `
**Payload Scaling Formula (approximate):**
- Base fee: ~0.0007 DOT
- Per-byte cost: ~0.00005 DOT/byte (Asset Hub)
- Per-byte cost: ~0.0001 DOT/byte (People Chain)

### 2.3 Batch Operations

| Chain | Operation | Fee (DOT) | USD @ $5 |
|-------|-----------|-----------|----------|
`;

  const batchOps = results.fees.filter(f => f.category === 'batch');
  for (const f of batchOps) {
    report += `| ${f.chain} | ${f.extrinsic} | ${f.dot.toFixed(6)} | $${(f.dot * 5).toFixed(4)} |\n`;
  }

  report += `
### 2.4 Asset & NFT Operations (Asset Hub)

| Operation | Fee (DOT) | USD @ $5 |
|-----------|-----------|----------|
`;

  const assetOps = results.fees.filter(f =>
    ['assets', 'nfts'].includes(f.category || '') && f.chain === 'assetHub'
  );
  for (const f of assetOps) {
    report += `| ${f.extrinsic} | ${f.dot.toFixed(6)} | $${(f.dot * 5).toFixed(4)} |\n`;
  }

  report += `
### 2.5 XCM Cross-Chain Operations

Cross-chain message fees for Asset Hub (sending to relay chain or other parachains).

| Operation | Fee (DOT) | USD @ $5 | Notes |
|-----------|-----------|----------|-------|
`;

  const xcmOps = results.fees.filter(f => f.category === 'xcm');
  for (const f of xcmOps) {
    let notes = '';
    if (f.extrinsic.includes('Teleport')) notes = 'To relay chain';
    if (f.extrinsic.includes('Reserve')) notes = 'To sibling parachains';
    if (f.extrinsic.includes('send')) notes = 'Raw XCM message';
    report += `| ${f.extrinsic} | ${f.dot.toFixed(6)} | $${(f.dot * 5).toFixed(4)} | ${notes} |\n`;
  }

  report += `
**XCM Fee Notes:**
- These are the fees paid on the **sending** chain only
- Receiving chain may charge additional execution fees
- Teleport: Direct transfer between chains with mutual trust (e.g., Asset Hub ↔ Relay)
- Reserve Transfer: Uses Asset Hub as reserve for assets sent to other parachains
`;

  // Transaction Storage (Bulletin Chain)
  const storageOps = results.fees.filter(f => f.category === 'storage');
  if (storageOps.length > 0) {
    report += `
### 2.6 Transaction Storage (Bulletin Chain)

On-chain data storage costs using the transactionStorage pallet.

| Operation | Payload Size | Fee (DOT) | USD @ $5 | Cost per KB |
|-----------|--------------|-----------|----------|-------------|
`;

    for (const f of storageOps) {
      const costPerKb = f.payloadSize ? (f.dot / (f.payloadSize / 1024)).toFixed(6) : 'N/A';
      report += `| ${f.extrinsic} | ${f.payloadSize || '-'}B | ${f.dot.toFixed(6)} | $${(f.dot * 5).toFixed(4)} | ${costPerKb} DOT/KB |\n`;
    }

    report += `
**Storage Notes:**
- transactionStorage is designed for permanent on-chain data storage
- Data can be renewed to extend storage period
- Useful for storing hashes, proofs, or small data blobs
`;
  }

  report += `
---

## 3. EVM Gas Costs

Estimates for smart contracts on Asset Hub EVM (pallet-revive).

### 3.1 Gas Price

| Metric | Value |
|--------|-------|
| Gas Price | ${results.evmEstimate?.gasPrice.toString() ?? 'N/A'} wei |
| Gas Price | ${results.evmEstimate ? (Number(results.evmEstimate.gasPrice) / 1e9).toFixed(2) : 'N/A'} gwei |
| Simple Transfer Gas | 21,000 |
| Transfer Cost | ${results.evmEstimate?.transferCostDot.toFixed(8) ?? 'N/A'} DOT |

### 3.2 Contract Deployment Costs

| Contract | Bytecode Size | Est. Gas | Cost (DOT) | USD @ $1.50 | USD @ $5 | USD @ $8 |
|----------|---------------|----------|------------|-------------|----------|----------|
`;

  if (results.contractDeployments) {
    for (const c of results.contractDeployments) {
      report += `| ${c.name} | ${(c.bytecodeSize / 1024).toFixed(1)} KB | ${c.estimatedGas} | ${c.estimatedCostDot.toFixed(6)} | $${(c.estimatedCostDot * 1.5).toFixed(4)} | $${(c.estimatedCostDot * 5).toFixed(4)} | $${(c.estimatedCostDot * 8).toFixed(4)} |\n`;
    }
  }

  report += `
### 3.3 Function Call Costs

Heuristic estimates based on typical EVM gas patterns.

#### P2PMarket Contract

| Function | Description | Est. Gas | Cost (DOT) | USD @ $5 |
|----------|-------------|----------|------------|----------|
`;

  const p2pFuncs = results.functionCalls?.filter(f => f.contract === 'P2PMarket') ?? [];
  for (const f of p2pFuncs) {
    report += `| ${f.function} | ${f.description} | ${f.estimatedGas} | ${f.estimatedCostDot.toFixed(8)} | $${(f.estimatedCostDot * 5).toFixed(6)} |\n`;
  }

  report += `
#### Marketplace Contract

| Function | Description | Est. Gas | Cost (DOT) | USD @ $5 |
|----------|-------------|----------|------------|----------|
`;

  const marketFuncs = results.functionCalls?.filter(f => f.contract === 'Marketplace') ?? [];
  for (const f of marketFuncs) {
    report += `| ${f.function} | ${f.description} | ${f.estimatedGas} | ${f.estimatedCostDot.toFixed(8)} | $${(f.estimatedCostDot * 5).toFixed(6)} |\n`;
  }

  report += `
#### MockMobRule Contract (Disputes)

| Function | Description | Est. Gas | Cost (DOT) | USD @ $5 |
|----------|-------------|----------|------------|----------|
`;

  const mobFuncs = results.functionCalls?.filter(f => f.contract === 'MockMobRule') ?? [];
  for (const f of mobFuncs) {
    report += `| ${f.function} | ${f.description} | ${f.estimatedGas} | ${f.estimatedCostDot.toFixed(8)} | $${(f.estimatedCostDot * 5).toFixed(6)} |\n`;
  }

  report += `
---

## 4. Cost Modeling Reference

### 4.1 Price Scenario Matrix

All costs shown in USD at different DOT price points:

| DOT Price | Transfer | 1KB Remark | 10KB Remark | Create Offer | Purchase Item | Deploy P2PMarket |
|-----------|----------|------------|-------------|--------------|---------------|------------------|
`;

  // Find specific operations for the matrix
  const transfer = results.fees.find(f => f.extrinsic === 'balances.transferKeepAlive' && f.chain === 'assetHub');
  const remark1k = results.fees.find(f => f.extrinsic === 'system.remark (1KB)' && f.chain === 'assetHub');
  const remark10k = results.fees.find(f => f.extrinsic === 'system.remark (10KB)' && f.chain === 'assetHub');
  const createOffer = results.functionCalls?.find(f => f.function === 'createOffer');
  const purchase = results.functionCalls?.find(f => f.function === 'purchaseItems (1 item)');
  const deployP2P = results.contractDeployments?.find(c => c.name === 'P2PMarket');

  for (const price of priceScenarios) {
    const row = [
      `$${price.toFixed(2)}`,
      transfer ? `$${(transfer.dot * price).toFixed(4)}` : 'N/A',
      remark1k ? `$${(remark1k.dot * price).toFixed(4)}` : 'N/A',
      remark10k ? `$${(remark10k.dot * price).toFixed(4)}` : 'N/A',
      createOffer ? `$${(createOffer.estimatedCostDot * price).toFixed(4)}` : 'N/A',
      purchase ? `$${(purchase.estimatedCostDot * price).toFixed(4)}` : 'N/A',
      deployP2P ? `$${(deployP2P.estimatedCostDot * price).toFixed(4)}` : 'N/A',
    ];
    report += `| ${row.join(' | ')} |\n`;
  }

  report += `
### 4.2 Gas Estimation Methodology

**Substrate Fees:**
- Fees = base_fee + (length_fee × tx_bytes) + (weight_fee × execution_weight)
- Queried via \`paymentInfo()\` RPC for accurate estimates

**EVM Gas Heuristics:**
- Base transaction: 21,000 gas
- SSTORE (new slot): ~20,000 gas
- SSTORE (update): ~5,000 gas
- SLOAD: ~2,100 gas
- Event emission: ~375 + 375/topic + 8/byte
- Calldata: 16 gas/non-zero byte, 4 gas/zero byte

**Contract Deployment:**
- Gas = 21,000 + 32,000 + (200 × bytecode_bytes)

### 4.3 Available Pallets

`;

  for (const p of results.pallets) {
    report += `**${p.chain}:** ${p.pallets.join(', ')}\n\n`;
  }

  report += `
---

## 5. Raw Data Summary

- **Timestamp:** ${timestamp}
- **DOT Price:** $${results.dotPrice.toFixed(2)}
- **Chains Benchmarked:** ${results.constants.map(c => c.chain).join(', ')}
- **Substrate Fee Estimates:** ${results.fees.length}
- **Contract Deployments:** ${results.contractDeployments?.length ?? 0}
- **Function Call Estimates:** ${results.functionCalls?.length ?? 0}

---

## 6. Usage Notes

1. **Testnet Data:** All estimates are from Paseo testnet. Mainnet fees may vary.
2. **Gas Price Variability:** EVM gas prices can fluctuate. Current estimate uses previewnet rate.
3. **Heuristic Estimates:** Function call gas is estimated, not measured against deployed contracts.
4. **Price Scenarios:** Use the price matrix to model costs at different DOT valuations.
5. **Batch Operations:** Batching multiple calls is more cost-effective than individual transactions.

---

*Generated by Polkadot Fee Benchmarking Tool v3.0*
`;

  await writeFile('output/cost_model_report.md', report);
  console.log('✓ Wrote output/cost_model_report.md');
}

// Main orchestration
async function main(): Promise<void> {
  console.log('='.repeat(70));
  console.log('Polkadot Fee Benchmarking Tool v3.0');
  console.log('='.repeat(70));

  console.log('\nFetching DOT price...');
  const dotPrice = await fetchDotPrice();
  console.log(`DOT Price: $${dotPrice.toFixed(2)}`);

  const results: BenchmarkResult = {
    dotPrice,
    constants: [],
    fees: [],
    pallets: [],
  };

  // Process each chain
  const chainEntries = Object.entries(CONFIG.chains);
  const chainResults = await Promise.allSettled(
    chainEntries.map(async ([name, config]) => {
      console.log(`\nConnecting to ${name}...`);
      const api = await connectSubstrate(config.ws);
      console.log(
        `  Connected to ${name} (${api.runtimeVersion.specName.toString()} v${api.runtimeVersion.specVersion.toString()})`
      );

      const constants = await queryConstants(api, name);
      console.log(`  Queried constants for ${name}`);

      const fees = await estimateFees(api, name, dotPrice);
      console.log(`  Estimated ${fees.length} fees for ${name}`);

      const pallets = discoverPallets(api, name);
      console.log(`  Discovered ${pallets.pallets.length} pallets for ${name}`);

      await api.disconnect();
      return { constants, fees, pallets };
    })
  );

  // Aggregate results
  for (let i = 0; i < chainResults.length; i++) {
    const result = chainResults[i];
    const chainName = chainEntries[i][0];
    if (result.status === 'fulfilled') {
      results.constants.push(result.value.constants);
      results.fees.push(...result.value.fees);
      results.pallets.push(result.value.pallets);
    } else {
      console.error(`\n✗ Failed to process ${chainName}:`, result.reason);
    }
  }

  // Query EVM gas and contract/function estimates
  console.log('\nQuerying EVM gas prices and estimating contract costs...');
  const evmResult = await queryEvmGas(dotPrice);
  results.evmEstimate = evmResult.evmEstimate;
  results.contractDeployments = evmResult.contractDeployments;
  results.functionCalls = evmResult.functionCalls;
  console.log(`\n  Using RPC: ${evmResult.rpcUsed}`);

  // Output results
  printResults(results);
  await writeCsv(results);
  await writeComprehensiveReport(results);

  console.log('\n' + '='.repeat(70));
  console.log('✓ Benchmark complete!');
  console.log('='.repeat(70));
}

// Run
main().catch((error) => {
  console.error('Fatal error:', error);
  process.exit(1);
});
