// Public SLIP-0039 fixture only. No arguments carrying keys or output buffers.
// Fixed profile: 32 bytes, extendable, exponent 1, empty passphrase, one
// group of three 33-word cards. No production entropy.
#include "threshold.h"

static const uint8_t expected[32] = {
    0xdf,0x14,0x46,0x40,0x9b,0x62,0xac,0x6a,0xb4,0x61,0x0f,0xdb,0xa8,0x79,0xf0,0x64,
    0x16,0x42,0x78,0xd3,0xb3,0xed,0x6b,0x0b,0xc1,0xae,0x83,0x73,0x51,0xb8,0x78,0x5e
};

static bool pairs(void) {
    for (unsigned i = 0; i < 2; ++i) {
        for (unsigned j = i + 1; j < 3; ++j) {
            point(i, w.share[i], j, w.share[j], 255, w.recovered);
            point(i, w.share[i], j, w.share[j], 254, w.check);
            if (!mac(w.check + 4, 28, w.recovered, 32, w.tag) ||
                memcmp(w.tag, w.check, 4) || memcmp(w.recovered, expected, 32)) return false;
        }
    }
    return true;
}

static bool fixture(bool (*cancel)(void)) {
    for (unsigned i = 0; i < 32; ++i) w.seed[i] = i;
    if (!transform(w.seed, w.encrypted, false, cancel) || memcmp(w.encrypted, expected, 32)) return false;
    // Deliberately deterministic public test bytes, never wallet randomness.
    for (unsigned i = 4; i < 32; ++i) w.digest[i] = 0xa0 + i;
    if (!mac(w.digest + 4, 28, w.encrypted, 32, w.tag)) return false;
    memcpy(w.digest, w.tag, 4);
    for (unsigned i = 0; i < 3; ++i) point(254, w.digest, 255, w.encrypted, i, w.share[i]);
    for (unsigned i = 0; i < 3; ++i) {
        encode_card(i, w.share[i], w.card[i]);
        if (!clear_checked(w.share[i], 32) || !decode_card(i, w.card[i], w.share[i])) return false;
    }
    return pairs() && transform(w.recovered, w.plain, true, cancel) && !memcmp(w.plain, w.seed, 32);
}

bool native_drill(bool (*cancel)(void), bool (*review)(const uint16_t cards[3][33])) {
    mbedtls_sha256_init(&w.hash);
    bool ok = fixture(cancel) && review(w.card);
    mbedtls_sha256_free(&w.hash);
    return clear_checked(&w, sizeof w) && ok;
}
