// Only for the dedicated RP2040 Pico public drill. Never return to the VM
// on a fault. Hold LCD reset and backlight low before erasing the stack.
#include "hardware/resets.h"
#include "hardware/gpio.h"
#include "hardware/structs/resets.h"

#if !PICO_RP2040 || PICO_VBUS_PIN != 24 || MICROPY_HW_ENABLE_USBDEV || MICROPY_HW_ENABLE_UART_REPL || MICROPY_PY_THREAD
#error Unsupported recovery build
#endif

#define OFFLINE_MASK (RESETS_RESET_USBCTRL_BITS | RESETS_RESET_UART0_BITS | \
    RESETS_RESET_UART1_BITS | RESETS_RESET_I2C0_BITS | RESETS_RESET_I2C1_BITS)

extern void offline_stop(void) __attribute__((noreturn));

static void power_lost(uint gpio, uint32_t events) {
    (void)gpio;
    (void)events;
    offline_stop();
}

static void offline_guard(void) {
    reset_block_mask(OFFLINE_MASK);
    if ((resets_hw->reset & OFFLINE_MASK) != OFFLINE_MASK) {
        offline_stop();
    }
    // VBUS powers the Pico. It says nothing about the presence of data wires.
    gpio_init(PICO_VBUS_PIN);
    gpio_pull_down(PICO_VBUS_PIN);
    gpio_set_irq_enabled_with_callback(PICO_VBUS_PIN, GPIO_IRQ_EDGE_FALL, true, power_lost);
    sleep_ms(10);
    if (!gpio_get(PICO_VBUS_PIN)) {
        offline_stop();
    }
}
