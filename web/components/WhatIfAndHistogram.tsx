import { useMemo, useState } from 'react';
import { Download, FileCode2, SlidersHorizontal } from 'lucide-react';
import { simulateWhatIf } from '@shared/ipcAnalyzer';
import type { IpcAnalysisReport, WhatIfOptions } from '@shared/types';

interface WhatIfAndHistogramProps {
  report: IpcAnalysisReport;
  onExportMarkdown: () => void;
  onExportJson: () => void;
}

export function WhatIfAndHistogram({
  report,
  onExportMarkdown,
  onExportJson,
}: WhatIfAndHistogramProps) {
  const [opts, setOpts] = useState<WhatIfOptions>({
    enablePriorityInheritance: true,
    serverThreadPoolSize: 2,
    enableUnblockFlag: true,
    pulseQueueLimit: 16,
  });

  const whatIf = useMemo(() => simulateWhatIf(report, opts), [report, opts]);
  const maxBinCount = Math.max(1, ...report.latency.histogram.map((b) => b.count));

  return (
    <section
      aria-label="What-If Priority Inheritance Lab and Latency Distribution"
      className="grid grid-cols-1 gap-4 lg:grid-cols-12"
    >
      {/* What-If Simulator (7 cols) */}
      <div className="rounded-xl border border-white/[0.08] bg-[#181C22] p-5 lg:col-span-7">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <SlidersHorizontal size={16} strokeWidth={1.5} className="text-[#9CA3AF]" />
            <h3 className="text-[15px] font-medium text-[#F3F4F6]">
              Priority-inheritance what-if lab
            </h3>
          </div>
          <span className="font-mono text-[12px] text-[#6B7280]">
            ChannelCreate &amp; pool model
          </span>
        </div>

        <p className="mt-1 text-[13px] text-[#9CA3AF]">
          Toggle QNX kernel channel flags and dispatch thread pool parameters to project tail latency and inversion safety.
        </p>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="flex cursor-pointer items-center justify-between rounded-lg border border-white/[0.08] bg-[#222730] px-3 py-2.5">
            <div>
              <div className="text-[13px] font-medium text-[#F3F4F6]">
                Kernel priority inheritance
              </div>
              <div className="font-mono text-[11px] text-[#6B7280]">
                Omit _NTO_CHF_FIXED_PRIORITY
              </div>
            </div>
            <input
              type="checkbox"
              checked={opts.enablePriorityInheritance}
              onChange={(e) =>
                setOpts((prev) => ({ ...prev, enablePriorityInheritance: e.target.checked }))
              }
              className="h-4 w-4 accent-[#F59E0B]"
            />
          </label>

          <label className="flex cursor-pointer items-center justify-between rounded-lg border border-white/[0.08] bg-[#222730] px-3 py-2.5">
            <div>
              <div className="text-[13px] font-medium text-[#F3F4F6]">
                Client unblock guard
              </div>
              <div className="font-mono text-[11px] text-[#6B7280]">
                Arm _NTO_CHF_UNBLOCK
              </div>
            </div>
            <input
              type="checkbox"
              checked={opts.enableUnblockFlag}
              onChange={(e) =>
                setOpts((prev) => ({ ...prev, enableUnblockFlag: e.target.checked }))
              }
              className="h-4 w-4 accent-[#F59E0B]"
            />
          </label>

          <div className="rounded-lg border border-white/[0.08] bg-[#222730] px-3 py-2.5">
            <div className="flex items-center justify-between text-[13px]">
              <span className="text-[#F3F4F6]">Server thread pool</span>
              <span className="font-mono tabular-nums text-[#F59E0B]">
                {opts.serverThreadPoolSize} threads
              </span>
            </div>
            <input
              type="range"
              min={1}
              max={8}
              value={opts.serverThreadPoolSize}
              onChange={(e) =>
                setOpts((prev) => ({
                  ...prev,
                  serverThreadPoolSize: Number(e.target.value),
                }))
              }
              className="mt-2 w-full accent-[#F59E0B]"
            />
          </div>

          <div className="rounded-lg border border-white/[0.08] bg-[#222730] px-3 py-2.5">
            <div className="flex items-center justify-between text-[13px]">
              <span className="text-[#F3F4F6]">Pulse queue depth limit</span>
              <span className="font-mono tabular-nums text-[#F59E0B]">
                {opts.pulseQueueLimit} pulses
              </span>
            </div>
            <input
              type="range"
              min={4}
              max={64}
              step={4}
              value={opts.pulseQueueLimit}
              onChange={(e) =>
                setOpts((prev) => ({
                  ...prev,
                  pulseQueueLimit: Number(e.target.value),
                }))
              }
              className="mt-2 w-full accent-[#F59E0B]"
            />
          </div>
        </div>

        {/* Delta strip */}
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          {whatIf.deltas.map((d) => (
            <div
              key={d.metric}
              className="rounded-lg border border-white/[0.06] bg-[#111317] p-3"
            >
              <div className="text-[12px] text-[#9CA3AF]">{d.metric}</div>
              <div className="mt-1.5 flex items-baseline gap-2 font-mono text-[14px] tabular-nums">
                <span className="text-[#6B7280] line-through">{d.before}</span>
                <span className={d.improved ? 'text-[#10B981]' : 'text-[#EF4444]'}>
                  {d.after}
                </span>
              </div>
            </div>
          ))}
        </div>

        <div className="mt-3 rounded-lg border border-white/[0.06] bg-[#111317] px-3.5 py-2.5 text-[13px] text-[#F3F4F6]">
          {whatIf.verdict}
        </div>
      </div>

      {/* Latency Histogram & Export (5 cols) */}
      <div className="flex flex-col justify-between rounded-xl border border-white/[0.08] bg-[#181C22] p-5 lg:col-span-5">
        <div>
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[15px] font-medium text-[#F3F4F6]">
              Send-&gt;Reply latency histogram
            </h3>
            <span className="font-mono text-[12px] text-[#9CA3AF] tabular-nums">
              p50 {report.latency.p50Us} · p95 {report.latency.p95Us} · max {report.latency.maxUs} us
            </span>
          </div>

          <div className="mt-4 space-y-2.5 rounded-lg border border-white/[0.06] bg-[#111317] p-3.5">
            {report.latency.histogram.map((bin) => {
              const widthPct = Math.round((bin.count / maxBinCount) * 100);
              const containsP99 =
                report.latency.p99Us >= bin.minUs && report.latency.p99Us < bin.maxUs;
              return (
                <div key={bin.label} className="flex items-center gap-3">
                  <div className="w-24 shrink-0 font-mono text-[11px] text-[#9CA3AF] tabular-nums">
                    {bin.label}
                  </div>
                  <div className="h-4 flex-1 overflow-hidden rounded bg-[#222730]">
                    <div
                      style={{ width: `${bin.count > 0 ? Math.max(6, widthPct) : 0}%` }}
                      className={`h-full rounded ${
                        containsP99 ? 'bg-[#F59E0B]' : 'bg-[#4B5563]'
                      }`}
                    />
                  </div>
                  <div className="w-8 shrink-0 text-right font-mono text-[11px] text-[#F3F4F6] tabular-nums">
                    {bin.count}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-4">
          <span className="text-[12px] text-[#9CA3AF]">
            Export QNX conformance artifact
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onExportJson}
              className="instrument-transition inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#222730] px-3 text-[12px] font-medium text-[#F3F4F6] hover:border-white/20"
            >
              <FileCode2 size={14} strokeWidth={1.5} className="text-[#9CA3AF]" />
              <span>JSON</span>
            </button>
            <button
              type="button"
              onClick={onExportMarkdown}
              className="instrument-transition inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#222730] px-3 text-[12px] font-medium text-[#F3F4F6] hover:border-white/20"
            >
              <Download size={14} strokeWidth={1.5} className="text-[#9CA3AF]" />
              <span>Markdown</span>
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
