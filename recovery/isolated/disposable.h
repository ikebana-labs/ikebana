// Disposable Testnet only. No seed or mnemonic arguments from the VM.
#define DISPOSABLE_TESTNET 1
#define PAIR_DRILL 1
#include "threshold.h"
#include "arena.h"
#include "panel.h"

static uint8_t pool[65536] __attribute__((aligned(8)));
static uint8_t original[128], candidate[128];
static uint16_t cards[3][33], set_id;
#include "rng.h"
extern size_t derive_address(uint8_t seed[32], uint8_t out[128]);
void probe_failed(void) __attribute__((noreturn));
void probe_failed(void) { offline_stop(); }
static bool cancelled(void) { return !gpio_get(21); }

static void wipe(void *p, size_t n) {
    if (!clear_checked(p, n)) offline_stop();
}

static void progress(const char *stage) {
    label(20, "TESTNET / NEVER FUND", 1);
    label(85, stage, 2);
    label(156, "Y cancel and wipe", 1);
    paint();
    gpio_put(13, true);
}

static void derive(uint8_t seed[32], uint8_t out[128]) {
    bonsai_arena_init(pool, sizeof pool, NULL, 0);
    size_t n = derive_address(seed, out);
    wipe(seed, 32);
    wipe(pool, sizeof pool);
    if (bonsai_live_bytes || n != 95 || memcmp(out, "tutest1", 7)) offline_stop();
}

#ifdef PERSISTENT_TESTNET
#include "slot8.h"
#endif

static void split_wallet(void) {
#ifdef PERSISTENT_TESTNET
    preview();
#else
    rng_test();
#endif
    progress("Creating cards");
    mbedtls_sha256_init(&w.hash);
    if (!transform(w.seed, w.encrypted, false, cancelled) ||
        !mac(w.digest+4, 28, w.encrypted, 32, w.tag)) offline_stop();
    memcpy(w.digest, w.tag, 4);
    for (unsigned i=0; i<3; ++i) {
        point(254, w.digest, 255, w.encrypted, i, w.share[i]);
        encode_member(set_id, i, w.share[i], cards[i]);
    }
    mbedtls_sha256_free(&w.hash);
    progress("New address");
    derive(w.seed, original);
    wipe(&w, sizeof w);
}

// Each recovery starts from encoded words and a clean workspace.
static void check_pair(unsigned i, unsigned j, const char *stage) {
    progress(stage);
    mbedtls_sha256_init(&w.hash);
    if (!decode_member(set_id, i, cards[i], w.share[0]) ||
        !decode_member(set_id, j, cards[j], w.share[1])) offline_stop();
    point(i, w.share[0], j, w.share[1], 255, w.recovered);
    point(i, w.share[0], j, w.share[1], 254, w.check);
    if (!mac(w.check+4, 28, w.recovered, 32, w.tag) ||
        memcmp(w.tag, w.check, 4) ||
        !transform(w.recovered, w.plain, true, cancelled)) offline_stop();
    mbedtls_sha256_free(&w.hash);
    derive(w.plain, candidate);
    wipe(&w, sizeof w);
    if (memcmp(original, candidate, 95)) offline_stop();
    wipe(candidate, sizeof candidate);
}

#ifdef DISPOSABLE_QR
#include "card_qr.h"
static qr_card symbol;

