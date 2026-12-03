import { useMemo } from 'react';
import type { IpcAnalysisReport, IpcEdge, ThreadNode, ThreadState } from '@shared/types';

interface IpcGraphSvgProps {
  report: IpcAnalysisReport;
  selectedThreadId: string | null;
  selectedEdgeId: string | null;
  onSelectThread: (id: string) => void;
  onSelectEdge: (id: string) => void;
}

const NODE_W = 196;
const NODE_H = 82;

function stateColor(state: ThreadState): string {
  switch (state) {
    case 'DEADLOCKED':
      return '#EF4444';
    case 'SEND':
    case 'REPLY':
    case 'MUTEX':
      return '#F59E0B';
    case 'RUNNING':
      return '#10B981';
    case 'RECEIVE':
    case 'READY':
    default:
      return '#9CA3AF';
  }
}

export function IpcGraphSvg({
  report,
  selectedThreadId,
  selectedEdgeId,
  onSelectThread,
  onSelectEdge,
}: IpcGraphSvgProps) {
  const layout = useMemo(() => {
    const svgW = 840;
    const svgH = 300;
    const nodes = report.nodes;
    const positions = new Map<string, { x: number; y: number }>();

    if (nodes.length === 1) {
      positions.set(nodes[0].id, { x: svgW / 2, y: svgH / 2 });
    } else if (nodes.length === 2) {
      positions.set(nodes[0].id, { x: 220, y: svgH / 2 });
      positions.set(nodes[1].id, { x: 620, y: svgH / 2 });
    } else if (nodes.length === 3) {
      positions.set(nodes[0].id, { x: 185, y: 92 });
      positions.set(nodes[1].id, { x: 645, y: 92 });
      positions.set(nodes[2].id, { x: 415, y: 220 });
    } else {
      const cx = svgW / 2;
      const cy = svgH / 2;
      const rx = 275;
      const ry = 92;
      nodes.forEach((n, idx) => {
        const angle = -Math.PI / 2 + (idx * 2 * Math.PI) / nodes.length;
        positions.set(n.id, {
          x: Math.round(cx + rx * Math.cos(angle)),
          y: Math.round(cy + ry * Math.sin(angle)),
        });
      });
    }

    return { svgW, svgH, positions };
  }, [report.nodes]);

  const channelById = useMemo(() => {
    const m = new Map(report.channels.map((c) => [c.id, c]));
    return m;
  }, [report.channels]);

  const computeEdgeCurve = (edge: IpcEdge, idx: number) => {
    const from = layout.positions.get(edge.fromThreadId);
    const to = layout.positions.get(edge.toThreadId);
    if (!from || !to) return null;

    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dist = Math.hypot(dx, dy) || 1;
    const ux = dx / dist;
    const uy = dy / dist;

    // Trim endpoints to node box boundary approx
    const padStart = 76;
    const padEnd = 82;
    const x1 = from.x + ux * Math.min(padStart, dist * 0.35);
    const y1 = from.y + uy * Math.min(46, dist * 0.35);
    const x2 = to.x - ux * Math.min(padEnd, dist * 0.35);
    const y2 = to.y - uy * Math.min(46, dist * 0.35);

    // Offset parallel/reverse edges slightly via normal vector
    const nx = -uy;
    const ny = ux;
    const hasReverse = report.edges.some(
      (other) => other.fromThreadId === edge.toThreadId && other.toThreadId === edge.fromThreadId
    );
    const curveOffset = hasReverse ? 28 : idx % 2 === 0 ? 14 : -14;

    const mx = (x1 + x2) / 2 + nx * curveOffset;
    const my = (y1 + y2) / 2 + ny * curveOffset;

    const pathD = `M ${x1.toFixed(1)} ${y1.toFixed(1)} Q ${mx.toFixed(1)} ${my.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`;
    const labelX = (x1 + 2 * mx + x2) / 4;
    const labelY = (y1 + 2 * my + y2) / 4;

    return { pathD, labelX, labelY };
  };

  // Unique thread rows for timeline
  const timelineRows = useMemo(() => {
    return report.nodes.map((node) => ({
      node,
      spans: report.timelineSpans.filter((s) => s.threadId === node.id),
    }));
  }, [report.nodes, report.timelineSpans]);

  const maxDuration = Math.max(100, report.totalDurationUs);

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-white/[0.08] bg-[#181C22] p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[15px] font-medium text-[#F3F4F6]">
              IPC channel and priority-inheritance graph
            </h2>
            <p className="mt-0.5 text-[13px] text-[#9CA3AF]">
              Click any thread or MsgSend edge to inspect blocking state, channels, and priority inheritance
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-[12px] text-[#9CA3AF]">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#10B981]" />
              <span>Priority inherited / pass</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#F59E0B]" />
              <span>Active / pulse</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#EF4444]" />
              <span>Deadlock / inversion</span>
            </span>
          </div>
        </div>

        <div className="overflow-x-auto rounded-lg border border-white/[0.08] bg-[#111317]">
          <svg
            viewBox={`0 0 ${layout.svgW} ${layout.svgH}`}
            className="h-[300px] w-full min-w-[680px]"
            role="img"
            aria-label="QNX Neutrino IPC thread and channel graph"
          >
            <defs>
              <marker
                id="arrow-neutral"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#9CA3AF" />
              </marker>
              <marker
                id="arrow-amber"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#F59E0B" />
              </marker>
              <marker
                id="arrow-red"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#EF4444" />
              </marker>
            </defs>

            {/* Subtle instrument grid */}
            <g stroke="rgba(243, 244, 246, 0.04)" strokeWidth="1">
              {[85, 170, 255].map((y) => (
                <line key={`hy-${y}`} x1="0" y1={y} x2={layout.svgW} y2={y} />
              ))}
              {[168, 336, 504, 672].map((x) => (
                <line key={`vx-${x}`} x1={x} y1="0" x2={x} y2={layout.svgH} />
              ))}
            </g>

            {/* IPC Edges */}
            {report.edges.map((edge, idx) => {
              const geom = computeEdgeCurve(edge, idx);
              if (!geom) return null;
              const isSelected = selectedEdgeId === edge.id;
              const isFault = edge.inCycle || edge.causesInversion || edge.isBlocking;
              const stroke = isSelected
                ? '#F59E0B'
                : isFault
                  ? '#EF4444'
                  : edge.kind === 'PULSE'
                    ? '#F59E0B'
                    : '#9CA3AF';
              const markerEnd = isSelected
                ? 'url(#arrow-amber)'
                : isFault
                  ? 'url(#arrow-red)'
                  : edge.kind === 'PULSE'
                    ? 'url(#arrow-amber)'
                    : 'url(#arrow-neutral)';

              const edgeTag =
                edge.kind === 'PULSE'
                  ? `Pulse x${edge.msgCount}`
                  : edge.kind === 'MUTEX_WAIT'
                    ? 'Mutex wait'
                    : edge.isBlocking
                      ? 'MsgSend blocked'
                      : `${edge.avgLatencyUs} us`;

              return (
                <g
                  key={edge.id}
                  onClick={() => onSelectEdge(edge.id)}
                  className="cursor-pointer"
                >
                  <path
                    d={geom.pathD}
                    fill="none"
                    stroke="transparent"
                    strokeWidth="16"
                  />
                  <path
                    d={geom.pathD}
                    fill="none"
                    stroke={stroke}
                    strokeWidth={isSelected || isFault ? 2 : 1.5}
                    strokeDasharray={edge.kind === 'PULSE' || edge.isBlocking ? '5 4' : undefined}
                    markerEnd={markerEnd}
                  />
                  <rect
                    x={geom.labelX - 44}
                    y={geom.labelY - 11}
                    width="88"
                    height="22"
                    rx="4"
                    fill="#181C22"
                    stroke={isSelected ? '#F59E0B' : 'rgba(243,244,246,0.12)'}
                    strokeWidth="1"
                  />
                  <text
                    x={geom.labelX}
                    y={geom.labelY + 4}
                    textAnchor="middle"
                    className="font-mono text-[11px] tabular-nums"
                    fill={isFault ? '#EF4444' : '#F3F4F6'}
                  >
                    {edgeTag}
                  </text>
                </g>
              );
            })}

            {/* Thread Nodes */}
            {report.nodes.map((node: ThreadNode) => {
              const pos = layout.positions.get(node.id);
              if (!pos) return null;
              const x = pos.x - NODE_W / 2;
              const y = pos.y - NODE_H / 2;
              const isSelected = selectedThreadId === node.id;
              const boosted = node.peakPriority > node.basePriority;
              const primaryChannel =
                node.ownedChannelIds.length > 0
                  ? channelById.get(node.ownedChannelIds[0])
                  : undefined;

              const borderStroke = isSelected
                ? '#F59E0B'
                : node.inDeadlockCycle || node.inInversion
                  ? '#EF4444'
                  : 'rgba(243, 244, 246, 0.14)';

              const prioLabel = boosted
                ? `P${node.basePriority}->P${node.peakPriority}`
                : `P${node.effectivePriority}`;

              const prioBg = node.inDeadlockCycle || node.inInversion
                ? '#EF4444'
                : boosted
                  ? '#10B981'
                  : '#222730';
              const prioText =
                node.inDeadlockCycle || node.inInversion || boosted ? '#111317' : '#F3F4F6';

              return (
                <g
                  key={node.id}
                  onClick={() => onSelectThread(node.id)}
                  className="cursor-pointer"
                >
                  <rect
                    x={x}
                    y={y}
                    width={NODE_W}
                    height={NODE_H}
                    rx="10"
                    fill="#181C22"
                    stroke={borderStroke}
                    strokeWidth={isSelected ? 2 : 1.25}
                  />
                  {/* Left status rail */}
                  <rect
                    x={x}
                    y={y + 10}
                    width="3"
                    height={NODE_H - 20}
                    rx="1.5"
                    fill={stateColor(node.state)}
                  />
                  <text
                    x={x + 12}
                    y={y + 24}
                    className="font-sans text-[13px] font-medium"
                    fill="#F3F4F6"
                  >
                    {node.processName}:{node.tid}
                  </text>
                  <rect
                    x={x + NODE_W - (boosted ? 74 : 46)}
                    y={y + 10}
                    width={boosted ? 64 : 36}
                    height="20"
                    rx="4"
                    fill={prioBg}
                  />
                  <text
                    x={x + NODE_W - (boosted ? 42 : 28)}
                    y={y + 24}
                    textAnchor="middle"
                    className="font-mono text-[11px] font-medium tabular-nums"
                    fill={prioText}
                  >
                    {prioLabel}
                  </text>
                  <text
                    x={x + 12}
                    y={y + 44}
                    className="font-mono text-[11px]"
                    fill="#9CA3AF"
                  >
                    {node.threadName}
                  </text>
                  <text
                    x={x + 12}
                    y={y + 66}
                    className="font-mono text-[11px] tabular-nums"
                    fill={stateColor(node.state)}
                  >
                    {node.state}
                    {primaryChannel
                      ? ` · ${primaryChannel.mountPath ?? `chid:${primaryChannel.chid}`}`
                      : ` · cpu:${node.cpu}`}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </div>

      {/* Thread State Timeline */}
      <div className="rounded-xl border border-white/[0.08] bg-[#181C22] p-5">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h3 className="text-[14px] font-medium text-[#F3F4F6]">
            Kernel thread state timeline
          </h3>
          <span className="font-mono text-[12px] text-[#6B7280] tabular-nums">
            0 to {maxDuration.toLocaleString()} us
          </span>
        </div>
        <div className="space-y-2">
          {timelineRows.map(({ node, spans }) => (
            <div
              key={node.id}
              onClick={() => onSelectThread(node.id)}
              className="instrument-transition flex cursor-pointer items-center gap-3 rounded-lg px-2 py-1 hover:bg-[#222730]/70"
            >
              <div className="w-36 shrink-0 truncate font-mono text-[12px] text-[#F3F4F6]">
                {node.processName}:{node.tid}
              </div>
              <div className="relative h-6 flex-1 overflow-hidden rounded bg-[#111317] border border-white/[0.06]">
                {spans.map((sp, i) => {
                  const leftPct = Math.max(0, Math.min(100, (sp.startUs / maxDuration) * 100));
                  const widthPct = Math.max(1.5, Math.min(100 - leftPct, ((sp.endUs - sp.startUs) / maxDuration) * 100));
                  const barColor =
                    sp.state === 'DEADLOCKED'
                      ? 'bg-[#EF4444]'
                      : sp.state === 'SEND' || sp.state === 'REPLY' || sp.state === 'MUTEX'
                        ? 'bg-[#F59E0B]'
                        : sp.state === 'RUNNING'
                          ? 'bg-[#10B981]'
                          : 'bg-[#4B5563]';
                  return (
                    <div
                      key={`${node.id}-${i}`}
                      title={`${sp.state}: ${sp.detail} (${sp.startUs}..${sp.endUs} us)`}
                      style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                      className={`absolute top-1 bottom-1 rounded-sm ${barColor} opacity-90`}
                    />
                  );
                })}
              </div>
              <div className="w-20 shrink-0 text-right font-mono text-[11px] text-[#9CA3AF] tabular-nums">
                {node.state}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
