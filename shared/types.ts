export type TraceClass =
  | '_NTO_TRACE_COMM'
  | '_NTO_TRACE_THREAD'
  | '_NTO_TRACE_KER_CALL'
  | '_NTO_TRACE_SYSTEM'
  | '_NTO_TRACE_USER';

export type KevEventType =
  | 'SND_MESSAGE'
  | 'REC_MESSAGE'
  | 'REPLY_MESSAGE'
  | 'SEND_PULSE'
  | 'REC_PULSE'
  | 'MUTEX_LOCK'
  | 'MUTEX_UNLOCK'
  | 'PRIORITY_BOOST'
  | 'KER_EXIT'
  | 'CHANNEL_CREATE'
  | 'CONNECT_ATTACH'
  | 'PULSE_OVERFLOW'
  | 'RESMGR_IO_MSG';

export type ThreadState =
  | 'READY'
  | 'RUNNING'
  | 'SEND'
  | 'RECEIVE'
  | 'REPLY'
  | 'MUTEX'
  | 'DEADLOCKED';

export interface ChannelFlags {
  fixedPriority: boolean; // _NTO_CHF_FIXED_PRIORITY
  disconnect: boolean;    // _NTO_CHF_DISCONNECT
  unblock: boolean;       // _NTO_CHF_UNBLOCK
  coIdDeath: boolean;     // _NTO_CHF_COID_DEATH
  replyLen: boolean;      // _NTO_CHF_REPLY_LEN
}

export interface KevPacket {
  seq: number;
  timestampUs: number;
  cpu: number;
  traceClass: TraceClass;
  eventType: KevEventType;
  pid: number;
  tid: number;
  processName: string;
  threadName: string;
  priority: number;
  basePriority: number;
  targetPid?: number;
  targetTid?: number;
  targetProcess?: string;
  chid?: number;
  coid?: number;
  rcvid?: string;
  msgType?: string;
  msgBytes?: number;
  pulseCode?: number;
  mutexAddr?: string;
  resmgrPath?: string;
  statusCode?: number;
  rawHex?: string;
  summary: string;
}

export interface ThreadNode {
  id: string; // e.g. "pid:tid"
  pid: number;
  tid: number;
  processName: string;
  threadName: string;
  basePriority: number;
  effectivePriority: number;
  peakPriority: number;
  state: ThreadState;
  blockedOnThreadId?: string;
  blockedOnChannelId?: string;
  blockedOnMutex?: string;
  inheritedFromThreadId?: string;
  ownedChannelIds: string[];
  cpu: number;
  inDeadlockCycle: boolean;
  inInversion: boolean;
}

export interface IpcChannel {
  id: string; // e.g. "pid:chid"
  pid: number;
  chid: number;
  ownerThreadId: string;
  ownerProcess: string;
  mountPath?: string;
  flags: ChannelFlags;
  queueDepth: number;
  maxQueueDepth: number;
  pulseDropCount: number;
  msgCount: number;
}

export interface IpcEdge {
  id: string;
  fromThreadId: string;
  toThreadId: string;
  channelId?: string;
  coid?: number;
  kind: 'MSG_SEND' | 'REPLY_WAIT' | 'MUTEX_WAIT' | 'PULSE';
  msgCount: number;
  avgLatencyUs: number;
  maxLatencyUs: number;
  isBlocking: boolean;
  inCycle: boolean;
  causesInversion: boolean;
}

export interface DeadlockCycle {
  id: string;
  threadIds: string[];
  labels: string[];
  edgeIds: string[];
  reason: string;
}

export interface PriorityInversionAlert {
  id: string;
  severity: 'critical' | 'warning';
  highThreadId: string;
  highPriority: number;
  lowThreadId: string;
  lowBasePriority: number;
  lowEffectivePriority: number;
  blockerChannelId?: string;
  mutexAddr?: string;
  fixedPriorityEnabled: boolean;
  durationUs: number;
  mitigation: string;
}

export interface LatencyHistogramBin {
  label: string;
  minUs: number;
  maxUs: number;
  count: number;
}

export interface LatencyStats {
  sampleCount: number;
  minUs: number;
  p50Us: number;
  p95Us: number;
  p99Us: number;
  maxUs: number;
  samplesUs: number[];
  histogram: LatencyHistogramBin[];
}

export interface ResmgrAuditCheck {
  id: string;
  mountPath: string;
  pid: number;
  rule: string;
  apiSymbol: string;
  status: 'pass' | 'warn' | 'fail';
  detail: string;
  recommendation: string;
}

export interface TimelineSpan {
  threadId: string;
  label: string;
  startUs: number;
  endUs: number;
  state: ThreadState;
  detail: string;
}

export interface IpcAnalysisReport {
  scenarioId: string;
  title: string;
  summary: string;
  packetCount: number;
  totalDurationUs: number;
  nodes: ThreadNode[];
  channels: IpcChannel[];
  edges: IpcEdge[];
  deadlockCycles: DeadlockCycle[];
  inversionAlerts: PriorityInversionAlert[];
  latency: LatencyStats;
  resmgrChecks: ResmgrAuditCheck[];
  timelineSpans: TimelineSpan[];
  healthStatus: 'healthy' | 'warning' | 'critical';
}

export interface WhatIfOptions {
  enablePriorityInheritance: boolean; // toggle !_NTO_CHF_FIXED_PRIORITY + PI mutex
  serverThreadPoolSize: number;       // 1..8 worker threads
  enableUnblockFlag: boolean;         // _NTO_CHF_UNBLOCK
  pulseQueueLimit: number;            // 4..64
}

export interface WhatIfResult {
  baselineP99Us: number;
  simulatedP99Us: number;
  baselineInversions: number;
  simulatedInversions: number;
  baselinePulseDrops: number;
  simulatedPulseDrops: number;
  verdict: string;
  deltas: Array<{
    metric: string;
    before: string;
    after: string;
    improved: boolean;
  }>;
}

export type ScenarioId =
  | 'healthy-resmgr'
  | 'priority-inversion'
  | 'deadlock-cycle'
  | 'pulse-overflow';

export interface ScenarioDefinition {
  id: ScenarioId;
  name: string;
  shortLabel: string;
  subtitle: string;
  category: string;
  expectedStatus: 'healthy' | 'warning' | 'critical';
  packets: KevPacket[];
  binaryHex: string;
  textTrace: string;
}

export interface CodelabModule {
  id: string;
  number: number;
  title: string;
  durationMin: number;
  qnxApis: string[];
  linkedScenarioId: ScenarioId;
  objective: string;
  explanation: string[];
  cSnippet: string;
  checkpointQuestion: string;
  checkpointOptions: string[];
  correctOptionIndex: number;
  checkpointExplanation: string;
}
