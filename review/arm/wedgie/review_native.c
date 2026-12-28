#include <stdint.h>
#include "py/dynruntime.h"

extern uint32_t review_display(const uint8_t *, size_t, uint32_t, uint8_t *);

static mp_obj_t check(mp_obj_t data, mp_obj_t which) {
    uint8_t input[384] = {0}, output[48];
    mp_buffer_info_t b;
    mp_int_t index = mp_obj_get_int(which);
    mp_get_buffer_raise(data, &b, MP_BUFFER_READ);
    if (index < 0 || index > 1 || b.len > sizeof(input)) return mp_const_none;
    for (size_t i = 0; i < b.len; i++) input[i] = ((const uint8_t *)b.buf)[i];
    if (!review_display(input, b.len, index, output)) return mp_const_none;
    return mp_obj_new_bytes(output, sizeof(output));
}
static MP_DEFINE_CONST_FUN_OBJ_2(check_obj, check);

mp_obj_t mpy_init(mp_obj_fun_bc_t *self, size_t n_args, size_t n_kw, mp_obj_t *args) {
    MP_DYNRUNTIME_INIT_ENTRY
    mp_store_global(MP_QSTR_check, MP_OBJ_FROM_PTR(&check_obj));
    MP_DYNRUNTIME_INIT_EXIT
}

void __aeabi_unwind_cpp_pr0(void) { __builtin_trap(); }
void __aeabi_unwind_cpp_pr1(void) { __builtin_trap(); }
void __aeabi_unwind_cpp_pr2(void) { __builtin_trap(); }
