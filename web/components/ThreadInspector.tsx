import { AlertTriangle, CheckCircle2, ShieldAlert } from 'lucide-react';
import type { IpcAnalysisReport } from '@shared/types';

interface ThreadInspectorProps {
  report: IpcAnalysisReport;
  selectedThreadId: string | null;
  selectedEdgeId: string | null;
}

export function ThreadInspector({
  report,
  selectedThreadId,
  selectedEdgeId,
}: ThreadInspectorProps) {
  const selectedThread =
    report.nodes.find((n) => n.id === selectedThreadId) ?? report.nodes[0];
  const selectedEdge = report.edges.find((e) => e.id === selectedEdgeId);

  return (
    <aside className="flex flex-col gap-4">
      {/* Selected Node or Edge Card */}
      <div className="rounded-xl border border-white/[0.08] bg-[#181C22] p-5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[14px] font-medium text-[#F3F4F6]">
            {selectedEdge ? 'Selected IPC edge' : 'Selected thread'}
          </h3>
          {selectedEdge ? (
            <span className="font-mono text-[12px] text-[#F59E0B]">{selectedEdge.kind}</span>
          ) : selectedThread ? (
            <span className="font-mono text-[12px] text-[#9CA3AF] tabular-nums">
              pid:{selectedThread.pid} tid:{selectedThread.tid}
            </span>
          ) : null}
        </div>

        {selectedEdge ? (
          <div className="mt-3 space-y-2.5 text-[13px]">
            <div className="flex items-center justify-between border-b border-white/[0.06] pb-2">
              <span className="text-[#9CA3AF]">Route</span>
              <span className="font-mono text-[#F3F4F6]">
                {selectedEdge.fromThreadId} -&gt; {selectedEdge.toThreadId}
              </span>
            </div>
            <div className="flex items-center justify-between border-b border-white/[0.06] pb-2">
              <span className="text-[#9CA3AF]">Messages</span>
              <span className="font-mono tabular-nums text-[#F3F4F6]">{selectedEdge.msgCount}</span>
            </div>
            <div className="flex items-center justify-between border-b border-white/[0.06] pb-2">
              <span className="text-[#9CA3AF]">Avg / Max latency</span>
              <span className="font-mono tabular-nums text-[#F3F4F6]">
                {selectedEdge.avgLatencyUs} us / {selectedEdge.maxLatencyUs} us
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[#9CA3AF]">Blocking status</span>
              <span
                className={`font-mono text-[12px] ${
                  selectedEdge.inCycle || selectedEdge.causesInversion
                    ? 'text-[#EF4444]'
                    : 'text-[#10B981]'
                }`}
              >
                {selectedEdge.inCycle
                  ? 'Deadlock cycle edge'
                  : selectedEdge.causesInversion
                    ? 'Inversion trigger'
                    : selectedEdge.isBlocking
                      ? 'Currently blocked'
                      : 'Completed'}
              </span>
            </div>
          </div>
        ) : selectedThread ? (
          <div className="mt-3 space-y-2.5 text-[13px]">
            <div className="flex items-center justify-between border-b border-white/[0.06] pb-2">
              <span className="text-[#9CA3AF]">Process / Thread</span>
              <span className="font-mono text-[#F3F4F6]">
                {selectedThread.processName} ({selectedThread.threadName})
              </span>
            </div>
            <div className="flex items-center justify-between border-b border-white/[0.06] pb-2">
              <span className="text-[#9CA3AF]">Priority (base / effective)</span>
              <span className="font-mono tabular-nums text-[#F3F4F6]">
                P{selectedThread.basePriority} / P{selectedThread.effectivePriority}
              </span>
            </div>
            <div className="flex items-center justify-between border-b border-white/[0.06] pb-2">
              <span className="text-[#9CA3AF]">State</span>
              <span
                className={`font-mono text-[12px] ${
                  selectedThread.inDeadlockCycle || selectedThread.inInversion
                    ? 'text-[#EF4444]'
                    : 'text-[#F3F4F6]'
                }`}
              >
                {selectedThread.state}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[#9CA3AF]">Blocked on</span>
              <span className="font-mono text-[12px] text-[#9CA3AF]">
                {selectedThread.blockedOnThreadId ?? selectedThread.blockedOnMutex ?? 'None'}
              </span>
            </div>
          </div>
        ) : null}
      </div>

      {/* Deadlock & Inversion Diagnostics */}
      <div className="rounded-xl border border-white/[0.08] bg-[#181C22] p-5">
        <h3 className="text-[14px] font-medium text-[#F3F4F6]">Kernel diagnostic findings</h3>
        <div className="mt-3 space-y-2.5">
          {report.deadlockCycles.map((cycle) => (
            <div
              key={cycle.id}
              className="rounded-lg border border-[#EF4444]/30 bg-[#222730] p-3"
            >
              <div className="flex items-center gap-2 text-[13px] font-medium text-[#EF4444]">
                <ShieldAlert size={16} strokeWidth={1.5} />
                <span>Circular MsgSend deadlock</span>
              </div>
              <p className="mt-1.5 font-mono text-[12px] text-[#F3F4F6]">{cycle.reason}</p>
            </div>
          ))}

          {report.inversionAlerts.map((inv) => (
            <div
              key={inv.id}
              className="rounded-lg border border-[#EF4444]/30 bg-[#222730] p-3"
            >
              <div className="flex items-center gap-2 text-[13px] font-medium text-[#EF4444]">
                <AlertTriangle size={16} strokeWidth={1.5} />
                <span>Priority inversion ({inv.durationUs} us)</span>
              </div>
              <p className="mt-1 text-[12px] text-[#9CA3AF]">
                Thread <span className="font-mono text-[#F3F4F6]">{inv.highThreadId}</span> (P{inv.highPriority}) stalled on{' '}
                <span className="font-mono text-[#F3F4F6]">{inv.lowThreadId}</span> (eff P{inv.lowEffectivePriority}).
              </p>
              <p className="mt-1.5 text-[12px] text-[#F59E0B]">{inv.mitigation}</p>
            </div>
          ))}

          {report.deadlockCycles.length === 0 && report.inversionAlerts.length === 0 && (
            <div className="flex items-start gap-2.5 rounded-lg border border-white/[0.08] bg-[#222730] p-3">
              <CheckCircle2 size={16} strokeWidth={1.5} className="mt-0.5 shrink-0 text-[#10B981]" />
              <p className="text-[13px] text-[#9CA3AF]">
                No deadlock cycles or priority inversions detected in this kernel trace.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Resource Manager Conformance */}
      <div className="rounded-xl border border-white/[0.08] bg-[#181C22] p-5">
        <div className="flex items-center justify-between">
          <h3 className="text-[14px] font-medium text-[#F3F4F6]">ResMgr conformance</h3>
          <span className="font-mono text-[12px] text-[#6B7280] tabular-nums">
            {report.resmgrChecks.length} checks
          </span>
        </div>
        <div className="mt-3 max-h-[260px] space-y-2 overflow-y-auto pr-1">
          {report.resmgrChecks.map((chk) => {
            const badgeColor =
              chk.status === 'pass'
                ? 'text-[#10B981]'
                : chk.status === 'warn'
                  ? 'text-[#F59E0B]'
                  : 'text-[#EF4444]';
            return (
              <div
                key={chk.id}
                className="rounded-lg border border-white/[0.06] bg-[#222730] p-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-mono text-[12px] text-[#F3F4F6]">
                    {chk.mountPath}
                  </span>
                  <span className={`font-mono text-[11px] font-medium ${badgeColor}`}>
                    {chk.status === 'pass' ? 'Pass' : chk.status === 'warn' ? 'Warn' : 'Fail'}
                  </span>
                </div>
                <div className="mt-1 text-[12px] text-[#9CA3AF]">{chk.rule}</div>
                <div className="mt-0.5 font-mono text-[11px] text-[#6B7280]">{chk.apiSymbol}</div>
              </div>
            );
          })}
        </div>
      </div>
    </aside>
  );
}
