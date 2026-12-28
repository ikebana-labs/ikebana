// Emulator-only exercise with public joystick actions. No host seed input.
#include "../isolated/threshold.h"
#include "../../native/arena.h"

static uint8_t heap[128 * 1024] __attribute__((aligned(8)));
extern size_t derive_address(uint8_t seed[32], uint8_t out[128]);
static bool uninterrupted(void) { return false; }

static int lookup_word(const char prefix[4]) {
    for (unsigned i = 0; i < 1024; ++i)
        if (matches(i, prefix, 4)) return (int)i;
    return -1;
}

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

static bool reconstruct(void) {
    unsigned i = w.card[0][3] >> 4, j = w.card[1][3] >> 4;
    if (i == j || !decode_card(i, w.card[0], w.share[0]) ||
                  !decode_card(j, w.card[1], w.share[1])) return false;
    point(i, w.share[0], j, w.share[1], 255, w.recovered);
    point(i, w.share[0], j, w.share[1], 254, w.check);
    return mac(w.check + 4, 28, w.recovered, 32, w.tag) &&
        !memcmp(w.tag, w.check, 4) &&
        transform(w.recovered, w.plain, true, uninterrupted);
}

size_t recover(uint8_t *keys, size_t count, uint8_t out[128]) {
    if (count > 4096 || !enter(keys, count)) return 0;
    if (!clear_checked(keys, count)) return 0;
    mbedtls_sha256_init(&w.hash);
    bool ok = reconstruct();
    mbedtls_sha256_free(&w.hash);
    if (!ok) return 0;
    bonsai_arena_init(heap, sizeof heap, NULL, 0);
    size_t n = derive_address(w.plain, out);
    if (!clear_checked(&w, sizeof w) || !clear_checked(heap, sizeof heap) ||
        bonsai_live_bytes != 0) return 0;
    return n;
}
