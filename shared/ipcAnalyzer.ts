import type {
  ChannelFlags,
  DeadlockCycle,
  IpcAnalysisReport,
  IpcChannel,
  IpcEdge,
  KevPacket,
  LatencyHistogramBin,
  LatencyStats,
  PriorityInversionAlert,
  ResmgrAuditCheck,
  ThreadNode,
  ThreadState,
  TimelineSpan,
  WhatIfOptions,
  WhatIfResult,
} from './types.js';

function parseChannelFlags(flagStr?: string, statusCode?: number): ChannelFlags {
  const s = (flagStr ?? '').toUpperCase();
  const bits = statusCode ?? 0;
  return {
    fixedPriority: s.includes('FIXED_PRIORITY') || (bits & 0x01) !== 0,
    disconnect: s.includes('DISCONNECT') || (bits & 0x02) !== 0 || s === '',
    unblock: s.includes('UNBLOCK') || (bits & 0x04) !== 0,
    coIdDeath: s.includes('COID_DEATH') || (bits & 0x08) !== 0,
    replyLen: s.includes('REPLY_LEN') || (bits & 0x10) !== 0,
  };
}

function percentile(sorted: number[], pct: number): number {
  if (sorted.length === 0) return 0;
  const rank = Math.ceil((pct / 100) * sorted.length) - 1;
  const idx = Math.min(sorted.length - 1, Math.max(0, rank));
  return Math.round(sorted[idx]);
}

function buildHistogram(samples: number[]): LatencyHistogramBin[] {
  const bins: LatencyHistogramBin[] = [
    { label: '0-100 us', minUs: 0, maxUs: 100, count: 0 },
    { label: '100-250 us', minUs: 100, maxUs: 250, count: 0 },
    { label: '250-500 us', minUs: 250, maxUs: 500, count: 0 },
    { label: '500-1000 us', minUs: 500, maxUs: 1000, count: 0 },
    { label: '1000-2500 us', minUs: 1000, maxUs: 2500, count: 0 },
    { label: '2500+ us', minUs: 2500, maxUs: Number.POSITIVE_INFINITY, count: 0 },
  ];
  for (const s of samples) {
    for (const b of bins) {
      if (s >= b.minUs && s < b.maxUs) {
        b.count += 1;
        break;
      }
    }
  }
  return bins;
}

function computeLatencyStats(samples: number[]): LatencyStats {
  if (samples.length === 0) {
    return {
      sampleCount: 0,
      minUs: 0,
      p50Us: 0,
      p95Us: 0,
      p99Us: 0,
      maxUs: 0,
      samplesUs: [],
      histogram: buildHistogram([]),
    };
  }
  const sorted = [...samples].sort((a, b) => a - b);
  return {
    sampleCount: sorted.length,
    minUs: Math.round(sorted[0]),
    p50Us: percentile(sorted, 50),
    p95Us: percentile(sorted, 95),
    p99Us: percentile(sorted, 99),
    maxUs: Math.round(sorted[sorted.length - 1]),
    samplesUs: sorted,
    histogram: buildHistogram(sorted),
  };
}

function threadKey(pid: number, tid: number): string {
  return `${pid}:${tid}`;
}

function channelKey(pid: number, chid: number): string {
  return `${pid}:${chid}`;
}

interface PendingSend {
  clientId: string;
  serverId: string;
  channelId?: string;
  coid?: number;
  startUs: number;
  rcvid?: string;
  clientPriority: number;
}

