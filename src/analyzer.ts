import { readFile, mkdir, writeFile, readdir } from 'fs/promises';
import { basename, join, extname } from 'path';

// ============ Types ============

interface ContractInfo {
  name: string;
  functions: number;
  stateVars: number;
}

interface RepoAnalysis {
  name: string;
  path: string;
  contracts: ContractInfo[];
  pallets: string[];
  hasXcm: boolean;
}

interface UnitCost {
  component: string;
  unit: string;
  dot: number;
  usd: number;
  note?: string;
}

interface FunctionCost {
  contract: string;
  function: string;
  description: string;
  category: string;
  dot: number;
}

interface BenchmarkData {
  fees: Map<string, number>;
  functions: FunctionCost[];
  deployments: Map<string, number>;
}

// ============ File Scanning ============

async function scanRepo(dir: string): Promise<string[]> {
  const files: string[] = [];
  const ignore = new Set(['node_modules', 'artifacts', 'cache', 'dist', 'build', '.git']);

  async function scan(d: string) {
    try {
      for (const entry of await readdir(d, { withFileTypes: true })) {
        if (ignore.has(entry.name)) continue;
        const path = join(d, entry.name);
        if (entry.isDirectory()) await scan(path);
        else if (['.sol', '.ts', '.js'].includes(extname(entry.name))) files.push(path);
      }
    } catch { /* skip unreadable dirs */ }
  }

  await scan(dir);
  return files;
}

// ============ Pattern Detection ============

async function analyzeRepo(repoPath: string, files: string[]): Promise<RepoAnalysis> {
  const contracts: ContractInfo[] = [];
  const pallets = new Set<string>();
  let hasXcm = false;

  for (const file of files) {
    try {
      const content = await readFile(file, 'utf-8');

      // Solidity contracts
      if (file.endsWith('.sol')) {
        const funcs = (content.match(/function\s+\w+/g) || []).length;
        const vars = (content.match(/^\s*(mapping|uint|int|address|bool|bytes|string)\s+/gm) || []).length;
        if (funcs || vars) {
          contracts.push({ name: basename(file, '.sol'), functions: funcs, stateVars: vars });
        }
      }

      // Substrate API calls
      for (const match of content.matchAll(/api\.tx\.(\w+)\.\w+/g)) {
        pallets.add(match[1]);
      }

      // XCM patterns
      if (/\b(xcm|teleport|reserveTransfer)\b/i.test(content)) {
        hasXcm = true;
      }
    } catch { /* skip unreadable files */ }
  }

  return {
    name: basename(repoPath),
    path: repoPath,
    contracts,
    pallets: [...pallets],
    hasXcm,
  };
}

// ============ Data Loading ============

async function fetchDotPrice(): Promise<number> {
  try {
    const res = await fetch('https://api.coingecko.com/api/v3/simple/price?ids=polkadot&vs_currencies=usd');
    return ((await res.json()) as { polkadot: { usd: number } }).polkadot.usd;
  } catch {
    return 2; // fallback
  }
}

async function loadBenchmarks(): Promise<BenchmarkData> {
  const fees = new Map<string, number>();
  const functions: FunctionCost[] = [];
  const deployments = new Map<string, number>();

  // Load substrate fees
  try {
    const csv = await readFile('output/substrate_fees.csv', 'utf-8');
    for (const line of csv.split('\n').slice(1)) {
      const [, extrinsic, , , , dot] = line.split(',');
      if (extrinsic && dot) fees.set(extrinsic, parseFloat(dot));
    }
  } catch { /* use defaults */ }

  // Load EVM function costs (handle quoted CSV fields)
  try {
    const csv = await readFile('output/evm_function_calls.csv', 'utf-8');
    for (const line of csv.split('\n').slice(1)) {
      if (!line.trim()) continue;
      // Parse CSV with quoted fields: contract,function,"description",category,gas,dot,...
      const match = line.match(/^([^,]+),([^,]+),"([^"]*)",([^,]+),([^,]+),([^,]+)/);
      if (match) {
        const [, contract, func, description, category, , dot] = match;
        const dotVal = parseFloat(dot);
        if (contract && func && !isNaN(dotVal)) {
          functions.push({ contract, function: func, description, category, dot: dotVal });
        }
      }
    }
  } catch { /* use defaults */ }

  // Load deployment costs
  try {
    const csv = await readFile('output/evm_deployments.csv', 'utf-8');
    for (const line of csv.split('\n').slice(1)) {
      if (!line.trim()) continue;
      const [contract, , , , dot] = line.split(',');
      if (contract && dot) deployments.set(contract, parseFloat(dot));
    }
  } catch { /* use defaults */ }

  return { fees, functions, deployments };
}

