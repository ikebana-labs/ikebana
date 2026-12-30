// RP2040 only. Execute from XIP, without a stack. The boot copy runs before
// C runtime initialization. Terminal paths have no return to the caller.
.syntax unified
.cpu cortex-m0plus
.thumb
.section .text.offline_erase,"ax",%progbits

.macro clear_ram
    ldr r0, =0x20000000
    ldr r1, =0x20042000
    movs r2, #0
1:  str r2, [r0]
    adds r0, #4
    cmp r0, r1
    blo 1b
.endm

.macro scan_ram
    ldr r0, =0x20000000
    ldr r1, =0x20042000
    movs r3, #0
3:  ldr r2, [r0]
    orrs r3, r2
    adds r0, #4
    cmp r0, r1
    blo 3b
    cmp r3, #0
.endm

.global offline_start
.thumb_func
offline_start:
    // RESETS atomic SET. USB, both UARTs, both I2Cs and DMA.
    ldr r0, =0x4000e000
    ldr r1, =0x01c0001c
    str r1, [r0]
    clear_ram
    dsb
    scan_ram
    bne offline_start
    bx lr

.global NMI_Handler, HardFault_Handler
.thumb_set NMI_Handler, offline_stop
.thumb_set HardFault_Handler, offline_stop
.global offline_stop
.thumb_func
offline_stop:
    movs r7, #0
    b shutdown
.global offline_pass
.thumb_func
offline_pass:
    movs r7, #1
shutdown:
    cpsid i
    // Stop SysTick, disable all external IRQs and clear pending state.
    movs r1, #0
    ldr r0, =0xe000e010
    str r1, [r0]
    mvns r1, r1
    ldr r0, =0xe000e180
    str r1, [r0]
    ldr r0, =0xe000e280
    str r1, [r0]
    ldr r0, =0xe000ed04
    ldr r1, =0x0a000000
    str r1, [r0]
#ifdef PAYMENT_LINK
    // If USB was released, disconnect and stop the controller before
    // wiping its separate 4 KiB DPRAM. A failed readback suppresses success.
    ldr r0, =0x4000c000
    ldr r1, [r0]
    ldr r2, =0x01000000
    tst r1, r2
    bne 7f
    movs r2, #0
    ldr r0, =0x50110000
    str r2, [r0, #0x4c]
    str r2, [r0, #0x40]
    dsb
    // Let already scheduled endpoint completions drain before clearing.
    // Bounded delay without relying on timer interrupts during shutdown.
    ldr r3, =65536
8:  subs r3, #1
    bne 8b
    ldr r0, =0x50100000
    ldr r1, =0x50101000
5:  str r2, [r0]
    adds r0, #4
    cmp r0, r1
    blo 5b
    dsb
    ldr r0, =0x50100000
6:  ldr r3, [r0]
    orrs r2, r3
    adds r0, #4
    cmp r0, r1
    blo 6b
    cmp r2, #0
    beq 7f
    movs r7, #0
7:
#endif
    ldr r0, =0x4000e000
    ldr r1, =0x01c2001c
    str r1, [r0]
    // SIO OUT_CLR and OE_SET for GP12, GP13 and GP25.
    ldr r0, =0xd0000000
    ldr r1, =0x02003000
    cmp r7, #1
    bne 2f
    // Preserve LCD reset high only for the preloaded public result.
    ldr r1, =0x02002000
2:  str r1, [r0, #24]
    str r1, [r0, #36]
    ldr r0, =0x40014064
    movs r1, #5
    str r1, [r0]
    str r1, [r0, #8]
    str r1, [r0, #104]
    clear_ram
    dsb
.global offline_readback
offline_readback:
    scan_ram
    bne offline_stop
    cmp r7, #1
    bne 4f
    // Only a successful native drill and an all-zero scan enable both lights.
    ldr r0, =0xd0000000
    ldr r1, =0x02002000
    str r1, [r0, #20]
4:  movs r2, #0
    movs r0, #0
    movs r1, #0
    movs r3, #0
    movs r4, #0
    movs r5, #0
    movs r6, #0
    movs r7, #0
    mov r8, r0
    mov r9, r0
    mov r10, r0
    mov r11, r0
    mov r12, r0
    mov lr, r0
    dsb
.global offline_halted
offline_halted:
    wfi
    b offline_halted
