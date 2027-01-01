#![forbid(unsafe_code)]
mod address;
mod chain;
use address::Recipient;
use anyhow::{bail, ensure, Context, Result};
use bonsai_review::{
    builder::{build, Chain, Payment, Unsigned, EXPIRY_DELTA, FEE},
    commitment, MIN_OUTPUT,
};
use chain::{display, now, verify, Outpoint, Snapshot};

const USAGE: &str = "usage: bonsai-host decode ADDRESS | check-empty PUBLIC_KEY_HEX OWN_ADDRESS | discover PUBLIC_KEY_HEX OWN_ADDRESS AMOUNT_ZAT | snapshot TXID INDEX PUBLIC_KEY_HEX | verify TXID INDEX PUBLIC_KEY_HEX | sweep-input TXID INDEX PUBLIC_KEY_HEX | submit-test|submit-sweep TXID INDEX PUBLIC_KEY_HEX ADDRESS JOURNAL | migration-receipt TXID NEW_KEY_HEX OLD_KEY_HEX AMOUNT | prepare TXID INDEX PUBLIC_KEY_HEX ADDRESS AMOUNT_ZAT MAX_FEE_ZAT [--allow-transparent]";

struct Request {
    recipient: Recipient,
    amount: u64,
    max_fee: u64,
    allow_transparent: bool,
}

impl Request {
    fn parse(fields: &[&str]) -> Result<Self> {
        let [text, amount, cap, flags @ ..] = fields else {
            bail!(USAGE)
        };
        ensure!(flags.is_empty() || flags == ["--allow-transparent"], USAGE);
        let recipient = Recipient::decode(text)?;
        let allow_transparent = !flags.is_empty();
        recipient.select(allow_transparent, 0, now()?)?;
        Ok(Self {
            recipient,
            amount: amount.parse()?,
            max_fee: cap.parse()?,
            allow_transparent,
        })
    }

    fn prepare(&self, pk: [u8; 40], s: &Snapshot) -> Result<Unsigned> {
        let recipient =
            self.recipient
                .select(self.allow_transparent, s.tip + EXPIRY_DELTA, now()?)?;
        let chain = Chain {
            network: "test",
            branch: 0x42e13092,
            tip: s.tip,
        };
        let payment = Payment {
            prev_txid_wire: s.point.wire,
            index: s.point.index,
            input: s.value,
            spent_commitment: s.commitment,
            external_zero_pk: pk,
            recipient,
            amount: self.amount,
            max_fee: self.max_fee,
        };
        build(chain, payment).map_err(|e| anyhow::anyhow!("builder rejected payment: {e:?}"))
    }
}

fn funding_target(amount: u32) -> Result<u64> {
    let send = u64::from(amount);
    ensure!(
        send >= MIN_OUTPUT && send + FEE <= u64::from(u32::MAX),
        "unsupported emulator amount"
    );
    Ok(send + FEE)
}

fn checked_id(
    request: &Request,
    pk: [u8; 40],
    s: &Snapshot,
    packet: &[u8],
    sweep: bool,
) -> Result<String> {
    ensure!(
        packet.len() == 32 + if sweep { 8000 } else { 8042 },
        "wrong packet length"
    );
    let (id, wire) = packet.split_at(32);
    let expiry = u32::from_le_bytes(wire[12..16].try_into()?);
    let signed_tip = expiry.checked_sub(EXPIRY_DELTA).context("expiry")?;
    ensure!(
        signed_tip >= s.mined && signed_tip <= s.tip && expiry > s.tip + 1,
        "stale payment"
    );
    let s = Snapshot {
        tip: signed_tip,
        ..*s
    };
    let tx = request.prepare(pk, &s)?;
    ensure!(
        (tx.review().change == 0) == sweep && wire.starts_with(tx.prefix()),
        "payment mismatch"
    );
    ensure!(id == tx.review().txid_wire, "txid mismatch");
    Ok(display(&tx.review().txid_wire))
}

fn check_receipt(paid: &Snapshot, empty: &chain::Discovery, amount: u64) -> Result<()> {
    ensure!(
        paid.value == amount && paid.tip == empty.tip && paid.tip_hash == empty.tip_hash,
        "migration amount or chain tip mismatch"
    );
    Ok(())
}

