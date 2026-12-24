/* Host integration for the exact native pool allocator, public keys only. */
#include <stdio.h>
#define bonsai_alloc bonsai_raw_alloc
#include "../native/arena.h"
#undef bonsai_alloc
void *bonsai_alloc(size_t n, size_t alignment) {
    void *p = bonsai_raw_alloc(n, alignment);
    if (!p) {
        fprintf(stderr, "FAILED request=%zu alignment=%zu live=%zu peak=%zu\n",n,alignment,bonsai_live_bytes,bonsai_peak_bytes);
        for (size_t i=0;i<64;++i) if (bonsai_allocations[i].n)
            fprintf(stderr,"live allocation %zu\n",bonsai_allocations[i].n);
    }
    return p;
}
_Alignas(64) static uint8_t storage[29 * 1024];
void bonsai_test_reset(void) {
    const size_t sizes[BONSAI_POOL_COUNT] = {10240,5120,3072,3072,1280,1280,1280,1280,1024,1024,1024};
    bonsai_arena_init(storage, sizes[0], storage + sizes[0], sizes[1]);
    size_t at = sizes[0] + sizes[1];
    for (size_t i = 2; i < BONSAI_POOL_COUNT; ++i) {
        bonsai_pool_start[i] = (uintptr_t)(storage + at);
        at += sizes[i];
        bonsai_pool_end[i] = (uintptr_t)(storage + at);
    }
}
size_t bonsai_test_live(void) { return bonsai_live_bytes; }
size_t bonsai_test_peak(void) { return bonsai_peak_bytes; }
