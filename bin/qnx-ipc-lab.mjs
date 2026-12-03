#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  analyzeIpcTrace,
  exportReportAsMarkdown,
  simulateWhatIf,
} from '../dist-cli/ipcAnalyzer.js';
import { decodeKevBinary, parseAnyTraceInput } from '../dist-cli/kevDecoder.js';
import { SCENARIO_LIST, SCENARIOS } from '../dist-cli/scenarios.js';

const SCENARIO_ALIASES = {
  healthy: 'healthy-resmgr',
  'healthy-resmgr': 'healthy-resmgr',
  inversion: 'priority-inversion',
  'priority-inversion': 'priority-inversion',
  deadlock: 'deadlock-cycle',
  'deadlock-cycle': 'deadlock-cycle',
  pulse: 'pulse-overflow',
  'pulse-overflow': 'pulse-overflow',
};

function printHelp() {
  console.log(`qnx-ipc-lab — QNX Neutrino Synchronous IPC & .kev Kernel Trace Analyzer

Usage:
  node bin/qnx-ipc-lab.mjs [options]

Options:
  --scenario <name>   Built-in scenario: healthy-resmgr | priority-inversion | deadlock-cycle | pulse-overflow
                      (short aliases: healthy, inversion, deadlock, pulse)
  --input <file>      Analyze a .kev binary file, QKEV hex dump, traceprinter text, or JSON trace
  --json              Emit machine-readable JSON report
  --markdown          Emit Markdown audit report
  --decode-kev        Include decoded kernel event packet table
  --whatif-pi         Simulate enabling kernel priority inheritance & 4-thread pool
  --list-scenarios    List built-in scenarios
  -h, --help          Show this help
`);
}

function parseArgs(argv) {
  const args = {
    scenario: 'healthy-resmgr',
    input: undefined,
    json: false,
    markdown: false,
    decodeKev: false,
    whatifPi: false,
    listScenarios: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '-h' || a === '--help') args.help = true;
    else if (a === '--json') args.json = true;
    else if (a === '--markdown') args.markdown = true;
    else if (a === '--decode-kev') args.decodeKev = true;
    else if (a === '--whatif-pi') args.whatifPi = true;
    else if (a === '--list-scenarios') args.listScenarios = true;
    else if (a === '--scenario' && argv[i + 1]) {
      args.scenario = argv[++i];
    } else if (a === '--input' && argv[i + 1]) {
      args.input = argv[++i];
    }
  }
  return args;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    printHelp();
    process.exit(0);
  }

  if (args.listScenarios) {
    for (const s of SCENARIO_LIST) {
      console.log(`${s.id.padEnd(20)} [${s.expectedStatus}] ${s.name}`);
    }
    process.exit(0);
  }

  let packets;
  let meta;

  if (args.input) {
    const resolved = path.resolve(process.cwd(), args.input);
    const buf = fs.readFileSync(resolved);
    // Check QKEV magic bytes 0x51 0x4b 0x45 0x56
    if (buf.length >= 4 && buf[0] === 0x51 && buf[1] === 0x4b && buf[2] === 0x45 && buf[3] === 0x56) {
      const decoded = decodeKevBinary(new Uint8Array(buf));
      packets = decoded.packets;
      meta = {
        scenarioId: path.basename(resolved),
        title: `Binary .kev trace (${path.basename(resolved)})`,
      };
    } else {
      const parsed = parseAnyTraceInput(buf.toString('utf8'));
      packets = parsed.packets;
      meta = {
        scenarioId: path.basename(resolved),
        title: `${parsed.format} trace (${path.basename(resolved)})`,
      };
    }
  } else {
    const canonical = SCENARIO_ALIASES[args.scenario];
    if (!canonical || !SCENARIOS[canonical]) {
      console.error(`Unknown scenario "${args.scenario}". Run with --list-scenarios.`);
      process.exit(1);
    }
    const sc = SCENARIOS[canonical];
    packets = sc.packets;
    meta = {
      scenarioId: sc.id,
      title: sc.name,
      summary: sc.subtitle,
    };
  }

  const report = analyzeIpcTrace(packets, meta);
  const whatIf = args.whatifPi
    ? simulateWhatIf(report, {
        enablePriorityInheritance: true,
        serverThreadPoolSize: 4,
        enableUnblockFlag: true,
        pulseQueueLimit: 32,
      })
    : undefined;

  if (args.json) {
    const payload = {
      ...report,
      ...(args.decodeKev ? { packets } : {}),
      ...(whatIf ? { whatIf } : {}),
    };
    console.log(JSON.stringify(payload, null, 2));
    return;
  }

  if (args.markdown) {
    console.log(exportReportAsMarkdown(report));
    return;
  }

  console.log(`=== QnxIpcLab: ${report.title} ===`);
  console.log(`Status: ${report.healthStatus.toUpperCase()} | Packets: ${report.packetCount} | Window: ${report.totalDurationUs} us`);
  console.log(`Latency (Send->Reply): p50=${report.latency.p50Us}us p95=${report.latency.p95Us}us p99=${report.latency.p99Us}us max=${report.latency.maxUs}us`);
  console.log(`Deadlock cycles: ${report.deadlockCycles.length} | Priority inversions: ${report.inversionAlerts.length}`);
  if (report.deadlockCycles.length > 0) {
    for (const c of report.deadlockCycles) {
      console.log(`  [DEADLOCK] ${c.reason}`);
    }
  }
  if (report.inversionAlerts.length > 0) {
    for (const inv of report.inversionAlerts) {
      console.log(`  [INVERSION] ${inv.highThreadId} (P${inv.highPriority}) blocked by ${inv.lowThreadId} (base P${inv.lowBasePriority}, eff P${inv.lowEffectivePriority}) for ${inv.durationUs}us`);
    }
  }
  if (whatIf) {
    console.log(`What-If Verdict: ${whatIf.verdict}`);
  }
}

const isDirectRun =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isDirectRun) {
  main();
}
