import { useState } from 'react';
import { ArrowUpRight, CheckCircle2, Copy } from 'lucide-react';
import { CODELAB_MODULES } from '@shared/codelab';
import type { ScenarioId } from '@shared/types';

interface CodelabSectionProps {
  onOpenScenarioInGraph: (scenarioId: ScenarioId) => void;
}

export function CodelabSection({ onOpenScenarioInGraph }: CodelabSectionProps) {
  const [activeId, setActiveId] = useState(CODELAB_MODULES[0].id);
  const [selectedAnswers, setSelectedAnswers] = useState<Record<string, number>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const activeModule =
    CODELAB_MODULES.find((m) => m.id === activeId) ?? CODELAB_MODULES[0];

  const completedCount = CODELAB_MODULES.filter(
    (m) => selectedAnswers[m.id] === m.correctOptionIndex
  ).length;

  const chosen = selectedAnswers[activeModule.id];
  const isAnswered = chosen !== undefined;
  const isCorrect = chosen === activeModule.correctOptionIndex;

  const handleCopySnippet = async () => {
    await navigator.clipboard.writeText(activeModule.cSnippet);
    setCopiedId(activeModule.id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  return (
    <section
      id="codelab"
      aria-label="5-Module QNX IPC Codelab"
      className="rounded-xl border border-white/[0.08] bg-[#181C22] p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] pb-4">
        <div>
          <h2 className="text-[18px] font-medium text-[#F3F4F6]">
            QNX Neutrino IPC and resource manager codelab
          </h2>
          <p className="mt-1 text-[13px] text-[#9CA3AF]">
            Five hands-on modules linking QNX 8.0 C kernel primitives directly to live trace scenarios
          </p>
        </div>
        <div className="font-mono text-[12px] text-[#9CA3AF] tabular-nums">
          Checkpoints passed: <span className="text-[#F59E0B]">{completedCount}</span> / {CODELAB_MODULES.length}
        </div>
      </div>

      <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Module Navigation */}
        <nav aria-label="Codelab modules" className="space-y-1.5 lg:col-span-4">
          {CODELAB_MODULES.map((mod) => {
            const active = mod.id === activeModule.id;
            const passed = selectedAnswers[mod.id] === mod.correctOptionIndex;
            return (
              <button
                key={mod.id}
                type="button"
                onClick={() => setActiveId(mod.id)}
                className={`instrument-transition flex w-full items-center justify-between gap-3 rounded-lg border px-3 py-2.5 text-left ${
                  active
                    ? 'border-[#F59E0B]/50 bg-[#222730] text-[#F3F4F6]'
                    : 'border-white/[0.06] bg-[#111317] text-[#9CA3AF] hover:border-white/15 hover:text-[#F3F4F6]'
                }`}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded bg-[#181C22] font-mono text-[12px] text-[#F59E0B] tabular-nums">
                    {mod.number}
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-[13px] font-medium">{mod.title}</div>
                    <div className="font-mono text-[11px] text-[#6B7280] tabular-nums">
                      {mod.durationMin} min · {mod.linkedScenarioId}
                    </div>
                  </div>
                </div>
                {passed && (
                  <CheckCircle2 size={16} strokeWidth={1.5} className="shrink-0 text-[#10B981]" />
                )}
              </button>
            );
          })}
        </nav>

        {/* Right Module Workspace */}
        <div className="space-y-4 lg:col-span-8">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="font-mono text-[12px] text-[#F59E0B]">
                Module {activeModule.number} of {CODELAB_MODULES.length}
              </div>
              <h3 className="mt-1 text-[17px] font-medium text-[#F3F4F6]">
                {activeModule.title}
              </h3>
              <p className="mt-1 text-[13px] text-[#9CA3AF]">{activeModule.objective}</p>
            </div>

            <button
              type="button"
              onClick={() => onOpenScenarioInGraph(activeModule.linkedScenarioId)}
              className="instrument-transition inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-[#F59E0B] px-3.5 text-[13px] font-medium text-[#111317] hover:bg-[#FBBF24]"
            >
              <span>Inspect live trace</span>
              <ArrowUpRight size={16} strokeWidth={1.5} />
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {activeModule.qnxApis.map((api) => (
              <span
                key={api}
                className="rounded border border-white/[0.08] bg-[#111317] px-2 py-0.5 font-mono text-[11px] text-[#9CA3AF]"
              >
                {api}
              </span>
            ))}
          </div>

          <div className="space-y-2.5 text-[14px] leading-relaxed text-[#F3F4F6]">
            {activeModule.explanation.map((para, idx) => (
              <p key={idx} className="text-[#D1D5DB]">
                {para}
              </p>
            ))}
          </div>

          {/* C Code Block */}
          <div className="overflow-hidden rounded-lg border border-white/[0.08] bg-[#111317]">
            <div className="flex items-center justify-between border-b border-white/[0.06] bg-[#222730] px-3.5 py-2">
              <span className="font-mono text-[12px] text-[#9CA3AF]">
                QNX Neutrino 8.0 C reference
              </span>
              <button
                type="button"
                onClick={handleCopySnippet}
                className="instrument-transition inline-flex items-center gap-1.5 text-[12px] text-[#9CA3AF] hover:text-[#F3F4F6]"
              >
                <Copy size={14} strokeWidth={1.5} />
                <span>{copiedId === activeModule.id ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <pre className="overflow-x-auto p-4 font-mono text-[12px] leading-6 text-[#F3F4F6]">
              <code>{activeModule.cSnippet}</code>
            </pre>
          </div>

          {/* Interactive Checkpoint */}
          <div className="rounded-lg border border-white/[0.08] bg-[#111317] p-4">
            <div className="text-[13px] font-medium text-[#F3F4F6]">
              Checkpoint: {activeModule.checkpointQuestion}
            </div>
            <div className="mt-3 space-y-2">
              {activeModule.checkpointOptions.map((opt, idx) => {
                const isSelected = chosen === idx;
                const isThisCorrect = idx === activeModule.correctOptionIndex;
                let borderCls = 'border-white/[0.08] bg-[#181C22] text-[#D1D5DB]';
                if (isAnswered && isSelected && isThisCorrect) {
                  borderCls = 'border-[#10B981] bg-[#10B981]/10 text-[#F3F4F6]';
                } else if (isAnswered && isSelected && !isThisCorrect) {
                  borderCls = 'border-[#EF4444] bg-[#EF4444]/10 text-[#F3F4F6]';
                }
                return (
                  <button
                    key={opt}
                    type="button"
                    onClick={() =>
                      setSelectedAnswers((prev) => ({ ...prev, [activeModule.id]: idx }))
                    }
                    className={`instrument-transition flex w-full items-center gap-3 rounded-lg border px-3 py-2 text-left text-[13px] hover:border-white/25 ${borderCls}`}
                  >
                    <span className="font-mono text-[12px] text-[#F59E0B]">{idx + 1}.</span>
                    <span>{opt}</span>
                  </button>
                );
              })}
            </div>

            {isAnswered && (
              <div
                className={`mt-3 rounded-lg px-3 py-2 text-[13px] ${
                  isCorrect ? 'bg-[#10B981]/10 text-[#10B981]' : 'bg-[#EF4444]/10 text-[#EF4444]'
                }`}
              >
                {isCorrect ? 'Correct. ' : 'Not quite. '}
                <span className="text-[#F3F4F6]">{activeModule.checkpointExplanation}</span>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