export function analyzeIpcTrace(
  packets: KevPacket[],
  meta?: { scenarioId?: string; title?: string; summary?: string }
): IpcAnalysisReport {
  const ordered = [...packets].sort((a, b) => a.timestampUs - b.timestampUs || a.seq - b.seq);
  const minTs = ordered.length > 0 ? ordered[0].timestampUs : 0;
  const maxTs = ordered.length > 0 ? ordered[ordered.length - 1].timestampUs : 0;
  const totalDurationUs = Math.max(100, maxTs - minTs);

  const nodesMap = new Map<string, ThreadNode>();
  const channelsMap = new Map<string, IpcChannel>();
  const edgesMap = new Map<
    string,
    {
      id: string;
      fromThreadId: string;
      toThreadId: string;
      channelId?: string;
      coid?: number;
      kind: IpcEdge['kind'];
      msgCount: number;
      latencies: number[];
      isBlocking: boolean;
      inCycle: boolean;
      causesInversion: boolean;
    }
  >();

  const pendingSends = new Map<string, PendingSend>(); // key: rcvid or "client->server"
  const mutexOwners = new Map<string, { threadId: string; lockTimeUs: number }>();
  const mutexWaiters = new Map<string, Array<{ threadId: string; waitStartUs: number }>>();
  const latencySamples: number[] = [];
  const timelineSpans: TimelineSpan[] = [];
  const activeSpanStart = new Map<string, { startUs: number; state: ThreadState; detail: string }>();

  const ensureNode = (
    pid: number,
    tid: number,
    processName?: string,
    threadName?: string,
    priority = 10,
    basePriority = priority,
    cpu = 0
  ): ThreadNode => {
    const id = threadKey(pid, tid);
    let node = nodesMap.get(id);
    if (!node) {
      node = {
        id,
        pid,
        tid,
        processName: processName ?? `pid_${pid}`,
        threadName: threadName ?? `tid_${tid}`,
        basePriority,
        effectivePriority: priority,
        peakPriority: priority,
        state: 'READY',
        ownedChannelIds: [],
        cpu,
        inDeadlockCycle: false,
        inInversion: false,
      };
      nodesMap.set(id, node);
    } else {
      if (processName && node.processName.startsWith('pid_')) node.processName = processName;
      if (threadName && node.threadName.startsWith('tid_')) {
        node.threadName = threadName;
        node.basePriority = basePriority;
        node.effectivePriority = Math.max(node.effectivePriority, priority);
      }
      node.peakPriority = Math.max(node.peakPriority, priority);
      node.cpu = cpu;
    }
    return node;
  };

  const transitionState = (node: ThreadNode, tsUs: number, nextState: ThreadState, detail: string) => {
    const prev = activeSpanStart.get(node.id);
    if (prev && tsUs > prev.startUs) {
      timelineSpans.push({
        threadId: node.id,
        label: `${node.processName}:${node.tid}`,
        startUs: prev.startUs - minTs,
        endUs: tsUs - minTs,
        state: prev.state,
        detail: prev.detail,
      });
    }
    node.state = nextState;
    activeSpanStart.set(node.id, { startUs: tsUs, state: nextState, detail });
  };

  const ensureEdge = (
    fromThreadId: string,
    toThreadId: string,
    kind: IpcEdge['kind'],
    channelId?: string,
    coid?: number
  ) => {
    const id = `${fromThreadId}->${toThreadId}:${kind}`;
    let edge = edgesMap.get(id);
    if (!edge) {
      edge = {
        id,
        fromThreadId,
        toThreadId,
        channelId,
        coid,
        kind,
        msgCount: 0,
        latencies: [],
        isBlocking: false,
        inCycle: false,
        causesInversion: false,
      };
      edgesMap.set(id, edge);
    }
    return edge;
  };

  const ensureChannel = (
    pid: number,
    chid: number,
    ownerThreadId: string,
    ownerProcess: string,
    flagsStr?: string,
    statusCode?: number
  ): IpcChannel => {
    const id = channelKey(pid, chid);
    let ch = channelsMap.get(id);
    if (!ch) {
      ch = {
        id,
        pid,
        chid,
        ownerThreadId,
        ownerProcess,
        flags: parseChannelFlags(flagsStr, statusCode),
        queueDepth: 0,
        maxQueueDepth: 0,
        pulseDropCount: 0,
        msgCount: 0,
      };
      channelsMap.set(id, ch);
      const owner = nodesMap.get(ownerThreadId);
      if (owner && !owner.ownedChannelIds.includes(id)) {
        owner.ownedChannelIds.push(id);
      }
    }
    return ch;
  };

  const inversionAlerts: PriorityInversionAlert[] = [];
  const seenInversionKeys = new Set<string>();

  for (const pkt of ordered) {
    const actor = ensureNode(
      pkt.pid,
      pkt.tid,
      pkt.processName,
      pkt.threadName,
      pkt.priority,
      pkt.basePriority,
      pkt.cpu
    );
    actor.effectivePriority = Math.max(actor.effectivePriority, pkt.priority);

    let targetNode: ThreadNode | undefined;
    if (pkt.targetPid !== undefined && pkt.targetTid !== undefined) {
      targetNode = ensureNode(
        pkt.targetPid,
        pkt.targetTid,
        pkt.targetProcess,
        undefined,
        10,
        10,
        pkt.cpu
      );
    }

    switch (pkt.eventType) {
      case 'CHANNEL_CREATE': {
        const chid = pkt.chid ?? 1;
        const ch = ensureChannel(
          pkt.pid,
          chid,
          actor.id,
          actor.processName,
          pkt.msgType,
          pkt.statusCode
        );
        if (pkt.resmgrPath) ch.mountPath = pkt.resmgrPath;
        transitionState(actor, pkt.timestampUs, 'RECEIVE', `ChannelCreate chid:${chid}`);
        break;
      }

      case 'CONNECT_ATTACH': {
        if (pkt.targetPid !== undefined && pkt.chid !== undefined) {
          const targetTid = pkt.targetTid ?? 1;
          const srv = ensureNode(pkt.targetPid, targetTid, pkt.targetProcess);
          const ch = ensureChannel(pkt.targetPid, pkt.chid, srv.id, srv.processName);
          if (pkt.resmgrPath && !ch.mountPath) ch.mountPath = pkt.resmgrPath;
          transitionState(actor, pkt.timestampUs, 'RUNNING', `ConnectAttach coid:${pkt.coid ?? 3}`);
        }
        break;
      }

      case 'RESMGR_IO_MSG': {
        const chid = pkt.chid ?? 1;
        const ch = ensureChannel(pkt.pid, chid, actor.id, actor.processName);
        if (pkt.resmgrPath) ch.mountPath = pkt.resmgrPath;
        ch.msgCount += 1;
        transitionState(actor, pkt.timestampUs, 'RUNNING', `${pkt.msgType ?? '_IO_DEVCTL'} ${pkt.resmgrPath ?? ''}`);
        break;
      }

      case 'SND_MESSAGE': {
        const targetPid = pkt.targetPid ?? pkt.pid;
        const targetTid = pkt.targetTid ?? 1;
        const srv = ensureNode(targetPid, targetTid, pkt.targetProcess);
        const chid = pkt.chid ?? 1;
        const ch = ensureChannel(targetPid, chid, srv.id, srv.processName);
        if (pkt.resmgrPath && !ch.mountPath) ch.mountPath = pkt.resmgrPath;
        ch.msgCount += 1;
        ch.queueDepth += 1;
        ch.maxQueueDepth = Math.max(ch.maxQueueDepth, ch.queueDepth);

        const edge = ensureEdge(actor.id, srv.id, 'MSG_SEND', ch.id, pkt.coid);
        edge.msgCount += 1;
        edge.isBlocking = true;

        actor.blockedOnThreadId = srv.id;
        actor.blockedOnChannelId = ch.id;
        transitionState(actor, pkt.timestampUs, 'SEND', `MsgSend -> ${srv.processName}:${srv.tid}`);

        const sendKey = pkt.rcvid ? `rcvid:${pkt.rcvid}` : `pair:${actor.id}->${srv.id}`;
        pendingSends.set(sendKey, {
          clientId: actor.id,
          serverId: srv.id,
          channelId: ch.id,
          coid: pkt.coid,
          startUs: pkt.timestampUs,
          rcvid: pkt.rcvid,
          clientPriority: actor.effectivePriority,
        });

        // Check fixed-priority channel inversion immediately if server base priority < client priority
        if (ch.flags.fixedPriority && actor.effectivePriority > srv.effectivePriority) {
          const invKey = `ch:${actor.id}->${srv.id}:${ch.id}`;
          if (!seenInversionKeys.has(invKey)) {
            seenInversionKeys.add(invKey);
            actor.inInversion = true;
            srv.inInversion = true;
            edge.causesInversion = true;
            inversionAlerts.push({
              id: `inv-${inversionAlerts.length + 1}`,
              severity: 'critical',
              highThreadId: actor.id,
              highPriority: actor.effectivePriority,
              lowThreadId: srv.id,
              lowBasePriority: srv.basePriority,
              lowEffectivePriority: srv.effectivePriority,
              blockerChannelId: ch.id,
              fixedPriorityEnabled: true,
              durationUs: 0,
              mitigation:
                'Remove _NTO_CHF_FIXED_PRIORITY from ChannelCreate() so the QNX kernel boosts the server thread to the sender priority.',
            });
          }
        }
        break;
      }

      case 'REC_MESSAGE': {
        const chid = pkt.chid ?? 1;
        const ch = ensureChannel(pkt.pid, chid, actor.id, actor.processName);
        if (ch.queueDepth > 0) ch.queueDepth -= 1;
        transitionState(actor, pkt.timestampUs, 'RUNNING', `MsgReceive rcvid:${pkt.rcvid ?? '0x0'}`);

        if (pkt.rcvid) {
          const pending = pendingSends.get(`rcvid:${pkt.rcvid}`);
          if (pending) {
            const client = nodesMap.get(pending.clientId);
            if (client) {
              transitionState(client, pkt.timestampUs, 'REPLY', `REPLY-blocked on ${actor.processName}:${actor.tid}`);
            }
          }
        }
        break;
      }

      case 'REPLY_MESSAGE': {
        const sendKey = pkt.rcvid
          ? `rcvid:${pkt.rcvid}`
          : targetNode
            ? `pair:${targetNode.id}->${actor.id}`
            : '';
        const pending = sendKey ? pendingSends.get(sendKey) : undefined;
        if (pending) {
          const deltaUs = Math.max(1, pkt.timestampUs - pending.startUs);
          latencySamples.push(deltaUs);
          const edge = ensureEdge(pending.clientId, actor.id, 'MSG_SEND', pending.channelId, pending.coid);
          edge.latencies.push(deltaUs);
          edge.isBlocking = false;

          const client = nodesMap.get(pending.clientId);
          if (client) {
            client.blockedOnThreadId = undefined;
            client.blockedOnChannelId = undefined;
            transitionState(client, pkt.timestampUs, 'READY', `Unblocked by MsgReply (${deltaUs} us)`);
          }
          // Update any matching inversion duration
          for (const alert of inversionAlerts) {
            if (alert.highThreadId === pending.clientId && alert.lowThreadId === actor.id && alert.durationUs === 0) {
              alert.durationUs = deltaUs;
            }
          }
          pendingSends.delete(sendKey);
        }
        actor.effectivePriority = actor.basePriority;
        actor.inheritedFromThreadId = undefined;
        transitionState(actor, pkt.timestampUs, 'RECEIVE', `MsgReply complete`);
        break;
      }

      case 'PRIORITY_BOOST': {
        actor.effectivePriority = pkt.priority;
        actor.peakPriority = Math.max(actor.peakPriority, pkt.priority);
        if (targetNode) {
          actor.inheritedFromThreadId = targetNode.id;
        }
        transitionState(
          actor,
          pkt.timestampUs,
          'RUNNING',
          `Priority inherited P${actor.basePriority} -> P${pkt.priority}`
        );
        break;
      }

      case 'MUTEX_LOCK': {
        const mutexAddr = pkt.mutexAddr ?? '0x40001000';
        const ownerInfo = mutexOwners.get(mutexAddr);
        if (!ownerInfo || ownerInfo.threadId === actor.id) {
          mutexOwners.set(mutexAddr, { threadId: actor.id, lockTimeUs: pkt.timestampUs });
          transitionState(actor, pkt.timestampUs, 'RUNNING', `Acquired mutex ${mutexAddr}`);
        } else {
          const ownerNode = nodesMap.get(ownerInfo.threadId);
          actor.blockedOnMutex = mutexAddr;
          actor.blockedOnThreadId = ownerInfo.threadId;
          transitionState(actor, pkt.timestampUs, 'MUTEX', `Blocked on mutex ${mutexAddr}`);

          const list = mutexWaiters.get(mutexAddr) ?? [];
          list.push({ threadId: actor.id, waitStartUs: pkt.timestampUs });
          mutexWaiters.set(mutexAddr, list);

          const edge = ensureEdge(actor.id, ownerInfo.threadId, 'MUTEX_WAIT');
          edge.msgCount += 1;
          edge.isBlocking = true;

          if (ownerNode && actor.effectivePriority > ownerNode.effectivePriority) {
            const invKey = `mtx:${actor.id}->${ownerNode.id}:${mutexAddr}`;
            if (!seenInversionKeys.has(invKey)) {
              seenInversionKeys.add(invKey);
              actor.inInversion = true;
              ownerNode.inInversion = true;
              edge.causesInversion = true;
              inversionAlerts.push({
                id: `inv-${inversionAlerts.length + 1}`,
                severity: 'critical',
                highThreadId: actor.id,
                highPriority: actor.effectivePriority,
                lowThreadId: ownerNode.id,
                lowBasePriority: ownerNode.basePriority,
                lowEffectivePriority: ownerNode.effectivePriority,
                mutexAddr,
                fixedPriorityEnabled: false,
                durationUs: Math.max(120, pkt.timestampUs - ownerInfo.lockTimeUs),
                mitigation:
                  'Initialize mutex with PTHREAD_PRIO_INHERIT (pthread_mutexattr_setprotocol) or convert shared state access to a QNX resource manager without _NTO_CHF_FIXED_PRIORITY.',
              });
            }
          }
        }
        break;
      }

      case 'MUTEX_UNLOCK': {
        const mutexAddr = pkt.mutexAddr ?? '0x40001000';
        const ownerInfo = mutexOwners.get(mutexAddr);
        if (ownerInfo && ownerInfo.threadId === actor.id) {
          mutexOwners.delete(mutexAddr);
        }
        const waiters = mutexWaiters.get(mutexAddr) ?? [];
        const next = waiters.shift();
        if (next) {
          const waiterNode = nodesMap.get(next.threadId);
          const waitDuration = Math.max(1, pkt.timestampUs - next.waitStartUs);
          latencySamples.push(waitDuration);
          mutexOwners.set(mutexAddr, { threadId: next.threadId, lockTimeUs: pkt.timestampUs });
          if (waiterNode) {
            waiterNode.blockedOnMutex = undefined;
            waiterNode.blockedOnThreadId = undefined;
            transitionState(waiterNode, pkt.timestampUs, 'RUNNING', `Acquired mutex ${mutexAddr} after ${waitDuration} us`);
          }
          const edge = ensureEdge(next.threadId, actor.id, 'MUTEX_WAIT');
          edge.latencies.push(waitDuration);
          edge.isBlocking = false;
          for (const alert of inversionAlerts) {
            if (alert.mutexAddr === mutexAddr && alert.highThreadId === next.threadId) {
              alert.durationUs = waitDuration;
            }
          }
        }
        transitionState(actor, pkt.timestampUs, 'READY', `Unlocked mutex ${mutexAddr}`);
        break;
      }

      case 'SEND_PULSE': {
        const targetPid = pkt.targetPid ?? pkt.pid;
        const targetTid = pkt.targetTid ?? 1;
        const srv = ensureNode(targetPid, targetTid, pkt.targetProcess);
        const chid = pkt.chid ?? 1;
        const ch = ensureChannel(targetPid, chid, srv.id, srv.processName);
        ch.msgCount += 1;
        ch.queueDepth += 1;
        ch.maxQueueDepth = Math.max(ch.maxQueueDepth, ch.queueDepth);
        const edge = ensureEdge(actor.id, srv.id, 'PULSE', ch.id, pkt.coid);
        edge.msgCount += 1;
        transitionState(actor, pkt.timestampUs, 'RUNNING', `MsgSendPulse code:${pkt.pulseCode ?? 1}`);
        break;
      }

      case 'REC_PULSE': {
        const chid = pkt.chid ?? 1;
        const ch = ensureChannel(pkt.pid, chid, actor.id, actor.processName);
        if (ch.queueDepth > 0) ch.queueDepth -= 1;
        transitionState(actor, pkt.timestampUs, 'RUNNING', `MsgReceivePulse code:${pkt.pulseCode ?? 1}`);
        break;
      }

      case 'PULSE_OVERFLOW': {
        const targetPid = pkt.targetPid ?? pkt.pid;
        const targetTid = pkt.targetTid ?? 1;
        const srv = ensureNode(targetPid, targetTid, pkt.targetProcess);
        const chid = pkt.chid ?? 1;
        const ch = ensureChannel(targetPid, chid, srv.id, srv.processName);
        ch.pulseDropCount += 1;
        const edge = ensureEdge(actor.id, srv.id, 'PULSE', ch.id, pkt.coid);
        edge.msgCount += 1;
        edge.causesInversion = true;
        transitionState(actor, pkt.timestampUs, 'READY', `PULSE_OVERFLOW on chid:${chid}`);
        break;
      }

      case 'KER_EXIT': {
        transitionState(actor, pkt.timestampUs, 'READY', `KER_EXIT status:${pkt.statusCode ?? 0}`);
        break;
      }
    }
  }

  // Close trailing active timeline spans
  for (const [tid, span] of activeSpanStart.entries()) {
    const node = nodesMap.get(tid);
    if (!node) continue;
    const endRel = Math.max(span.startUs - minTs + 40, totalDurationUs);
    timelineSpans.push({
      threadId: tid,
      label: `${node.processName}:${node.tid}`,
      startUs: span.startUs - minTs,
      endUs: endRel,
      state: node.state,
      detail: span.detail,
    });
  }

  // Detect IPC Deadlock Cycles in current blocking wait-for graph
  const waitNext = new Map<string, { targetId: string; edgeId: string }>();
  for (const edge of edgesMap.values()) {
    if (edge.isBlocking) {
      waitNext.set(edge.fromThreadId, { targetId: edge.toThreadId, edgeId: edge.id });
    }
  }

  const deadlockCycles: DeadlockCycle[] = [];
  const visitedGlobal = new Set<string>();
  const cycleSigSeen = new Set<string>();

  for (const startId of waitNext.keys()) {
    if (visitedGlobal.has(startId)) continue;
    const path: string[] = [];
    const pathIndex = new Map<string, number>();
    let curr: string | undefined = startId;

    while (curr && !visitedGlobal.has(curr)) {
      if (pathIndex.has(curr)) {
        const idx = pathIndex.get(curr)!;
        const cycleThreadIds = path.slice(idx);
        const canonical = [...cycleThreadIds].sort().join('|');
        if (!cycleSigSeen.has(canonical) && cycleThreadIds.length >= 2) {
          cycleSigSeen.add(canonical);
          const cycleEdgeIds: string[] = [];
          const labels: string[] = [];
          for (let i = 0; i < cycleThreadIds.length; i += 1) {
            const u = cycleThreadIds[i];
            const n = nodesMap.get(u);
            if (n) {
              n.inDeadlockCycle = true;
              n.state = 'DEADLOCKED';
              labels.push(`${n.processName}:${n.tid}`);
            }
            const nextEdge = waitNext.get(u);
            if (nextEdge) {
              cycleEdgeIds.push(nextEdge.edgeId);
              const e = edgesMap.get(nextEdge.edgeId);
              if (e) e.inCycle = true;
            }
          }
          deadlockCycles.push({
            id: `cycle-${deadlockCycles.length + 1}`,
            threadIds: cycleThreadIds,
            labels,
            edgeIds: cycleEdgeIds,
            reason: `Synchronous MsgSend circular dependency: ${labels.join(' -> ')} -> ${labels[0]}`,
          });
        }
        break;
      }
      pathIndex.set(curr, path.length);
      path.push(curr);
      curr = waitNext.get(curr)?.targetId;
    }

    for (const p of path) visitedGlobal.add(p);
  }

  // Update timeline span states for deadlocked nodes
  for (const span of timelineSpans) {
    const n = nodesMap.get(span.threadId);
    if (n?.inDeadlockCycle && span.endUs === totalDurationUs) {
      span.state = 'DEADLOCKED';
    }
  }

  // Build finalized IpcEdge[]
  const edges: IpcEdge[] = Array.from(edgesMap.values()).map((e) => {
    const count = e.latencies.length;
    const avgLatencyUs =
      count > 0 ? Math.round(e.latencies.reduce((acc, v) => acc + v, 0) / count) : 0;
    const maxLatencyUs = count > 0 ? Math.round(Math.max(...e.latencies)) : 0;
    return {
      id: e.id,
      fromThreadId: e.fromThreadId,
      toThreadId: e.toThreadId,
      channelId: e.channelId,
      coid: e.coid,
      kind: e.kind,
      msgCount: e.msgCount,
      avgLatencyUs,
      maxLatencyUs,
      isBlocking: e.isBlocking,
      inCycle: e.inCycle,
      causesInversion: e.causesInversion,
    };
  });

  const latency = computeLatencyStats(latencySamples);
  const channels = Array.from(channelsMap.values());
  const nodes = Array.from(nodesMap.values()).sort((a, b) => b.effectivePriority - a.effectivePriority);

  // ResMgr iofunc_attr_t Conformance Checks
  const resmgrChecks: ResmgrAuditCheck[] = [];
  for (const ch of channels) {
    const mount = ch.mountPath ?? `${ch.ownerProcess}:chid${ch.chid}`;
    resmgrChecks.push({
      id: `${ch.id}-pi`,
      mountPath: mount,
      pid: ch.pid,
      rule: 'Priority Inheritance enabled',
      apiSymbol: 'ChannelCreate(!_NTO_CHF_FIXED_PRIORITY)',
      status: ch.flags.fixedPriority ? 'fail' : 'pass',
      detail: ch.flags.fixedPriority
        ? `_NTO_CHF_FIXED_PRIORITY set on ${mount}; high-priority MsgSend clients cannot boost server priority.`
        : `Default QNX kernel priority inheritance active on ${mount}.`,
      recommendation: ch.flags.fixedPriority
        ? 'Pass 0 or omit _NTO_CHF_FIXED_PRIORITY in ChannelCreate / resmgr_attach.'
        : 'Keep priority inheritance enabled.',
    });

    resmgrChecks.push({
      id: `${ch.id}-unblock`,
      mountPath: mount,
      pid: ch.pid,
      rule: 'Client unblock handler armed',
      apiSymbol: '_NTO_CHF_UNBLOCK',
      status: ch.flags.unblock ? 'pass' : 'warn',
      detail: ch.flags.unblock
        ? `_NTO_CHF_UNBLOCK active so signals or timeouts cancel blocked MsgSend cleanly.`
        : `_NTO_CHF_UNBLOCK missing on ${mount}; slow _IO_DEVCTL handlers may trap timed-out clients in REPLY state.`,
      recommendation: ch.flags.unblock
        ? 'No change required.'
        : 'Enable _NTO_CHF_UNBLOCK and implement iofunc_unblock_default in resmgr_io_funcs_t.',
    });

    resmgrChecks.push({
      id: `${ch.id}-disconnect`,
      mountPath: mount,
      pid: ch.pid,
      rule: 'Disconnect & COID death cleanup',
      apiSymbol: '_NTO_CHF_DISCONNECT | _NTO_CHF_COID_DEATH',
      status: ch.flags.disconnect ? 'pass' : 'fail',
      detail: ch.flags.disconnect
        ? `Client close/exit pulses reclaim iofunc_ocb_t allocations on ${mount}.`
        : `Missing disconnect notification on ${mount}; crashed clients leak OCB handles.`,
      recommendation: ch.flags.disconnect
        ? 'No change required.'
        : 'Register iofunc_close_ocb_default and _NTO_CHF_DISCONNECT.',
    });

    if (ch.pulseDropCount > 0 || ch.maxQueueDepth >= 8) {
      resmgrChecks.push({
        id: `${ch.id}-pulse`,
        mountPath: mount,
        pid: ch.pid,
        rule: 'Pulse queue headroom',
        apiSymbol: 'MsgSendPulse / pulse_queue_depth',
        status: ch.pulseDropCount > 0 ? 'fail' : 'warn',
        detail: `${ch.pulseDropCount} dropped pulses (peak queue depth ${ch.maxQueueDepth}) on ${mount}.`,
        recommendation:
          'Increase server thread pool or drain pulses via MsgReceivePulsev before calling blocking downstream IPC.',
      });
    }
  }

  const totalPulseDrops = channels.reduce((acc, c) => acc + c.pulseDropCount, 0);
  let healthStatus: IpcAnalysisReport['healthStatus'] = 'healthy';
  if (deadlockCycles.length > 0 || inversionAlerts.length > 0 || totalPulseDrops > 0) {
    healthStatus = 'critical';
  } else if (resmgrChecks.some((c) => c.status === 'warn' || c.status === 'fail')) {
    healthStatus = 'warning';
  }

  const defaultSummary =
    deadlockCycles.length > 0
      ? `Detected ${deadlockCycles.length} synchronous MsgSend deadlock cycle(s) across ${nodes.length} threads.`
      : inversionAlerts.length > 0
        ? `Detected ${inversionAlerts.length} priority inversion condition(s); p99 Send->Reply latency is ${latency.p99Us} us.`
        : totalPulseDrops > 0
          ? `Detected ${totalPulseDrops} dropped pulse(s) due to channel queue saturation.`
          : `All ${channels.length} IPC channel(s) passed deadlock & priority-inheritance checks (p99 ${latency.p99Us} us).`;

  return {
    scenarioId: meta?.scenarioId ?? 'custom-trace',
    title: meta?.title ?? 'Custom QNX Kernel IPC Trace',
    summary: meta?.summary ?? defaultSummary,
    packetCount: ordered.length,
    totalDurationUs,
    nodes,
    channels,
    edges,
    deadlockCycles,
    inversionAlerts,
    latency,
    resmgrChecks,
    timelineSpans,
    healthStatus,
  };
}

