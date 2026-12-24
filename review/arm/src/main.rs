//! Emulator only. This is a test entry, not firmware or a signing ABI.
#![no_main]
#![no_std]

use bonsai_review::{
    builder::{Chain, Payment, FEE},
    commitment,
    pczt::{check_request, LIMIT},
};

#[panic_handler]
fn panic(_: &core::panic::PanicInfo<'_>) -> ! {
    loop {
        core::hint::spin_loop();
    }
}

#[no_mangle]
pub extern "C" fn ikebana_review(
    input: &[u8; LIMIT + 1],
    len: usize,
    case: u32,
    output: &mut [u8; 32],
) -> u32 {
    let Some(frame) = input.get(..len) else {
        return 0;
    };
    let chain = Chain {
        network: "test",
        branch: 0x42e13092,
        tip: 4_799_900,
    };
    let pk = core::hint::black_box([0x33; 40]);
    let p = core::hint::black_box(Payment {
        prev_txid_wire: [0x22; 32],
        index: 2,
        input: 100000,
        spent_commitment: commitment(&pk),
        external_zero_pk: pk,
        recipient: [0x55; 32],
        amount: if case == 0 { 90000 } else { 50000 },
        max_fee: FEE,
    });
    match check_request(frame, chain, p, &[0x11; 32]) {
        Some(u) => {
            *output = u.review().pq_digest;
            u.prefix().len() as u32
        }
        None => 0,
    }
}