static void present_cards(void) {
    label(12, "TESTNET / NEVER FUND", 1);
    label(50, "3 pairs OK", 2);
    label(82, "Any two codes give access", 1);
    label(101, "to this test wallet.", 1);
    label(130, "A show codes to Mac", 1);
    label(150, "X discard   Y wipe", 1);
    label(186, "Use local scanner only", 1);
    label(210, "2 min idle wipes", 1);
    paint();
    char key = next_key();
    if (key == 'X') {
#ifdef PERSISTENT_TESTNET
        offline_stop();
#else
        return;
#endif
    }
    if (key != 'A') offline_stop();
    unsigned member=0;
    for (;;) {
        char title[] = "CARD A / 3   PRIVATE";
        title[5]+=member;
        label(0, title, 1);
        label(232, member==2 ? "A finish    B back" : "A next    B back", 1);
        qr_card_encode(&symbol, cards[member]);
        // 6 pixels per module. Preserve a continuous four-module quiet zone.
        for (unsigned y=0;y<174;++y) for (unsigned x=0;x<174;++x)
            if (symbol.grid[y/6][x/6]&1)
                panel.pixels[33+y][(33+x)/8] |= 1u << ((33+x)%8);
        wipe(&symbol,sizeof symbol);
        paint();
        key=next_key();
        if (key=='Y') {paint();offline_stop();}
        if (key=='B' && member) --member;
        if (key=='A' && ++member==3) return;
    }
}
#else
static void present_cards(void) {
    label(15, "TESTNET / NEVER FUND", 1);
    label(50, "3 pairs OK", 2);
    label(88, "A view private words", 1);
    label(115, "X discard cards", 1);
    label(142, "Y cancel and wipe", 1);
    label(180, "Paper only / no photos", 1);
    label(205, "2 min idle wipes", 1);
    paint();
    char key = next_key();
    if (key == 'X') return;
    if (key != 'A') offline_stop();
    unsigned pos=0;
    for (;;) {
        unsigned index=cards[pos/33][pos%33];
        if (index >= 1024) offline_stop();
        char title[] = "CARD A   WORD 01/33";
        title[5] += pos/33;
        title[14] = '0'+(pos%33+1)/10;
        title[15] = '0'+(pos%33+1)%10;
        label(10, "PRIVATE / NEVER FUND", 1);
        label(40, title, 1);
        label(84, dictionary[index], 3);
        label(147, pos==98 ? "A finish    B back" : "A next    B back", 1);
        label(178, "Y cancel and wipe", 1);
        label(210, "2 min idle wipes", 1);
        paint();
        key = next_key();
        if (key == 'Y') {
            paint();
            offline_stop();
        }
        if (key == 'B' && pos) --pos;
        if (key == 'A' && ++pos == 99) return;
    }
}

#endif

static void disposable_wallet(void) {
#ifdef PERSISTENT_TESTNET
    open_slot();
    unsigned n=exchange(metadata,sizeof metadata,19,25);
    if (n==25 && !memcmp(reply,enrolled,25)) {
        label(45,"Existing slot 8",1);
        label(75,"Only for your test wallet",1);
        label(110,"B check address only",1);
        label(150,"Y exit",1);
        paint();
        gpio_put(13,true);
        if (next_key()!='B') offline_stop();
        slot_seed();
        derive(w.seed,original);
        goto result;
    }
    if (n!=19 || memcmp(reply,initial,19)) offline_stop();
#endif
    split_wallet();
    check_pair(0, 1, "Checking A+B");
    check_pair(0, 2, "Checking A+C");
    check_pair(1, 2, "Checking B+C");
    // Use the debounced Y handler while words are on screen so we can
    // overwrite the panel before shutdown. VBUS and fault handlers stay live.
    gpio_set_irq_enabled(21, GPIO_IRQ_EDGE_FALL, false);
    if (cancelled()) offline_stop();
    present_cards();
    wipe(cards, sizeof cards);
#ifdef PERSISTENT_TESTNET
    confirm_storage();
result:
#endif
    wipe(&panel, sizeof panel);
    paint();
    gpio_put(13, false);
    label(12, "TESTNET / NEVER FUND", 1);
#ifdef PERSISTENT_TESTNET
    label(43, "Slot 8 OK", 2);
#else
    label(43, "3 pairs OK", 2);
#endif
    for (unsigned i=0; i<4; ++i) {
        char line[25]={0};
        memcpy(line, original+24*i, i==3 ? 23 : 24);
        label(90+20*i, line, 1);
    }
    label(185, "RAM clear / 264 KiB", 1);
    label(211, "Unplug to exit", 1);
    paint();
    offline_pass();
}