#[tokio::main(flavor = "current_thread")]
async fn main() -> Result<()> {
    let args: Vec<_> = std::env::args().skip(1).collect();
    let a: Vec<_> = args.iter().map(String::as_str).collect();
    if let [command @ ("discover" | "check-empty"), key, owner, fields @ ..] = a.as_slice() {
        let mut pk = [0; 40];
        hex::decode_to_slice(key, &mut pk)?;
        let expected = commitment(&pk);
        ensure!(
            address::lookup(expected)? == *owner,
            "wallet address mismatch"
        );
        if *command == "check-empty" && fields.is_empty() {
            chain::discover(chain::Search::Empty, expected).await?;
            println!("No confirmed or pending outputs reported.");
            return Ok(());
        }
        let ["discover", _, _, amount] = a.as_slice() else {
            bail!(USAGE)
        };
        let target = funding_target(amount.parse()?)?;
        let report = chain::discover(chain::Search::Funding(target), expected).await?;
        println!("Testnet tip {} {}", report.tip, display(&report.tip_hash));
        println!("Single-input target for {amount} plus {FEE} fee = {target} zatoshis");
        if let Some(s) = report.candidate {
            println!(
                "Verified candidate {}:{}  {} zatoshis, {} confirmations, {} change",
                display(&s.point.wire),
                s.point.index,
                s.value,
                s.tip - s.mined + 1,
                s.value - target
            );
        } else if report.listed.is_empty() {
            println!("No confirmed unspent outputs reported.");
        } else {
            println!(
                "{} listed outputs, none eligible for this single-input payment.",
                report.listed.len()
            );
        }
        return Ok(());
    }
    if let ["decode", text] = a.as_slice() {
        let r = Recipient::decode(text)?;
        println!("Testnet R2 {}\nPQ scheme {} commitment {}\nOrchard {} expiry height {:?} expiry time {:?}",
            r.canonical,r.pq.scheme().to_u8(),hex::encode(r.pq.commitment()),r.orchard,r.expiry_height,r.expiry_time);
        return Ok(());
    }
    if let ["migration-receipt", id, new, old, amount] = a.as_slice() {
        let mut dest = [0; 40];
        let mut source = [0; 40];
        hex::decode_to_slice(new, &mut dest)?;
        hex::decode_to_slice(old, &mut source)?;
        ensure!(dest != source, "same key");
        let (paid, empty) = tokio::try_join!(
            verify(Outpoint::parse(id, 0)?, commitment(&dest), false),
            chain::discover(chain::Search::Empty, commitment(&source))
        )?;
        check_receipt(&paid, &empty, amount.parse()?)?;
        println!("Confirmed {} {}", paid.mined, display(&paid.mined_hash));
        return Ok(());
    }
    let [command, txid, index, key, fields @ ..] = a.as_slice() else {
        bail!(USAGE)
    };
    let payment = match *command {
        "verify" | "snapshot" | "sweep-input" if fields.is_empty() => None,
        "submit-sweep" if fields.len() == 2 => None,
        "submit-test" if fields.len() == 2 => Some(Request::parse(&[fields[0], "12345", "10000"])?),
        "prepare" => Some(Request::parse(fields)?),
        _ => bail!(USAGE),
    };
    let point = Outpoint::parse(txid, index.parse()?)?;
    let mut pk = [0; 40];
    hex::decode_to_slice(key, &mut pk).context("expected a 40-byte public key")?;
    let sweep = matches!(*command, "submit-sweep" | "sweep-input");
    if matches!(*command, "submit-test" | "submit-sweep") {
        use std::io::{Read, Write};
        let mut packet = Vec::new();
        std::io::stdin().take(8075).read_to_end(&mut packet)?;
        // Signing takes longer than a block in the emulator. Retry only the read,
        // never the submission, when the two tips are temporarily out of sync.
        let mut snapshot = verify(point, commitment(&pk), sweep).await;
        for _ in 0..3 {
            if !snapshot.as_ref().is_err_and(|e| {
                let cause = e.root_cause().to_string();
                cause.starts_with("Testnet sources disagree")
                    || cause.starts_with("chain tip changed")
            }) {
                break;
            }
            tokio::time::sleep(std::time::Duration::from_secs(5)).await;
            snapshot = verify(point, commitment(&pk), sweep).await;
        }
        let s = snapshot?;
        let request = if sweep {
            let amount = s.value.checked_sub(FEE).context("insufficient funds")?;
            Request::parse(&[fields[0], &amount.to_string(), &FEE.to_string()])?
        } else {
            payment.context("payment")?
        };
        let id = checked_id(&request, pk, &s, &packet, sweep)?;
        // Record before the RPC. An ambiguous response must never trigger an automatic retry.
        let mut journal = std::fs::File::create_new(fields[1])?;
        writeln!(journal, "{id}")?;
        journal.sync_all()?;
        println!("Testnet transaction {id}");
        chain::submit(packet.split_off(32), &id).await?;
        println!("Submission acknowledged. Check for confirmation.");
        return Ok(());
    }
    let s = verify(point, commitment(&pk), sweep).await?;
    if matches!(*command, "snapshot" | "sweep-input") {
        println!("{}", s.emulator_record()?);
        return Ok(());
    }
    println!(
        "Testnet tip {} {}\nConfirmed {} {}",
        s.tip,
        display(&s.tip_hash),
        s.mined,
        display(&s.mined_hash)
    );
    println!("Unspent {}:{} ({} zatoshis, {} confirmations), no pending spend reported by either service",
        display(&point.wire),point.index,s.value,s.tip-s.mined+1);
    if let Some(request) = payment {
        let tx = request.prepare(pk, &s)?;
        let review = tx.review();
        println!(
            "Transparent Bonsai recipient {}",
            request.recipient.canonical
        );
        println!(
            "Amount {} fee {} change {} zatoshis\nUnsigned prefix {}",
            review.amount,
            review.fee,
            review.change,
            hex::encode(tx.prefix())
        );
    }
    Ok(())
}

