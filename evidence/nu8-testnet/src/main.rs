use bonsai_review::{check, TestnetCase};
fn main() {
    let b = include_bytes!("../candidate.bin");
    let o = include_bytes!("../spent.bin");
    // Specific public example only. Never use transaction data as approval intent.
    assert_eq!(
        &b[131..145],
        &[1, 0, 0, 0xfd, 0xb7, 0x1e, 1, 0, 0xfd, 0xb2, 0x1e, 0x4d, 0x84, 0x1e]
    );
    assert_eq!(&b[7957..7959], &[42, 40]);
    assert_eq!(b[7999], 0xba);
    let c = TestnetCase {
        prev_txid_wire: b[44..76].try_into().unwrap(),
        index: 0,
        input: u64::from_le_bytes(o[..8].try_into().unwrap()),
        spent_commitment: o[8..].try_into().unwrap(),
        external_zero_pk: b[7959..7999].try_into().unwrap(),
        recipient: b[95..127].try_into().unwrap(),
        amount: u64::from_le_bytes(b[85..93].try_into().unwrap()),
        fee: u64::from_le_bytes(b[19..27].try_into().unwrap()),
        expiry: u32::from_le_bytes(b[12..16].try_into().unwrap()),
    };
    let v = check(&b[..131], &c).unwrap();
    let id: String = v
        .txid_wire
        .iter()
        .rev()
        .map(|x| format!("{:02x}", x))
        .collect();
    assert_eq!(
        id,
        "5d79100801cc43041ed1b58991ec09f14b27850b50346a4519d83395cb112ed5"
    );
    println!("txid matches {}", id);
    assert!(zpq_blake2_160::verify(
        &c.external_zero_pk,
        &v.pq_digest,
        b"ZcashT",
        b[145..7957].try_into().unwrap()
    ));
    println!("Bonsai signature verified");
}
