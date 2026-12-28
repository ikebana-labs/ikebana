// Cold boot only. No generic APDU builder, object access or caller input.
// Trust M IFX frames (including register, sequence and FCS), GP4/5.
#include "hardware/i2c.h"

extern void offline_pass(void) __attribute__((noreturn));

static const uint8_t open_app[] = {
    0x80,3,0,21,0,0x70,0,0,16,0xd2,0x76,0,0,4,
    'G','e','n','A','u','t','h','A','p','p','l',0x04,0x1a
};
#ifndef PERSISTENT_TESTNET
static const uint8_t get_random[2][13] = {
    {0x80,4,0,7,0,0x0c,0,0,2,0,32,0x89,0xdc},
    {0x80,9,0,7,0,0x0c,0,0,2,0,32,0x7c,0x4e}
};
#endif
static const uint8_t frame_ack[4][6] = {
    {0x80,0x80,0,0,0x0c,0xec}, {0x80,0x81,0,0,0x56,0x30},
    {0x80,0x82,0,0,0xb9,0x54}, {0x80,0x83,0,0,0xe3,0x88}
};

static struct {
    uint8_t state[4];
#ifdef PERSISTENT_TESTNET
    uint8_t frame[80];
#else
    uint8_t frame[42], first[32];
#endif
} rng_work;

static unsigned rng_phase;

static void rng_clear(void) {
    reset_block_mask(RESETS_RESET_I2C0_BITS);
    gpio_deinit(4);
    gpio_deinit(5);
    volatile uint8_t *bytes = (volatile uint8_t *)&rng_work;
    for (unsigned i = 0; i < sizeof rng_work; ++i) bytes[i] = 0;
    for (unsigned i = 0; i < sizeof rng_work; ++i) if (bytes[i]) offline_stop();
    if ((resets_hw->reset & OFFLINE_MASK) != OFFLINE_MASK) offline_stop();
}

// Only public stage codes enter the interpreter. No success LED on error.
static void __attribute__((noreturn)) rng_fail(unsigned reason) {
    rng_clear();
#ifndef PERSISTENT_TESTNET
    mp_store_global(qstr_from_str("rng_phase"), MP_OBJ_NEW_SMALL_INT(rng_phase));
    mp_store_global(qstr_from_str("rng_error"), MP_OBJ_NEW_SMALL_INT(reason));
    pyexec_frozen_module("rng_error.py", false);
#endif
    offline_stop();
}

static void rng_write(const uint8_t *data, size_t n) {
    // Retry only idempotent register selection. Never replay a command.
    for (unsigned attempt = 0; attempt < 200; ++attempt) {
        if (!gpio_get(21)) offline_stop();
        int sent = i2c_write_timeout_us(i2c0, 0x30, data, n, false, 20000);
        if (sent == (int)n) {
            sleep_ms(1);
            return;
        }
        if (n != 1 || sent != PICO_ERROR_GENERIC) rng_fail(1);
        sleep_ms(1);
    }
    rng_fail(2);
}

static void rng_read(uint8_t reg, uint8_t *data, size_t n) {
    rng_write(&reg, 1);
    if (i2c_read_timeout_us(i2c0, 0x30, data, n, false, 20000) != (int)n)
        rng_fail(3);
    sleep_ms(1);
}

static unsigned rng_response(unsigned seq, unsigned low, unsigned high) {
    uint8_t *s = rng_work.state, *f = rng_work.frame;

    for (unsigned poll = 0; poll < 200; ++poll) {
        sleep_ms(5);
        rng_read(0x82, s, 4);
        if (!(s[0] & 0x40)) continue;
        unsigned n = s[2]*256u + s[3];
        if (n != 5 && (n < low+10 || n > high+10 || n > sizeof rng_work.frame)) rng_fail(4);
        rng_read(0x80, f, n);
        uint16_t crc = 0;
        for (unsigned i = 0; i < n-2; ++i) {
            crc ^= f[i];
            for (int j = 0; j < 8; ++j) crc = (crc>>1) ^ ((crc&1) ? 0x8408 : 0);
        }
        if (crc != f[n-2]*256u+f[n-1] || f[1] || f[2] != n-5) rng_fail(5);
        if (n == 5 && f[0] == (0x80 | seq)) continue;
        if (n == 5 || f[0] != (seq*5)) rng_fail(6);
        if (f[3] || f[4] || f[6] || f[7] != n-10) rng_fail(7);
        rng_write(frame_ack[seq], 6);
        return n-10;
    }
    rng_fail(8);
}

static void rng_open(void) {
    gpio_set_irq_enabled(21, GPIO_IRQ_EDGE_FALL, true);
    if (!gpio_get(21)) offline_stop();
    i2c_init(i2c0, 400000);
    for (unsigned pin = 4; pin <= 5; ++pin) {
        gpio_set_function(pin, GPIO_FUNC_I2C);
        gpio_pull_up(pin);
    }
    // Allow cold startup to settle. Never consume an unexpected pending reply.
    for (unsigned poll = 0; ; ++poll) {
        if (poll == 200) rng_fail(9);
        rng_read(0x82, rng_work.state, 4);
        if (rng_work.state[0] & 0x40) rng_fail(10);
        if (!(rng_work.state[0] & 0x80)) break;
        sleep_ms(5);
    }
    rng_phase = 1;
    rng_write(open_app, sizeof open_app);
    rng_response(0, 0, 0);
}

#ifndef PERSISTENT_TESTNET
static void rng_test(void) {
    rng_open();
    uint8_t *sample = rng_work.frame+8;
    unsigned distinct = 0;
    for (unsigned k = 0; k < 2; ++k) {
        rng_phase = k+2;
        rng_write(get_random[k], sizeof get_random[k]);
        rng_response(k+1, 32, 32);
        unsigned varied = 0;
        for (unsigned j = 0; j < 32; ++j) {
            varied |= sample[j] ^ sample[0];
            if (k) distinct |= sample[j] ^ rng_work.first[j];
            else rng_work.first[j] = sample[j];
        }
        if (!varied) rng_fail(12);
    }
    if (!distinct) rng_fail(13);
#ifdef DISPOSABLE_TESTNET
    memcpy(w.seed, rng_work.first, 32);
    memcpy(w.digest+4, sample, 28);
    set_id = ((sample[28] << 8) | sample[29]) & 0x7fff;
#endif
    rng_clear();
}
#endif
