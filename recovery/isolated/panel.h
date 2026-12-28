// Public drill on the Pico LCD. Never put word strings in the VM framebuffer.
#include "extmod/font_petme128_8x8.h"
#include "hardware/spi.h"

static struct {
    uint8_t pixels[240][30], row[480];
    char prefix[5];
    uint8_t confirmed[99];
} panel;

static void label(int y, const char *text, int scale) {
    int x = 120 - 4 * (int)strlen(text) * scale;
    for (; *text; ++text) {
        unsigned ch = (unsigned char)*text;
        if (ch < 32 || ch > 126) return;
        for (int col = 0; col < 8; ++col) {
            unsigned mask = font_petme128_8x8[8 * (ch - 32) + col];
            for (int dx = 0; dx < scale; ++dx, ++x) {
                if (x < 0 || x >= 240) continue;
                for (int dy = 0; dy < 8 * scale; ++dy) {
                    if ((mask >> (dy / scale)) & 1) panel.pixels[y+dy][x/8] |= 1u << (x%8);
                }
            }
        }
    }
}

static void transfer(bool data, const uint8_t *buf, size_t count) {
    gpio_put(8, data);
    gpio_put(9, false);
    if (spi_write_blocking(spi1, buf, count) != (int)count) offline_stop();
    gpio_put(9, true);
}

// Update only changed keys during recovery. Erase the temporary bitmap even
// when the requested window excludes other painted pixels.
static void paint_window(unsigned left, unsigned top, unsigned width, unsigned height) {
    if (!width || !height || width > 240 || height > 240 ||
        left > 240-width || top > 240-height) offline_stop();
    const uint8_t cols[] = {0, left, 0, left+width-1};
    const uint8_t rows[] = {0, top, 0, top+height-1};
    for (uint8_t cmd = 0x2a; cmd <= 0x2c; ++cmd) {
        transfer(false, &cmd, 1);
        if (cmd != 0x2c) transfer(true, cmd == 0x2a ? cols : rows, 4);
    }
    gpio_put(8, true);
    gpio_put(9, false);
    for (unsigned y = top; y < top+height; ++y) {
        for (unsigned x = left; x < left+width; ++x) {
            bool ink = panel.pixels[y][x/8] & (1u << (x%8));
            panel.row[2*(x-left)] = ink ? 0x03 : 0xff;
            panel.row[2*(x-left)+1] = ink ? 0x28 : 0xff;
        }
        if (spi_write_blocking(spi1, panel.row, 2*width) != (int)(2*width)) offline_stop();
    }
    gpio_put(9, true);
    if (!clear_checked(panel.row, sizeof panel.row) ||
        !clear_checked(panel.pixels, sizeof panel.pixels)) offline_stop();
}

static void paint(void) { paint_window(0, 0, 240, 240); }

// One debounced press per release. Chords disarm until fully released.
#ifndef PAIR_REPLAY
static char next_key(void) {
    static const uint8_t pins[] = {15,17,19,21,2,20,18,16,3};
    uint64_t start = time_us_64();
    bool armed = false;
    char last = 0;
    while (time_us_64() - start < 120000000ull) {
        char key = 0;
        for (unsigned i = 0; i < sizeof pins; ++i) {
            if (!gpio_get(pins[i])) key = key ? '!' : "ABXYURDLP"[i];
        }
        if (!gpio_get(21)) return 'Y';
        if (key == '!') armed = false;
        else if (last == key) {
            if (!key) armed = true;
            else if (armed) return key;
        }
        last = key;
        sleep_ms(10);
    }
    return 'Y';
}

#endif
#ifndef PAIR_DRILL
static bool review_cards(const uint16_t cards[3][33]) {
    unsigned pos = 0, length = 0, cursor = 0;
    bool typing = false, wrong = false, ok = false;
    while (pos < 99) {
        unsigned index = cards[pos/33][pos%33];
        if (index >= 1024) break;
        char title[] = "CARD 1/3   WORD 01/33";
        title[5] += pos/33;
        title[16] = '0' + (pos%33+1)/10;
        title[17] = '0' + (pos%33+1)%10;
        label(10, "PUBLIC TEST / NEVER FUND", 1);
        label(32, title, 1);
        if (!typing) {
            label(78, dictionary[index], 3);
            label(121, panel.confirmed[pos] ? "Word checked" : "A check first 4 letters", 1);
            label(155, "B next   Stick back", 1);
            label(180, "X finish test", 1);
            label(207, "Y clear and exit", 1);
        } else {
            label(50, wrong ? "Retry" : length ? panel.prefix : "First 4", 2);
            for (unsigned r = 0; r < 4; ++r) {
                char row[] = "                     ";
                for (unsigned i = r*7; i < r*7+7 && i < 26; ++i) {
                    unsigned col = (i%7)*3;
                    row[col+1] = 'a'+i;
                    if (i == cursor) { row[col] = '['; row[col+2] = ']'; }
                }
                label(86 + r*24, row, 1);
            }
            label(186, "Click letter   A confirm", 1);
            label(207, "B review  X delete  Y exit", 1);
        }
        paint();
        char k = next_key();
        if (k == 'Y') break;
        if (!typing) {
            if (k == 'X') { ok = true; break; }
            if (k == 'P' && pos) --pos;
            if (k == 'B') pos = (pos + 1) % 99;
            if (k == 'A') { typing = true; cursor = 0; }
            continue;
        }
        wrong = false;
        if (k == 'B' || k == 'A') {
            if (k == 'A' && !matches(index, panel.prefix, length)) wrong = true;
            else {
                if (k == 'A') panel.confirmed[pos] = 1;
                typing = false;
            }
            length = 0;
            if (!clear_checked(panel.prefix, sizeof panel.prefix)) offline_stop();
        } else if (k == 'X' && length) panel.prefix[--length] = 0;
        else if (k == 'P' && length < 4) panel.prefix[length++] = 'a' + cursor;
        else if (k == 'L' || k == 'R' || k == 'U' || k == 'D') cursor = move_cursor(cursor, k);
    }
    // Write a full, visibly blank white frame while still powered, before
    // disabling the panel or returning to the public status display.
    if (!clear_checked(&panel, sizeof panel)) offline_stop();
    paint();
    sleep_ms(600);
    return ok;
}
#endif
