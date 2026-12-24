/* Deterministic allocation/reuse/alignment/isolation checks, no device access. */
#include <assert.h>
#include <string.h>
#include <stdio.h>
#include "../native/arena.h"
_Alignas(64) unsigned char a[14336], b[12288];
typedef struct { unsigned char *p; size_t n; unsigned char tag; } Live;
Live live[16];
int main(void) {
    bonsai_arena_init(a, sizeof(a), b, sizeof(b));
    unsigned state = 0x12345;
    for (unsigned step = 0; step < 2000; ++step) {
        for (unsigned i = 0; i < 16; ++i)
            for (size_t j = 0; j < live[i].n; ++j) assert(live[i].p[j] == live[i].tag);
        state = state * 1664525u + 1013904223u;
        unsigned i = (state >> 16) & 15;
        if (live[i].p) {
            bonsai_dealloc(live[i].p, live[i].n);
            for (size_t k = 0; k < 64; ++k)
                assert(bonsai_allocations[k].n || !bonsai_allocations[k].p);
            for (size_t j = 0; j < live[i].n; ++j) assert(live[i].p[j] == 0);
            live[i] = (Live){0};
        } else {
            size_t n = 1 + ((state >> 8) & 2047), alignment = 1u << (state & 5);
            unsigned char *p = bonsai_alloc(n, alignment);
            if (!p) continue;
            assert(!((uintptr_t)p & (alignment - 1)));
            assert(((uintptr_t)p >= (uintptr_t)a && (uintptr_t)p+n <= (uintptr_t)a+sizeof(a)) ||
                   ((uintptr_t)p >= (uintptr_t)b && (uintptr_t)p+n <= (uintptr_t)b+sizeof(b)));
            for (unsigned k = 0; k < 16; ++k)
                if (live[k].p) assert((uintptr_t)p+n <= (uintptr_t)live[k].p ||
                                     (uintptr_t)live[k].p+live[k].n <= (uintptr_t)p);
            live[i] = (Live){p,n,(unsigned char)(i+1)};
            memset(p,i+1,n);
        }
    }
    for (unsigned i = 0; i < 16; ++i) if (live[i].p) bonsai_dealloc(live[i].p,live[i].n);
    assert(bonsai_live_bytes == 0);
    for (size_t k = 0; k < 64; ++k) assert(!bonsai_allocations[k].p);
    void *large = bonsai_alloc(10240,4);
    assert(large);
    assert(bonsai_alloc(5120,4));
    assert(bonsai_alloc(2560,4));
    assert(!bonsai_alloc(15000,4));
    assert(!bonsai_alloc(1,3));
    printf("PASS: bounded pools, 2000 reuse/alignment/non-overlap/wipe checks\n");
}
