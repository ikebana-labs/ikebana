// Instruction probe only. No boot vector or flash installer. The harness
// consumes only the public result at pair_result, then resumes the wipe.
.syntax unified
.cpu cortex-m0plus
.thumb
.section .text.start,"ax",%progbits
.global pair_start
.thumb_func
pair_start:
    bl recover
.global pair_result
pair_result:
    b offline_stop
.global probe_failed
.thumb_func
probe_failed:
    movs r0, #0
    b pair_result
