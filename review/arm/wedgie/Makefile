MOD = review_native
ARCH = armv6m
SRC = review_native.c
LINK_RUNTIME = 0
CFLAGS_EXTRA += -I../../../native/stubs -ffreestanding -fno-builtin
MPY_LD_FLAGS += -l $(abspath $(RUSTLIB))
include $(MPY_DIR)/py/dynruntime.mk
