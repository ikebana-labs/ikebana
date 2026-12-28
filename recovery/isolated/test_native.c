// Host-only tests. Use the same Mbed TLS sources as the RP2040 build.
#include <assert.h>
#include <stdio.h>
#include "native.c"

static unsigned calls, stop_at;
static bool interrupt_test(void) { return ++calls == stop_at; }

int main(void) {
    const unsigned cutoffs[] = {1, 160, 317, 632, 0};
    for (unsigned i = 0; i < sizeof cutoffs / sizeof *cutoffs; ++i) {
        memset(&w, 0xa5, sizeof w);
        stop_at = cutoffs[i];
        calls = 0;
        assert(native_drill(interrupt_test) == (stop_at == 0));
        for (size_t j = 0; j < sizeof w; ++j) assert(((volatile uint8_t *)&w)[j] == 0);
    }
    assert(fixture(interrupt_test));
    for (unsigned i = 0; i < 3; ++i) {
        w.share[i][0] ^= 1;
        assert(!pairs());
        w.share[i][0] ^= 1;
    }
    assert(clear_checked(&w, sizeof w));
    puts("Native fixture, cancellation, altered shares and workspace clearing passed");
}