// ============ Unit Economics ============

interface LifecycleStep {
  step: string;
  dot: number;
  category: 'contract' | 'bulletin' | 'native' | 'deposit';
  note?: string;
}

interface CalculatedCosts {
  general: UnitCost[];
  functions: { contract: string; costs: UnitCost[] }[];
  lifecycles: { name: string; steps: LifecycleStep[]; total: number; breakdown: Record<string, number> }[];
  hasEstimates: boolean;
}

function calculateUnitCosts(analysis: RepoAnalysis, benchmarks: BenchmarkData, dotPrice: number): CalculatedCosts {
  const general: UnitCost[] = [];
  const functions: { contract: string; costs: UnitCost[] }[] = [];
  const hasBulletin = analysis.pallets.includes('TransactionStorage');

  // Always show native transfer
  const transferCost = benchmarks.fees.get('balances.transferKeepAlive') || 0.0015;
  general.push({ component: 'Native transfer', unit: 'per tx', dot: transferCost, usd: transferCost * dotPrice });

  // Match detected contracts to benchmark data
  let hasEstimates = false;
  for (const contract of analysis.contracts) {
    const matchedFuncs = benchmarks.functions.filter(f => f.contract === contract.name);

    if (matchedFuncs.length > 0) {
      hasEstimates = true;
      const contractCosts: UnitCost[] = [];

      // Function costs (skip deploy - it's one-time, not unit economics)
      for (const f of matchedFuncs) {
        contractCosts.push({
          component: f.function,
          unit: 'per call',
          dot: f.dot,
          usd: f.dot * dotPrice,
          note: f.category,
        });
      }

      functions.push({ contract: contract.name, costs: contractCosts });
    }
  }

  // Fallback: show generic contract costs if no matches
  if (analysis.contracts.length > 0 && functions.length === 0) {
    general.push({ component: 'Contract write', unit: 'per tx', dot: 0.00003, usd: 0.00003 * dotPrice, note: 'estimate' });
    general.push({ component: 'Contract read', unit: 'per tx', dot: 0, usd: 0, note: 'free' });
  }

  // Storage deposit (always relevant for contracts)
  // Asset Hub: depositPerItem = 0.2 DOT + depositPerByte = 0.00001 DOT/byte
  // Typical struct ~200-300 bytes = ~0.2 DOT base + ~0.002-0.003 DOT bytes
  if (analysis.contracts.length > 0) {
    general.push({ component: 'Storage deposit', unit: 'per slot', dot: 0.2, usd: 0.2 * dotPrice, note: 'refundable' });
  }

  // Bulletin storage
  if (hasBulletin) {
    const storageCost = benchmarks.fees.get('transactionStorage.store (1KB)') || 0.006;
    general.push({ component: 'Bulletin storage', unit: 'per KB', dot: storageCost, usd: storageCost * dotPrice });
  }

  // XCM
  if (analysis.hasXcm) {
    const xcmCost = benchmarks.fees.get('polkadotXcm.limitedTeleportAssets') || 0.001;
    general.push({ component: 'XCM transfer', unit: 'per tx', dot: xcmCost, usd: xcmCost * dotPrice });
  }

  // Calculate lifecycle costs for known contracts
  const lifecycles: CalculatedCosts['lifecycles'] = [];

  const nativeTransfer = benchmarks.fees.get('balances.transferKeepAlive') || 0.0015;
  const bulletinStore = benchmarks.fees.get('transactionStorage.store (1KB)') || 0.006;
  const storageDeposit = 0.2;

  function calcBreakdown(steps: LifecycleStep[]): Record<string, number> {
    const breakdown: Record<string, number> = { contract: 0, bulletin: 0, native: 0, deposit: 0 };
    for (const s of steps) breakdown[s.category] += s.dot;
    return breakdown;
  }

  // P2PMarket lifecycle
  if (analysis.contracts.some(c => c.name === 'P2PMarket')) {
    const createOffer = benchmarks.functions.find(f => f.contract === 'P2PMarket' && f.function === 'createOffer')?.dot || 0.000012;
    const rateSeller = benchmarks.functions.find(f => f.contract === 'P2PMarket' && f.function === 'rateSeller')?.dot || 0.000007;
    const mapAccount = benchmarks.fees.get('revive.mapAccount') || 0.00085;

    // Standard flow (returning user)
    const steps: LifecycleStep[] = [
      { step: 'createOffer', dot: createOffer, category: 'contract', note: 'gas' },
      { step: 'Bulletin metadata (~1KB)', dot: bulletinStore, category: 'bulletin', note: 'storage' },
      { step: 'Storage deposit', dot: storageDeposit, category: 'deposit', note: 'locked' },
      { step: 'Native transfer (settlement)', dot: nativeTransfer, category: 'native', note: 'gas' },
      { step: 'Storage deposit refund', dot: -storageDeposit, category: 'deposit', note: 'returned' },
      { step: 'rateSeller', dot: rateSeller, category: 'contract', note: 'feedback' },
    ];

    lifecycles.push({
      name: 'P2PMarket: Create → Complete → Rate',
      steps,
      total: createOffer + bulletinStore + nativeTransfer + rateSeller,
      breakdown: calcBreakdown(steps),
    });

    // First-time user flow (includes account mapping)
    const firstTimeSteps: LifecycleStep[] = [
      { step: 'mapAccount (one-time)', dot: mapAccount, category: 'native', note: 'new user' },
      { step: 'createOffer', dot: createOffer, category: 'contract', note: 'gas' },
      { step: 'Bulletin metadata (~1KB)', dot: bulletinStore, category: 'bulletin', note: 'storage' },
      { step: 'Storage deposit', dot: storageDeposit, category: 'deposit', note: 'locked' },
      { step: 'Native transfer (settlement)', dot: nativeTransfer, category: 'native', note: 'gas' },
      { step: 'Storage deposit refund', dot: -storageDeposit, category: 'deposit', note: 'returned' },
      { step: 'rateSeller', dot: rateSeller, category: 'contract', note: 'feedback' },
    ];

    lifecycles.push({
      name: 'P2PMarket: First Offer (New User)',
      steps: firstTimeSteps,
      total: mapAccount + createOffer + bulletinStore + nativeTransfer + rateSeller,
      breakdown: calcBreakdown(firstTimeSteps),
    });
  }

  // Marketplace lifecycle
  if (analysis.contracts.some(c => c.name === 'Marketplace')) {
    const listItem = benchmarks.functions.find(f => f.function === 'batchManageItems (1 item)')?.dot || 0.000015;
    const purchase = benchmarks.functions.find(f => f.function === 'purchaseItems (1 item)')?.dot || 0.000018;
    const markShipped = benchmarks.functions.find(f => f.function === 'markAsShipped')?.dot || 0.000005;
    const confirm = benchmarks.functions.find(f => f.function === 'confirmDelivery')?.dot || 0.000006;
    const release = benchmarks.functions.find(f => f.function === 'releaseFunds')?.dot || 0.000008;
    const rateSellerCost = benchmarks.functions.find(f => f.contract === 'Marketplace' && f.function === 'rateSeller')?.dot || 0.000007;

    // Bulletin costs: 1KB metadata + 1 image @ 30KB (compressed WebP) = 31KB total
    const bulletinMetadata = bulletinStore; // 1KB
    const bulletinImages = bulletinStore * 30 * 1; // 1 image × 30KB × 0.006 DOT/KB = 0.18 DOT

    const steps: LifecycleStep[] = [
      { step: 'batchManageItems (1 item)', dot: listItem, category: 'contract', note: 'seller' },
      { step: 'Bulletin metadata (~1KB)', dot: bulletinMetadata, category: 'bulletin', note: 'storage' },
      { step: 'Bulletin image (1 × 30KB)', dot: bulletinImages, category: 'bulletin', note: 'storage' },
      { step: 'Storage deposit', dot: storageDeposit, category: 'deposit', note: 'locked' },
      { step: 'purchaseItems (1 item)', dot: purchase, category: 'contract', note: 'buyer' },
      { step: 'markAsShipped', dot: markShipped, category: 'contract', note: 'seller' },
      { step: 'confirmDelivery', dot: confirm, category: 'contract', note: 'buyer' },
      { step: 'releaseFunds', dot: release, category: 'contract', note: 'settlement' },
      { step: 'Storage deposit refund', dot: -storageDeposit, category: 'deposit', note: 'returned' },
      { step: 'rateSeller', dot: rateSellerCost, category: 'contract', note: 'feedback' },
    ];

    lifecycles.push({
      name: 'Marketplace: List → Purchase → Ship → Confirm → Rate',
      steps,
      total: listItem + bulletinMetadata + bulletinImages + purchase + markShipped + confirm + release + rateSellerCost,
      breakdown: calcBreakdown(steps),
    });
  }

  return { general, functions, lifecycles, hasEstimates };
}