/**
 * Simulates QNX kernel configuration changes (What-If Lab) against an analyzed report.
 */
export function simulateWhatIf(report: IpcAnalysisReport, opts: WhatIfOptions): WhatIfResult {
  const baselineP99Us = Math.max(report.latency.p99Us, 40);
  const baselineInversions = report.inversionAlerts.length;
  const baselinePulseDrops = report.channels.reduce((acc, c) => acc + c.pulseDropCount, 0);

  let simulatedInversions = baselineInversions;
  if (opts.enablePriorityInheritance) {
    simulatedInversions = 0;
  } else if (baselineInversions === 0 && report.channels.some((c) => c.msgCount > 0)) {
    // Disabling PI on a multi-priority workload introduces bounded/unbounded inversion risk
    const prios = new Set(report.nodes.map((n) => n.basePriority));
    if (prios.size > 1) {
      simulatedInversions = 1;
    }
  }

  // Model tail latency effect of PI + thread pool concurrency + unblock guard
  let latencyFactor = 1.0;
  if (opts.enablePriorityInheritance && baselineInversions > 0) {
    latencyFactor *= 0.24; // Eliminates medium-priority preemption tail
  } else if (!opts.enablePriorityInheritance && baselineInversions === 0) {
    latencyFactor *= 2.8;
  }

  if (opts.serverThreadPoolSize > 1) {
    latencyFactor *= Math.max(0.45, 1 - (opts.serverThreadPoolSize - 1) * 0.12);
  }
  if (opts.enableUnblockFlag) {
    latencyFactor *= 0.94;
  }

  const simulatedP99Us = Math.max(18, Math.round(baselineP99Us * latencyFactor));

  const peakQueue = Math.max(1, ...report.channels.map((c) => c.maxQueueDepth));
  const effectiveCapacity = opts.pulseQueueLimit * opts.serverThreadPoolSize;
  const simulatedPulseDrops =
    baselinePulseDrops > 0
      ? Math.max(0, baselinePulseDrops - Math.max(0, effectiveCapacity - peakQueue))
      : 0;

  const deltas = [
    {
      metric: 'p99 Send->Reply latency',
      before: `${baselineP99Us} us`,
      after: `${simulatedP99Us} us`,
      improved: simulatedP99Us <= baselineP99Us,
    },
    {
      metric: 'Priority inversion alerts',
      before: `${baselineInversions}`,
      after: `${simulatedInversions}`,
      improved: simulatedInversions <= baselineInversions,
    },
    {
      metric: 'Pulse queue drops',
      before: `${baselinePulseDrops}`,
      after: `${simulatedPulseDrops}`,
      improved: simulatedPulseDrops <= baselinePulseDrops,
    },
  ];

  let verdict = 'Configuration preserves deterministic QNX Neutrino IPC bounds.';
  if (report.deadlockCycles.length > 0) {
    verdict =
      'Circular MsgSend deadlock requires breaking the synchronous send cycle (use MsgSendPulse or hierarchical channel ordering); thread pool expansion alone cannot break a cycle.';
  } else if (simulatedInversions < baselineInversions) {
    verdict = `Enabling kernel priority inheritance cuts simulated p99 latency from ${baselineP99Us} us to ${simulatedP99Us} us and resolves all ${baselineInversions} inversion(s).`;
  } else if (simulatedPulseDrops < baselinePulseDrops) {
    verdict = `Expanding thread pool (${opts.serverThreadPoolSize} workers) and pulse queue limit (${opts.pulseQueueLimit}) drains burst pulses and drops packet loss from ${baselinePulseDrops} to ${simulatedPulseDrops}.`;
  } else if (simulatedInversions > baselineInversions) {
    verdict =
      'Warning: disabling priority inheritance (_NTO_CHF_FIXED_PRIORITY) exposes high-priority clients to preemption delays.';
  }

  return {
    baselineP99Us,
    simulatedP99Us,
    baselineInversions,
    simulatedInversions,
    baselinePulseDrops,
    simulatedPulseDrops,
    verdict,
    deltas,
  };
}

