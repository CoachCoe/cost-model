export interface ChainConfig {
  ws: string;
  evm?: string;
}

export interface SubstrateConstants {
  chain: string;
  existentialDeposit: bigint;
  depositPerByte?: bigint;
  depositPerItem?: bigint;
  // Additional constants
  baseWeight?: bigint;
  byteWeight?: bigint;
  maxBlockWeight?: bigint;
  blockTime?: number; // milliseconds
  // Revive/contracts pallet
  codeHashLockupDepositPercent?: number;
  // Collator selection
  collatorSelectionBond?: bigint;
}

export interface FeeEstimate {
  chain: string;
  extrinsic: string;
  planck: bigint;
  dot: number;
  usd: number;
  // Optional metadata
  payloadSize?: number;
  category?: string;
}

export interface EvmEstimate {
  gasPrice: bigint;
  transferGas: bigint;
  transferCostWei: bigint;
  transferCostDot: number;
  transferCostUsd: number;
}

export interface ContractDeployEstimate {
  name: string;
  bytecodeSize: number;
  estimatedGas: bigint;
  estimatedCostWei: bigint;
  estimatedCostDot: number;
  estimatedCostUsd: number;
}

export interface FunctionCallEstimate {
  contract: string;
  function: string;
  description: string;
  estimatedGas: bigint;
  estimatedCostWei: bigint;
  estimatedCostDot: number;
  estimatedCostUsd: number;
  category: string;
}

export interface PalletInfo {
  chain: string;
  pallets: string[];
}

export interface BenchmarkResult {
  dotPrice: number;
  constants: SubstrateConstants[];
  fees: FeeEstimate[];
  evmEstimate?: EvmEstimate;
  contractDeployments?: ContractDeployEstimate[];
  functionCalls?: FunctionCallEstimate[];
  pallets: PalletInfo[];
}

export interface CsvRow {
  chain: string;
  extrinsic: string;
  planck: string;
  dot: string;
  usd_1_50: string;
  usd_3_00: string;
  usd_5_00: string;
  usd_8_00: string;
  usd_live: string;
}

export interface ContractArtifact {
  contractName: string;
  bytecode: string;
  deployedBytecode: string;
  abi: AbiItem[];
}

export interface AbiItem {
  type: string;
  name?: string;
  inputs?: AbiInput[];
  outputs?: AbiOutput[];
  stateMutability?: string;
}

export interface AbiInput {
  name: string;
  type: string;
  components?: AbiInput[];
}

export interface AbiOutput {
  name: string;
  type: string;
}