// ============ Output ============

function displayCostTable(costs: UnitCost[]): void {
  for (const c of costs) {
    const dot = c.dot === 0 ? '0' : c.dot.toFixed(6);
    const usd = c.usd === 0 ? '$0' : `$${c.usd.toFixed(4)}`;
    console.log(`  ${c.component.padEnd(24)} ${c.unit.padEnd(10)} ${dot.padStart(12)} ${usd.padStart(10)}  ${c.note || ''}`);
  }
}

function display(analysis: RepoAnalysis, costs: CalculatedCosts, dotPrice: number): void {
  console.log('\n' + '='.repeat(64));
  console.log(`  UNIT ECONOMICS: ${analysis.name.toUpperCase()}`);
  console.log(`  DOT: $${dotPrice.toFixed(2)}`);
  console.log('='.repeat(64));

  // General costs
  console.log('\n  GENERAL');
  console.log(`  ${'Component'.padEnd(24)} ${'Unit'.padEnd(10)} ${'DOT'.padStart(12)} ${'USD'.padStart(10)}`);
  console.log('  ' + '-'.repeat(60));
  displayCostTable(costs.general);

  // Contract-specific function costs
  for (const { contract, costs: funcCosts } of costs.functions) {
    console.log(`\n  ${contract.toUpperCase()} (estimated)`);
    console.log('  ' + '-'.repeat(60));
    displayCostTable(funcCosts);
  }

  // Lifecycle costs
  const categoryLabels: Record<string, string> = {
    contract: 'Contracts (EVM gas)',
    bulletin: 'Bulletin (storage)',
    native: 'Native transfers',
    deposit: 'Storage deposits (net)',
  };

  for (const lifecycle of costs.lifecycles) {
    console.log(`\n  ${lifecycle.name.toUpperCase()}`);
    console.log('  ' + '-'.repeat(60));
    for (const step of lifecycle.steps) {
      const dotStr = step.dot >= 0 ? step.dot.toFixed(6) : step.dot.toFixed(6);
      const usdStr = step.dot >= 0 ? `$${(step.dot * dotPrice).toFixed(4)}` : `-$${(Math.abs(step.dot) * dotPrice).toFixed(4)}`;
      console.log(`  ${step.step.padEnd(28)} ${dotStr.padStart(12)} ${usdStr.padStart(10)}  ${step.note || ''}`);
    }
    console.log('  ' + '-'.repeat(60));
    console.log(`  ${'NET COST'.padEnd(28)} ${lifecycle.total.toFixed(6).padStart(12)} $${(lifecycle.total * dotPrice).toFixed(4).padStart(9)}`);

    // Breakdown by category
    console.log('\n  BREAKDOWN BY CATEGORY');
    for (const [cat, dot] of Object.entries(lifecycle.breakdown)) {
      if (dot === 0) continue;
      const label = categoryLabels[cat] || cat;
      const pct = lifecycle.total > 0 ? ((dot / lifecycle.total) * 100).toFixed(1) : '0.0';
      const usdStr = dot >= 0 ? `$${(dot * dotPrice).toFixed(4)}` : `-$${(Math.abs(dot) * dotPrice).toFixed(4)}`;
      console.log(`  ${label.padEnd(24)} ${dot.toFixed(6).padStart(12)} ${usdStr.padStart(10)}  ${pct}%`);
    }
  }

  if (costs.hasEstimates) {
    console.log('\n  * Function costs are estimates based on storage writes, events, etc.');
  }
  console.log('');
}