#[test]
fn full_address_to_unsigned_oracle() {
    let addr = address::lookup([0x55; 32]).unwrap();
    let snap = Snapshot {
        point: Outpoint::parse(&"22".repeat(32), 2).unwrap(),
        commitment: commitment(&[0x33; 40]),
        tip: 4_799_900,
        tip_hash: [8; 32],
        mined: 4_790_000,
        mined_hash: [9; 32],
        value: 100_000,
    };

    let request = Request::parse(&[&addr, "12345", "10000"]).unwrap();
    let tx = request.prepare([0x33; 40], &snap).unwrap();
    let mut packet = tx.review().txid_wire.to_vec();
    packet.extend(tx.prefix());
    packet.resize(8074, 0);
    assert!(checked_id(&request, [0x33; 40], &snap, &packet, false).is_ok());
    for i in [0, 44, 76, 120, 170] {
        packet[i] ^= 1;
        assert!(checked_id(&request, [0x33; 40], &snap, &packet, false).is_err());
        packet[i] ^= 1;
    }
    assert!(checked_id(&request, [0x33; 40], &snap, &packet[..8073], false).is_err());

    let mut empty = chain::Discovery {
        tip: snap.tip,
        tip_hash: snap.tip_hash,
        listed: vec![],
        candidate: None,
    };
    assert!(check_receipt(&snap, &empty, snap.value).is_ok());
    assert!(check_receipt(&snap, &empty, snap.value - 1).is_err());
    empty.tip += 1;
    assert!(check_receipt(&snap, &empty, snap.value).is_err());
    empty.tip = snap.tip;
    empty.tip_hash[0] ^= 1;
    assert!(check_receipt(&snap, &empty, snap.value).is_err());

    let sweep = Request::parse(&[&addr, "90000", "10000"]).unwrap();
    let tx = sweep.prepare([0x33; 40], &snap).unwrap();
    let mut packet = tx.review().txid_wire.to_vec();
    packet.extend(tx.prefix());
    packet.resize(8032, 0);
    assert!(checked_id(&sweep, [0x33; 40], &snap, &packet, true).is_ok());
    assert!(checked_id(&request, [0x33; 40], &snap, &packet, true).is_err());
    assert!(checked_id(&sweep, [0x33; 40], &snap, &packet, false).is_err());
    packet[120] ^= 1;
    assert!(checked_id(&sweep, [0x33; 40], &snap, &packet, true).is_err());

    for (amount, line) in ["90000", "50000"]
        .into_iter()
        .zip(include_str!("../../review/vectors.txt").lines())
    {
        let request = Request::parse(&[&addr, amount, "10000"]).unwrap();
        assert!(request.prepare([0x34; 40], &snap).is_err());
        let tx = request.prepare([0x33; 40], &snap).unwrap();
        assert_eq!(
            hex::encode(tx.prefix()),
            line.split_whitespace().next().unwrap()
        );
    }
}
