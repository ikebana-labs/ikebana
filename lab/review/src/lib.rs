//! Browser-only, synthetic prevout. Inputs are public data. No signer or network.
#[path = "../../../host/src/address.rs"]
mod address;
use bonsai_review::{
    builder::{Chain, Payment, EXPIRY_DELTA, FEE},
    commitment, pczt,
};
use std::cell::RefCell;
use std::fmt::Write;
thread_local! {
    static INPUT: RefCell<[u8; 4096]> = const {RefCell::new([0;4096])};
    static OUTPUT: RefCell<String> = const {RefCell::new(String::new())};
}
#[no_mangle]
pub extern "C" fn input() -> *mut u8 {
    INPUT.with(|x| x.borrow_mut().as_mut_ptr())
}
#[no_mangle]
pub extern "C" fn output() -> *const u8 {
    OUTPUT.with(|x| x.borrow().as_ptr())
}
fn review(
    text: &str,
    amount: u32,
    value: u32,
    tip: u32,
    now: u32,
    transparent: bool,
) -> anyhow::Result<String> {
    let (addr, raw) = text
        .split_once('\n')
        .ok_or_else(|| anyhow::anyhow!("Missing fields"))?;
    let expiry = tip
        .checked_add(EXPIRY_DELTA)
        .ok_or_else(|| anyhow::anyhow!("Invalid height"))?;
    let to = address::Recipient::decode(addr)?;
    let recipient = to.select(transparent, expiry, now.into())?;
    let chain = Chain {
        network: "test",
        branch: 0x42e13092,
        tip,
    };
    let pk = [0x33; 40];
    let payment = Payment {
        prev_txid_wire: [0x22; 32],
        index: 2,
        input: value.into(),
        spent_commitment: commitment(&pk),
        external_zero_pk: pk,
        recipient,
        amount: amount.into(),
        max_fee: FEE,
    };
    let fp = [0x11; 32];
    let unsigned =
        bonsai_review::builder::build(chain, payment).map_err(|e| anyhow::anyhow!("{e:?}"))?;
    let req = pczt::request(chain, payment, &fp)
        .ok_or_else(|| anyhow::anyhow!("Request outside profile"))?;
    let bytes = if raw.is_empty() {
        req.bytes().to_vec()
    } else {
        hex::decode(raw)?
    };
    anyhow::ensure!(bytes.len() <= pczt::LIMIT, "Request exceeds 384 bytes");
    let checked = pczt::check_request(&bytes, chain, payment, &fp)
        .ok_or_else(|| anyhow::anyhow!("Request does not match the expected payment"))?;
    anyhow::ensure!(unsigned.prefix() == checked.prefix(), "Review mismatch");
    let r = checked.review();
    let mut out = format!(
        "OK\n{}\n{}\n{}\n{}\n{}\n{}\n{}",
        to.canonical,
        r.fee,
        r.change,
        expiry,
        hex::encode(checked.prefix()),
        hex::encode(bytes),
        hex::encode(r.pq_digest)
    );
    out.push(char::from(10));
    for b in r.txid_wire.iter().rev() {
        write!(&mut out, "{b:02x}")?;
    }
    Ok(out)
}
#[no_mangle]
pub extern "C" fn run(
    n: usize,
    amount: u32,
    value: u32,
    tip: u32,
    now: u32,
    transparent: u32,
) -> usize {
    let result = if n == 0 {
        address::lookup([0x55; 32])
    } else {
        INPUT.with(|b| {
            let buf = b.borrow();
            let bytes = buf
                .get(..n)
                .ok_or_else(|| anyhow::anyhow!("Too many bytes"))?;
            review(
                std::str::from_utf8(bytes)?,
                amount,
                value,
                tip,
                now,
                transparent == 1,
            )
        })
    };
    OUTPUT.with(|s| {
        let mut out = s.borrow_mut();
        *out = result.unwrap_or_else(|e| format!("Error: {e}"));
        out.len()
    })
}