function generateMarkdown(analysis: RepoAnalysis, costs: CalculatedCosts, dotPrice: number): string {
  let md = `# Unit Economics: ${analysis.name}

Generated: ${new Date().toISOString()}
DOT Price: $${dotPrice.toFixed(2)}

## General Costs

| Component | Unit | DOT | USD | Note |
|-----------|------|----:|----:|------|
`;

  for (const c of costs.general) {
    md += `| ${c.component} | ${c.unit} | ${c.dot.toFixed(6)} | $${c.usd.toFixed(4)} | ${c.note || ''} |\n`;
  }

  // Contract-specific function costs
  for (const { contract, costs: funcCosts } of costs.functions) {
    md += `\n## ${contract} (estimated)\n\n`;
    md += `| Function | Unit | DOT | USD | Category |\n`;
    md += `|----------|------|----:|----:|----------|\n`;
    for (const c of funcCosts) {
      md += `| ${c.component} | ${c.unit} | ${c.dot.toFixed(6)} | $${c.usd.toFixed(4)} | ${c.note || ''} |\n`;
    }
  }

  // Lifecycle costs
  const categoryLabels: Record<string, string> = {
    contract: 'Contracts (EVM gas)',
    bulletin: 'Bulletin (storage)',
    native: 'Native transfers',
    deposit: 'Storage deposits (net)',
  };

  if (costs.lifecycles.length > 0) {
    md += `\n## Lifecycle Costs\n\n`;
    for (const lifecycle of costs.lifecycles) {
      md += `### ${lifecycle.name}\n\n`;
      md += `| Step | DOT | USD | Note |\n`;
      md += `|------|----:|----:|------|\n`;
      for (const step of lifecycle.steps) {
        const dotStr = step.dot.toFixed(6);
        const usdStr = step.dot >= 0 ? `$${(step.dot * dotPrice).toFixed(4)}` : `-$${(Math.abs(step.dot) * dotPrice).toFixed(4)}`;
        md += `| ${step.step} | ${dotStr} | ${usdStr} | ${step.note || ''} |\n`;
      }
      md += `| **NET COST** | **${lifecycle.total.toFixed(6)}** | **$${(lifecycle.total * dotPrice).toFixed(4)}** | |\n\n`;

      // Breakdown by category
      md += `#### Breakdown by Category\n\n`;
      md += `| Category | DOT | USD | % |\n`;
      md += `|----------|----:|----:|--:|\n`;
      for (const [cat, dot] of Object.entries(lifecycle.breakdown)) {
        if (dot === 0) continue;
        const label = categoryLabels[cat] || cat;
        const pct = lifecycle.total > 0 ? ((dot / lifecycle.total) * 100).toFixed(1) : '0.0';
        const usdStr = dot >= 0 ? `$${(dot * dotPrice).toFixed(4)}` : `-$${(Math.abs(dot) * dotPrice).toFixed(4)}`;
        md += `| ${label} | ${dot.toFixed(6)} | ${usdStr} | ${pct}% |\n`;
      }
      md += `\n`;
    }
  }

  if (costs.hasEstimates) {
    md += `\n> **Note:** Function costs are estimates based on expected storage writes, events, and computation. Actual costs may vary.\n`;
  }

  if (analysis.pallets.length) {
    md += `\n## Substrate Pallets\n\n`;
    md += analysis.pallets.map(p => `- ${p}`).join('\n') + '\n';
  }

  return md;
}

