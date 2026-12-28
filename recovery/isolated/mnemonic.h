// One extendable SLIP-0039 group, exponent 1, threshold 2.
#include "dictionary.h"

static uint32_t rs_step(uint32_t c, uint16_t value) {
    static const uint32_t gen[10] = {
        0xe0e040, 0x1c1c080, 0x3838100, 0x7070200, 0xe0e0009,
        0x1c0c2412, 0x38086c24, 0x3090fc48, 0x21b1f890, 0x3f3f120
    };
    uint32_t top = c >> 20;
    c = ((c & 0xfffff) << 10) ^ value;
    for (unsigned i = 0; i < 10; ++i) if ((top >> i) & 1) c ^= gen[i];
    return c;
}

static uint32_t checksum(const uint16_t *card) {
    uint32_t c = 1;
    for (const char *p = "shamir_extendable"; *p; ++p) c = rs_step(c, *p);
    for (unsigned i = 0; i < 33; ++i) c = rs_step(c, i < 30 ? card[i] : 0);
    return c ^ 1;
}

static inline void encode_member(uint16_t id, unsigned member, const uint8_t *value, uint16_t *card) {
    card[0] = id >> 5;
    card[1] = ((id & 31) << 5) | 17;
    card[2] = 0;
    card[3] = (member << 4) | 1;
    memset(card + 4, 0, 26 * sizeof *card);
    // Four leading padding bits followed by 256 data bits, big endian.
    for (unsigned bit = 0; bit < 256; ++bit) {
        unsigned offset = bit + 4;
        card[4 + offset / 10] |= ((value[bit / 8] >> (7 - bit % 8)) & 1) << (9 - offset % 10);
    }
    uint32_t c = checksum(card);
    for (unsigned i = 0; i < 3; ++i) card[30+i] = (c >> (20-10*i)) & 1023;
}

static bool decode_member(uint16_t id, unsigned member, const uint16_t *card, uint8_t *value) {
    for (unsigned i = 0; i < 33; ++i) if (card[i] >= 1024) return false;
    if (member > 2 || card[0] != id >> 5 || card[1] != (((id & 31) << 5) | 17) || card[2] != 0 ||
        card[3] != ((member << 4) | 1) || card[4] >= 64) return false;
    uint32_t c = checksum(card);
    for (unsigned i = 0; i < 3; ++i) if (card[30+i] != ((c >> (20-10*i)) & 1023)) return false;
    memset(value, 0, 32);
    for (unsigned bit = 0; bit < 256; ++bit) {
        unsigned offset = bit + 4;
        value[bit / 8] |= ((card[4 + offset / 10] >> (9 - offset % 10)) & 1) << (7 - bit % 8);
    }
    return true;
}

#ifndef DISPOSABLE_TESTNET
// The public drills still require exactly the original identifier.
static inline void encode_card(unsigned member, const uint8_t *value, uint16_t *card) {
    encode_member(0x101 << 5, member, value, card);
}
static bool decode_card(unsigned member, const uint16_t *card, uint8_t *value) {
    return decode_member(0x101 << 5, member, card, value);
}

static bool matches(unsigned index, const char *prefix, unsigned length) {
    if (index >= 1024 || length != 4) return false;
    return memcmp(dictionary[index], prefix, 4) == 0;
}

static unsigned move_cursor(unsigned pos, char key) {
    unsigned r = pos/7, c = pos%7;
    if (key == 'L' || key == 'R') {
        unsigned width = r == 3 ? 5 : 7;
        return 7*r + (c + (key == 'L' ? width-1 : 1))%width;
    }
    unsigned height = c >= 5 ? 3 : 4;
    return c + 7*((r + (key == 'U' ? height-1 : 1))%height);
}
#endif
