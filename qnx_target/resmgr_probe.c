/*
 * QnxIpcLab - QNX Neutrino 8.0 Resource Manager Probe
 *
 * Demonstrates idiomatic QNX 8.0 resource manager initialization using
 * <sys/neutrino.h>, <sys/iofunc.h>, <sys/dispatch.h>, and <sys/trace.h>.
 * Supports toggling _NTO_CHF_FIXED_PRIORITY to reproduce and measure
 * priority inheritance vs. priority inversion under real kernel tracing.
 *
 * Target: QNX Software Development Platform 8.0 (qcc)
 */

#include <errno.h>
#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/dispatch.h>
#include <sys/iofunc.h>
#include <sys/neutrino.h>
#include <sys/trace.h>
#include <unistd.h>

#define PROBE_MOUNT_PATH "/dev/qnx_ipc_probe"
#define PROBE_TRACE_EVENT_CODE 0x41

static resmgr_connect_funcs_t connect_funcs;
static resmgr_io_funcs_t io_funcs;
static iofunc_attr_t dev_attr;

static int io_devctl_probe(resmgr_context_t *ctp, io_devctl_t *msg, RESMGR_OCB_T *ocb) {
    int status = iofunc_devctl_default(ctp, msg, ocb);
    if (status != _RESMGR_DEFAULT) {
        return status;
    }

    TraceEvent(_NTO_TRACE_INSERTUSRSTREVENTMS, PROBE_TRACE_EVENT_CODE,
               "qnx_ipc_probe:io_devctl_entry");

    /* Simulate deterministic sensor payload processing */
    struct timespec work_ns = { .tv_sec = 0, .tv_nsec = 45000 };
    nanosleep(&work_ns, NULL);

    TraceEvent(_NTO_TRACE_INSERTUSRSTREVENTMS, PROBE_TRACE_EVENT_CODE,
               "qnx_ipc_probe:io_devctl_exit");

    msg->o.ret_val = EOK;
    return _RESMGR_PTR(ctp, &msg->o, sizeof(msg->o));
}

int main(int argc, char **argv) {
    int fixed_priority = 0;
    for (int i = 1; i < argc; i++) {
        if (strcmp(argv[i], "--fixed-prio") == 0) {
            fixed_priority = 1;
        }
    }

    unsigned channel_flags = _NTO_CHF_DISCONNECT | _NTO_CHF_UNBLOCK | _NTO_CHF_COID_DEATH;
    if (fixed_priority) {
        channel_flags |= _NTO_CHF_FIXED_PRIORITY;
    }

    int chid = ChannelCreate(channel_flags);
    if (chid == -1) {
        perror("ChannelCreate");
        return EXIT_FAILURE;
    }

    dispatch_t *dpp = dispatch_create_channel(chid, DISPATCH_FLAG_NOLOCK);
    if (dpp == NULL) {
        perror("dispatch_create_channel");
        return EXIT_FAILURE;
    }

    iofunc_func_init(_RESMGR_CONNECT_NFUNCS, &connect_funcs,
                     _RESMGR_IO_NFUNCS, &io_funcs);
    io_funcs.devctl = io_devctl_probe;

    iofunc_attr_init(&dev_attr, S_IFNAM | 0666, NULL, NULL);

    resmgr_attr_t resmgr_attr;
    memset(&resmgr_attr, 0, sizeof(resmgr_attr));
    resmgr_attr.nparts_max = 1;
    resmgr_attr.msg_max_size = 4096;

    int res_id = resmgr_attach(dpp, &resmgr_attr, PROBE_MOUNT_PATH,
                               _FTYPE_ANY, 0, &connect_funcs, &io_funcs, &dev_attr);
    if (res_id == -1) {
        perror("resmgr_attach");
        return EXIT_FAILURE;
    }

    dispatch_context_t *ctp = dispatch_context_alloc(dpp);
    if (ctp == NULL) {
        perror("dispatch_context_alloc");
        return EXIT_FAILURE;
    }

    TraceEvent(_NTO_TRACE_INSERTUSRSTREVENTMS, PROBE_TRACE_EVENT_CODE,
               fixed_priority ? "resmgr_ready:fixed_priority" : "resmgr_ready:prio_inherit");

    printf("[qnx_ipc_probe] mounted %s (chid=%d, fixed_priority=%d)\n",
           PROBE_MOUNT_PATH, chid, fixed_priority);

    while (1) {
        if (dispatch_block(ctp) == NULL) {
            perror("dispatch_block");
            break;
        }
        dispatch_handler(ctp);
    }

    resmgr_detach(dpp, res_id, _RESMGR_DETACH_ALL);
    dispatch_context_free(ctp);
    dispatch_destroy(dpp);
    return EXIT_SUCCESS;
}
