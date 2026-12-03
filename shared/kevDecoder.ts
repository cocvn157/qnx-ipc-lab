import type { KevEventType, KevPacket, TraceClass } from './types.js';

export const KEV_MAGIC = 0x514b4556; // "QKEV"
export const KEV_VERSION = 1;

const TRACE_CLASS_LIST: TraceClass[] = [
  '_NTO_TRACE_COMM',
  '_NTO_TRACE_THREAD',
  '_NTO_TRACE_KER_CALL',
  '_NTO_TRACE_SYSTEM',
  '_NTO_TRACE_USER',
];

const EVENT_TYPE_LIST: KevEventType[] = [
  'SND_MESSAGE',
  'REC_MESSAGE',
  'REPLY_MESSAGE',
  'SEND_PULSE',
  'REC_PULSE',
  'MUTEX_LOCK',
  'MUTEX_UNLOCK',
  'PRIORITY_BOOST',
  'KER_EXIT',
  'CHANNEL_CREATE',
  'CONNECT_ATTACH',
  'PULSE_OVERFLOW',
  'RESMGR_IO_MSG',
];

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export function traceClassToCode(tc: TraceClass): number {
  const idx = TRACE_CLASS_LIST.indexOf(tc);
  return idx >= 0 ? idx : 0;
}

export function codeToTraceClass(code: number): TraceClass {
  return TRACE_CLASS_LIST[code] ?? '_NTO_TRACE_COMM';
}

export function eventTypeToCode(ev: KevEventType): number {
  const idx = EVENT_TYPE_LIST.indexOf(ev);
  return idx >= 0 ? idx : 0;
}

export function codeToEventType(code: number): KevEventType {
  return EVENT_TYPE_LIST[code] ?? 'SND_MESSAGE';
}

export function bytesToHex(bytes: Uint8Array): string {
  const out: string[] = [];
  for (let i = 0; i < bytes.length; i += 1) {
    out.push(bytes[i].toString(16).padStart(2, '0'));
  }
  return out.join('');
}

