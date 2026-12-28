// Cold boot only. No generic APDU builder, object access or caller input.
// Trust M IFX frames (including register, sequence and FCS), GP4/5.
#include "hardware/i2c.h"

extern void offline_pass(void) __attribute__((noreturn));

static const uint8_t open_app[] = {
    0x80,3,0,21,0,0x70,0,0,16,0xd2,0x76,0,0,4,
    'G','e','n','A','u','t','h','A','p','p','l',0x04,0x1a
};
static const uint8_t get_random[2][13] = {
    {0x80,4,0,7,0,0x0c,0,0,2,0,32,0x89,0xdc},
    {0x80,9,0,7,0,0x0c,0,0,2,0,32,0x7c,0x4e}
};
static const uint8_t frame_ack[3][6] = {
    {0x80,0x80,0,0,0x0c,0xec}, {0x80,0x81,0,0,0x56,0x30},
    {0x80,0x82,0,0,0xb9,0x54}
};

static struct {
    uint8_t state[4], frame[42], first[32];
} rng_work;

static void rng_write(const uint8_t *data, size_t n) {
    if (!gpio_get(21) || i2c_write_timeout_us(i2c0, 0x30, data, n, false, 20000) != (int)n)
        offline_stop();
    sleep_us(100);
}

static void rng_read(uint8_t reg, uint8_t *data, size_t n) {
    rng_write(&reg, 1);
    if (i2c_read_timeout_us(i2c0, 0x30, data, n, false, 20000) != (int)n)
        offline_stop();
    sleep_us(100);
}

static void rng_response(unsigned seq) {
    uint8_t *s = rng_work.state, *f = rng_work.frame;
    unsigned count = seq ? 32 : 0;
    for (unsigned poll = 0; poll < 200; ++poll) {
        sleep_ms(5);
        rng_read(0x82, s, 4);
        if (!(s[0] & 0x40)) continue;
        unsigned n = s[2]*256u + s[3];
        if (n != 5 && n != count+10) offline_stop();
        rng_read(0x80, f, n);
        uint16_t crc = 0;
        for (unsigned i = 0; i < n-2; ++i) {
            crc ^= f[i];
            for (int j = 0; j < 8; ++j) crc = (crc>>1) ^ ((crc&1) ? 0x8408 : 0);
        }
        if (crc != f[n-2]*256u+f[n-1] || f[1] || f[2] != n-5) offline_stop();
        if (n == 5 && f[0] == (0x80 | seq)) continue;
        if (n == 5 || f[0] != (seq*5) || f[3] || f[4] || f[6] || f[7] != count)
            offline_stop();
        rng_write(frame_ack[seq], 6);
        return;
    }
    offline_stop();
}

static void rng_test(void) {
    gpio_set_irq_enabled(21, GPIO_IRQ_EDGE_FALL, true);
    if (!gpio_get(21)) offline_stop();
    i2c_init(i2c0, 100000);
    for (unsigned pin = 4; pin <= 5; ++pin) {
        gpio_set_function(pin, GPIO_FUNC_I2C);
        gpio_pull_up(pin);
    }
    // Only retry the idempotent I2C_STATE selector while the chip wakes.
    // Never repeat an application command after an ambiguous transfer.
    const uint8_t state_reg = 0x82;
    for (unsigned attempt = 0; ; ++attempt) {
        if (attempt == 200 || !gpio_get(21)) offline_stop();
        int n = i2c_write_timeout_us(i2c0, 0x30, &state_reg, 1, false, 20000);
        if (n == 1) break;
        if (n != PICO_ERROR_GENERIC) offline_stop();
        sleep_ms(1);
    }
    sleep_us(100);
    if (i2c_read_timeout_us(i2c0, 0x30, rng_work.state, 4, false, 20000) != 4 ||
        (rng_work.state[0] & 0xc0)) offline_stop();
    sleep_us(100);
    rng_write(open_app, sizeof open_app);
    rng_response(0);
    uint8_t *sample = rng_work.frame+8;
    unsigned distinct = 0;
    for (unsigned k = 0; k < 2; ++k) {
        rng_write(get_random[k], sizeof get_random[k]);
        rng_response(k+1);
        unsigned varied = 0;
        for (unsigned j = 0; j < 32; ++j) {
            varied |= sample[j] ^ sample[0];
            if (k) distinct |= sample[j] ^ rng_work.first[j];
            else rng_work.first[j] = sample[j];
        }
        if (!varied) offline_stop();
    }
    reset_block_mask(RESETS_RESET_I2C0_BITS);
    gpio_deinit(4);
    gpio_deinit(5);
    volatile uint8_t *bytes = (volatile uint8_t *)&rng_work;
    for (unsigned i = 0; i < sizeof rng_work; ++i) bytes[i] = 0;
    for (unsigned i = 0; i < sizeof rng_work; ++i) if (bytes[i]) offline_stop();
    if (!distinct || (resets_hw->reset & OFFLINE_MASK) != OFFLINE_MASK) offline_stop();
}
