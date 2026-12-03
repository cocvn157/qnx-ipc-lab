import { describe, expect, it } from 'vitest';
import {
  analyzeIpcTrace,
  exportReportAsMarkdown,
  simulateWhatIf,
} from '@shared/ipcAnalyzer';
import { parseAnyTraceInput } from '@shared/kevDecoder';
import { SCENARIOS } from '@shared/scenarios';

describe('ipcAnalyzer', () => {
  it('validates healthy-resmgr as healthy with zero deadlocks and zero inversions', () => {
    const sc = SCENARIOS['healthy-resmgr'];
    const report = analyzeIpcTrace(sc.packets, { scenarioId: sc.id, title: sc.name });
    expect(report.healthStatus).toBe('healthy');
    expect(report.deadlockCycles).toHaveLength(0);
    expect(report.inversionAlerts).toHaveLength(0);
    expect(report.latency.sampleCount).toBe(4);
    expect(report.latency.p99Us).toBeLessThan(200);
  });

  it('records PRIORITY_BOOST inheritance on perception_mgr (P18 -> P24)', () => {
    const report = analyzeIpcTrace(SCENARIOS['healthy-resmgr'].packets);
    const srv = report.nodes.find((n) => n.processName === 'perception_mgr');
    expect(srv).toBeDefined();
    expect(srv!.basePriority).toBe(18);
    expect(srv!.peakPriority).toBe(24);
  });

  it('detects priority inversions in priority-inversion scenario', () => {
    const sc = SCENARIOS['priority-inversion'];
    const report = analyzeIpcTrace(sc.packets, { scenarioId: sc.id, title: sc.name });
    expect(report.healthStatus).toBe('critical');
    expect(report.deadlockCycles).toHaveLength(0);
    expect(report.inversionAlerts.length).toBeGreaterThanOrEqual(2);
    expect(report.inversionAlerts[0].fixedPriorityEnabled).toBe(true);
    expect(report.latency.p99Us).toBeGreaterThan(2000);
  });

  it('flags _NTO_CHF_FIXED_PRIORITY failure in resmgr conformance checks', () => {
    const report = analyzeIpcTrace(SCENARIOS['priority-inversion'].packets);
    const piCheck = report.resmgrChecks.find((c) => c.rule === 'Priority Inheritance enabled');
    expect(piCheck).toBeDefined();
    expect(piCheck!.status).toBe('fail');
  });

  it('detects 3-node circular MsgSend deadlock cycle', () => {
    const sc = SCENARIOS['deadlock-cycle'];
    const report = analyzeIpcTrace(sc.packets, { scenarioId: sc.id, title: sc.name });
    expect(report.healthStatus).toBe('critical');
    expect(report.deadlockCycles).toHaveLength(1);
    expect(report.deadlockCycles[0].threadIds).toHaveLength(3);
    expect(report.nodes.every((n) => n.inDeadlockCycle)).toBe(true);
    expect(report.nodes.every((n) => n.state === 'DEADLOCKED')).toBe(true);
  });

  it('marks cycle edges in deadlock-cycle scenario', () => {
    const report = analyzeIpcTrace(SCENARIOS['deadlock-cycle'].packets);
    const cycleEdges = report.edges.filter((e) => e.inCycle);
    expect(cycleEdges).toHaveLength(3);
  });

  it('detects pulse overflow drops in pulse-overflow scenario', () => {
    const sc = SCENARIOS['pulse-overflow'];
    const report = analyzeIpcTrace(sc.packets, { scenarioId: sc.id, title: sc.name });
    expect(report.healthStatus).toBe('critical');
    const navCh = report.channels.find((c) => c.ownerProcess === 'nav_estimator');
    expect(navCh).toBeDefined();
    expect(navCh!.pulseDropCount).toBe(3);
    expect(navCh!.maxQueueDepth).toBeGreaterThanOrEqual(9);
  });

  it('flags pulse queue headroom fail check on pulse overflow', () => {
    const report = analyzeIpcTrace(SCENARIOS['pulse-overflow'].packets);
    const pulseChk = report.resmgrChecks.find((c) => c.rule === 'Pulse queue headroom');
    expect(pulseChk).toBeDefined();
    expect(pulseChk!.status).toBe('fail');
  });

  it('detects a custom 2-thread MsgSend deadlock cycle', () => {
    const trace = `
t:00000100 CPU:00 COMM:SND_MESSAGE pid:100 tid:1 proc:svc_a prio:20 base:20 target_pid:200 target_tid:1 target_proc:svc_b chid:1 rcvid:0x1
t:00000120 CPU:00 COMM:REC_MESSAGE pid:200 tid:1 proc:svc_b prio:20 base:20 target_pid:100 target_tid:1 target_proc:svc_a chid:1 rcvid:0x1
t:00000140 CPU:00 COMM:SND_MESSAGE pid:200 tid:1 proc:svc_b prio:20 base:20 target_pid:100 target_tid:1 target_proc:svc_a chid:1 rcvid:0x2
`;
    const parsed = parseAnyTraceInput(trace);
    const report = analyzeIpcTrace(parsed.packets);
    expect(report.deadlockCycles).toHaveLength(1);
    expect(report.deadlockCycles[0].threadIds).toEqual(['100:1', '200:1']);
  });

  it('detects mutex inversion when low-prio thread holds mutex and high-prio thread blocks', () => {
    const trace = `
t:00000050 CPU:00 KER_CALL:MUTEX_LOCK pid:10 tid:1 proc:low_task prio:8 base:8 mutex:0xdeadbeef
t:00000100 CPU:01 KER_CALL:MUTEX_LOCK pid:20 tid:1 proc:rt_task prio:55 base:55 mutex:0xdeadbeef
t:00000800 CPU:00 KER_CALL:MUTEX_UNLOCK pid:10 tid:1 proc:low_task prio:8 base:8 mutex:0xdeadbeef
`;
    const parsed = parseAnyTraceInput(trace);
    const report = analyzeIpcTrace(parsed.packets);
    expect(report.inversionAlerts).toHaveLength(1);
    expect(report.inversionAlerts[0].mutexAddr).toBe('0xdeadbeef');
    expect(report.inversionAlerts[0].durationUs).toBe(700);
  });

  it('computes accurate latency percentiles and histogram bin sums', () => {
    const report = analyzeIpcTrace(SCENARIOS['healthy-resmgr'].packets);
    expect(report.latency.minUs).toBeLessThanOrEqual(report.latency.p50Us);
    expect(report.latency.p50Us).toBeLessThanOrEqual(report.latency.p95Us);
    expect(report.latency.p95Us).toBeLessThanOrEqual(report.latency.p99Us);
    expect(report.latency.p99Us).toBeLessThanOrEqual(report.latency.maxUs);
    const totalBins = report.latency.histogram.reduce((acc, b) => acc + b.count, 0);
    expect(totalBins).toBe(report.latency.sampleCount);
  });

  it('handles empty packet arrays gracefully', () => {
    const report = analyzeIpcTrace([]);
    expect(report.packetCount).toBe(0);
    expect(report.nodes).toHaveLength(0);
    expect(report.latency.sampleCount).toBe(0);
    expect(report.healthStatus).toBe('healthy');
  });

  it('generates timeline spans for every thread in a trace', () => {
    const report = analyzeIpcTrace(SCENARIOS['healthy-resmgr'].packets);
    const threadIdsInSpans = new Set(report.timelineSpans.map((s) => s.threadId));
    expect(threadIdsInSpans.size).toBe(report.nodes.length);
  });

  it('simulateWhatIf resolves inversions and cuts p99 when PI is enabled', () => {
    const report = analyzeIpcTrace(SCENARIOS['priority-inversion'].packets);
    const sim = simulateWhatIf(report, {
      enablePriorityInheritance: true,
      serverThreadPoolSize: 2,
      enableUnblockFlag: true,
      pulseQueueLimit: 16,
    });
    expect(sim.baselineInversions).toBeGreaterThan(0);
    expect(sim.simulatedInversions).toBe(0);
    expect(sim.simulatedP99Us).toBeLessThan(sim.baselineP99Us);
  });

  it('simulateWhatIf warns when PI is disabled on healthy multi-priority workload', () => {
    const report = analyzeIpcTrace(SCENARIOS['healthy-resmgr'].packets);
    const sim = simulateWhatIf(report, {
      enablePriorityInheritance: false,
      serverThreadPoolSize: 1,
      enableUnblockFlag: false,
      pulseQueueLimit: 8,
    });
    expect(sim.simulatedInversions).toBe(1);
    expect(sim.simulatedP99Us).toBeGreaterThan(sim.baselineP99Us);
    expect(sim.verdict).toMatch(/Warning/);
  });

  it('simulateWhatIf reduces pulse drops with larger thread pool and pulse queue limit', () => {
    const report = analyzeIpcTrace(SCENARIOS['pulse-overflow'].packets);
    const sim = simulateWhatIf(report, {
      enablePriorityInheritance: true,
      serverThreadPoolSize: 4,
      enableUnblockFlag: true,
      pulseQueueLimit: 32,
    });
    expect(sim.baselinePulseDrops).toBe(3);
    expect(sim.simulatedPulseDrops).toBe(0);
  });

  it('simulateWhatIf explains circular deadlock cannot be fixed by thread pool alone', () => {
    const report = analyzeIpcTrace(SCENARIOS['deadlock-cycle'].packets);
    const sim = simulateWhatIf(report, {
      enablePriorityInheritance: true,
      serverThreadPoolSize: 8,
      enableUnblockFlag: true,
      pulseQueueLimit: 32,
    });
    expect(sim.verdict).toMatch(/Circular MsgSend deadlock/);
  });

  it('exports comprehensive Markdown audit report', () => {
    const sc = SCENARIOS['priority-inversion'];
    const report = analyzeIpcTrace(sc.packets, { scenarioId: sc.id, title: sc.name });
    const md = exportReportAsMarkdown(report);
    expect(md).toContain('# QnxIpcLab Audit Report:');
    expect(md).toContain('## Threads & Priority Inheritance');
    expect(md).toContain('## Deadlock Cycles');
    expect(md).toContain('## Priority Inversion Alerts');
    expect(md).toContain('## Resource Manager Conformance');
    expect(md).toContain('aeb_brake_ctrl');
  });

  it('checks _NTO_CHF_UNBLOCK pass vs warn status accurately', () => {
    const healthy = analyzeIpcTrace(SCENARIOS['healthy-resmgr'].packets);
    const healthyUnblock = healthy.resmgrChecks.find((c) => c.apiSymbol === '_NTO_CHF_UNBLOCK');
    expect(healthyUnblock?.status).toBe('pass');

    const inv = analyzeIpcTrace(SCENARIOS['priority-inversion'].packets);
    const invUnblock = inv.resmgrChecks.find((c) => c.apiSymbol === '_NTO_CHF_UNBLOCK');
    expect(invUnblock?.status).toBe('warn');
  });

  it('tracks mount paths onto channels from CHANNEL_CREATE and RESMGR_IO_MSG', () => {
    const report = analyzeIpcTrace(SCENARIOS['healthy-resmgr'].packets);
    expect(report.channels.some((c) => c.mountPath === '/dev/perception0')).toBe(true);
  });

  it('orders nodes descending by effective priority', () => {
    const report = analyzeIpcTrace(SCENARIOS['priority-inversion'].packets);
    for (let i = 1; i < report.nodes.length; i += 1) {
      expect(report.nodes[i - 1].effectivePriority).toBeGreaterThanOrEqual(
        report.nodes[i].effectivePriority
      );
    }
  });

  it('marks custom summary in analyzeIpcTrace when provided', () => {
    const report = analyzeIpcTrace(SCENARIOS['healthy-resmgr'].packets, {
      scenarioId: 'custom-id',
      title: 'Custom Title',
      summary: 'Custom Summary',
    });
    expect(report.scenarioId).toBe('custom-id');
    expect(report.title).toBe('Custom Title');
    expect(report.summary).toBe('Custom Summary');
  });
});
