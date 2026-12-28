// Public fixtures only. The VM has finished and will never resume.
#define PAIR_DRILL 1
#include "threshold.h"
#include "input.h"
#include "arena.h"
#include "panel.h"

static uint8_t recovery_pool[64 * 1024] __attribute__((aligned(8)));
static uint8_t public_address[128];
extern size_t derive_address(uint8_t seed[32], uint8_t out[128]);
extern void offline_pass(void) __attribute__((noreturn));
void probe_failed(void) __attribute__((noreturn));
void probe_failed(void) { offline_stop(); }

static bool cancelled(void) { return !gpio_get(21); }

// Pins are SHA-256 of 33 little-endian word indices for each public drill card.
// Check the card before accepting it, without embedding any mnemonic or seed.
static bool public_member(unsigned slot) {
    static const uint8_t pins[3][32] = {
        {0x44, 0x9f, 0x99, 0x6e, 0xe6, 0x3e, 0xde, 0xc3, 0xc6, 0x3f, 0xf0, 0x04, 0x73, 0x8b, 0x98, 0x24, 0xb3, 0xfa, 0xcb, 0xc4, 0x3b, 0x66, 0x1b, 0x6e, 0x5d, 0x2e, 0xa7, 0x8a, 0x88, 0x62, 0x67, 0x1b},
        {0x0b, 0x84, 0x36, 0x9d, 0x8e, 0x8c, 0x1d, 0x18, 0x8b, 0x04, 0x96, 0xca, 0xa4, 0x5b, 0x50, 0x16, 0x3e, 0x4a, 0x03, 0x8d, 0x61, 0x20, 0x6f, 0xe8, 0x4f, 0xb2, 0x30, 0xc7, 0x6f, 0x54, 0x5c, 0xc0},
        {0x7a, 0x33, 0x99, 0xbe, 0xad, 0xdb, 0x65, 0x09, 0x0f, 0x65, 0x7c, 0x65, 0x99, 0x29, 0xb3, 0xec, 0xbb, 0xde, 0xae, 0x92, 0xd2, 0xdb, 0x4a, 0x2c, 0xce, 0x5a, 0xe1, 0xbd, 0x85, 0x32, 0xc5, 0x42},
    };
    unsigned member = w.card[slot][3] >> 4;
    if (!decode_card(member, w.card[slot], w.share[slot])) return false;
    return mbedtls_sha256_starts(&w.hash, 0) == 0 &&
        mbedtls_sha256_update(&w.hash, (uint8_t *)w.card[slot], sizeof w.card[slot]) == 0 &&
        mbedtls_sha256_finish(&w.hash, w.tag) == 0 &&
        !memcmp(w.tag, pins[member], 32);
}

static void key_row(unsigned row, unsigned cursor) {
    char line[] = "                     ";
    for (unsigned i = row*7; i < row*7+7 && i < 26; ++i) {
        unsigned col = (i%7)*3;
        line[col+1] = 'a'+i;
        if (i == cursor) { line[col] = '['; line[col+2] = ']'; }
    }
    label(85+row*23, line, 1);
}

static void prompt(unsigned pos) {
    char line[] = "CARD 1/2   WORD 01/33";
    line[5] += pos/33;
    line[16] = '0' + (pos%33+1)/10;
    line[17] = '0' + (pos%33+1)%10;
    label(30, line, 1);
    label(52, "First 4", 2);
}

enum entry_result { CANCELLED_ENTRY, INVALID_CARD, DUPLICATE_CARD, VALID_PAIR };

