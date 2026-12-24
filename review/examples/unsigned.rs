//! Synthetic offline demo. Accept no secrets, addresses or network input.
use bonsai_review::{
    builder::{build, Chain, Error, Payment},
    commitment,
};

fn main() -> Result<(), Error> {
    let chain = Chain {
        network: "test",
        branch: 0x42e13092,
        tip: 4_799_900,
    };
    let pk = [0x33; 40];
    for amount in [90_000, 50_000] {
        let tx = build(
            chain,
            Payment {
                prev_txid_wire: [0x22; 32],
                index: 2,
                input: 100_000,
                spent_commitment: commitment(&pk),
                external_zero_pk: pk,
                recipient: [0x55; 32],
                amount,
                max_fee: 10_000,
            },
        )?;
        let r = tx.review();
        println!(
            "Synthetic Testnet payment (zatoshis): recipient {}, fee {}, change {}",
            r.amount, r.fee, r.change
        );
        print!("Unsigned effecting prefix ({} bytes): ", tx.prefix().len());
        for b in tx.prefix() {
            print!("{b:02x}");
        }
        println!();
    }
    Ok(())
}
