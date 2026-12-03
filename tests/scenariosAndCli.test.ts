import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CODELAB_MODULES } from '@shared/codelab';
import { analyzeIpcTrace } from '@shared/ipcAnalyzer';
import { decodeKevHex } from '@shared/kevDecoder';
import { SCENARIO_LIST, SCENARIOS } from '@shared/scenarios';

const ROOT_DIR = path.resolve(__dirname, '..');
const CLI_PATH = path.join(ROOT_DIR, 'bin', 'qnx-ipc-lab.mjs');
const DIST_CLI = path.join(ROOT_DIR, 'dist-cli', 'ipcAnalyzer.js');

describe('scenarios, codelab, and CLI', () => {
  it('provides 4 distinct built-in QNX 8.0 scenarios', () => {
    expect(SCENARIO_LIST).toHaveLength(4);
    const ids = new Set(SCENARIO_LIST.map((s) => s.id));
    expect(ids.size).toBe(4);
  });

  it('every scenario binaryHex decodes back to the exact packet count', () => {
    for (const sc of SCENARIO_LIST) {
      const decoded = decodeKevHex(sc.binaryHex);
      expect(decoded.packets).toHaveLength(sc.packets.length);
      const report = analyzeIpcTrace(decoded.packets, { scenarioId: sc.id, title: sc.name });
      expect(report.healthStatus).toBe(sc.expectedStatus);
    }
  });

  it('provides 5 codelab modules with valid linked scenarios and answers', () => {
    expect(CODELAB_MODULES).toHaveLength(5);
    for (const mod of CODELAB_MODULES) {
      expect(SCENARIOS[mod.linkedScenarioId]).toBeDefined();
      expect(mod.correctOptionIndex).toBeGreaterThanOrEqual(0);
      expect(mod.correctOptionIndex).toBeLessThan(mod.checkpointOptions.length);
      expect(mod.cSnippet.length).toBeGreaterThan(20);
    }
  });

  it('contains real QNX 8.0 C target probe sources', () => {
    const resmgrC = fs.readFileSync(path.join(ROOT_DIR, 'qnx_target', 'resmgr_probe.c'), 'utf8');
    const benchC = fs.readFileSync(path.join(ROOT_DIR, 'qnx_target', 'ipc_latency_bench.c'), 'utf8');
    expect(resmgrC).toContain('<sys/neutrino.h>');
    expect(resmgrC).toContain('<sys/iofunc.h>');
    expect(resmgrC).toContain('<sys/dispatch.h>');
    expect(resmgrC).toContain('_NTO_CHF_FIXED_PRIORITY');
    expect(benchC).toContain('MsgSendv');
    expect(benchC).toContain('TraceEvent(_NTO_TRACE_INSERTUSRSTREVENTMS');
  });

  it('CLI --list-scenarios lists all 4 scenarios', () => {
    if (!fs.existsSync(DIST_CLI)) return;
    const out = execFileSync('node', [CLI_PATH, '--list-scenarios'], { encoding: 'utf8' });
    expect(out).toContain('healthy-resmgr');
    expect(out).toContain('priority-inversion');
    expect(out).toContain('deadlock-cycle');
    expect(out).toContain('pulse-overflow');
  });

  it('CLI --scenario deadlock --json detects deadlock cycle', () => {
    if (!fs.existsSync(DIST_CLI)) return;
    const out = execFileSync('node', [CLI_PATH, '--scenario', 'deadlock', '--json'], {
      encoding: 'utf8',
    });
    const parsed = JSON.parse(out);
    expect(parsed.scenarioId).toBe('deadlock-cycle');
    expect(parsed.deadlockCycles).toHaveLength(1);
    expect(parsed.healthStatus).toBe('critical');
  });

  it('CLI --scenario inversion --whatif-pi --json includes simulated PI fix', () => {
    if (!fs.existsSync(DIST_CLI)) return;
    const out = execFileSync(
      'node',
      [CLI_PATH, '--scenario', 'inversion', '--whatif-pi', '--json'],
      { encoding: 'utf8' }
    );
    const parsed = JSON.parse(out);
    expect(parsed.inversionAlerts.length).toBeGreaterThanOrEqual(2);
    expect(parsed.whatIf.simulatedInversions).toBe(0);
    expect(parsed.whatIf.simulatedP99Us).toBeLessThan(parsed.whatIf.baselineP99Us);
  });

  it('CLI --scenario healthy --markdown outputs markdown audit', () => {
    if (!fs.existsSync(DIST_CLI)) return;
    const out = execFileSync('node', [CLI_PATH, '--scenario', 'healthy', '--markdown'], {
      encoding: 'utf8',
    });
    expect(out).toContain('# QnxIpcLab Audit Report:');
    expect(out).toContain('`HEALTHY`');
  });

  it('CLI --input analyzes a traceprinter text file', () => {
    if (!fs.existsSync(DIST_CLI)) return;
    const tmpFile = path.join(ROOT_DIR, 'tests', '.tmp_trace.txt');
    fs.writeFileSync(tmpFile, SCENARIOS['healthy-resmgr'].textTrace, 'utf8');
    try {
      const out = execFileSync('node', [CLI_PATH, '--input', tmpFile, '--json'], {
        encoding: 'utf8',
      });
      const parsed = JSON.parse(out);
      expect(parsed.packetCount).toBe(SCENARIOS['healthy-resmgr'].packets.length);
      expect(parsed.healthStatus).toBe('healthy');
    } finally {
      fs.unlinkSync(tmpFile);
    }
  });

  it('CLI --input decodes a binary .kev file with QKEV header', () => {
    if (!fs.existsSync(DIST_CLI)) return;
    const tmpKev = path.join(ROOT_DIR, 'tests', '.tmp_trace.kev');
    const hex = SCENARIOS['pulse-overflow'].binaryHex;
    const bytes = Buffer.from(hex, 'hex');
    fs.writeFileSync(tmpKev, bytes);
    try {
      const out = execFileSync('node', [CLI_PATH, '--input', tmpKev, '--json'], {
        encoding: 'utf8',
      });
      const parsed = JSON.parse(out);
      expect(parsed.packetCount).toBe(SCENARIOS['pulse-overflow'].packets.length);
      expect(parsed.healthStatus).toBe('critical');
    } finally {
      fs.unlinkSync(tmpKev);
    }
  });
});
