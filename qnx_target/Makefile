# QnxIpcLab - QNX 8.0 SDP Cross-Compilation Makefile
# Requires QNX SDP 8.0 environment sourced (qnxsdp-env.sh)

QNX_VARIANT ?= gcc_ntoaarch64le
CC := qcc -V$(QNX_VARIANT)
CFLAGS := -O2 -Wall -Wextra -Werror
LDFLAGS := -pthread

TARGETS := resmgr_probe ipc_latency_bench

.PHONY: all clean

all: $(TARGETS)

resmgr_probe: resmgr_probe.c
	$(CC) $(CFLAGS) -o $@ $< $(LDFLAGS)

ipc_latency_bench: ipc_latency_bench.c
	$(CC) $(CFLAGS) -o $@ $< $(LDFLAGS)

clean:
	rm -f $(TARGETS)