// ============ Main ============

async function main() {
  const repoPath = process.argv[2];
  if (!repoPath) {
    console.error('Usage: npm run analyze <repo-path>');
    process.exit(1);
  }

  console.log('='.repeat(60));
  console.log('Cost Model Analyzer');
  console.log('='.repeat(60));
  console.log(`\nAnalyzing: ${repoPath}`);

  // Scan & analyze
  const files = await scanRepo(repoPath);
  console.log(`  ${files.length} source files`);

  const analysis = await analyzeRepo(repoPath, files);
  console.log(`  ${analysis.contracts.length} contracts, ${analysis.pallets.length} pallets`);

  // Load data
  const [benchmarks, dotPrice] = await Promise.all([loadBenchmarks(), fetchDotPrice()]);
  console.log(`  DOT: $${dotPrice.toFixed(2)}, ${benchmarks.functions.length} function benchmarks`);

  // Calculate & display
  const costs = calculateUnitCosts(analysis, benchmarks, dotPrice);
  display(analysis, costs, dotPrice);

  // Save report
  await mkdir('output', { recursive: true });
  const outputPath = `output/unit_economics_${analysis.name}.md`;
  await writeFile(outputPath, generateMarkdown(analysis, costs, dotPrice));
  console.log(`Report: ${outputPath}\n`);
}

main().catch(e => { console.error(e.message); process.exit(1); });
