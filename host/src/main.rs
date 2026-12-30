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

const USAGE: &str = "usage: bonsai-host decode ADDRESS | discover PUBLIC_KEY_HEX OWN_ADDRESS AMOUNT_ZAT | snapshot TXID INDEX PUBLIC_KEY_HEX | verify TXID INDEX PUBLIC_KEY_HEX | prepare TXID INDEX PUBLIC_KEY_HEX ADDRESS AMOUNT_ZAT MAX_FEE_ZAT [--allow-transparent]";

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

#[tokio::main(flavor = "current_thread")]
async fn main() -> Result<()> {
    let args: Vec<_> = std::env::args().skip(1).collect();
    let a: Vec<_> = args.iter().map(String::as_str).collect();
    if let ["discover", key, owner, amount] = a.as_slice() {
        let mut pk = [0; 40];
        hex::decode_to_slice(key, &mut pk)?;
        let expected = commitment(&pk);
        ensure!(
            address::lookup(expected)? == *owner,
            "wallet address mismatch"
        );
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
    let [command, txid, index, key, fields @ ..] = a.as_slice() else {
        bail!(USAGE)
    };
    let payment = match *command {
        "verify" | "snapshot" if fields.is_empty() => None,
        "prepare" => Some(Request::parse(fields)?),
        _ => bail!(USAGE),
    };
    let point = Outpoint::parse(txid, index.parse()?)?;
    let mut pk = [0; 40];
    hex::decode_to_slice(key, &mut pk).context("expected a 40-byte public key")?;
    let s = verify(point, commitment(&pk)).await?;
    if *command == "snapshot" {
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
