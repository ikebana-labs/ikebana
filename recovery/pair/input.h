// Decode two independently entered public drill cards. No original seed input.
static int lookup_word(const char prefix[4]) {
    for (unsigned i = 0; i < 1024; ++i)
        if (matches(i, prefix, 4)) return (int)i;
    return -1;
}

static bool reconstruct(bool (*cancel)(void)) {
    unsigned i = w.card[0][3] >> 4, j = w.card[1][3] >> 4;
    if (i == j || !decode_card(i, w.card[0], w.share[0]) ||
                  !decode_card(j, w.card[1], w.share[1])) return false;
    point(i, w.share[0], j, w.share[1], 255, w.recovered);
    point(i, w.share[0], j, w.share[1], 254, w.check);
    return mac(w.check + 4, 28, w.recovered, 32, w.tag) &&
        !memcmp(w.tag, w.check, 4) &&
        transform(w.recovered, w.plain, true, cancel);
}
