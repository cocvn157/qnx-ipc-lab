# QnxIpcLab — QNX Global Hackathon Submission

- **Project Name:** QnxIpcLab (`qnx-ipc-lab`)
- **Live Web App:** https://cocvn157.github.io/qnx-ipc-lab/
- **Interactive Codelab Deep Link:** https://cocvn157.github.io/qnx-ipc-lab/#codelab
- **GitHub Repository:** https://github.com/cocvn157/qnx-ipc-lab
- **Demo Video (Direct MP4):** https://cdn.jsdelivr.net/gh/cocvn157/qnx-ipc-lab@media/qnx-ipc-lab-demo.mp4
- **Track Targets:** Category 4 (Developer Tooling & Host Tools), Best Use of QNX-specific Technologies, Best Codelab / Tutorial, Grand Prize

---

## Inspiration

QNX Neutrino's synchronous message-passing model (`MsgSend` / `MsgReceive` / `MsgReply`) and user-space resource managers (`resmgr_attach` / `iofunc_func_init`) are what make QNX deterministic in automotive ADAS, robotics, and medical systems. However, debugging subtle IPC faults—such as `_NTO_CHF_FIXED_PRIORITY` disabling priority inheritance, circular `MsgSend` deadlocks across cooperating resource managers, or `MsgSendPulse` queue overflows—normally requires parsing dense `traceprinter` logs and manually reconstructing thread wait-for states.

**QnxIpcLab** turns QNX Neutrino IPC and `.kev` kernel trace packets into an interactive host instrumentation console, CLI analyzer, and 5-module hands-on Codelab.

## What It Does

1. **Interactive IPC Channel & Priority-Inheritance Graph:** Visualizes threads, priority badges (`P10`, `P24`, `P63`, and kernel-boosted `P18->P24`), `MsgSend` blocking edges, circular deadlock cycles, and per-thread kernel state timelines.
2. **Binary `.kev` / `TraceEvent` Packet Decoder:** Parses self-contained `QKEV` binary packets (`0x514B4556`), `QKEV` hex dumps, `traceprinter` text output, and JSON packet logs across `_NTO_TRACE_COMM`, `_NTO_TRACE_THREAD`, `_NTO_TRACE_KER_CALL`, and `_NTO_TRACE_SYSTEM`.
3. **Priority-Inheritance & Mutex Inversion Analyzer:** Detects unbounded priority inversions when `_NTO_CHF_FIXED_PRIORITY` or non-`PTHREAD_PRIO_INHERIT` mutexes stall high-priority clients behind low-priority holders.
4. **Resource Manager (`resmgr`) Conformance Checker:** Audits channel flags (`_NTO_CHF_DISCONNECT`, `_NTO_CHF_UNBLOCK`, `_NTO_CHF_COID_DEATH`, `!_NTO_CHF_FIXED_PRIORITY`) and pulse queue headroom.
5. **What-If Lab & 5-Module QNX IPC Codelab (`#codelab`):** Lets engineers toggle priority inheritance, thread pool size, `_NTO_CHF_UNBLOCK`, and pulse queue limits to project `p99` tail latency, paired with 5 interactive learning modules and checkpoints.
6. **QNX 8.0 Target C Reference Probes (`qnx_target/`):** Provides clean QNX 8.0 C probes (`resmgr_probe.c`, `ipc_latency_bench.c`, `Makefile`) using `<sys/neutrino.h>`, `<sys/iofunc.h>`, `<sys/dispatch.h>`, and `<sys/trace.h>` (`TraceEvent(_NTO_TRACE_INSERTUSRSTREVENTMS, ...)`). *(Note: C probes target QNX SDP 8.0 `qcc` cross-compilation; all host analysis, CLI commands, and web scenarios run deterministically without target hardware.)*

## How We Built It

- **Deterministic Core (`shared/`):** TypeScript modules (`kevDecoder.ts`, `ipcAnalyzer.ts`, `scenarios.ts`, `codelab.ts`) shared identically across the browser UI, host CLI, and Vitest test suite.
- **Host CLI (`bin/qnx-ipc-lab.mjs`):** Zero-dependency Node.js CLI emitting terminal summaries, `--json`, `--markdown`, `--decode-kev`, and `--whatif-pi`.
- **Web Console (`web/`):** React 19, Vite, Tailwind CSS, `IBM Plex Sans`, `IBM Plex Mono`, `lucide-react`, and custom interactive SVG graph & timeline rendering.
- **QNX Target Probes (`qnx_target/`):** Standard QNX Neutrino 8.0 C sources and `qcc` Makefile.

## Challenges & What We Learned

- Reconstructing accurate `SEND -> REPLY -> READY` blocking spans and tail latency percentiles (`p50/p95/p99/max`) even when traces terminate mid-deadlock with unresolved `rcvid` handles.
- Designing a clean binary `.kev` framing encoder/decoder (`QKEV`) that round-trips cleanly between browser file uploads, hex copy-paste, and the Node.js CLI.