export function hexToBytes(hex: string): Uint8Array {
  const cleaned = hex.replace(/[^0-9a-fA-F]/g, '');
  if (cleaned.length === 0 || cleaned.length % 2 !== 0) {
    throw new Error('Invalid hex payload: expected even-length hexadecimal bytes.');
  }
  const out = new Uint8Array(cleaned.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = Number.parseInt(cleaned.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function buildPacketSummary(p: Omit<KevPacket, 'summary'>): string {
  const actor = `${p.processName}:${p.tid} (P${p.priority})`;
  switch (p.eventType) {
    case 'CHANNEL_CREATE':
      return `${actor} ChannelCreate chid:${p.chid ?? 1}${p.resmgrPath ? ` -> ${p.resmgrPath}` : ''}`;
    case 'CONNECT_ATTACH':
      return `${actor} ConnectAttach -> ${p.targetProcess ?? `pid:${p.targetPid ?? 0}`} chid:${p.chid ?? 1} coid:${p.coid ?? 3}`;
    case 'SND_MESSAGE':
      return `${actor} MsgSend -> ${p.targetProcess ?? `pid:${p.targetPid ?? 0}`}:${p.targetTid ?? 1} chid:${p.chid ?? 1} (${p.msgType ?? '_IO_MSG'}, ${p.msgBytes ?? 64}B)`;
    case 'REC_MESSAGE':
      return `${actor} MsgReceive rcvid:${p.rcvid ?? '0x0'} from ${p.targetProcess ?? `pid:${p.targetPid ?? 0}`}`;
    case 'REPLY_MESSAGE':
      return `${actor} MsgReply -> ${p.targetProcess ?? `pid:${p.targetPid ?? 0}`}:${p.targetTid ?? 1} rcvid:${p.rcvid ?? '0x0'} status:${p.statusCode ?? 0}`;
    case 'SEND_PULSE':
      return `${actor} MsgSendPulse -> ${p.targetProcess ?? `pid:${p.targetPid ?? 0}`} chid:${p.chid ?? 1} code:${p.pulseCode ?? 1}`;
    case 'REC_PULSE':
      return `${actor} MsgReceivePulse chid:${p.chid ?? 1} code:${p.pulseCode ?? 1}`;
    case 'PULSE_OVERFLOW':
      return `${actor} PULSE_OVERFLOW on ${p.targetProcess ?? p.processName} chid:${p.chid ?? 1} (EAGAIN / queue full)`;
    case 'MUTEX_LOCK':
      return `${actor} pthread_mutex_lock(${p.mutexAddr ?? '0x0'})`;
    case 'MUTEX_UNLOCK':
      return `${actor} pthread_mutex_unlock(${p.mutexAddr ?? '0x0'})`;
    case 'PRIORITY_BOOST':
      return `${actor} Priority boost P${p.basePriority} -> P${p.priority} via ${p.targetProcess ?? 'IPC/PI'}`;
    case 'RESMGR_IO_MSG':
      return `${actor} resmgr ${p.msgType ?? '_IO_DEVCTL'} on ${p.resmgrPath ?? '/dev/qnx_probe'}`;
    case 'KER_EXIT':
      return `${actor} KER_EXIT status:${p.statusCode ?? 0}`;
  }
}

/**
 * Encodes a sequence of KevPackets into a self-contained binary .kev packet stream.
 */
export function encodeKevBinary(packets: KevPacket[], clockFreqMHz = 1000): Uint8Array {
  const encodedRecords: Uint8Array[] = [];
  let totalBytes = 14; // Header size

  for (const pkt of packets) {
    const procBytes = textEncoder.encode(pkt.processName.slice(0, 250));
    const threadBytes = textEncoder.encode(pkt.threadName.slice(0, 250));
    const targetProcBytes = textEncoder.encode((pkt.targetProcess ?? '').slice(0, 250));
    const msgTypeBytes = textEncoder.encode((pkt.msgType ?? '').slice(0, 250));
    const resmgrBytes = textEncoder.encode((pkt.resmgrPath ?? '').slice(0, 250));
    const mutexBytes = textEncoder.encode((pkt.mutexAddr ?? '').slice(0, 250));
    const rcvidBytes = textEncoder.encode((pkt.rcvid ?? '').slice(0, 250));

    const fixedSize = 37;
    const recordSize =
      fixedSize +
      procBytes.length +
      threadBytes.length +
      targetProcBytes.length +
      msgTypeBytes.length +
      resmgrBytes.length +
      mutexBytes.length +
      rcvidBytes.length;

    const buf = new Uint8Array(recordSize);
    const view = new DataView(buf.buffer);
    let offset = 0;

    view.setUint32(offset, pkt.seq >>> 0, true);
    offset += 4;
    view.setUint32(offset, Math.max(0, Math.round(pkt.timestampUs)) >>> 0, true);
    offset += 4;
    view.setUint8(offset, pkt.cpu & 0xff);
    offset += 1;
    view.setUint8(offset, traceClassToCode(pkt.traceClass));
    offset += 1;
    view.setUint8(offset, eventTypeToCode(pkt.eventType));
    offset += 1;
    view.setUint8(offset, Math.min(255, Math.max(0, pkt.priority)));
    offset += 1;
    view.setUint8(offset, Math.min(255, Math.max(0, pkt.basePriority)));
    offset += 1;
    view.setUint32(offset, pkt.pid >>> 0, true);
    offset += 4;
    view.setUint16(offset, pkt.tid & 0xffff, true);
    offset += 2;
    view.setUint32(offset, (pkt.targetPid ?? 0) >>> 0, true);
    offset += 4;
    view.setUint16(offset, (pkt.targetTid ?? 0) & 0xffff, true);
    offset += 2;
    view.setUint16(offset, (pkt.chid ?? 0xffff) & 0xffff, true);
    offset += 2;
    view.setUint16(offset, (pkt.coid ?? 0xffff) & 0xffff, true);
    offset += 2;
    view.setUint16(offset, (pkt.msgBytes ?? 0) & 0xffff, true);
    offset += 2;
    view.setInt16(offset, pkt.statusCode ?? 0, true);
    offset += 2;
    view.setInt16(offset, pkt.pulseCode ?? -1, true);
    offset += 2;

    // 7 string lengths (Note: fixedSize = 37 includes 2B padding? Wait: 4+4+1+1+1+1+1+4+2+4+2+2+2+2+2+2 = 35 + 7 = 42!)
    // Let's keep exact arithmetic by writing dynamically via buffer allocation.
    void offset;
    const exactBuf = new Uint8Array(
      35 +
        7 +
        procBytes.length +
        threadBytes.length +
        targetProcBytes.length +
        msgTypeBytes.length +
        resmgrBytes.length +
        mutexBytes.length +
        rcvidBytes.length
    );
    const dv = new DataView(exactBuf.buffer);
    dv.setUint32(0, pkt.seq >>> 0, true);
    dv.setUint32(4, Math.max(0, Math.round(pkt.timestampUs)) >>> 0, true);
    dv.setUint8(8, pkt.cpu & 0xff);
    dv.setUint8(9, traceClassToCode(pkt.traceClass));
    dv.setUint8(10, eventTypeToCode(pkt.eventType));
    dv.setUint8(11, Math.min(255, Math.max(0, pkt.priority)));
    dv.setUint8(12, Math.min(255, Math.max(0, pkt.basePriority)));
    dv.setUint32(13, pkt.pid >>> 0, true);
    dv.setUint16(17, pkt.tid & 0xffff, true);
    dv.setUint32(19, (pkt.targetPid ?? 0) >>> 0, true);
    dv.setUint16(23, (pkt.targetTid ?? 0) & 0xffff, true);
    dv.setUint16(25, (pkt.chid ?? 0xffff) & 0xffff, true);
    dv.setUint16(27, (pkt.coid ?? 0xffff) & 0xffff, true);
    dv.setUint16(29, (pkt.msgBytes ?? 0) & 0xffff, true);
    dv.setInt16(31, pkt.statusCode ?? 0, true);
    dv.setInt16(33, pkt.pulseCode ?? -1, true);

    const strParts = [
      procBytes,
      threadBytes,
      targetProcBytes,
      msgTypeBytes,
      resmgrBytes,
      mutexBytes,
      rcvidBytes,
    ];
    let p = 35;
    for (const part of strParts) {
      dv.setUint8(p, part.length);
      p += 1;
    }
    for (const part of strParts) {
      exactBuf.set(part, p);
      p += part.length;
    }

    encodedRecords.push(exactBuf);
    totalBytes += exactBuf.length;
  }

  const out = new Uint8Array(totalBytes);
  const headerView = new DataView(out.buffer);
  headerView.setUint32(0, KEV_MAGIC, false); // Big-endian "QKEV" magic
  headerView.setUint16(4, KEV_VERSION, true);
  headerView.setUint32(6, packets.length >>> 0, true);
  headerView.setUint32(10, clockFreqMHz >>> 0, true);

  let cursor = 14;
  for (const rec of encodedRecords) {
    out.set(rec, cursor);
    cursor += rec.length;
  }

  return out;
}

/**
 * Decodes a binary .kev packet stream generated by QnxIpcLab or compatible QKEV exporter.
 */
export function decodeKevBinary(bytes: Uint8Array): {
  version: number;
  clockFreqMHz: number;
  packets: KevPacket[];
} {
  if (bytes.length < 14) {
    throw new Error('Binary .kev buffer too small (< 14 bytes header).');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = view.getUint32(0, false);
  if (magic !== KEV_MAGIC) {
    throw new Error(
      `Invalid .kev header magic 0x${magic.toString(16).toUpperCase()}; expected 0x514B4556 ("QKEV").`
    );
  }
  const version = view.getUint16(4, true);
  const recordCount = view.getUint32(6, true);
  const clockFreqMHz = view.getUint32(10, true);

  const packets: KevPacket[] = [];
  let cursor = 14;

  for (let i = 0; i < recordCount; i += 1) {
    if (cursor + 42 > bytes.length) {
      throw new Error(`Truncated .kev record #${i} at byte offset ${cursor}.`);
    }
    const startOffset = cursor;
    const seq = view.getUint32(cursor, true);
    const timestampUs = view.getUint32(cursor + 4, true);
    const cpu = view.getUint8(cursor + 8);
    const traceClass = codeToTraceClass(view.getUint8(cursor + 9));
    const eventType = codeToEventType(view.getUint8(cursor + 10));
    const priority = view.getUint8(cursor + 11);
    const basePriority = view.getUint8(cursor + 12);
    const pid = view.getUint32(cursor + 13, true);
    const tid = view.getUint16(cursor + 17, true);
    const targetPidRaw = view.getUint32(cursor + 19, true);
    const targetTidRaw = view.getUint16(cursor + 23, true);
    const chidRaw = view.getUint16(cursor + 25, true);
    const coidRaw = view.getUint16(cursor + 27, true);
    const msgBytesRaw = view.getUint16(cursor + 29, true);
    const statusCode = view.getInt16(cursor + 31, true);
    const pulseCodeRaw = view.getInt16(cursor + 33, true);

    const lens: number[] = [];
    for (let s = 0; s < 7; s += 1) {
      lens.push(view.getUint8(cursor + 35 + s));
    }
    cursor += 42;

    const totalStrBytes = lens.reduce((acc, n) => acc + n, 0);
    if (cursor + totalStrBytes > bytes.length) {
      throw new Error(`Truncated .kev string table in record #${i}.`);
    }

    const strs: string[] = [];
    for (const len of lens) {
      strs.push(textDecoder.decode(bytes.subarray(cursor, cursor + len)));
      cursor += len;
    }

    const basePkt: Omit<KevPacket, 'summary'> = {
      seq,
      timestampUs,
      cpu,
      traceClass,
      eventType,
      pid,
      tid,
      processName: strs[0] || `pid_${pid}`,
      threadName: strs[1] || `tid_${tid}`,
      priority,
      basePriority,
      targetPid: targetPidRaw > 0 ? targetPidRaw : undefined,
      targetTid: targetTidRaw > 0 ? targetTidRaw : undefined,
      targetProcess: strs[2] || undefined,
      chid: chidRaw !== 0xffff ? chidRaw : undefined,
      coid: coidRaw !== 0xffff ? coidRaw : undefined,
      msgBytes: msgBytesRaw > 0 ? msgBytesRaw : undefined,
      statusCode,
      pulseCode: pulseCodeRaw >= 0 ? pulseCodeRaw : undefined,
      msgType: strs[3] || undefined,
      resmgrPath: strs[4] || undefined,
      mutexAddr: strs[5] || undefined,
      rcvid: strs[6] || undefined,
      rawHex: bytesToHex(bytes.subarray(startOffset, cursor)),
    };

    packets.push({
      ...basePkt,
      summary: buildPacketSummary(basePkt),
    });
  }

  return { version, clockFreqMHz, packets };
}

export function decodeKevHex(hex: string): {
  version: number;
  clockFreqMHz: number;
  packets: KevPacket[];
} {
  return decodeKevBinary(hexToBytes(hex));
}

export function formatPacketsAsTraceprinter(packets: KevPacket[]): string {
  return packets
    .map((p) => {
      const fields: string[] = [
        `t:${String(p.timestampUs).padStart(8, '0')}`,
        `CPU:${String(p.cpu).padStart(2, '0')}`,
        `${p.traceClass.replace('_NTO_TRACE_', '')}:${p.eventType}`,
        `pid:${p.pid}`,
        `tid:${p.tid}`,
        `proc:${p.processName}`,
        `thread:${p.threadName}`,
        `prio:${p.priority}`,
        `base:${p.basePriority}`,
      ];
      if (p.targetPid !== undefined) fields.push(`target_pid:${p.targetPid}`);
      if (p.targetTid !== undefined) fields.push(`target_tid:${p.targetTid}`);
      if (p.targetProcess) fields.push(`target_proc:${p.targetProcess}`);
      if (p.chid !== undefined) fields.push(`chid:${p.chid}`);
      if (p.coid !== undefined) fields.push(`coid:${p.coid}`);
      if (p.rcvid) fields.push(`rcvid:${p.rcvid}`);
      if (p.msgType) fields.push(`msg:${p.msgType}`);
      if (p.msgBytes !== undefined) fields.push(`bytes:${p.msgBytes}`);
      if (p.pulseCode !== undefined) fields.push(`pulse:${p.pulseCode}`);
      if (p.mutexAddr) fields.push(`mutex:${p.mutexAddr}`);
      if (p.resmgrPath) fields.push(`path:${p.resmgrPath}`);
      if (p.statusCode !== undefined && p.statusCode !== 0) fields.push(`status:${p.statusCode}`);
      return fields.join(' ');
    })
    .join('\n');
}

const KNOWN_EVENTS = new Set<KevEventType>(EVENT_TYPE_LIST);

function inferTraceClass(ev: KevEventType): TraceClass {
  if (ev === 'MUTEX_LOCK' || ev === 'MUTEX_UNLOCK' || ev === 'KER_EXIT') {
    return '_NTO_TRACE_KER_CALL';
  }
  if (ev === 'PRIORITY_BOOST') {
    return '_NTO_TRACE_THREAD';
  }
  if (ev === 'PULSE_OVERFLOW') {
    return '_NTO_TRACE_SYSTEM';
  }
  return '_NTO_TRACE_COMM';
}

/**
 * Parses QNX traceprinter text lines, JSON packet arrays, or QKEV hex strings into KevPacket[].
 */
export function parseAnyTraceInput(raw: string): {
  format: 'binary-hex' | 'json' | 'traceprinter-text';
  packets: KevPacket[];
} {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error('Trace input is empty.');
  }

  // 1. Auto-detect QKEV hex payload (starts with 514b4556)
  const hexCandidate = trimmed.replace(/\s+/g, '');
  if (/^(514[bB]4556)[0-9a-fA-F]+$/.test(hexCandidate)) {
    const decoded = decodeKevHex(hexCandidate);
    return { format: 'binary-hex', packets: decoded.packets };
  }

  // 2. JSON array
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    const parsed = JSON.parse(trimmed) as unknown;
    const arr = Array.isArray(parsed)
      ? parsed
      : (parsed as { packets?: unknown[] }).packets;
    if (Array.isArray(arr)) {
      const packets: KevPacket[] = arr.map((item, idx) => {
        const rec = item as Partial<KevPacket>;
        const ev = rec.eventType && KNOWN_EVENTS.has(rec.eventType) ? rec.eventType : 'SND_MESSAGE';
        const basePkt: Omit<KevPacket, 'summary'> = {
          seq: rec.seq ?? idx + 1,
          timestampUs: rec.timestampUs ?? idx * 50,
          cpu: rec.cpu ?? 0,
          traceClass: rec.traceClass ?? inferTraceClass(ev),
          eventType: ev,
          pid: rec.pid ?? 1000,
          tid: rec.tid ?? 1,
          processName: rec.processName ?? 'qnx_proc',
          threadName: rec.threadName ?? 'worker',
          priority: rec.priority ?? 10,
          basePriority: rec.basePriority ?? rec.priority ?? 10,
          targetPid: rec.targetPid,
          targetTid: rec.targetTid,
          targetProcess: rec.targetProcess,
          chid: rec.chid,
          coid: rec.coid,
          rcvid: rec.rcvid,
          msgType: rec.msgType,
          msgBytes: rec.msgBytes,
          pulseCode: rec.pulseCode,
          mutexAddr: rec.mutexAddr,
          resmgrPath: rec.resmgrPath,
          statusCode: rec.statusCode ?? 0,
        };
        return {
          ...basePkt,
          summary: rec.summary ?? buildPacketSummary(basePkt),
        };
      });
      return { format: 'json', packets };
    }
  }

  // 3. traceprinter text lines
  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#') && !l.startsWith('//'));

  const packets: KevPacket[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const kv = new Map<string, string>();
    let detectedEvent: KevEventType | undefined;
    let detectedClass: TraceClass | undefined;

    for (const token of line.split(/\s+/)) {
      const colonIdx = token.indexOf(':');
      if (colonIdx === 0 && KNOWN_EVENTS.has(token.slice(1) as KevEventType)) {
        detectedEvent = token.slice(1) as KevEventType;
      } else if (colonIdx > 0) {
        const key = token.slice(0, colonIdx);
        const val = token.slice(colonIdx + 1);
        if (KNOWN_EVENTS.has(val as KevEventType)) {
          detectedEvent = val as KevEventType;
          const clsCandidate = `_NTO_TRACE_${key.trim()}` as TraceClass;
          if (TRACE_CLASS_LIST.includes(clsCandidate)) {
            detectedClass = clsCandidate;
          }
        } else {
          kv.set(key.toLowerCase(), val);
        }
      } else if (token.includes('=')) {
        const eqIdx = token.indexOf('=');
        kv.set(token.slice(0, eqIdx).toLowerCase(), token.slice(eqIdx + 1));
      } else if (KNOWN_EVENTS.has(token as KevEventType)) {
        detectedEvent = token as KevEventType;
      }
    }

    if (!detectedEvent) {
      const evFromKv = kv.get('event') ?? kv.get('type');
      if (evFromKv && KNOWN_EVENTS.has(evFromKv as KevEventType)) {
        detectedEvent = evFromKv as KevEventType;
      }
    }
    if (!detectedEvent) {
      throw new Error(`Line ${i + 1}: Could not identify QNX TraceEvent type in "${line.slice(0, 80)}".`);
    }

    const num = (k: string): number | undefined => {
      const v = kv.get(k);
      if (v === undefined) return undefined;
      const n = Number(v);
      return Number.isFinite(n) ? n : undefined;
    };

    const pid = num('pid') ?? 1000;
    const tid = num('tid') ?? 1;
    const priority = num('prio') ?? num('priority') ?? 10;
    const basePriority = num('base') ?? num('baseprio') ?? priority;

    const basePkt: Omit<KevPacket, 'summary'> = {
      seq: i + 1,
      timestampUs: num('t') ?? num('ts') ?? i * 45,
      cpu: num('cpu') ?? 0,
      traceClass: detectedClass ?? inferTraceClass(detectedEvent),
      eventType: detectedEvent,
      pid,
      tid,
      processName: kv.get('proc') ?? kv.get('process') ?? `pid_${pid}`,
      threadName: kv.get('thread') ?? `tid_${tid}`,
      priority,
      basePriority,
      targetPid: num('target_pid') ?? num('tpid'),
      targetTid: num('target_tid') ?? num('ttid'),
      targetProcess: kv.get('target_proc') ?? kv.get('tproc'),
      chid: num('chid'),
      coid: num('coid'),
      rcvid: kv.get('rcvid'),
      msgType: kv.get('msg') ?? kv.get('msgtype'),
      msgBytes: num('bytes'),
      pulseCode: num('pulse'),
      mutexAddr: kv.get('mutex'),
      resmgrPath: kv.get('path'),
      statusCode: num('status') ?? 0,
    };

    packets.push({
      ...basePkt,
      summary: buildPacketSummary(basePkt),
    });
  }

  return { format: 'traceprinter-text', packets };
}
