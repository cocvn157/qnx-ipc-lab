import { Code2, Download, FileUp, Network, Terminal } from 'lucide-react';
import { SCENARIO_LIST } from '@shared/scenarios';
import type { IpcAnalysisReport, ScenarioId } from '@shared/types';

export type ActiveTab = 'workbench' | 'packets' | 'codelab';

interface HeaderProps {
  activeTab: ActiveTab;
  onTabChange: (tab: ActiveTab) => void;
  selectedScenarioId: ScenarioId | 'custom';
  onSelectScenario: (id: ScenarioId) => void;
  onOpenTraceLoader: () => void;
  onExportMarkdown: () => void;
  report: IpcAnalysisReport;
}

export function Header({
  activeTab,
  onTabChange,
  selectedScenarioId,
  onSelectScenario,
  onOpenTraceLoader,
  onExportMarkdown,
  report,
}: HeaderProps) {
  const statusColor =
    report.healthStatus === 'healthy'
      ? 'bg-[#10B981]'
      : report.healthStatus === 'warning'
        ? 'bg-[#F59E0B]'
        : 'bg-[#EF4444]';

  const statusLabel =
    report.healthStatus === 'healthy'
      ? 'Nominal'
      : report.healthStatus === 'warning'
        ? 'Advisory'
        : 'Fault detected';

  return (
    <header className="sticky top-0 z-30 border-b border-white/[0.08] bg-[#111317]/95 backdrop-blur-sm">
      <div className="mx-auto flex max-w-[1520px] flex-wrap items-center justify-between gap-4 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-6">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              onTabChange('workbench');
            }}
            className="flex items-center gap-2.5 text-[#F3F4F6] no-underline"
          >
            <svg
              width="24"
              height="24"
              viewBox="0 0 32 32"
              aria-hidden="true"
              className="shrink-0"
            >
              <rect width="32" height="32" rx="6" fill="#181C22" stroke="#2D333D" strokeWidth="1.5" />
              <path
                d="M8 22V10h4l4 6 4-6h4v12h-3.2v-7.1l-3.6 5.3h-2.4l-3.6-5.3V22H8z"
                fill="#F59E0B"
              />
            </svg>
            <span className="text-[16px] font-semibold tracking-tight text-[#F3F4F6]">
              QnxIpcLab
            </span>
          </a>

          <nav aria-label="Primary views" className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onTabChange('workbench')}
              className={`instrument-transition inline-flex h-8 items-center gap-2 rounded-lg px-3 text-[13px] font-medium ${
                activeTab === 'workbench'
                  ? 'bg-[#222730] text-[#F3F4F6] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'
                  : 'text-[#9CA3AF] hover:bg-[#181C22] hover:text-[#F3F4F6]'
              }`}
            >
              <Network size={16} strokeWidth={1.5} className="shrink-0" />
              <span>IPC Workbench</span>
            </button>
            <button
              type="button"
              onClick={() => onTabChange('packets')}
              className={`instrument-transition inline-flex h-8 items-center gap-2 rounded-lg px-3 text-[13px] font-medium ${
                activeTab === 'packets'
                  ? 'bg-[#222730] text-[#F3F4F6] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'
                  : 'text-[#9CA3AF] hover:bg-[#181C22] hover:text-[#F3F4F6]'
              }`}
            >
              <Terminal size={16} strokeWidth={1.5} className="shrink-0" />
              <span>.kev Decoder</span>
            </button>
            <button
              type="button"
              onClick={() => onTabChange('codelab')}
              className={`instrument-transition inline-flex h-8 items-center gap-2 rounded-lg px-3 text-[13px] font-medium ${
                activeTab === 'codelab'
                  ? 'bg-[#222730] text-[#F3F4F6] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'
                  : 'text-[#9CA3AF] hover:bg-[#181C22] hover:text-[#F3F4F6]'
              }`}
            >
              <Code2 size={16} strokeWidth={1.5} className="shrink-0" />
              <span>IPC Codelab</span>
            </button>
          </nav>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="hidden items-center gap-2 rounded-lg border border-white/[0.08] bg-[#181C22] px-2.5 py-1.5 text-[12px] text-[#9CA3AF] xl:flex">
            <span className={`h-2 w-2 rounded-full ${statusColor}`} />
            <span className="font-mono tabular-nums text-[#F3F4F6]">{statusLabel}</span>
          </div>

          <label className="sr-only" htmlFor="scenario-select">
            Select QNX trace scenario
          </label>
          <select
            id="scenario-select"
            value={selectedScenarioId === 'custom' ? '' : selectedScenarioId}
            onChange={(e) => {
              if (e.target.value) {
                onSelectScenario(e.target.value as ScenarioId);
              }
            }}
            className="instrument-transition h-9 rounded-lg border border-white/[0.08] bg-[#222730] px-3 text-[13px] font-medium text-[#F3F4F6] focus:border-[#F59E0B] focus:outline-none"
          >
            {selectedScenarioId === 'custom' && (
              <option value="">Custom uploaded trace</option>
            )}
            {SCENARIO_LIST.map((s) => (
              <option key={s.id} value={s.id}>
                {s.shortLabel} — {s.category}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={onOpenTraceLoader}
            className="instrument-transition inline-flex h-9 items-center gap-2 rounded-lg border border-white/[0.08] bg-[#222730] px-3 text-[13px] font-medium text-[#F3F4F6] hover:border-white/20 hover:bg-[#2A303B]"
          >
            <FileUp size={16} strokeWidth={1.5} className="text-[#9CA3AF]" />
            <span>Load trace</span>
          </button>

          <button
            type="button"
            onClick={onExportMarkdown}
            className="instrument-transition inline-flex h-9 items-center gap-2 rounded-lg bg-[#F59E0B] px-3.5 text-[13px] font-medium text-[#111317] hover:bg-[#FBBF24] active:scale-[0.98]"
          >
            <Download size={16} strokeWidth={1.5} className="text-[#111317]" />
            <span>Export audit</span>
          </button>
        </div>
      </div>
    </header>
  );
}
