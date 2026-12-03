import type { IpcAnalysisReport } from '@shared/types';

interface StatStripProps {
  report: IpcAnalysisReport;
}

export function StatStrip({ report }: StatStripProps) {
  const pulseDrops = report.channels.reduce((acc, c) => acc + c.pulseDropCount, 0);
  const deadlockedThreads = report.nodes.filter((n) => n.inDeadlockCycle).length;

  const cards = [
    {
      label: 'Kernel trace events',
      value: `${report.packetCount}`,
      subtext: `${report.totalDurationUs.toLocaleString()} us capture window`,
      tone: 'text-[#F3F4F6]',
    },
    {
      label: 'p99 Send->Reply',
      value: `${report.latency.p99Us} us`,
      subtext: `p50 ${report.latency.p50Us} us across ${report.latency.sampleCount} calls`,
      tone: report.latency.p99Us > 1000 ? 'text-[#F59E0B]' : 'text-[#10B981]',
    },
    {
      label: 'Deadlock cycles',
      value: `${report.deadlockCycles.length}`,
      subtext:
        deadlockedThreads > 0
          ? `${deadlockedThreads} threads trapped in SEND/REPLY`
          : 'Acyclic wait-for graph',
      tone: report.deadlockCycles.length > 0 ? 'text-[#EF4444]' : 'text-[#10B981]',
    },
    {
      label: 'Priority inversions',
      value: `${report.inversionAlerts.length}`,
      subtext:
        pulseDrops > 0
          ? `${pulseDrops} dropped pulses (EAGAIN)`
          : report.inversionAlerts.length > 0
            ? 'Fixed-priority or non-PI mutex'
            : 'Inheritance verified',
      tone:
        report.inversionAlerts.length > 0 || pulseDrops > 0
          ? 'text-[#EF4444]'
          : 'text-[#10B981]',
    },
  ];

  return (
    <section aria-label="IPC summary telemetry" className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {cards.map((card) => (
        <div
          key={card.label}
          className="rounded-xl border border-white/[0.08] bg-[#181C22] p-5"
        >
          <div className="text-[13px] font-normal text-[#9CA3AF]">{card.label}</div>
          <div className={`mt-2 font-mono text-[28px] font-medium leading-none tabular-nums ${card.tone}`}>
            {card.value}
          </div>
          <div className="mt-2 font-mono text-[12px] text-[#6B7280] tabular-nums">
            {card.subtext}
          </div>
        </div>
      ))}
    </section>
  );
}
