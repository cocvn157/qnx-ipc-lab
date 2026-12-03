import { useState } from 'react';
import { Copy, Download, FileUp, Terminal } from 'lucide-react';
import { encodeKevBinary } from '@shared/kevDecoder';
import type { KevPacket } from '@shared/types';

interface KevPacketDecoderProps {
  packets: KevPacket[];
  binaryHex: string;
  textTrace: string;
  onLoadRawTrace: (rawText: string) => void;
  onLoadBinaryBytes: (bytes: Uint8Array, fileName: string) => void;
}

export function KevPacketDecoder({
  packets,
  binaryHex,
  textTrace,
  onLoadRawTrace,
  onLoadBinaryBytes,
}: KevPacketDecoderProps) {
  const [customInput, setCustomInput] = useState(textTrace);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedHex, setCopiedHex] = useState(false);

  const handleDecodeCustom = () => {
    setErrorMsg(null);
    try {
      onLoadRawTrace(customInput);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to parse trace input.');
    }
  };

  const handleFileUpload = async (file: File | undefined) => {
    if (!file) return;
    setErrorMsg(null);
    try {
      const buf = new Uint8Array(await file.arrayBuffer());
      if (
        buf.length >= 4 &&
        buf[0] === 0x51 &&
        buf[1] === 0x4b &&
        buf[2] === 0x45 &&
        buf[3] === 0x56
      ) {
        onLoadBinaryBytes(buf, file.name);
      } else {
        const text = new TextDecoder().decode(buf);
        setCustomInput(text);
        onLoadRawTrace(text);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to read uploaded file.');
    }
  };

  const handleDownloadBinaryKev = () => {
    const bytes = encodeKevBinary(packets, 1000);
    const copy = new Uint8Array(bytes.length);
    copy.set(bytes);
    const blob = new Blob([copy.buffer], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'qnx-trace-capture.kev';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCopyHex = async () => {
    await navigator.clipboard.writeText(binaryHex);
    setCopiedHex(true);
    setTimeout(() => setCopiedHex(false), 1500);
  };

  const hexPreview =
    binaryHex.length > 320 ? `${binaryHex.slice(0, 320)}... (${binaryHex.length / 2} bytes total)` : binaryHex;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Binary QKEV Hex Framing */}
        <div className="rounded-xl border border-white/[0.08] bg-[#181C22] p-5 lg:col-span-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Terminal size={16} strokeWidth={1.5} className="text-[#9CA3AF]" />
              <h2 className="text-[15px] font-medium text-[#F3F4F6]">
                Binary .kev frame inspector
              </h2>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopyHex}
                className="instrument-transition inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#222730] px-2.5 text-[12px] text-[#F3F4F6] hover:border-white/20"
              >
                <Copy size={14} strokeWidth={1.5} className="text-[#9CA3AF]" />
                <span>{copiedHex ? 'Copied' : 'Copy hex'}</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadBinaryKev}
                className="instrument-transition inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#222730] px-2.5 text-[12px] text-[#F3F4F6] hover:border-white/20"
              >
                <Download size={14} strokeWidth={1.5} className="text-[#9CA3AF]" />
                <span>Download .kev</span>
              </button>
            </div>
          </div>

          <p className="mt-1.5 text-[13px] text-[#9CA3AF]">
            Self-contained <span className="font-mono text-[#F3F4F6]">QKEV</span> binary packet stream (magic <span className="font-mono text-[#F59E0B]">0x514B4556</span>, 1000 MHz monotonic clock).
          </p>

          <pre className="mt-3 max-h-[168px] overflow-auto rounded-lg border border-white/[0.06] bg-[#111317] p-3 font-mono text-[11px] leading-relaxed break-all text-[#9CA3AF]">
            {hexPreview}
          </pre>
        </div>

        {/* Custom Trace Text / Hex / File Loader */}
        <div className="rounded-xl border border-white/[0.08] bg-[#181C22] p-5 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[15px] font-medium text-[#F3F4F6]">
              Traceprinter text, QKEV hex, or binary upload
            </h2>
            <label className="instrument-transition inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#222730] px-3 text-[12px] font-medium text-[#F3F4F6] hover:border-white/20">
              <FileUp size={14} strokeWidth={1.5} className="text-[#9CA3AF]" />
              <span>Upload .kev / .txt</span>
              <input
                type="file"
                accept=".kev,.txt,.log,.hex,.json"
                onChange={(e) => handleFileUpload(e.target.files?.[0])}
                className="hidden"
              />
            </label>
          </div>

          <textarea
            value={customInput}
            onChange={(e) => setCustomInput(e.target.value)}
            rows={6}
            spellCheck={false}
            placeholder="Paste traceprinter lines, QKEV hex stream (514b4556...), or JSON packet array"
            className="mt-3 w-full rounded-lg border border-white/[0.08] bg-[#111317] p-3 font-mono text-[12px] leading-5 text-[#F3F4F6] focus:border-[#F59E0B] focus:outline-none"
          />

          {errorMsg && (
            <div className="mt-2 rounded-lg border border-[#EF4444]/30 bg-[#222730] px-3 py-2 text-[12px] text-[#EF4444]">
              {errorMsg}
            </div>
          )}

          <div className="mt-3 flex items-center justify-between gap-3">
            <span className="text-[12px] text-[#6B7280]">
              Supports <span className="font-mono">SND_MESSAGE</span>, <span className="font-mono">REC_MESSAGE</span>, <span className="font-mono">REPLY_MESSAGE</span>, <span className="font-mono">MUTEX_LOCK</span>, <span className="font-mono">PRIORITY_BOOST</span>, and <span className="font-mono">PULSE_OVERFLOW</span>
            </span>
            <button
              type="button"
              onClick={handleDecodeCustom}
              className="instrument-transition h-8 shrink-0 rounded-lg bg-[#F59E0B] px-3.5 text-[12px] font-medium text-[#111317] hover:bg-[#FBBF24]"
            >
              Decode &amp; analyze
            </button>
          </div>
        </div>
      </div>

      {/* Decoded Packet Table */}
      <div className="rounded-xl border border-white/[0.08] bg-[#181C22] p-5">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-[14px] font-medium text-[#F3F4F6]">
            Decoded TraceEvent packets
          </h3>
          <span className="font-mono text-[12px] text-[#6B7280] tabular-nums">
            {packets.length} records
          </span>
        </div>

        <div className="overflow-x-auto rounded-lg border border-white/[0.06] bg-[#111317]">
          <table className="w-full border-collapse text-left text-[12px]">
            <thead>
              <tr className="border-b border-white/[0.08] bg-[#181C22] text-[#9CA3AF]">
                <th className="px-3 py-2.5 font-medium">Seq</th>
                <th className="px-3 py-2.5 font-medium">Time (us)</th>
                <th className="px-3 py-2.5 font-medium">CPU</th>
                <th className="px-3 py-2.5 font-medium">Trace class</th>
                <th className="px-3 py-2.5 font-medium">Event</th>
                <th className="px-3 py-2.5 font-medium">Actor</th>
                <th className="px-3 py-2.5 font-medium">Summary</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {packets.map((p) => {
                const isAlert = p.eventType === 'PULSE_OVERFLOW';
                const isBoost = p.eventType === 'PRIORITY_BOOST';
                return (
                  <tr key={p.seq} className="hover:bg-[#181C22]">
                    <td className="px-3 py-2 font-mono tabular-nums text-[#6B7280]">{p.seq}</td>
                    <td className="px-3 py-2 font-mono tabular-nums text-[#F3F4F6]">
                      {p.timestampUs}
                    </td>
                    <td className="px-3 py-2 font-mono tabular-nums text-[#9CA3AF]">
                      {p.cpu}
                    </td>
                    <td className="px-3 py-2 font-mono text-[#9CA3AF]">{p.traceClass}</td>
                    <td
                      className={`px-3 py-2 font-mono font-medium ${
                        isAlert
                          ? 'text-[#EF4444]'
                          : isBoost
                            ? 'text-[#10B981]'
                            : 'text-[#F59E0B]'
                      }`}
                    >
                      {p.eventType}
                    </td>
                    <td className="px-3 py-2 font-mono text-[#F3F4F6]">
                      {p.processName}:{p.tid} (P{p.priority})
                    </td>
                    <td className="px-3 py-2 font-mono text-[#9CA3AF]">{p.summary}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
