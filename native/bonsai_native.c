#include <stddef.h>
#include <stdint.h>
#include "py/dynruntime.h"
#include "arena.h"

extern int bonsai_fixture_sign_timed(uint8_t *output);
extern int bonsai_demo_sign_timed(uint8_t *seed, uint8_t *public, uint8_t *output);
mp_obj_t stage_clock;
mp_obj_t stage_ticks[8];
mp_obj_t stage_progress;
mp_obj_t ui_poll;
int stage_ui_ok;
uint32_t ui_elapsed_us, phase_ui_us[3], current_stage, poll_counter, last_poll;

static uint32_t clock_us(void) {
    return (uint32_t)mp_obj_get_int(mp_call_function_n_kw(stage_clock, 0, 0, NULL));
}
static uint32_t elapsed(uint32_t after, uint32_t before) {
    return (after - before) & 0x3fffffff;
}
static int draw_ui(mp_obj_t fun, size_t argc, uint32_t stage, uint32_t previous_us) {
    if (fun == mp_const_none) return 1;
    // Catch UI exceptions in C: never let a Python longjmp cross a Rust frame.
    nlr_buf_t nlr;
    if (mp_fun_table.nlr_push(&nlr) == 0) {
        mp_obj_t args[2] = {mp_obj_new_int(stage), mp_obj_new_int(previous_us)};
        mp_obj_t ret = mp_call_function_n_kw(fun, argc, 0, args);
        mp_fun_table.nlr_pop();
        return ret != mp_const_false;
    }
    return 0;
}

// A device-only hook in the pinned reference's F hash. No crypto input is
// passed to it. Check the clock every 64 calls; repaint at most 20 times/s.
void bonsai_poll_ui(void) {
    if (stage_clock == 0 || stage_clock == mp_const_none) return;
    if (ui_poll == mp_const_none || !stage_ui_ok || (++poll_counter & 63)) return;
    uint32_t before = clock_us();
    if (elapsed(before, last_poll) < 50000) return;
    stage_ui_ok = draw_ui(ui_poll, 0, 0, 0);
    uint32_t after = clock_us();
    uint32_t cost = elapsed(after, before);
    ui_elapsed_us += cost;
    if (current_stage < 3) phase_ui_us[current_stage] += cost;
    last_poll = after;
}

