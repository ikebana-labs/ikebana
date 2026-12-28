//! Emulator-only. Derive a public Testnet address directly on ARM.
#![no_std]
extern crate alloc;
use alloc::vec;
use core::alloc::{GlobalAlloc, Layout};
use zcash_address::unified::{
    Address, Encoding, PqP2shReceiver, PqScheme, Receiver, Revision, Uitem,
};
use zcash_protocol::consensus::NetworkType;
use zpq_blake2_160::{KeyMode, SigningKey};

#[path = "../../../native/src/derivation.rs"]
mod derivation;

struct Arena;
extern "C" {
    fn bonsai_alloc(size: usize, alignment: usize) -> *mut u8;
    fn bonsai_dealloc(ptr: *mut u8, size: usize);
    fn probe_failed() -> !;
}
unsafe impl GlobalAlloc for Arena {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        unsafe { bonsai_alloc(layout.size(), layout.align()) }
    }
    unsafe fn dealloc(&self, ptr: *mut u8, layout: Layout) {
        unsafe { bonsai_dealloc(ptr, layout.size()) }
    }
}
#[global_allocator]
static ALLOC: Arena = Arena;
#[panic_handler]
fn panic(_: &core::panic::PanicInfo<'_>) -> ! {
    unsafe { probe_failed() }
}

#[no_mangle]
extern "C" fn derive_address(seed: &mut [u8; 32], out: &mut [u8; 128]) -> usize {
    let (mut k, s) = derivation::testnet_regular(seed);
    let pk = SigningKey::from_seed(KeyMode::Regular, &mut k, s).public_key();
    let body = bonsai_review::commitment(&pk);
    let pq = PqP2shReceiver::from_parts(PqScheme::BONSAI, body);
    let Ok(ua) = Address::try_from_items(Revision::R2, vec![Uitem::Data(Receiver::PqP2sh(pq))])
    else {
        return 0;
    };
    let address = ua.encode(&NetworkType::Test);
    let n = address.len();
    if n > out.len() {
        return 0;
    }
    out[..n].copy_from_slice(address.as_bytes());
    n
}

#[cfg(feature = "payment")]
mod payment;
