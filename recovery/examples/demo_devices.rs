//! In-process adapter for the disposable Python emulators. No device I/O.
#![deny(unsafe_op_in_unsafe_fn)]

#[path = "../../host/src/address.rs"]
mod address;
#[path = "../../native/src/derivation.rs"]
mod derivation;
#[allow(dead_code)]
#[path = "../src/migration.rs"]
mod migration;

use bonsai_review::commitment;
use zpq_blake2_160::{KeyMode, SigningKey};

// The test harness supplies disjoint, fixed-size buffers. Derivation consumes
// the mutable 32-byte demo seed. Only public data returns to the harness.
#[no_mangle]
pub extern "C" fn demo_identity(
    seed: &mut [u8; 32],
    public: &mut [u8; 40],
    address: &mut [u8; 128],
) -> usize {
    let (mut k, salt) = derivation::testnet_regular(seed);
    *public = SigningKey::from_seed(KeyMode::Regular, &mut k, salt).public_key();
    let Ok(text) = address::lookup(commitment(public)) else {
        return 0;
    };
    let Some(dst) = address.get_mut(..text.len()) else {
        return 0;
    };
    dst.copy_from_slice(text.as_bytes());
    text.len()
}

#[no_mangle]
pub extern "C" fn demo_sweep(
    old: &[u8; 40],
    replacement: &[u8; 40],
    address: &mut [u8; 128],
    digest: &mut [u8; 32],
) -> usize {
    let Ok((text, hash)) = migration::between(*old, *replacement) else {
        return 0;
    };
    let Some(dst) = address.get_mut(..text.len()) else {
        return 0;
    };
    dst.copy_from_slice(text.as_bytes());
    *digest = hash;
    text.len()
}
