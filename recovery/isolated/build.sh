#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
python3 prepare.py
if [[ ${NATIVE_DRILL:-0} == 1 ]]; then cd ../target/native-drill; else cd ../target/isolated; fi
cmake -G Ninja -S mp/ports/rp2 -B build -DMICROPY_BOARD=RPI_PICO \
    -DPICO_SDK_PATH_OVERRIDE="$PWD/sdk" -DPICO_NO_PICOTOOL=1 \
    -DMICROPY_FROZEN_MANIFEST="$PWD/manifest.py" -DCMAKE_BUILD_TYPE=MinSizeRel
cmake --build build -j4
arm-none-eabi-size build/firmware.elf
arm-none-eabi-objcopy -O binary build/firmware.elf build/isolated.bin