export function exportReportAsMarkdown(report: IpcAnalysisReport): string {
  const lines: string[] = [
    `# QnxIpcLab Audit Report: ${report.title}`,
    '',
    `- **Scenario ID:** \`${report.scenarioId}\``,
    `- **Health Status:** \`${report.healthStatus.toUpperCase()}\``,
    `- **Trace Packets:** ${report.packetCount}`,
    `- **Trace Window:** ${report.totalDurationUs} us`,
    `- **Send->Reply Latency:** p50=${report.latency.p50Us} us | p95=${report.latency.p95Us} us | p99=${report.latency.p99Us} us | max=${report.latency.maxUs} us`,
    '',
    '## Summary',
    report.summary,
    '',
    '## Threads & Priority Inheritance',
    '| Thread | Base Prio | Effective Prio | State | Blocked On |',
    '| --- | ---: | ---: | --- | --- |',
  ];

  for (const n of report.nodes) {
    lines.push(
      `| \`${n.processName}:${n.tid}\` (${n.threadName}) | P${n.basePriority} | P${n.effectivePriority} | ${n.state} | ${n.blockedOnThreadId ?? n.blockedOnMutex ?? '-'} |`
    );
  }

  lines.push('', '## Deadlock Cycles');
  if (report.deadlockCycles.length === 0) {
    lines.push('- None detected.');
  } else {
    for (const c of report.deadlockCycles) {
      lines.push(`- **${c.id}:** ${c.reason}`);
    }
  }

  lines.push('', '## Priority Inversion Alerts');
  if (report.inversionAlerts.length === 0) {
    lines.push('- None detected.');
  } else {
    for (const inv of report.inversionAlerts) {
      lines.push(
        `- **${inv.severity.toUpperCase()} (${inv.id}):** High \`${inv.highThreadId}\` (P${inv.highPriority}) blocked on \`${inv.lowThreadId}\` (base P${inv.lowBasePriority}, eff P${inv.lowEffectivePriority}) for ${inv.durationUs} us. Mitigation: ${inv.mitigation}`
      );
    }
  }

  lines.push('', '## Resource Manager Conformance');
  lines.push('| Mount / Channel | Rule | API Symbol | Status | Detail |');
  lines.push('| --- | --- | --- | --- | --- |');
  for (const chk of report.resmgrChecks) {
    lines.push(
      `| \`${chk.mountPath}\` | ${chk.rule} | \`${chk.apiSymbol}\` | ${chk.status.toUpperCase()} | ${chk.detail} |`
    );
  }

  return lines.join('\n');
}