void bonsai_mark_stage(uint32_t stage) {
    // Clock both sides of the view update so it is excluded from compute time.
    if (stage < 4) {
        uint32_t before = clock_us();
        stage_ticks[2 * stage] = mp_obj_new_int(before);
        // Match exercise_timed: end before this redraw, start after the
        // preceding redraw, and exclude all in-stage poll costs.
        uint32_t previous_us = 0;
        if (stage) {
            uint32_t start = mp_obj_get_int(stage_ticks[2 * stage - 1]);
            uint32_t interval = elapsed(before, start);
            uint32_t cost = phase_ui_us[stage - 1];
            if (interval < cost || interval >= 0x20000000) stage_ui_ok = 0;
            else previous_us = interval - cost;
        }
        if (stage_ui_ok) stage_ui_ok = draw_ui(stage_progress, 2, stage, previous_us);
        uint32_t after = clock_us();
        stage_ticks[2 * stage + 1] = mp_obj_new_int(after);
        ui_elapsed_us += elapsed(after, before);
        current_stage = stage;
        last_poll = after;
    }
}
static mp_obj_t fixture_inner(mp_obj_t signature, mp_obj_t arena, mp_obj_t progress,
                              mp_obj_t poll, bool timed, mp_obj_t seed, mp_obj_t public) {
    mp_buffer_info_t sig, work[BONSAI_POOL_COUNT];
    mp_get_buffer_raise(signature, &sig, MP_BUFFER_WRITE);
    size_t pools_n;
    mp_obj_t *pools;
    mp_obj_get_array(arena, &pools_n, &pools);
    if (pools_n != BONSAI_POOL_COUNT) mp_raise_ValueError(MP_ERROR_TEXT("Bonsai work pools"));
    const uint16_t sizes[BONSAI_POOL_COUNT] = {10240, 5120, 3072, 3072, 1280, 1280, 1280, 1280, 1024, 1024, 1024};
    if (sig.len != 7812) mp_raise_ValueError(MP_ERROR_TEXT("Bonsai signature size"));
    for (size_t i = 0; i < BONSAI_POOL_COUNT; ++i) {
        mp_get_buffer_raise(pools[i], &work[i], MP_BUFFER_WRITE);
        if (work[i].len != sizes[i]) mp_raise_ValueError(MP_ERROR_TEXT("Bonsai pool size"));
    }
    for (size_t i = 0; i < BONSAI_POOL_COUNT; ++i) for (size_t j = 0; j < i; ++j)
        if (!((uintptr_t)work[i].buf + work[i].len <= (uintptr_t)work[j].buf
              || (uintptr_t)work[j].buf + work[j].len <= (uintptr_t)work[i].buf))
            mp_raise_ValueError(MP_ERROR_TEXT("Overlapping Bonsai pools"));
    stage_clock = mp_load_attr(mp_import_name(MP_QSTR_time, mp_const_none,
                                            mp_obj_new_int(0)), MP_QSTR_ticks_us);
    stage_progress = progress;
    ui_poll = poll;
    stage_ui_ok = 1;
    ui_elapsed_us = poll_counter = current_stage = last_poll = 0;
    for (size_t i = 0; i < 3; ++i) phase_ui_us[i] = 0;
    for (size_t i = 0; i < 8; ++i) stage_ticks[i] = mp_obj_new_int(0);
    bonsai_arena_init(work[0].buf, work[0].len, work[1].buf, work[1].len);
    for (size_t i = 2; i < BONSAI_POOL_COUNT; ++i) {
        bonsai_pool_start[i] = (uintptr_t)work[i].buf;
        bonsai_pool_end[i] = (uintptr_t)work[i].buf + work[i].len;
    }
    int ok;
    if (seed != mp_const_none) {
        mp_buffer_info_t secret, pub;
        mp_get_buffer_raise(seed, &secret, MP_BUFFER_WRITE);
        mp_get_buffer_raise(public, &pub, MP_BUFFER_WRITE);
        if (secret.len != 32 || pub.len != 40)
            mp_raise_ValueError(MP_ERROR_TEXT("Bonsai demo key buffer size"));
        ok = bonsai_demo_sign_timed(secret.buf, pub.buf, sig.buf);
        for (size_t i = 0; i < secret.len; ++i) ((volatile uint8_t *)secret.buf)[i] = 0;
    } else {
        ok = bonsai_fixture_sign_timed(sig.buf);
    }
    uint32_t arena_used = bonsai_peak_bytes;
    ok = ok && bonsai_live_bytes == 0;
    for (size_t j = 0; j < BONSAI_POOL_COUNT; ++j) {
        for (size_t i = 0; i < work[j].len; ++i) ((volatile uint8_t *)work[j].buf)[i] = 0;
        bonsai_pool_start[j] = bonsai_pool_end[j] = 0;
    }
    for (size_t i = 0; i < 64; ++i) bonsai_allocations[i] = (BonsaiAllocation){0};
    stage_clock = mp_const_none;
    stage_progress = mp_const_none;
    ui_poll = mp_const_none;
    if (timed) {
        mp_obj_t result[15] = {mp_obj_new_int(ok), stage_ticks[0], stage_ticks[1],
            stage_ticks[2], stage_ticks[3], stage_ticks[4], stage_ticks[5],
            stage_ticks[6], stage_ticks[7], mp_obj_new_int(stage_ui_ok),
            mp_obj_new_int(ui_elapsed_us), mp_obj_new_int(phase_ui_us[0]),
            mp_obj_new_int(phase_ui_us[1]), mp_obj_new_int(phase_ui_us[2]),
            mp_obj_new_int(arena_used)};
        return mp_obj_new_tuple(15, result);
    }
    return mp_obj_new_int(ok);
}
static mp_obj_t fixture(mp_obj_t signature, mp_obj_t arena) {
    return fixture_inner(signature, arena, mp_const_none, mp_const_none, false, mp_const_none, mp_const_none);
}
static MP_DEFINE_CONST_FUN_OBJ_2(fixture_obj, fixture);
static mp_obj_t fixture_timed(size_t n_args, const mp_obj_t *args) {
    (void)n_args;
    return fixture_inner(args[0], args[1], args[2], args[3], true, mp_const_none, mp_const_none);
}
static MP_DEFINE_CONST_FUN_OBJ_VAR_BETWEEN(fixture_timed_obj, 4, 4, fixture_timed);

static mp_obj_t demo_timed(size_t n_args, const mp_obj_t *args) {
    (void)n_args;
    return fixture_inner(args[2], args[3], args[4], args[5], true, args[0], args[1]);
}
static MP_DEFINE_CONST_FUN_OBJ_VAR_BETWEEN(demo_timed_obj, 6, 6, demo_timed);

mp_obj_t mpy_init(mp_obj_fun_bc_t *self, size_t n_args, size_t n_kw, mp_obj_t *args) {
    MP_DYNRUNTIME_INIT_ENTRY
    mp_store_global(MP_QSTR_run_fixture, MP_OBJ_FROM_PTR(&fixture_obj));
    mp_store_global(MP_QSTR_run_fixture_timed, MP_OBJ_FROM_PTR(&fixture_timed_obj));
    mp_store_global(MP_QSTR_run_demo_timed, MP_OBJ_FROM_PTR(&demo_timed_obj));
    MP_DYNRUNTIME_INIT_EXIT
}

/* Rust panics abort, no caller is allowed to unwind through the native module. */
void __aeabi_unwind_cpp_pr0(void) { __builtin_trap(); }
void __aeabi_unwind_cpp_pr1(void) { __builtin_trap(); }
void __aeabi_unwind_cpp_pr2(void) { __builtin_trap(); }
