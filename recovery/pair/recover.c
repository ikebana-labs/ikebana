// Emulator-only exercise with public joystick actions. No host seed input.
#include "../isolated/threshold.h"
#include "../../native/arena.h"

static uint8_t heap[128 * 1024] __attribute__((aligned(8)));
extern size_t derive_address(uint8_t seed[32], uint8_t out[128]);
static bool uninterrupted(void) { return false; }

#include "input.h"

static bool enter(const uint8_t *keys, size_t count) {
    unsigned cursor = 0, n = 0, pos = 0;
    char prefix[4] = {0};
    for (size_t i = 0; i < count; ++i) {
        if (pos >= 66) return false;
        char key = keys[i];
        if (key == 'A') {
            if (n != 4) return false;
            int index = lookup_word(prefix);
            if (index < 0) return false;
            w.card[pos/33][pos%33] = (uint16_t)index;
            ++pos;
            n = cursor = 0;
            if (!clear_checked(prefix, sizeof prefix)) return false;
        } else if (key == 'X' && n) prefix[--n] = 0;
        else if (key == 'P' && n < 4) prefix[n++] = 'a' + cursor;
        else if (key == 'L' || key == 'R' || key == 'U' || key == 'D')
            cursor = move_cursor(cursor, key);
        else return false;
    }
    return pos == 66;
}

size_t recover(uint8_t *keys, size_t count, uint8_t out[128]) {
    if (count > 4096 || !enter(keys, count)) return 0;
    if (!clear_checked(keys, count)) return 0;
    mbedtls_sha256_init(&w.hash);
    bool ok = reconstruct(uninterrupted);
    mbedtls_sha256_free(&w.hash);
    if (!ok) return 0;
    bonsai_arena_init(heap, sizeof heap, NULL, 0);
    size_t n = derive_address(w.plain, out);
    if (!clear_checked(&w, sizeof w) || !clear_checked(heap, sizeof heap) ||
        bonsai_live_bytes != 0) return 0;
    return n;
}