static enum entry_result read_cards(void) {
    unsigned pos = 0, len = 0, cursor = 0;
    label(9, "PUBLIC TEST / NEVER FUND", 1);
    prompt(0);
    for (unsigned r = 0; r < 4; ++r) key_row(r, cursor);
    label(181, "Click letter   A confirm", 1);
    label(203, "X delete   B previous", 1);
    label(223, "Y cancel", 1);
    paint();
    gpio_put(13, true);
    #ifdef PAIR_REPLAY
    unsigned step = 0;
    #endif
    while (pos < 66) {
        #ifdef PAIR_REPLAY
        if (cancelled() || step >= EVENT_COUNT) return CANCELLED_ENTRY;
        unsigned code = (events[step/2] >> (4*(step%2))) & 15;
        if (code >= 6) return CANCELLED_ENTRY;
        char key = "LRUDPA"[code];
        ++step;
        #else
        char key = next_key();
        #endif
        if (key == 'Y') return CANCELLED_ENTRY;
        if (key == 'L' || key == 'R' || key == 'U' || key == 'D') {
            unsigned old = cursor;
            cursor = move_cursor(cursor, key);
            key_row(old/7, cursor);
            paint_window(36, 85+23*(old/7), 168, 8);
            if (old/7 != cursor/7) {
                key_row(cursor/7, cursor);
                paint_window(36, 85+23*(cursor/7), 168, 8);
            }
            continue;
        }
        if (key == 'A' || key == 'B') {
            if (key == 'A') {
                int index = len == 4 ? lookup_word(panel.prefix) : -1;
                if (index < 0) {
                    label(52, len == 4 ? "Unknown" : "Need 4", 2);
                    paint_window(0, 52, 240, 16);
                    continue;
                }
                w.card[pos/33][pos%33] = (uint16_t)index;
                ++pos;
                if (pos%33 == 0 && !public_member(pos/33-1)) return INVALID_CARD;
            } else if (pos) {
                --pos;
                w.card[pos/33][pos%33] = 0;
            }
            if (!clear_checked(panel.prefix, sizeof panel.prefix)) offline_stop();
            len = 0;
            if (pos == 66) break;
            if (cursor/7) {
                key_row(cursor/7, 0);
                paint_window(36, 85+23*(cursor/7), 168, 8);
            }
            cursor = 0;
            key_row(0, cursor);
            prompt(pos);
            paint_window(0, 30, 240, 63);
        } else {
            if (key == 'P' && len < 4) panel.prefix[len++] = 'a' + cursor;
            else if (key == 'X' && len) panel.prefix[--len] = 0;
            label(52, len ? panel.prefix : "First 4", 2);
            paint_window(0, 52, 240, 16);
        }
    }
    return w.card[0][3] == w.card[1][3] ? DUPLICATE_CARD : VALID_PAIR;
}

static void recover_interactive(void) {
    mbedtls_sha256_init(&w.hash);
    enum entry_result result = read_cards();
    if (!clear_checked(&panel, sizeof panel)) offline_stop();
    if (result != VALID_PAIR || cancelled()) {
        if (!clear_checked(&w, sizeof w)) offline_stop();
        if (result != CANCELLED_ENTRY && !cancelled()) {
            label(65, result == INVALID_CARD ? "Invalid card" : "Same card", 2);
            label(115, "Use two public test cards", 1);
            label(143, "Reconnect to start again", 1);
            paint();
            sleep_ms(1800);
        }
        paint();
        offline_stop();
    }
    label(60, "Recovering", 2);
    label(107, "Bonsai / Testnet", 1);
    label(140, "Y cancel", 1);
    paint();
    // Latch cancellation even while Rust is deriving the public key.
    gpio_set_irq_enabled(21, GPIO_IRQ_EDGE_FALL, true);
    if (cancelled() || !reconstruct(cancelled)) offline_stop();
    mbedtls_sha256_free(&w.hash);
    bonsai_arena_init(recovery_pool, sizeof recovery_pool, NULL, 0);
    size_t n = derive_address(w.plain, public_address);
    if (!clear_checked(&w, sizeof w) || !clear_checked(recovery_pool, sizeof recovery_pool) ||
        bonsai_live_bytes || n != 95 || memcmp(public_address, "tutest1", 7)) offline_stop();

    #ifdef PAIR_REPLAY
    // SHA-256 of the independent ZIP 333 public vector's 95 address bytes.
    static const uint8_t expected[32] = {
        0x00,0xde,0x4e,0x02,0xa4,0x4a,0xaf,0xf2,0xe5,0xed,0x64,0x0c,0x9f,0xf5,0xf6,0x4b,
        0xdd,0x79,0xa0,0x6c,0xdf,0xa6,0x90,0x21,0x49,0xeb,0x22,0xc0,0xef,0x04,0x24,0x38
    };
    uint8_t digest[32];
    if (mbedtls_sha256(public_address, n, digest, 0) || memcmp(digest, expected, 32)) offline_stop();
    #endif

    // Prepare the public result with the backlight off. Only the terminal
    // stackless SRAM verification may reveal it. No return into MicroPython.
    gpio_put(13, false);
    label(10, "PUBLIC TEST / NEVER FUND", 1);
    #ifdef PAIR_REPLAY
    label(37, "Match A+B", 2);
    #else
    label(37, "Recovered", 2);
    #endif
    label(68, "Zcash Testnet", 1);
    for (unsigned i = 0; i < 4; ++i) {
        char line[25] = {0};
        memcpy(line, public_address+24*i, i == 3 ? 23 : 24);
        label(98+20*i, line, 1);
    }
    label(192, "RAM clear / 264 KiB", 1);
    label(218, "Unplug to exit", 1);
    paint();
    offline_pass();
}
