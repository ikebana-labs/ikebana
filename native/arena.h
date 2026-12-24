/* Bounded pools avoid requiring one 34 KB contiguous MicroPython block.
 * Track live Rust allocations, reuse freed ranges and wipe before reuse. */
#include <stddef.h>
#include <stdint.h>
typedef struct { uintptr_t p; size_t n; } BonsaiAllocation;
#define BONSAI_POOL_COUNT 11
BonsaiAllocation bonsai_allocations[64];
uintptr_t bonsai_pool_start[BONSAI_POOL_COUNT], bonsai_pool_end[BONSAI_POOL_COUNT];
size_t bonsai_live_bytes, bonsai_peak_bytes;

void bonsai_arena_init(void *a, size_t na, void *b, size_t nb) {
    for (size_t i = 0; i < BONSAI_POOL_COUNT; ++i) bonsai_pool_start[i] = bonsai_pool_end[i] = 0;
    bonsai_pool_start[0] = (uintptr_t)a;
    bonsai_pool_end[0] = (uintptr_t)a + na;
    bonsai_pool_start[1] = (uintptr_t)b;
    bonsai_pool_end[1] = (uintptr_t)b + nb;
    for (size_t i = 0; i < 64; ++i) bonsai_allocations[i] = (BonsaiAllocation){0};
    bonsai_live_bytes = bonsai_peak_bytes = 0;
}

void *bonsai_alloc(size_t n, size_t alignment) {
    if (!n || !alignment || (alignment & (alignment - 1))) return NULL;
    size_t slot = 64;
    for (size_t i = 0; i < 64; ++i)
        if (!bonsai_allocations[i].n) { slot = i; break; }
    if (slot == 64) return NULL;
    // Preserve the largest blocks for large native vectors. Small allocations
    // otherwise fragment those blocks before a later 10 KiB allocation.
    for (size_t pool = BONSAI_POOL_COUNT; pool-- > 0;) {
        uintptr_t p = bonsai_pool_start[pool], end = bonsai_pool_end[pool];
        for (;;) {
            if (p > UINTPTR_MAX - (alignment - 1)) break;
            p = (p + alignment - 1) & ~(uintptr_t)(alignment - 1);
            if (p > end || n > end - p) break;
            uintptr_t next = p;
            for (size_t i = 0; i < 64; ++i) {
                BonsaiAllocation r = bonsai_allocations[i];
                if (r.n && p < r.p + r.n && r.p < p + n && next < r.p + r.n)
                    next = r.p + r.n;
            }
            if (next != p) { p = next; continue; }
            bonsai_allocations[slot].p = p;
            bonsai_allocations[slot].n = n;
            bonsai_live_bytes += n;
            if (bonsai_live_bytes > bonsai_peak_bytes) bonsai_peak_bytes = bonsai_live_bytes;
            return (void *)p;
        }
    }
    return NULL;
}

void bonsai_dealloc(void *ptr, size_t n) {
    for (size_t i = 0; i < 64; ++i) {
        BonsaiAllocation *r = &bonsai_allocations[i];
        if (r->n && r->p == (uintptr_t)ptr && r->n == n) {
            for (size_t j = 0; j < n; ++j) ((volatile uint8_t *)ptr)[j] = 0;
            bonsai_live_bytes -= n;
            // MicroPython conservatively scans native module BSS. An old
            // address here would keep a freed Python work pool alive.
            r->p = 0;
            r->n = 0;
            return;
        }
    }
    __builtin_trap(); /* An invalid free is an implementation failure. */
}
