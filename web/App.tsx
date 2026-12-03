import { useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { analyzeIpcTrace, exportReportAsMarkdown } from '@shared/ipcAnalyzer';
import {
  bytesToHex,
  decodeKevBinary,
  encodeKevBinary,
  formatPacketsAsTraceprinter,
  parseAnyTraceInput,
} from '@shared/kevDecoder';
import { SCENARIO_LIST, SCENARIOS } from '@shared/scenarios';
import type { KevPacket, ScenarioId } from '@shared/types';
import { CodelabSection } from './components/CodelabSection';
import { Header, type ActiveTab } from './components/Header';
import { IpcGraphSvg } from './components/IpcGraphSvg';
import { KevPacketDecoder } from './components/KevPacketDecoder';
import { StatStrip } from './components/StatStrip';
import { ThreadInspector } from './components/ThreadInspector';
import { WhatIfAndHistogram } from './components/WhatIfAndHistogram';

function downloadTextFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>(() =>
    window.location.hash === '#codelab' ? 'codelab' : 'workbench'
  );
  const [selectedScenarioId, setSelectedScenarioId] = useState<ScenarioId | 'custom'>(
    'priority-inversion'
  );
  const [customPackets, setCustomPackets] = useState<KevPacket[] | null>(null);
  const [customMeta, setCustomMeta] = useState<{ title: string; binaryHex: string; textTrace: string } | null>(null);
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [loaderOpen, setLoaderOpen] = useState(false);
  const [modalText, setModalText] = useState('');
  const [modalError, setModalError] = useState<string | null>(null);

  useEffect(() => {
    const onHashChange = () => {
      if (window.location.hash === '#codelab') {
        setActiveTab('codelab');
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const handleTabChange = (tab: ActiveTab) => {
    setActiveTab(tab);
    if (tab === 'codelab') {
      window.history.replaceState(null, '', '#codelab');
    } else if (window.location.hash === '#codelab') {
      window.history.replaceState(null, '', window.location.pathname);
    }
  };

  const activeData = useMemo(() => {
    if (selectedScenarioId === 'custom' && customPackets && customMeta) {
      return {
        packets: customPackets,
        binaryHex: customMeta.binaryHex,
        textTrace: customMeta.textTrace,
        report: analyzeIpcTrace(customPackets, {
          scenarioId: 'custom-trace',
          title: customMeta.title,
        }),
      };
    }
    const sc =
      selectedScenarioId !== 'custom'
        ? SCENARIOS[selectedScenarioId]
        : SCENARIOS['priority-inversion'];
    return {
      packets: sc.packets,
      binaryHex: sc.binaryHex,
      textTrace: sc.textTrace,
      report: analyzeIpcTrace(sc.packets, {
        scenarioId: sc.id,
        title: sc.name,
        summary: sc.subtitle,
      }),
    };
  }, [selectedScenarioId, customPackets, customMeta]);

  const handleSelectScenario = (id: ScenarioId) => {
    setSelectedScenarioId(id);
    setCustomPackets(null);
    setSelectedThreadId(null);
    setSelectedEdgeId(null);
  };

  const handleLoadRawTrace = (rawText: string) => {
    const parsed = parseAnyTraceInput(rawText);
    const bin = encodeKevBinary(parsed.packets, 1000);
    setCustomPackets(parsed.packets);
    setCustomMeta({
      title: `Custom ${parsed.format} trace`,
      binaryHex: bytesToHex(bin),
      textTrace: formatPacketsAsTraceprinter(parsed.packets),
    });
    setSelectedScenarioId('custom');
    setSelectedThreadId(null);
    setSelectedEdgeId(null);
  };

  const handleLoadBinaryBytes = (bytes: Uint8Array, fileName: string) => {
    const decoded = decodeKevBinary(bytes);
    setCustomPackets(decoded.packets);
    setCustomMeta({
      title: `Binary .kev (${fileName})`,
      binaryHex: bytesToHex(bytes),
      textTrace: formatPacketsAsTraceprinter(decoded.packets),
    });
    setSelectedScenarioId('custom');
    setSelectedThreadId(null);
    setSelectedEdgeId(null);
  };

  const handleExportMarkdown = () => {
    downloadTextFile(
      `${activeData.report.scenarioId}-audit.md`,
      exportReportAsMarkdown(activeData.report),
      'text/markdown;charset=utf-8'
    );
  };

  const handleExportJson = () => {
    downloadTextFile(
      `${activeData.report.scenarioId}-audit.json`,
      JSON.stringify(activeData.report, null, 2),
      'application/json;charset=utf-8'
    );
  };

  const handleOpenScenarioFromCodelab = (id: ScenarioId) => {
    handleSelectScenario(id);
    setActiveTab('workbench');
    window.history.replaceState(null, '', window.location.pathname);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div id="top" className="min-h-screen bg-[#111317] text-[#F3F4F6]">
      <Header
        activeTab={activeTab}
        onTabChange={handleTabChange}
        selectedScenarioId={selectedScenarioId}
        onSelectScenario={handleSelectScenario}
        onOpenTraceLoader={() => {
          setModalText(activeData.textTrace);
          setModalError(null);
          setLoaderOpen(true);
        }}
        onExportMarkdown={handleExportMarkdown}
        report={activeData.report}
      />

      <main className="mx-auto max-w-[1520px] space-y-5 px-4 py-6 sm:px-6">
        {/* Scenario Title + Quick Switcher Pills */}
        <section className="flex flex-wrap items-end justify-between gap-4 border-b border-white/[0.08] pb-4">
          <div className="max-w-3xl">
            <div className="font-mono text-[12px] text-[#9CA3AF]">
              QNX Neutrino 8.0 synchronous IPC · Kernel trace &amp; resource manager analyzer
            </div>
            <h1 className="mt-1 text-[24px] font-medium leading-tight tracking-tight text-[#F3F4F6] sm:text-[28px]">
              {activeData.report.title}
            </h1>
            <p className="mt-1 text-[14px] text-[#9CA3AF]">{activeData.report.summary}</p>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {SCENARIO_LIST.map((sc) => {
              const active = selectedScenarioId === sc.id;
              return (
                <button
                  key={sc.id}
                  type="button"
                  onClick={() => handleSelectScenario(sc.id)}
                  className={`instrument-transition h-8 rounded-lg border px-3 text-[12px] font-medium ${
                    active
                      ? 'border-[#F59E0B] bg-[#F59E0B]/15 text-[#F59E0B]'
                      : 'border-white/[0.08] bg-[#181C22] text-[#9CA3AF] hover:border-white/20 hover:text-[#F3F4F6]'
                  }`}
                >
                  {sc.shortLabel}
                </button>
              );
            })}
          </div>
        </section>

        <StatStrip report={activeData.report} />

        {activeTab === 'workbench' && (
          <>
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              <div className="lg:col-span-8">
                <IpcGraphSvg
                  report={activeData.report}
                  selectedThreadId={selectedThreadId}
                  selectedEdgeId={selectedEdgeId}
                  onSelectThread={(id) => {
                    setSelectedThreadId(id);
                    setSelectedEdgeId(null);
                  }}
                  onSelectEdge={(id) => {
                    setSelectedEdgeId(id);
                    setSelectedThreadId(null);
                  }}
                />
              </div>
              <div className="lg:col-span-4">
                <ThreadInspector
                  report={activeData.report}
                  selectedThreadId={selectedThreadId}
                  selectedEdgeId={selectedEdgeId}
                />
              </div>
            </div>

            <WhatIfAndHistogram
              report={activeData.report}
              onExportMarkdown={handleExportMarkdown}
              onExportJson={handleExportJson}
            />

            <CodelabSection onOpenScenarioInGraph={handleOpenScenarioFromCodelab} />
          </>
        )}

        {activeTab === 'packets' && (
          <KevPacketDecoder
            packets={activeData.packets}
            binaryHex={activeData.binaryHex}
            textTrace={activeData.textTrace}
            onLoadRawTrace={handleLoadRawTrace}
            onLoadBinaryBytes={handleLoadBinaryBytes}
          />
        )}

        {activeTab === 'codelab' && (
          <CodelabSection onOpenScenarioInGraph={handleOpenScenarioFromCodelab} />
        )}
      </main>

      <footer className="mt-8 border-t border-white/[0.08] bg-[#111317] py-5">
        <div className="mx-auto flex max-w-[1520px] flex-wrap items-center justify-between gap-3 px-4 text-[12px] text-[#6B7280] sm:px-6">
          <span>
            QnxIpcLab — MIT License · 2026 Luu Quoc Trung (@cocvn157)
          </span>
          <span className="font-mono">
            Host CLI: npx qnx-ipc-lab · C probes: qnx_target/resmgr_probe.c
          </span>
        </div>
      </footer>

      {/* Custom Trace Loader Modal */}
      {loaderOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Load custom QNX trace"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
        >
          <div className="w-full max-w-2xl rounded-xl border border-white/[0.12] bg-[#181C22] p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-[16px] font-medium text-[#F3F4F6]">
                Load custom QNX trace or QKEV hex stream
              </h2>
              <button
                type="button"
                onClick={() => setLoaderOpen(false)}
                aria-label="Close modal"
                className="rounded-lg p-1.5 text-[#9CA3AF] hover:bg-[#222730] hover:text-[#F3F4F6]"
              >
                <X size={16} strokeWidth={1.5} />
              </button>
            </div>
            <p className="mt-1 text-[13px] text-[#9CA3AF]">
              Paste <span className="font-mono">traceprinter</span> lines, JSON packets, or <span className="font-mono">QKEV</span> hex bytes, or upload a binary <span className="font-mono">.kev</span> file.
            </p>
            <textarea
              value={modalText}
              onChange={(e) => setModalText(e.target.value)}
              rows={9}
              spellCheck={false}
              className="mt-3 w-full rounded-lg border border-white/[0.08] bg-[#111317] p-3 font-mono text-[12px] text-[#F3F4F6] focus:border-[#F59E0B] focus:outline-none"
            />
            {modalError && (
              <div className="mt-2 rounded-lg border border-[#EF4444]/30 bg-[#222730] px-3 py-2 text-[12px] text-[#EF4444]">
                {modalError}
              </div>
            )}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
              <input
                type="file"
                accept=".kev,.txt,.log,.hex,.json"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  try {
                    const buf = new Uint8Array(await file.arrayBuffer());
                    if (
                      buf.length >= 4 &&
                      buf[0] === 0x51 &&
                      buf[1] === 0x4b &&
                      buf[2] === 0x45 &&
                      buf[3] === 0x56
                    ) {
                      handleLoadBinaryBytes(buf, file.name);
                      setLoaderOpen(false);
                    } else {
                      setModalText(new TextDecoder().decode(buf));
                    }
                  } catch (err) {
                    setModalError(err instanceof Error ? err.message : 'File load failed.');
                  }
                }}
                className="text-[12px] text-[#9CA3AF]"
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setLoaderOpen(false)}
                  className="h-9 rounded-lg border border-white/[0.08] bg-[#222730] px-3.5 text-[13px] font-medium text-[#F3F4F6]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    try {
                      handleLoadRawTrace(modalText);
                      setLoaderOpen(false);
                    } catch (err) {
                      setModalError(err instanceof Error ? err.message : 'Invalid trace format.');
                    }
                  }}
                  className="h-9 rounded-lg bg-[#F59E0B] px-4 text-[13px] font-medium text-[#111317] hover:bg-[#FBBF24]"
                >
                  Analyze trace
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
