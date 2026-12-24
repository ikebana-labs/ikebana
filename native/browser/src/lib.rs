// One worker and one instance per run. No external keys, messages or signing options.
#[path = "../../src/fixture.rs"]
mod fixture;
use fixture::{KEY, MESSAGE, SECRET, SEED};
use sha2::{Digest, Sha256};
use std::cell::{Cell, RefCell};
use zpq_blake2_160::{verify, KeyMode, SigningKey, SIGNATURE_BYTES};

thread_local! {
    static KEYPAIR: Cell<Option<SigningKey>> = const { Cell::new(None) };
    static SIGNATURE: RefCell<[u8; SIGNATURE_BYTES]> = const { RefCell::new([0; SIGNATURE_BYTES]) };
    static DIGEST: RefCell<[u8; 32]> = const { RefCell::new([0; 32]) };
}

#[no_mangle]
pub fn setup() -> bool {
    let mut secret = SECRET;
    let key = SigningKey::from_seed(KeyMode::Regular, &mut secret, SEED);
    if key.public_key() != KEY {
        return false;
    }
    KEYPAIR.set(Some(key));
    true
}

#[no_mangle]
pub fn sign() -> usize {
    let Some(key) = KEYPAIR.take() else { return 0 };
    let Ok(bytes) = key.sign(&MESSAGE, b"ZcashT") else { return 0 };
    SIGNATURE.with_borrow_mut(|out| *out = bytes);
    SIGNATURE_BYTES
}

#[no_mangle]
pub fn verify_signature() -> bool {
    SIGNATURE.with_borrow(|sig| verify(&KEY, &MESSAGE, b"ZcashT", sig))
}

// The worker checks these 32 bytes against the public known-answer hash.
#[no_mangle]
pub fn signature_hash() -> *const u8 {
    SIGNATURE.with_borrow(|sig| DIGEST.with_borrow_mut(|out| {
        *out = Sha256::digest(sig).into();
        out.as_ptr()
    }))
}

#[no_mangle]
pub fn signature_bytes() -> *const u8 {
    SIGNATURE.with_borrow(|sig| sig.as_ptr())
}
