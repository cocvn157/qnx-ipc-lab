# QnxIpcLab

**QNX Neutrino Synchronous IPC Graph, `.kev` Kernel Trace Decoder, Priority-Inheritance Lab, Resource Manager Conformance Auditor, and Interactive 5-Module Codelab**

[![License: MIT](https://img.shields.io/badge/License-MIT-F59E0B.svg)](LICENSE)

- **Live Web Console:** https://cocvn157.github.io/qnx-ipc-lab/
- **Interactive 5-Module QNX IPC Codelab:** https://cocvn157.github.io/qnx-ipc-lab/#codelab
- **Demo Video (1280x720 H.264 MP4):** https://cdn.jsdelivr.net/gh/cocvn157/qnx-ipc-lab@media/qnx-ipc-lab-demo.mp4
- **Repository:** https://github.com/cocvn157/qnx-ipc-lab

---

## What QnxIpcLab Does

QNX Neutrino microkernel architectures isolate drivers, filesystems, and ADAS/robotics services into user-space processes communicating via synchronous message passing (`MsgSend` / `MsgReceive` / `MsgReply`), asynchronous pulses (`MsgSendPulse`), and POSIX resource managers (`resmgr_attach`).

**QnxIpcLab** gives embedded engineers a zero-hardware host workbench and CLI to inspect, verify, and teach QNX Neutrino IPC behavior:

1. **Interactive IPC Channel & Priority-Inheritance Graph (`web/` + `shared/ipcAnalyzer.ts`)**
   - Reconstructs client-server blocking DAGs (`SEND`, `REPLY`, `MUTEX`, `DEADLOCKED`) from kernel trace packets.
   - Detects circular synchronous `MsgSend` deadlock cycles (`A -> B -> C -> A`).
   - Verifies QNX kernel priority inheritance (`PRIORITY_BOOST`) and flags `_NTO_CHF_FIXED_PRIORITY` / non-`PTHREAD_PRIO_INHERIT` mutex inversions.
   - Computes Send->Reply tail latency percentiles (`p50`, `p95`, `p99`, `max`) and 6-bin latency histograms.
2. **Binary `.kev` / `TraceEvent` Packet Decoder (`shared/kevDecoder.ts`)**
   - Decodes self-contained `QKEV` binary `.kev` packet streams (`0x514B4556`), `QKEV` hex dumps, `traceprinter` text output, and JSON traces (`_NTO_TRACE_COMM` `SND_MESSAGE`, `REC_MESSAGE`, `REPLY_MESSAGE`, `SEND_PULSE`, `MUTEX_LOCK`, `PRIORITY_BOOST`, `PULSE_OVERFLOW`).
3. **Resource Manager (`resmgr_attach` / `iofunc_func_init`) Conformance Checker**
   - Audits channels and `/dev/*` mount paths for `_NTO_CHF_FIXED_PRIORITY`, `_NTO_CHF_UNBLOCK`, `_NTO_CHF_DISCONNECT | _NTO_CHF_COID_DEATH`, and pulse queue headroom.
4. **Priority-Inheritance What-If Lab & 5-Module QNX IPC Codelab (`#codelab`)**
   - Interactive sliders/toggles project `p99` tail latency, priority inversion count, and pulse drops before changing target C code.
   - Built-in 5-module interactive QNX IPC Codelab with runnable scenario links and graded checkpoints.
5. **QNX Neutrino 8.0 C Reference Probes (`qnx_target/`)**
   - `qnx_target/resmgr_probe.c`: Idiomatic QNX 8.0 resource manager using `<sys/neutrino.h>`, `<sys/iofunc.h>`, `<sys/dispatch.h>`, `<sys/trace.h>` with `--fixed-prio` toggle and `TraceEvent(_NTO_TRACE_INSERTUSRSTREVENTMS, ...)`.
   - `qnx_target/ipc_latency_bench.c`: `MsgSendv`/`MsgReceivev`/`MsgReplyv` microbenchmark comparing priority inheritance vs `_NTO_CHF_FIXED_PRIORITY`.
   - *Note on C target builds:* The C reference sources in `qnx_target/` target **QNX Software Development Platform 8.0 (`qcc`)** cross-compilation (`source qnxsdp-env.sh && make -C qnx_target`). Host unit tests, CLI analysis, and web simulation run deterministically without requiring QNX target hardware.

---

## Quick Start (Host CLI & Web Workbench)

```bash
npm install
npm run build
npm test
```

### Host CLI (`bin/qnx-ipc-lab.mjs`)

```bash
# List built-in QNX 8.0 trace scenarios
node bin/qnx-ipc-lab.mjs --list-scenarios

# Analyze circular MsgSend deadlock scenario as JSON
node bin/qnx-ipc-lab.mjs --scenario deadlock --json

# Simulate enabling kernel priority inheritance on an ADAS inversion trace
node bin/qnx-ipc-lab.mjs --scenario inversion --whatif-pi --json

# Export a Markdown conformance audit
node bin/qnx-ipc-lab.mjs --scenario healthy --markdown

# Decode a captured .kev binary or traceprinter text file
node bin/qnx-ipc-lab.mjs --input path/to/capture.kev --decode-kev --json
```

### Run Web Console Locally

```bash
npm run dev
```

Open `http://localhost:5173/` (or `http://localhost:5173/#codelab` for the 5-module Codelab).

---

## Project Structure

```text
qnx-ipc-lab/
├── bin/qnx-ipc-lab.mjs        # Host CLI analyzer & exporter
├── qnx_target/                # QNX 8.0 C reference probes & qcc Makefile
│   ├── Makefile
│   ├── resmgr_probe.c
│   └── ipc_latency_bench.c
├── shared/                    # Shared deterministic TypeScript core
│   ├── types.ts
│   ├── kevDecoder.ts
│   ├── ipcAnalyzer.ts
│   ├── scenarios.ts
│   └── codelab.ts
├── tests/                     # Vitest unit & CLI integration suite
├── web/                       # React + Vite + Tailwind web instrumentation UI
├── LICENSE                    # MIT License (2026 Luu Quoc Trung @cocvn157)
└── DEVPOST_SUBMISSION.md      # Hackathon submission details
```

---

## License

MIT License — Copyright (c) 2026 Luu Quoc Trung (`@cocvn157`). See [LICENSE](LICENSE).
