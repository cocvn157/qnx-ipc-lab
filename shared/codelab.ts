import type { CodelabModule } from './types.js';

export const CODELAB_MODULES: CodelabModule[] = [
  {
    id: 'mod-1-synchronous-ipc',
    number: 1,
    title: 'Synchronous MsgSend, MsgReceive, and MsgReply',
    durationMin: 6,
    qnxApis: ['ChannelCreate()', 'ConnectAttach()', 'MsgSendv()', 'MsgReceivev()', 'MsgReply()'],
    linkedScenarioId: 'healthy-resmgr',
    objective:
      'Trace the three-state QNX Neutrino blocking lifecycle (SEND -> REPLY -> READY) across a zero-copy vectored IPC call.',
    explanation: [
      'QNX Neutrino is a microkernel OS where drivers, filesystems, and application services run in isolated user-space processes and communicate via synchronous message passing.',
      'When a client calls MsgSend() or MsgSendv(), the kernel transitions the client thread into SEND-blocked state until the server invokes MsgReceive(), which moves the client into REPLY-blocked state and copies payload directly between address spaces.',
      'The client stays REPLY-blocked until the server completes work and calls MsgReply() or MsgError(), guaranteeing natural flow control and backpressure without intermediate kernel queues.',
    ],
    cSnippet: `int chid = ChannelCreate(_NTO_CHF_DISCONNECT | _NTO_CHF_UNBLOCK);
int coid = ConnectAttach(ND_LOCAL_NODE, srv_pid, chid, _NTO_SIDE_CHANNEL, 0);

iov_t tx[1], rx[1];
SETIOV(&tx[0], &req, sizeof(req));
SETIOV(&rx[0], &resp, sizeof(resp));
long status = MsgSendv(coid, tx, 1, rx, 1);`,
    checkpointQuestion:
      'What state does a QNX client thread enter immediately after the server calls MsgReceive() on its message, before MsgReply()?',
    checkpointOptions: [
      'REPLY-blocked waiting for the server to execute MsgReply or MsgError',
      'READY state in the scheduler runqueue',
      'RECEIVE-blocked on its own side channel',
    ],
    correctOptionIndex: 0,
    checkpointExplanation:
      'After MsgReceive() copies the client message, the kernel transitions the client from SEND-blocked to REPLY-blocked until the server issues MsgReply() or MsgError().',
  },
  {
    id: 'mod-2-priority-inheritance',
    number: 2,
    title: 'Kernel Priority Inheritance and _NTO_CHF_FIXED_PRIORITY',
    durationMin: 7,
    qnxApis: ['ChannelCreate(0)', '_NTO_CHF_FIXED_PRIORITY', 'PTHREAD_PRIO_INHERIT'],
    linkedScenarioId: 'priority-inversion',
    objective:
      'Prevent unbounded priority inversion when a high-priority real-time client sends a message or contends on a mutex held by a lower-priority thread.',
    explanation: [
      'By default, QNX Neutrino channels propagate client priority: when a P63 safety thread calls MsgSend() into a P10 server thread, the kernel boosts the server thread to P63 for the duration of that message.',
      'If a developer passes _NTO_CHF_FIXED_PRIORITY to ChannelCreate(), priority inheritance is disabled. Any medium-priority thread (such as P30 UI rendering) can preempt the P10 server and starve the P63 safety loop indefinitely.',
      'Similarly, shared POSIX mutexes must use pthread_mutexattr_setprotocol(&attr, PTHREAD_PRIO_INHERIT) so lock holders inherit the priority of the highest-priority waiter.',
    ],
    cSnippet: `// Good: allow kernel priority inheritance on real-time channel
int chid = ChannelCreate(_NTO_CHF_DISCONNECT | _NTO_CHF_UNBLOCK);

// Mutexes shared across priorities must enable PTHREAD_PRIO_INHERIT
pthread_mutexattr_t attr;
pthread_mutexattr_init(&attr);
pthread_mutexattr_setprotocol(&attr, PTHREAD_PRIO_INHERIT);
pthread_mutex_init(&shared_lock, &attr);`,
    checkpointQuestion:
      'Why does _NTO_CHF_FIXED_PRIORITY cause tail latency spikes in multi-priority QNX systems?',
    checkpointOptions: [
      'It disables kernel priority inheritance, letting medium-priority threads preempt the server while a high-priority client waits',
      'It forces every MsgSend payload to double-buffer through shared memory',
      'It turns synchronous MsgSend calls into asynchronous pulses',
    ],
    correctOptionIndex: 0,
    checkpointExplanation:
      'With _NTO_CHF_FIXED_PRIORITY set, the server stays at its base priority even when serving a P63 client, allowing medium-priority threads to preempt it.',
  },
  {
    id: 'mod-3-deadlock-cycles',
    number: 3,
    title: 'Breaking Circular MsgSend Deadlock Graphs',
    durationMin: 6,
    qnxApis: ['MsgSendPulse()', 'MsgDeliverEvent()', 'SIGEV_PULSE'],
    linkedScenarioId: 'deadlock-cycle',
    objective:
      'Identify circular synchronous wait-for cycles across cooperating servers and break them using non-blocking pulses or hierarchical channel ordering.',
    explanation: [
      'Because MsgSend() blocks the caller until MsgReply(), any cycle of synchronous sends (A -> B -> C -> A) permanently deadlocks all participating threads.',
      'In QNX architectures, servers should either enforce a strict acyclic service hierarchy (sensor drivers never synchronously MsgSend back up to fusion consumers) or use asynchronous notifications.',
      'When an upstream server must notify a client or trigger work without risking a cycle, pair MsgDeliverEvent() with a SIGEV_PULSE or dispatch a dedicated worker thread.',
    ],
    cSnippet: `// Break A -> B -> A synchronous cycles using non-blocking pulses
struct sigevent ev;
SIGEV_PULSE_INIT(&ev, self_coid, SIGEV_PULSE_PRIO_INHERIT, PULSE_CODE_CALIB_READY, 0);
MsgDeliverEvent(client_rcvid, &ev);`,
    checkpointQuestion:
      'Which QNX IPC mechanism breaks a synchronous A -> B -> A send cycle without polling?',
    checkpointOptions: [
      'Replace the reverse synchronous MsgSend with MsgSendPulse or MsgDeliverEvent(SIGEV_PULSE)',
      'Increase the thread priority of process A above process B',
      'Pass _NTO_CHF_FIXED_PRIORITY to both channels',
    ],
    correctOptionIndex: 0,
    checkpointExplanation:
      'Pulses are non-blocking fixed-size notifications, so replacing a back-edge MsgSend with MsgSendPulse or MsgDeliverEvent eliminates the wait-for cycle.',
  },
  {
    id: 'mod-4-resmgr-conformance',
    number: 4,
    title: 'Resource Manager Conformance (resmgr_attach & iofunc)',
    durationMin: 6,
    qnxApis: ['resmgr_attach()', 'iofunc_func_init()', 'iofunc_attr_init()', '_NTO_CHF_UNBLOCK'],
    linkedScenarioId: 'healthy-resmgr',
    objective:
      'Audit /dev/* resource managers for safe client disconnect cleanup, timeout unblock handlers, and bounded _IO_DEVCTL service loops.',
    explanation: [
      'QNX resource managers bind POSIX pathnames like /dev/perception0 directly to an IPC channel via resmgr_attach() and dispatch tables initialized with iofunc_func_init().',
      'Arming _NTO_CHF_DISCONNECT and _NTO_CHF_COID_DEATH ensures that if a client process crashes or closes a file descriptor, the resource manager receives a disconnect pulse and frees per-open context blocks (iofunc_ocb_t).',
      'Arming _NTO_CHF_UNBLOCK lets the resource manager cancel stalled requests cleanly when a blocked client receives a POSIX signal or TimerTimeout().',
    ],
    cSnippet: `resmgr_connect_funcs_t connect_funcs;
resmgr_io_funcs_t io_funcs;
iofunc_attr_t attr;

iofunc_func_init(_RESMGR_CONNECT_NFUNCS, &connect_funcs, _RESMGR_IO_NFUNCS, &io_funcs);
iofunc_attr_init(&attr, S_IFNAM | 0666, NULL, NULL);
int id = resmgr_attach(dpp, &resmgr_attr, "/dev/perception0", _FTYPE_ANY, 0, &connect_funcs, &io_funcs, &attr);`,
    checkpointQuestion:
      'What happens if a QNX resource manager omits _NTO_CHF_DISCONNECT cleanup when clients terminate unexpectedly?',
    checkpointOptions: [
      'Per-client OCB allocations and locks held by the dead client can leak inside the resource manager',
      'The kernel automatically kills the resource manager process',
      'MsgSend payloads truncate to 64 bytes',
    ],
    correctOptionIndex: 0,
    checkpointExplanation:
      'Without disconnect handling, the server never learns that a client closed or crashed, leaking OCB state and held device locks.',
  },
  {
    id: 'mod-5-kev-tracing',
    number: 5,
    title: 'Instrumenting and Decoding Kernel Trace (.kev) Packets',
    durationMin: 5,
    qnxApis: ['TraceEvent(_NTO_TRACE_INSERTUSRSTREVENTMS)', 'tracelogger', 'traceprinter'],
    linkedScenarioId: 'pulse-overflow',
    objective:
      'Capture low-overhead kernel trace buffers on QNX 8.0 targets and decode _NTO_TRACE_COMM / pulse overflow packets on the host.',
    explanation: [
      'QNX Neutrino includes a lock-free kernel trace ring buffer configured via TraceEvent() and drained to disk by tracelogger into .kev files.',
      'By enabling _NTO_TRACE_COMM and _NTO_TRACE_THREAD classes, engineers capture microsecond-accurate SND_MESSAGE, REC_MESSAGE, REPLY_MESSAGE, PRIORITY_BOOST, and PULSE_OVERFLOW events.',
      'User-space probes can inject custom markers with TraceEvent(_NTO_TRACE_INSERTUSRSTREVENTMS, code, msg) to correlate application frames directly against kernel IPC latencies.',
    ],
    cSnippet: `// Inject a user-space frame marker into the QNX kernel .kev ring buffer
TraceEvent(_NTO_TRACE_INSERTUSRSTREVENTMS, 0x42, "perception_frame_start");`,
    checkpointQuestion:
      'Which QNX event class captures MsgSend, MsgReceive, MsgReply, and pulse delivery inside a .kev kernel trace?',
    checkpointOptions: [
      '_NTO_TRACE_COMM',
      '_NTO_TRACE_VMM',
      '_NTO_TRACE_NET_RAW',
    ],
    correctOptionIndex: 0,
    checkpointExplanation:
      '_NTO_TRACE_COMM records inter-process communication kernel transitions including SND_MESSAGE, REC_MESSAGE, REPLY_MESSAGE, and SEND_PULSE.',
  },
];
