//! Independent verifier for public ARM examples.
#[path = "../src/lib.rs"]
mod host;
#[path = "../input.rs"]
mod input;
use anyhow::{ensure, Context, Result};
use bonsai_review::pczt::{check_request, request};
use host::derivation;
use std::io::{Read, Write};
use zip32::fingerprint::SeedFingerprint;
use zpq_blake2_160::{KeyMode, SigningKey, SIGNATURE_BYTES};

fn main() -> Result<()> {
    let args: Vec<_> = std::env::args().collect();
    let combined = args.len() == 6 && args[5] == "wallet-snapshot";
    let snapshot = combined || args.len() == 6 && args[5] == "snapshot";
    let disposable = combined || args.len() == 6 && args[5] == "disposable";
    ensure!(snapshot || disposable || matches!(args.len(), 3 | 5));
    let mut input = std::io::stdin().lock();
    let (pk, fp, reference_key) = if disposable {
        let mut pk = [0; 40];
        let mut fp = [0; 32];
        input.read_exact(&mut pk)?;
        input.read_exact(&mut fp)?;
        (pk, fp, None)
    } else {
        let mut seed = core::array::from_fn(|i| i as u8);
        let fp = SeedFingerprint::from_seed(&seed).unwrap().to_bytes();
        let (mut k, s) = derivation::testnet_regular(&mut seed);
        let key = SigningKey::from_seed(KeyMode::Regular, &mut k, s);
        (key.public_key(), fp, Some(key))
    };
    let mut intent = host::fixture(pk, [0x55; 40], args[2].parse()?)?;
    let mut chain = host::CHAIN;
    if snapshot {
        let mut bytes = [0; 76];
        input.read_exact(&mut bytes)?;
        input::bind(&bytes, &mut chain, &mut intent).context("wrong input owner or index")?;
    }
    if args.len() >= 5 {
        let address = host::address::Recipient::decode(&args[3])?;
        intent.recipient = address.select(
            false,
            chain
                .tip
                .checked_add(bonsai_review::builder::EXPIRY_DELTA)
                .context("tip")?,
            0,
        )?;
        ensure!(host::address::lookup(intent.recipient)? == args[3]);
        intent.amount = args[4].parse::<u32>()?.into();
        ensure!(
            (args[2] == "0")
                == (intent.amount.checked_add(bonsai_review::builder::FEE) == Some(intent.input))
        );
    }
    let frame = request(chain, intent, &fp).context("build")?;
    match args[1].as_str() {
        "identity" => {
            let mut out = std::io::stdout().lock();
            out.write_all(&pk)?;
            out.write_all(&fp)?;
        }
        "public" => std::io::stdout().write_all(&pk)?,
        "intent" => {
            let mut out = std::io::stdout().lock();
            out.write_all(&intent.recipient)?;
            out.write_all(&u32::try_from(intent.amount)?.to_le_bytes())?;
            out.write_all(&intent.prev_txid_wire)?;
            out.write_all(&intent.index.to_le_bytes())?;
            out.write_all(&u32::try_from(intent.input)?.to_le_bytes())?;
            out.write_all(&chain.tip.to_le_bytes())?;
            out.write_all(&intent.spent_commitment)?;
        }
        "frame" => {
            let mut out = std::io::stdout().lock();
            out.write_all(host::address::lookup(intent.recipient)?.as_bytes())?;
            out.write_all(frame.bytes())?;
        }
        "verify" | "transfer" => {
            let mut signature = [0; SIGNATURE_BYTES];

            input.read_exact(&mut signature)?;
            ensure!(input.read(&mut [0])? == 0);
            let reviewed = check_request(frame.bytes(), chain, intent, &fp).context("review")?;
            let wire = host::finalize(frame.bytes(), &reviewed, &signature, intent)?;
            if let Some(key) = reference_key {
                let reference = key
                    .sign(&reviewed.review().pq_digest, b"ZcashT")
                    .ok()
                    .context("reference signing")?;
                ensure!(signature == reference, "signature mismatch");
            }
            ensure!(
                wire.len()
                    == if reviewed.review().change == 0 {
                        8000
                    } else {
                        8042
                    }
            );
            if args[1] == "transfer" {
                ensure!(combined || (disposable && wire.len() == 8000));
                let mut out = std::io::stdout().lock();
                out.write_all(&reviewed.review().txid_wire)?;
                out.write_all(&wire)?;
                return Ok(());
            }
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
