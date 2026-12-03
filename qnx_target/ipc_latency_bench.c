/*
 * QnxIpcLab - QNX Neutrino 8.0 Synchronous IPC Latency Benchmark
 *
 * Benchmarks MsgSendv / MsgReceivev / MsgReply round-trip latency under
 * default kernel priority inheritance vs. _NTO_CHF_FIXED_PRIORITY, while
 * emitting user trace markers via TraceEvent(_NTO_TRACE_INSERTUSRSTREVENTMS).
 *
 * Target: QNX Software Development Platform 8.0 (qcc)
 */

#include <errno.h>
#include <pthread.h>
#include <sched.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/neutrino.h>
#include <sys/trace.h>
#include <time.h>

#define BENCH_ITERATIONS 200
#define BENCH_TRACE_CODE 0x42

typedef struct {
    uint32_t seq;
    uint64_t tx_ns;
    uint8_t payload[128];
} ipc_req_t;

typedef struct {
    uint32_t seq;
    int32_t status;
} ipc_resp_t;

static volatile int g_running = 1;
static int g_chid = -1;

static uint64_t now_ns(void) {
    struct timespec ts;
    clock_gettime(CLOCK_MONOTONIC, &ts);
    return (uint64_t)ts.tv_sec * 1000000000ULL + (uint64_t)ts.tv_nsec;
}

static void *server_thread(void *arg) {
    (void)arg;
    ipc_req_t req;
    ipc_resp_t resp;
    iov_t rx_iov[1];
    iov_t tx_iov[1];
    struct _msg_info info;

    SETIOV(&rx_iov[0], &req, sizeof(req));

    while (g_running) {
        int rcvid = MsgReceivev(g_chid, rx_iov, 1, &info);
        if (rcvid == -1) {
            if (errno == EINTR) continue;
            break;
        }
        if (rcvid == 0) {
            /* Pulse received */
            continue;
        }

        resp.seq = req.seq;
        resp.status = EOK;
        SETIOV(&tx_iov[0], &resp, sizeof(resp));
        MsgReplyv(rcvid, EOK, tx_iov, 1);
    }
    return NULL;
}

static int cmp_u64(const void *a, const void *b) {
    uint64_t va = *(const uint64_t *)a;
    uint64_t vb = *(const uint64_t *)b;
    return (va > vb) - (va < vb);
}

int main(int argc, char **argv) {
    int use_fixed_prio = 0;
    for (int i = 1; i < argc; i++) {
        if (strcmp(argv[i], "--fixed-prio") == 0) {
            use_fixed_prio = 1;
        }
    }

    unsigned flags = _NTO_CHF_DISCONNECT | _NTO_CHF_UNBLOCK;
    if (use_fixed_prio) {
        flags |= _NTO_CHF_FIXED_PRIORITY;
    }

    g_chid = ChannelCreate(flags);
    if (g_chid == -1) {
        perror("ChannelCreate");
        return EXIT_FAILURE;
    }

    pthread_t srv_tid;
    if (pthread_create(&srv_tid, NULL, server_thread, NULL) != 0) {
        perror("pthread_create");
        return EXIT_FAILURE;
    }

    int coid = ConnectAttach(0, 0, g_chid, _NTO_SIDE_CHANNEL, 0);
    if (coid == -1) {
        perror("ConnectAttach");
        return EXIT_FAILURE;
    }

    uint64_t samples_ns[BENCH_ITERATIONS];
    TraceEvent(_NTO_TRACE_INSERTUSRSTREVENTMS, BENCH_TRACE_CODE,
               use_fixed_prio ? "bench_start:fixed_prio" : "bench_start:prio_inherit");

    for (uint32_t i = 0; i < BENCH_ITERATIONS; i++) {
        ipc_req_t req;
        ipc_resp_t resp;
        iov_t tx[1], rx[1];

        memset(&req, 0, sizeof(req));
        req.seq = i;
        req.tx_ns = now_ns();
        SETIOV(&tx[0], &req, sizeof(req));
        SETIOV(&rx[0], &resp, sizeof(resp));

        uint64_t t0 = now_ns();
        long rc = MsgSendv(coid, tx, 1, rx, 1);
        uint64_t t1 = now_ns();

        if (rc == -1) {
            perror("MsgSendv");
            break;
        }
        samples_ns[i] = t1 - t0;
    }

    TraceEvent(_NTO_TRACE_INSERTUSRSTREVENTMS, BENCH_TRACE_CODE, "bench_end");

    g_running = 0;
    ConnectDetach(coid);
    ChannelDestroy(g_chid);
    pthread_join(srv_tid, NULL);

    qsort(samples_ns, BENCH_ITERATIONS, sizeof(uint64_t), cmp_u64);
    uint64_t p50 = samples_ns[(BENCH_ITERATIONS * 50) / 100];
    uint64_t p95 = samples_ns[(BENCH_ITERATIONS * 95) / 100];
    uint64_t p99 = samples_ns[(BENCH_ITERATIONS * 99) / 100];
    uint64_t max = samples_ns[BENCH_ITERATIONS - 1];

    printf("mode=%s samples=%d p50_us=%.2f p95_us=%.2f p99_us=%.2f max_us=%.2f\n",
           use_fixed_prio ? "fixed_priority" : "priority_inherit",
           BENCH_ITERATIONS,
           p50 / 1000.0,
           p95 / 1000.0,
           p99 / 1000.0,
           max / 1000.0);

    return EXIT_SUCCESS;
}
