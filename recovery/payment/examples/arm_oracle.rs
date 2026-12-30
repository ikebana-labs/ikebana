//! Independent host for the two fixed, publicly reproducible ARM examples.
#[path = "../src/lib.rs"]
mod host;
use anyhow::{ensure, Context, Result};
use bonsai_review::pczt::{check_request, request};
use host::derivation;
use std::io::{Read, Write};
use zip32::fingerprint::SeedFingerprint;
use zpq_blake2_160::{KeyMode, SigningKey, SIGNATURE_BYTES};

fn main() -> Result<()> {
    let args: Vec<_> = std::env::args().collect();
    ensure!(matches!(args.len(), 3 | 5));
    let mut seed = core::array::from_fn(|i| i as u8);
    let fp = SeedFingerprint::from_seed(&seed).unwrap().to_bytes();
    let (mut k, s) = derivation::testnet_regular(&mut seed);
    let key = SigningKey::from_seed(KeyMode::Regular, &mut k, s);
    let pk = key.public_key();
    let mut intent = host::fixture(pk, [0x55; 40], args[2].parse()?)?;
    if args.len() == 5 {
        let address = host::address::Recipient::decode(&args[3])?;
        intent.recipient = address.select(
            false,
            host::CHAIN.tip + bonsai_review::builder::EXPIRY_DELTA,
            0,
        )?;
        ensure!(host::address::lookup(intent.recipient)? == args[3]);
        intent.amount = args[4].parse()?;
        ensure!(
            (intent.index == 0) == (intent.amount == intent.input - bonsai_review::builder::FEE)
        );
    }
    let frame = request(host::CHAIN, intent, &fp).context("build")?;
    match args[1].as_str() {
        "recipient" => std::io::stdout().write_all(&intent.recipient)?,
        "frame" => {
            let mut out = std::io::stdout().lock();
            out.write_all(host::address::lookup(intent.recipient)?.as_bytes())?;
            out.write_all(frame.bytes())?;
        }
        "verify" => {
            let mut signature = [0; SIGNATURE_BYTES];
            let mut input = std::io::stdin().lock();
            input.read_exact(&mut signature)?;
            ensure!(input.read(&mut [0])? == 0);
            let reviewed =
                check_request(frame.bytes(), host::CHAIN, intent, &fp).context("review")?;
            let wire = host::finalize(frame.bytes(), &reviewed, &signature, intent)?;
            let reference = key
                .sign(&reviewed.review().pq_digest, b"ZcashT")
                .ok()
                .context("reference signing")?;
            ensure!(signature == reference, "signature mismatch");
            ensure!(wire.len() == if intent.index == 0 { 8000 } else { 8042 });
            println!(
                "Verified {} signature bytes and {} v7 bytes",
                signature.len(),
                wire.len()
            );
        }
        _ => anyhow::bail!("unknown operation"),
    }
    Ok(())
}
