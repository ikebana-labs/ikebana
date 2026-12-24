//! Independent PCZT parse and canonical round-trip. Host only, synthetic data.
use bonsai_review::{
    builder::{Chain, Payment, FEE},
    commitment,
    pczt::{check_request, request},
};
fn main() {
    let chain = Chain {
        network: "test",
        branch: 0x42e13092,
        tip: 4799900,
    };
    let pk = [0x33; 40];
    let fp = [0x11; 32];
    for amount in [90000, 50000] {
        let p = Payment {
            prev_txid_wire: [0x22; 32],
            index: 2,
            input: 100000,
            spent_commitment: commitment(&pk),
            external_zero_pk: pk,
            recipient: [0x55; 32],
            amount,
            max_fee: FEE,
        };
        let req = request(chain, p, &fp).unwrap();
        let bytes = req.bytes();
        if std::env::args().nth(1).as_deref() == Some("--vectors") {
            for b in bytes {
                print!("{b:02x}");
            }
            println!();
        }
        let parsed = pczt::Pczt::parse(bytes).expect("upstream parser");
        assert_eq!(parsed.clone().serialize().unwrap(), bytes);
        let u = check_request(bytes, chain, p, &fp).unwrap();
        let upstream =
            pczt::roles::signer::Signer::new(parsed, zcash_protocol::consensus::NetworkType::Test)
                .expect("upstream testnet review");
        assert_eq!(upstream.pq_sighash(0).unwrap(), u.review().pq_digest);
        println!("upstream variant 0 PQ digest matched");
        println!(
            "pczt 0.11.0 exact round trip: {} bytes -> v7 {} bytes, change {}",
            bytes.len(),
            u.prefix().len(),
            u.review().change
        );
    }
}
