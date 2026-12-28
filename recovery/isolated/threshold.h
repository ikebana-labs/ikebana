// Shared bounded operations for the two public-fixture drills.
#include <stdbool.h>
#include <stdint.h>
#include <string.h>
#include "mbedtls/sha256.h"
#include "mnemonic.h"

typedef struct {
    uint16_t card[3][33];
    uint8_t seed[32], encrypted[32], digest[32], share[3][32];
    uint8_t recovered[32], check[32], plain[32];
    uint8_t pad[64], inner[32], u[32], block[16], half[16], tag[32];
    mbedtls_sha256_context hash;
} workspace;

static workspace w;
static bool clear_checked(void *ptr, size_t n) {
    volatile uint8_t *p = ptr;
    for (size_t i = 0; i < n; ++i) p[i] = 0;
    uint8_t residual = 0;
    for (size_t i = 0; i < n; ++i) residual |= p[i];
    return residual == 0;
}

static bool hash_parts(const uint8_t *data, size_t length, uint8_t *out) {
    return mbedtls_sha256_starts(&w.hash, 0) == 0 &&
        mbedtls_sha256_update(&w.hash, w.pad, 64) == 0 &&
        mbedtls_sha256_update(&w.hash, data, length) == 0 &&
        mbedtls_sha256_finish(&w.hash, out) == 0;
}

static bool mac(const uint8_t *key, size_t n, const uint8_t *data, size_t len, uint8_t *out) {
    if (n > sizeof w.pad) return false;
    memset(w.pad, 0x36, sizeof w.pad);
    for (size_t i = 0; i < n; ++i) w.pad[i] ^= key[i];
    if (!hash_parts(data, len, w.inner)) return false;
    for (size_t i = 0; i < sizeof w.pad; ++i) w.pad[i] ^= 0x36 ^ 0x5c;
    return hash_parts(w.inner, 32, out);
}

static bool transform(const uint8_t *input, uint8_t *out, bool reverse, bool (*cancel)(void)) {
    memcpy(out, input, 32);
    for (unsigned step = 0; step < 4; ++step) {
        uint8_t round = reverse ? 3 - step : step;
        memcpy(w.u, out + 16, 16);
        memcpy(w.u + 16, "\0\0\0\1", 4);
        memset(w.block, 0, 16);
        for (unsigned n = 0; n < 5000; ++n) {
            if ((n % 64 == 0 && cancel()) || !mac(&round, 1, w.u, n ? 32 : 20, w.u)) return false;
            for (unsigned j = 0; j < 16; ++j) w.block[j] ^= w.u[j];
        }
        memcpy(w.half, out, 16);
        memcpy(out, out + 16, 16);
        for (unsigned j = 0; j < 16; ++j) out[j + 16] = w.half[j] ^ w.block[j];
    }
    memcpy(w.half, out, 16);
    memcpy(out, out + 16, 16);
    memcpy(out + 16, w.half, 16);
    return true;
}

static uint8_t mul(uint8_t a, uint8_t b) {
    uint8_t result = 0;
    for (unsigned i = 0; i < 8; ++i) {
        result ^= a & -(b & 1);
        a = (a << 1) ^ (0x1b & -(a >> 7));
        b >>= 1;
    }
    return result;
}

// All point indices below are distinct fixed public indices.
static void point(uint8_t x, const uint8_t *a, uint8_t y, const uint8_t *b,
                  uint8_t target, uint8_t *out) {
    uint8_t inv = 1;
    for (unsigned n = 0; n < 254; ++n) inv = mul(inv, x ^ y);
    uint8_t t = mul(target ^ x, inv);
    for (unsigned i = 0; i < 32; ++i) out[i] = a[i] ^ mul(t, a[i] ^ b[i]);
}
