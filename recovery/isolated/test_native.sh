#!/bin/sh
set -eu
cd "$(dirname "$0")"
lib=../target/native-drill/mp/lib/mbedtls
cc -std=c11 -O2 -Wall -Wextra -fsanitize=undefined,address -I"$lib/include" \
    test_native.c "$lib/library/sha256.c" "$lib/library/platform_util.c" \
    -o ../target/native-drill/test_native
../target/native-drill/test_native
