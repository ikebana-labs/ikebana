#![cfg_attr(not(feature = "host"), no_std)]
mod fixture;
mod derivation;
use fixture::{KEY, MESSAGE, SECRET, SEED};
use zpq_blake2_160::{verify, KeyMode, SigningKey, SIGNATURE_BYTES};

/// Public demo challenge only; cannot produce a Zcash transaction signature.
pub fn run_demo_with_stages(seed: &mut [u8; 32], public: &mut [u8; 40],
    output: &mut [u8; SIGNATURE_BYTES], mut boundary: impl FnMut(u32)) -> bool {
    boundary(0);
    let (mut k, s) = derivation::testnet_regular(seed);
    let key = SigningKey::from_seed(KeyMode::Regular, &mut k, s);
    *public = key.public_key();
    boundary(1);
    let message = b"Wedgie Bonsai Lab: local demo key self-test v1";
    let context = b"BonsaiLabDemo";
    let signed = key.sign_into(message, context, output).is_ok();
    boundary(2);
    let verified = signed && verify(public, message, context, output);
    boundary(3);
    verified
}

// This is intentionally NOT a generic signer or a Zcash transaction parser.
// No external callers can provide a key or change the digest or domain.
pub fn run_fixture(output: &mut [u8; SIGNATURE_BYTES]) -> bool {
    run_fixture_with_stages(output, |_| {})
}

/// Boundaries around the actual work, without changing its inputs or randomness.
pub fn run_fixture_with_stages(
    output: &mut [u8; SIGNATURE_BYTES],
    mut boundary: impl FnMut(u32),
) -> bool {
    boundary(0);
    let mut secret = SECRET;
    let key = SigningKey::from_seed(KeyMode::Regular, &mut secret, SEED);
    if key.public_key() != KEY {
        return false;
    }
    boundary(1);
    let signed = key.sign_into(&MESSAGE, b"ZcashT", output).is_ok();
    boundary(2);
    let verified = signed && verify(&KEY, &MESSAGE, b"ZcashT", output);
    boundary(3);
    verified
}

#[cfg(all(feature = "device", not(feature = "host")))]
mod device {
    use core::alloc::{GlobalAlloc, Layout};
    use core::panic::PanicInfo;
    use zpq_blake2_160::SIGNATURE_BYTES;

    struct Alloc;
    extern "C" {
        fn bonsai_alloc(size: usize, alignment: usize) -> *mut u8;
        fn bonsai_dealloc(ptr: *mut u8, size: usize);
        fn bonsai_mark_stage(stage: u32);
    }
    unsafe impl GlobalAlloc for Alloc {
        unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
            unsafe { bonsai_alloc(layout.size(), layout.align()) }
        }
        unsafe fn dealloc(&self, ptr: *mut u8, layout: Layout) {
            unsafe { bonsai_dealloc(ptr, layout.size()) }
        }
    }
    #[global_allocator]
    static ALLOC: Alloc = Alloc;

    #[panic_handler]
    fn panic(_: &PanicInfo<'_>) -> ! {
        // Prototype-only; pin and ABI must be verified on a spare unit.
        loop { core::hint::spin_loop(); }
    }

    #[no_mangle]
    extern "C" fn bonsai_fixture_sign_timed(dst: &mut [u8; SIGNATURE_BYTES]) -> i32 {
        super::run_fixture_with_stages(dst, |stage| unsafe { bonsai_mark_stage(stage) }) as i32
    }

    #[no_mangle]
    extern "C" fn bonsai_demo_sign_timed(seed: &mut [u8; 32], public: &mut [u8; 40],
        dst: &mut [u8; SIGNATURE_BYTES]) -> i32 {
        super::run_demo_with_stages(seed, public, dst,
            |stage| unsafe { bonsai_mark_stage(stage) }) as i32
    }
}
