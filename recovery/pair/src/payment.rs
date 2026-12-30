//! Published ZIP 333 test seed. Variable inputs only in the emulator.
#[cfg(feature = "dynamic")]
#[path = "../../payment/input.rs"]
mod input;
use super::*;
use bonsai_review::{
    builder::{Chain, Payment, Unsigned, FEE},
    commitment,
    pczt::{check_request, LIMIT},
};
use zpq_blake2_160::{verify, SIGNATURE_BYTES};

const PK: [u8; 40] = [
    89, 175, 253, 90, 96, 23, 4, 13, 231, 138, 255, 187, 191, 191, 15, 166, 231, 227, 72, 179, 61,
    103, 76, 229, 42, 197, 209, 188, 95, 117, 163, 218, 244, 43, 141, 202, 202, 119, 99, 230,
];
const FP: [u8; 32] = [
    222, 255, 96, 76, 36, 103, 16, 247, 23, 109, 234, 208, 42, 167, 70, 242, 253, 141, 83, 137,
    247, 7, 37, 86, 220, 181, 85, 253, 190, 94, 58, 227,
];
const CHAIN: Chain = Chain {
    network: "test",
    branch: 0x42e13092,
    tip: 4_799_900,
};
extern "C" {
    static payment_len: u32;
    static payment_case: u32;
    fn payment_phase(n: u32);
    fn payment_approve(address: *const u8, amount: u32, fee: u32, change: u32, expiry: u32)
        -> bool;
}
// The simulator supplies the expected payment separately from the USB stream.
#[cfg(feature = "dynamic")]
#[no_mangle]
static mut simulation_intent: [u8; 112] = [0; 112];

fn checked(frame: &[u8], case: u32) -> Option<Unsigned> {
    let intent = Payment {
        prev_txid_wire: [0x22; 32],
        index: case,
        input: 100000,
        spent_commitment: commitment(&PK),
        external_zero_pk: PK,
        recipient: commitment(&[0x55; 40]),
        amount: match case {
            0 => 90000,
            1 => 50000,
            _ => return None,
        },
        max_fee: FEE,
    };
    let chain = CHAIN;
    #[cfg(feature = "dynamic")]
    let (chain, intent) = {
        let mut chain = chain;
        let mut intent = intent;
        let bytes = unsafe { core::ptr::addr_of!(simulation_intent).read_volatile() };
        intent.recipient = bytes[..32].try_into().ok()?;
        intent.amount = u32::from_le_bytes(bytes[32..36].try_into().ok()?).into();
        input::bind(bytes[36..].try_into().ok()?, &mut chain, &mut intent)?;
        if case != u32::from(intent.amount != intent.input.checked_sub(FEE)?) {
            return None;
        }
        (chain, intent)
    };
    check_request(frame, chain, intent, &FP)
}

#[no_mangle]
extern "C" fn payment_run(
    frame: *const u8,
    n: usize,
    case: u32,
    out: &mut [u8; SIGNATURE_BYTES],
) -> bool {
    if n > LIMIT {
        return false;
    }
    // Separate snapshots across the physical UI wait. Never accept a digest.
    let snapshot =
        || -> [u8; LIMIT] { core::array::from_fn(|i| unsafe { frame.add(i).read_volatile() }) };
    let first = snapshot();
    let Some(tx) = checked(&first[..n], case) else {
        return false;
    };
    let r = tx.review();
    let pq = PqP2shReceiver::from_parts(PqScheme::BONSAI, r.recipient);
    let Ok(ua) = Address::try_from_items(Revision::R2, vec![Uitem::Data(Receiver::PqP2sh(pq))])
    else {
        return false;
    };
    let text = ua.encode(&NetworkType::Test);
    if text.len() != 95 || !text.starts_with("tutest1") {
        return false;
    }
    let expiry = u32::from_le_bytes(tx.prefix()[12..16].try_into().unwrap());
    if !unsafe {
        payment_approve(
            text.as_ptr(),
            r.amount as u32,
            r.fee as u32,
            r.change as u32,
            expiry,
        )
    } {
        return false;
    }
    drop(text);
    drop(ua);
    let second = snapshot();
    if first != second
        || unsafe { core::ptr::addr_of!(payment_len).read_volatile() } != n as u32
        || unsafe { core::ptr::addr_of!(payment_case).read_volatile() } != case
    {
        return false;
    }
    let Some(confirmed) = checked(&second[..n], case) else {
        return false;
    };
    if confirmed.prefix() != tx.prefix() || confirmed.review().pq_digest != r.pq_digest {
        return false;
    }
    unsafe { payment_phase(5) }
    let mut seed = core::hint::black_box(core::array::from_fn(|i| i as u8));
    let (mut k, salt) = derivation::testnet_regular(&mut seed);
    let key = SigningKey::from_seed(KeyMode::Regular, &mut k, salt);
    if key.public_key() != PK {
        return false;
    }
    unsafe { payment_phase(6) }
    if key.sign_into(&r.pq_digest, b"ZcashT", out).is_err() {
        return false;
    }
    drop(key);
    unsafe { payment_phase(7) }
    verify(&PK, &r.pq_digest, b"ZcashT", out)
}
