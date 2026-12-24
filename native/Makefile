MPY_DIR ?= /tmp/bondev/micropython
RUSTLIB ?= target/thumbv6m-none-eabi/release/libwedgie_bonsai_native.a
MOD = bonsai_native
ARCH = armv6m
SRC = bonsai_native.c
LINK_RUNTIME = 0
CFLAGS_EXTRA += -Istubs -ffreestanding -fno-builtin
MPY_LD_FLAGS += -l $(abspath $(RUSTLIB))
include $(MPY_DIR)/py/dynruntime.mk
$(BUILD)/$(MOD).mpy: | $(RUSTLIB)
