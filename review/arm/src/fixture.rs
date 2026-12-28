use bonsai_review::{
    builder::{Chain, Payment, Unsigned, FEE},
    commitment,
    pczt::check_request,
};

#[panic_handler]
fn panic(_: &core::panic::PanicInfo<'_>) -> ! {
    loop {
        core::hint::spin_loop();
    }
}

pub fn checked(frame: &[u8], case: u32) -> Option<Unsigned> {
    if case > 1 {
        return None;
    }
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
    check_request(frame, chain, p, &[0x11; 32])
}
