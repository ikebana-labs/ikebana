ENTRY(pair_start)
SECTIONS {
  . = 0x10000000;
  .text : { *(.text .text.*) }
  .rodata : { *(.rodata .rodata.*) }
  . = 0x20002000;
  .data : { *(.data .data.*) }
  .bss (NOLOAD) : { *(.bss .bss.* COMMON) }
  /DISCARD/ : { *(.ARM.exidx*) *(.ARM.extab*) }
}
ASSERT(SIZEOF(.data) == 0 && . <= 0x20030000, "unexpected global data or stack overlap")
