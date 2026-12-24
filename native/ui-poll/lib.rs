#![no_std]

/// Device display opportunity, with no cryptographic inputs. The C hook does
/// nothing outside an active fixture and catches UI exceptions before returning.
pub fn poll() {
    extern "C" { fn bonsai_poll_ui(); }
    // SAFETY: no pointers or data cross this boundary, and C cannot unwind it.
    unsafe { bonsai_poll_ui() }
}
