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

.global offline_start
.thumb_func
offline_start:
    // RESETS atomic SET. USB, both UARTs, both I2Cs and DMA.
    ldr r0, =0x4000e000
    ldr r1, =0x01c0001c
    str r1, [r0]
    clear_ram
    bx lr

.global NMI_Handler, HardFault_Handler
.thumb_set NMI_Handler, offline_stop
.thumb_set HardFault_Handler, offline_stop
.global offline_stop
.thumb_func
offline_stop:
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
    ldr r0, =0x4000e000
    ldr r1, =0x01c2001c
    str r1, [r0]
    // SIO OUT_CLR and OE_SET for GP12, GP13 and GP25.
    ldr r0, =0xd0000000
    ldr r1, =0x02003000
    str r1, [r0, #24]
    str r1, [r0, #36]
    ldr r0, =0x40014064
    movs r1, #5
    str r1, [r0]
    str r1, [r0, #8]
    str r1, [r0, #104]
    clear_ram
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
