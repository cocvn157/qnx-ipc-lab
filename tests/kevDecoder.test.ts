import { describe, expect, it } from 'vitest';
import {
  bytesToHex,
  codeToEventType,
  codeToTraceClass,
  decodeKevBinary,
  decodeKevHex,
  encodeKevBinary,
  eventTypeToCode,
  formatPacketsAsTraceprinter,
  hexToBytes,
  KEV_MAGIC,
  parseAnyTraceInput,
  traceClassToCode,
} from '@shared/kevDecoder';
import { SCENARIOS } from '@shared/scenarios';
import type { KevEventType, TraceClass } from '@shared/types';

describe('kevDecoder', () => {
  it('round-trips all TraceClass values through numeric codes', () => {
    const classes: TraceClass[] = [
      '_NTO_TRACE_COMM',
      '_NTO_TRACE_THREAD',
      '_NTO_TRACE_KER_CALL',
      '_NTO_TRACE_SYSTEM',
      '_NTO_TRACE_USER',
    ];
    for (const tc of classes) {
      expect(codeToTraceClass(traceClassToCode(tc))).toBe(tc);
    }
  });

  it('round-trips all KevEventType values through numeric codes', () => {
    const events: KevEventType[] = [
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
    for (const ev of events) {
      expect(codeToEventType(eventTypeToCode(ev))).toBe(ev);
    }
  });

  it('encodes binary .kev with QKEV magic header', () => {
    const bin = encodeKevBinary(SCENARIOS['healthy-resmgr'].packets, 1000);
    const dv = new DataView(bin.buffer);
    expect(dv.getUint32(0, false)).toBe(KEV_MAGIC);
    expect(dv.getUint16(4, true)).toBe(1);
    expect(dv.getUint32(6, true)).toBe(SCENARIOS['healthy-resmgr'].packets.length);
    expect(dv.getUint32(10, true)).toBe(1000);
  });

  it('decodes encoded binary .kev preserving packet fields', () => {
    const src = SCENARIOS['priority-inversion'].packets;
    const bin = encodeKevBinary(src, 1000);
    const decoded = decodeKevBinary(bin);
    expect(decoded.version).toBe(1);
    expect(decoded.clockFreqMHz).toBe(1000);
    expect(decoded.packets).toHaveLength(src.length);
    expect(decoded.packets[0].resmgrPath).toBe('/dev/radar_bus');
    expect(decoded.packets[1].mutexAddr).toBe('0x7f801200');
    expect(decoded.packets[3].rcvid).toBe('0x2001');
  });

  it('decodes hex strings via decodeKevHex', () => {
    const bin = encodeKevBinary(SCENARIOS['deadlock-cycle'].packets);
    const hex = bytesToHex(bin);
    const decoded = decodeKevHex(hex);
    expect(decoded.packets).toHaveLength(SCENARIOS['deadlock-cycle'].packets.length);
    expect(decoded.packets[0].processName).toBe('lidar_acq');
  });

  it('rejects invalid magic bytes in decodeKevBinary', () => {
    const bad = new Uint8Array(32);
    expect(() => decodeKevBinary(bad)).toThrow(/Invalid .kev header magic/);
  });

  it('rejects undersized buffers in decodeKevBinary', () => {
    expect(() => decodeKevBinary(new Uint8Array(6))).toThrow(/too small/);
  });

  it('rejects truncated record buffers', () => {
    const bin = encodeKevBinary(SCENARIOS['healthy-resmgr'].packets);
    const truncated = bin.subarray(0, 30);
    expect(() => decodeKevBinary(truncated)).toThrow(/Truncated/);
  });

  it('rejects odd-length or empty hex strings', () => {
    expect(() => hexToBytes('')).toThrow(/Invalid hex/);
    expect(() => hexToBytes('514b4')).toThrow(/Invalid hex/);
  });

  it('auto-detects QKEV hex strings in parseAnyTraceInput', () => {
    const hex = SCENARIOS['pulse-overflow'].binaryHex;
    const parsed = parseAnyTraceInput(hex);
    expect(parsed.format).toBe('binary-hex');
    expect(parsed.packets).toHaveLength(SCENARIOS['pulse-overflow'].packets.length);
  });

  it('parses traceprinter text output round-trip', () => {
    const txt = formatPacketsAsTraceprinter(SCENARIOS['healthy-resmgr'].packets);
    const parsed = parseAnyTraceInput(txt);
    expect(parsed.format).toBe('traceprinter-text');
    expect(parsed.packets).toHaveLength(SCENARIOS['healthy-resmgr'].packets.length);
    const snd = parsed.packets.find((p) => p.eventType === 'SND_MESSAGE' && p.rcvid === '0x1001');
    expect(snd).toBeDefined();
    expect(snd!.rcvid).toBe('0x1001');
  });

  it('parses JSON packet arrays in parseAnyTraceInput', () => {
    const json = JSON.stringify(SCENARIOS['deadlock-cycle'].packets);
    const parsed = parseAnyTraceInput(json);
    expect(parsed.format).toBe('json');
    expect(parsed.packets).toHaveLength(SCENARIOS['deadlock-cycle'].packets.length);
  });

  it('parses JSON object wrapper with packets field', () => {
    const json = JSON.stringify({ packets: SCENARIOS['healthy-resmgr'].packets.slice(0, 3) });
    const parsed = parseAnyTraceInput(json);
    expect(parsed.format).toBe('json');
    expect(parsed.packets).toHaveLength(3);
  });

  it('ignores comment lines and blank lines in traceprinter text', () => {
    const raw = `
# QNX trace comment
// another comment
t:00000100 CPU:00 COMM:SND_MESSAGE pid:10 tid:1 proc:client prio:20 base:20 target_pid:20 target_tid:1 target_proc:srv chid:1 rcvid:0x9
`;
    const parsed = parseAnyTraceInput(raw);
    expect(parsed.packets).toHaveLength(1);
    expect(parsed.packets[0].targetProcess).toBe('srv');
  });

  it('throws on empty trace input', () => {
    expect(() => parseAnyTraceInput('   \n  ')).toThrow(/empty/);
  });

  it('throws on unrecognized traceprinter line', () => {
    expect(() => parseAnyTraceInput('not a valid qnx event line')).toThrow(/Could not identify/);
  });
});
