//! Offline rehearsal using exactly one synthetic output and public keys.
use super::{address, derivation};
use anyhow::{ensure, Context, Result};
use bonsai_review::{
    builder::{Chain, Payment, FEE},
    commitment,
    pczt::{check_request, request},
    Hash,
};
use zpq_blake2_160::{KeyMode, SigningKey};

const VALUE: u64 = 100_000;
const CHAIN: Chain = Chain {
    network: "test",
    branch: 0x42e13092,
    tip: 4_799_900,
};

fn replacement() -> [u8; 40] {
    // Distinct deterministic PUBLIC wallet, never fund this address.
    let mut seed = core::array::from_fn(|i| 255 - i as u8);
    let (mut key, salt) = derivation::testnet_regular(&mut seed);
    SigningKey::from_seed(KeyMode::Regular, &mut key, salt).public_key()
}

fn sweep(old: [u8; 40], destination: Hash, input: u64) -> Result<Payment> {
    ensure!(destination != commitment(&old), "same wallet");
    let amount = input.checked_sub(FEE).context("fee exceeds input")?;
    ensure!(amount > 0, "empty sweep");
    Ok(Payment {
        prev_txid_wire: [0x22; 32],
        index: 2,
        input,
        spent_commitment: commitment(&old),
        external_zero_pk: old,
        recipient: destination,
        amount,
        max_fee: FEE,
    })
}

pub fn rehearsal(old: [u8; 40]) -> Result<(String, Hash)> {
    between(old, replacement())
}

pub fn between(old: [u8; 40], new: [u8; 40]) -> Result<(String, Hash)> {
    let destination = commitment(&new);
    let text = address::lookup(destination)?;
    let decoded = address::Recipient::decode(&text)?;
    ensure!(
        decoded.canonical == text && decoded.select(false, 4_800_020, 0)? == destination,
        "wrong recipient"
    );
    let intent = sweep(old, destination, VALUE)?;
    // Placeholder for this synthetic PCZT only. No proof of key origin.
    let fingerprint = [0x11; 32];
    let frame = request(CHAIN, intent, &fingerprint).context("cannot build fixture")?;
    let checked = check_request(frame.bytes(), CHAIN, intent, &fingerprint)
        .context("migration review failed")?;
    let r = checked.review();
    ensure!(
        r.recipient == destination && r.amount == VALUE - FEE && r.fee == FEE && r.change == 0,
        "not a full sweep"
    );
    Ok((text, r.pq_digest))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reject_same_wallet_and_insufficient_value() {
        let old = [3; 40];
        assert!(sweep(old, commitment(&old), VALUE).is_err());
        for value in [0, FEE - 1, FEE] {
            assert!(sweep(old, [4; 32], value).is_err());
        }
    }

    #[test]
    fn reject_substitution_or_retained_change() {
        let intended = sweep([3; 40], [4; 32], VALUE).unwrap();
        for altered in [
            Payment {
                recipient: [5; 32],
                ..intended
            },
            Payment {
                amount: 50_000,
                ..intended
            },
            Payment {
                prev_txid_wire: [6; 32],
                ..intended
            },
        ] {
            let frame = request(CHAIN, altered, &[1; 32]).unwrap();
            assert!(check_request(frame.bytes(), CHAIN, intended, &[1; 32]).is_none());
        }
    }
}
