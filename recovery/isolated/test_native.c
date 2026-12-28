// Host-only tests. Use the same Mbed TLS sources as the RP2040 build.
#include <assert.h>
#include <stdio.h>
#include "native.c"

static unsigned calls, stop_at;
static bool interrupt_test(void) { return ++calls == stop_at; }

static bool review_test(const uint16_t cards[3][33]) {
    // SHA-256 over 99 big-endian indices computed separately with ikbackup_cards.py.
    static const uint8_t reference[32] = {
        0x20,0x87,0xb2,0x19,0xf1,0xd3,0x1e,0x2b,0x2b,0xd8,0xae,0x77,0xc3,0x21,0xe8,0xdb,
        0x6b,0x21,0x52,0x41,0x0b,0xc7,0x78,0xbd,0x4e,0xf5,0x84,0x22,0x61,0x57,0xeb,0x6c
    };
    uint8_t data[198], digest[32], decoded[32];
    for (unsigned i = 0; i < 3; ++i) {
        uint16_t copy[33];
        memcpy(copy, cards[i], sizeof copy);
        assert(!decode_card((i + 1) % 3, copy, decoded));
        for (unsigned j = 0; j < 33; ++j) {
            unsigned k = copy[j];
            data[66*i+2*j] = k >> 8;
            data[66*i+2*j+1] = k;
            assert(matches(k, dictionary[k], 4));
            assert(!matches(k, dictionary[k], 3));
            assert(!matches(k, dictionary[k^1], 4));
            copy[j] ^= 1;
            assert(!decode_card(i, copy, decoded));
            copy[j] ^= 1;
        }
        copy[4] |= 64;
        uint32_t c = checksum(copy);
        for (unsigned j = 0; j < 3; ++j) copy[30+j] = (c >> (20-10*j)) & 1023;
        assert(!decode_card(i, copy, decoded));
    }
    assert(mbedtls_sha256(data, sizeof data, digest, 0) == 0);
    return !memcmp(digest, reference, 32);
}

int main(void) {
    for (unsigned i = 0; i < 26; ++i) {
        assert(move_cursor(move_cursor(i, 'L'), 'R') == i);
        assert(move_cursor(move_cursor(i, 'U'), 'D') == i);
    }
    const unsigned cutoffs[] = {1, 160, 317, 632, 0};
    for (unsigned i = 0; i < sizeof cutoffs / sizeof *cutoffs; ++i) {
        memset(&w, 0xa5, sizeof w);
        stop_at = cutoffs[i];
        calls = 0;
        assert(native_drill(interrupt_test, review_test) == (stop_at == 0));
        for (size_t j = 0; j < sizeof w; ++j) assert(((volatile uint8_t *)&w)[j] == 0);
    }
    assert(fixture(interrupt_test));
    for (unsigned i = 0; i < 3; ++i) {
        w.share[i][0] ^= 1;
        assert(!pairs());
        w.share[i][0] ^= 1;
    }
    assert(clear_checked(&w, sizeof w));
    puts("99 encoded words, 99 altered words, prefixes, padding, cancellation, altered shares and workspace clearing passed");
}
