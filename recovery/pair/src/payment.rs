//! Only the dynamic simulator takes a disposable wallet in emulated SRAM.
#[cfg(feature = "dynamic")]
#[path = "../../payment/input.rs"]
mod input;
use super::*;
#[cfg(not(feature = "dynamic"))]
use bonsai_review::pczt::LIMIT;
use bonsai_review::{
    builder::{Chain, Payment, Unsigned, FEE},
    commitment,
    pczt::check_request,
};
#[cfg(feature = "dynamic")]
use bonsai_review::{
    builder::{Extra, MAX_INPUTS},
    pczt::{sweep_request, SWEEP_LIMIT as LIMIT},
};
use zpq_blake2_160::{verify, SIGNATURE_BYTES};

#[cfg(not(feature = "dynamic"))]
const PK: [u8; 40] = [
    89, 175, 253, 90, 96, 23, 4, 13, 231, 138, 255, 187, 191, 191, 15, 166, 231, 227, 72, 179, 61,
    103, 76, 229, 42, 197, 209, 188, 95, 117, 163, 218, 244, 43, 141, 202, 202, 119, 99, 230,
];
#[cfg(not(feature = "dynamic"))]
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
static mut simulation_intent: [u8; 274] = [0; 274];

#[cfg(feature = "dynamic")]
#[no_mangle]
static mut simulation_identity: [u8; 72] = [0; 72];

#[cfg(feature = "dynamic")]
#[no_mangle]
static mut simulation_seed: [u8; 32] = [0; 32];

#[cfg(feature = "dynamic")]
fn matches_seed(seed: &[u8; 32], fp: &[u8; 32]) -> bool {
    use blake2::{
        digest::core_api::{Buffer, UpdateCore, VariableOutputCore},
        Blake2bVarCore,
    };
    let mut hash = Blake2bVarCore::new_with_params(&[], b"Zcash_HD_Seed_FP", 0, 32);
    let mut buf = Buffer::<Blake2bVarCore>::default();
    buf.digest_blocks(&[32], |blocks| hash.update_blocks(blocks));
    buf.digest_blocks(seed, |blocks| hash.update_blocks(blocks));
    let mut out = [0; 64];
    hash.finalize_variable_core(&mut buf, (&mut out).into());
    out[..32] == *fp
}

fn checked(frame: &[u8], case: u32, pk: [u8; 40], fp: &[u8; 32]) -> Option<Unsigned> {
    let intent = Payment {
        prev_txid_wire: [0x22; 32],
        index: case,
        input: 100000,
        spent_commitment: commitment(&pk),
        external_zero_pk: pk,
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
        input::bind(bytes[36..112].try_into().ok()?, &mut chain, &mut intent)?;
        let count = bytes[112] as usize;
        if count != 0 {
            if case != 0 || !(2..=MAX_INPUTS).contains(&count) {
                return None;
            }
            let mut extra = [Extra::default(); MAX_INPUTS - 1];
            for (e, b) in extra.iter_mut().zip(bytes[114..].chunks_exact(40)) {
                e.txid = b[..32].try_into().ok()?;
                e.index = u32::from_le_bytes(b[32..36].try_into().ok()?);
                e.value = u32::from_le_bytes(b[36..].try_into().ok()?);
            }
            intent.max_fee = count as u64 * FEE;
            let (tx, expected) =
                sweep_request(chain, intent, fp, &extra[..count - 1], bytes[113] as usize)?;
            return (expected.bytes() == frame).then_some(tx);
        }
        if frame.len() > bonsai_review::pczt::LIMIT {
            return None;
        }
        if case != u32::from(intent.amount != intent.input.checked_sub(FEE)?) {
            return None;
        }
        (chain, intent)
    };
    check_request(frame, chain, intent, fp)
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
    #[cfg(feature = "dynamic")]
    let (pk, fp): ([u8; 40], [u8; 32]) = {
        let id = unsafe { core::ptr::addr_of!(simulation_identity).read_volatile() };
        (id[..40].try_into().unwrap(), id[40..].try_into().unwrap())
    };
    #[cfg(not(feature = "dynamic"))]
    let (pk, fp) = (PK, FP);
    let first = snapshot();
    let Some(tx) = checked(&first[..n], case, pk, &fp) else {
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
    let Some(confirmed) = checked(&second[..n], case, pk, &fp) else {
        return false;
    };
    if confirmed.prefix() != tx.prefix() || confirmed.review().pq_digest != r.pq_digest {
        return false;
    }
    unsafe { payment_phase(5) }
    #[cfg(feature = "dynamic")]
    let mut seed = unsafe {
        let ptr = core::ptr::addr_of_mut!(simulation_seed);
        let seed = ptr.read_volatile();
        ptr.write_volatile([0; 32]);
        seed
    };
    #[cfg(feature = "dynamic")]
    if seed == [0; 32] || !matches_seed(&seed, &fp) {
        return false;
    }
    #[cfg(not(feature = "dynamic"))]
    let mut seed = core::hint::black_box(core::array::from_fn(|i| i as u8));
    let (mut k, salt) = derivation::testnet_regular(&mut seed);
    let key = SigningKey::from_seed(KeyMode::Regular, &mut k, salt);
    if key.public_key() != pk {
        return false;
    }
    unsafe { payment_phase(6) }
    if key.sign_into(&r.pq_digest, b"ZcashT", out).is_err() {
        return false;
    }
    drop(key);
    unsafe { payment_phase(7) }
    verify(&pk, &r.pq_digest, b"ZcashT", out)
}
