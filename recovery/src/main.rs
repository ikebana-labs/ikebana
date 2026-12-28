//! Offline verifier restricted to the public ZIP 333 Testnet fixture.
//! Unsigned synthetic migration only. No signature, device or network calls.
#![forbid(unsafe_code)]

#[path = "../../host/src/address.rs"]
mod address;
#[path = "../../native/src/derivation.rs"]
mod derivation;
mod migration;

use anyhow::{ensure, Result};
use std::io::{self, Read};
use zeroize::Zeroizing;
use zpq_blake2_160::{KeyMode, SigningKey};

// zcash-test-vectors 6a879331667069e13b206aef42d8713fc9011ecf,
// zip_0333.json: testnet, account/scope/index 0, scheme 1, mode 0.
const PUBLIC_KEY: &str =
    "59affd5a6017040de78affbbbfbf0fa6e7e348b33d674ce52ac5d1bc5f75a3daf42b8dcaca7763e6";
const RECEIVER: &str = "016ae42241229eec55adbbbad833c7fbd1fb71a817f43fb4da53b4f38231eb701f";

fn main() -> Result<()> {
    ensure!(std::env::args_os().len() == 1, "no arguments accepted");
    let mut seed = Zeroizing::new([0u8; 32]);
    let mut input = io::stdin().lock();
    input.read_exact(&mut *seed)?;
    ensure!(
        input.read(&mut [0])? == 0 && *seed == core::array::from_fn(|i| i as u8),
        "only the published Testnet fixture is accepted"
    );

    let (mut k, s) = derivation::testnet_regular(&mut seed);
    ensure!(*seed == [0; 32], "derivation did not clear its input");
    let pk = SigningKey::from_seed(KeyMode::Regular, &mut k, s).public_key();
    ensure!(hex::encode(pk) == PUBLIC_KEY, "unexpected public key");
    let body = bonsai_review::commitment(&pk);
    let text = address::lookup(body)?;
    let decoded = address::Recipient::decode(&text)?;
    let receiver = format!("{:02x}{}", decoded.pq.scheme().to_u8(), hex::encode(body));
    ensure!(receiver == RECEIVER, "unexpected ZIP 333 receiver");
    ensure!(
        decoded.canonical == text && decoded.select(false, 4_800_000, 0)? == body,
        "Testnet address mismatch"
    );
    let (destination, digest) = migration::rehearsal(pk)?;
    println!("{text}\n{destination}\n{}", hex::encode(digest));
    Ok(())
}
