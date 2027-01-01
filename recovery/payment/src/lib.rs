//! Host-only disposable wallets. No external transaction, digest or signature API.
#![deny(unsafe_op_in_unsafe_fn)]
#[path = "../../../host/src/address.rs"]
pub(crate) mod address;
#[path = "../../../native/src/derivation.rs"]
pub(crate) mod derivation;

use anyhow::{ensure, Context, Result};
use bonsai_review::{
    builder::{Chain, Payment, Unsigned, EXPIRY_DELTA, FEE},
    commitment,
    pczt::{check_request, request},
    Hash,
};
use pczt::{
    roles::{signer::Signer, spend_finalizer::SpendFinalizer, tx_extractor::TransactionExtractor},
    Pczt,
};
use zcash_primitives::transaction::Transaction;
use zcash_protocol::consensus::{NetworkType, TEST_NETWORK};
use zcash_transparent::bundle::pq::{
    bonsai, verification::BonsaiSignatureChecker, Commitment, Output, Scheme, SIGNING_CONTEXT,
};
use zip32::fingerprint::SeedFingerprint;
use zpq_blake2_160::{KeyMode, SigningKey, SIGNATURE_BYTES};

pub(crate) const CHAIN: Chain = Chain {
    network: "test",
    branch: 0x42e13092,
    tip: 4_799_900,
};
const VALUE: u64 = 100_000;
type Public = [u8; 40];

pub(crate) fn fixture(payer: Public, recipient: Public, case: u8) -> Result<Payment> {
    let (index, amount) = match case {
        0 => (0, 90_000),
        1 => (1, 50_000),
        _ => anyhow::bail!("unknown fixture"),
    };
    let text = address::lookup(commitment(&recipient))?;
    let decoded = address::Recipient::decode(&text)?;
    ensure!(decoded.canonical == text);
    Ok(Payment {
        prev_txid_wire: [0x22; 32],
        index,
        input: VALUE,
        spent_commitment: commitment(&payer),
        external_zero_pk: payer,
        recipient: decoded.select(false, CHAIN.tip + EXPIRY_DELTA, 0)?,
        amount,
        max_fee: FEE,
    })
}

// The simulated signer owns the snapshot, payment intent, key and fingerprint.
// No value from the incoming frame can override them.
fn authorize(
    frame: &[u8],
    intent: Payment,
    fp: Hash,
    key: &SigningKey,
    approve: impl FnOnce(&str) -> bool,
) -> Result<(Unsigned, [u8; SIGNATURE_BYTES])> {
    ensure!(key.public_key() == intent.external_zero_pk, "wrong owner");
    let unsigned = check_request(frame, CHAIN, intent, &fp).context("bad request")?;
    let r = unsigned.review();
    let text = format!(
        "Testnet v7\n{}\nInput {}\nSend {}\nFee {}\nChange {}\nExpiry {}",
        address::lookup(r.recipient)?,
        intent.input,
        r.amount,
        r.fee,
        r.change,
        CHAIN.tip + EXPIRY_DELTA
    );
    ensure!(approve(&text), "review declined");
    let signature = key
        .sign(&r.pq_digest, SIGNING_CONTEXT)
        .map_err(|_| anyhow::anyhow!("sign failed"))?;
    Ok((unsigned, signature))
}

pub(crate) fn upstream(frame: &[u8]) -> Result<Signer> {
    let parsed = Pczt::parse(frame).ok().context("PCZT parse")?;
    ensure!(parsed.clone().serialize().ok().as_deref() == Some(frame));
    Signer::new(parsed, NetworkType::Test)
        .ok()
        .context("PCZT signer")
}

pub(crate) fn finalize(
    frame: &[u8],
    reviewed: &Unsigned,
    signature: &[u8],
    intent: Payment,
) -> Result<Vec<u8>> {
    let mut host = upstream(frame)?;
    ensure!(host.pq_sighash(0).ok() == Some(reviewed.review().pq_digest));
    let sig = bonsai::Signature::from_bytes(signature)
        .ok()
        .context("signature length")?;
    host.append_pq_signature(0, sig)
        .ok()
        .context("invalid signature")?;
    extract(host, reviewed, &[(intent, reviewed.review().pq_digest)])
}

pub(crate) fn extract(
    host: Signer,
    reviewed: &Unsigned,
    coins: &[(Payment, Hash)],
) -> Result<Vec<u8>> {
    let signed = host
        .finish()
        .serialize()
        .ok()
        .context("signed PCZT encoding")?;
    let parsed = Pczt::parse(&signed).ok().context("signed PCZT parse")?;
    // Recreate the empty Sapling bundle binding state omitted by PCZT v3.
    let parsed = pczt::roles::io_finalizer::IoFinalizer::new(parsed)
        .finalize_io(rand::rng())
        .ok()
        .context("IO finalization")?;
    let finalized = SpendFinalizer::new(parsed)
        .finalize_spends()
        .ok()
        .context("spend finalization")?;
    let tx = TransactionExtractor::new(finalized)
        .extract(rand::rng())
        .ok()
        .context("extraction")?;
    let mut wire = Vec::new();
    tx.write(&mut wire).ok().context("encoding")?;
    validate_all(&wire, reviewed, coins)?;
    Ok(wire)
}

#[cfg(test)]
fn validate(bytes: &[u8], reviewed: &Unsigned, intent: Payment) -> Result<()> {
    validate_all(bytes, reviewed, &[(intent, reviewed.review().pq_digest)])
}

fn validate_all(bytes: &[u8], reviewed: &Unsigned, coins: &[(Payment, Hash)]) -> Result<()> {
    ensure!(bytes.starts_with(reviewed.prefix()), "changed effects");
    let mut rest = bytes;
    // The reviewed prefix pins expiry to the checked Testnet tip plus EXPIRY_DELTA.
    let expiry = u32::from_le_bytes(reviewed.prefix()[12..16].try_into()?);
    let height = expiry.checked_sub(EXPIRY_DELTA).context("expiry")? + 1;
    let tx = Transaction::read_and_validate_v7_at(&mut rest, &TEST_NETWORK, height.into())
        .ok()
        .context("invalid v7")?;
    ensure!(rest.is_empty() && tx.txid().as_ref() == &reviewed.review().txid_wire);
    let mut canonical = Vec::new();
    tx.write(&mut canonical).ok().context("round trip")?;
    ensure!(canonical == bytes);
    let inputs = tx
        .transparent_bundle()
        .context("missing bundle")?
        .pq_inputs();
    ensure!(inputs.len() == coins.len(), "wrong input count");
    for (input, (intent, digest)) in inputs.iter().zip(coins) {
        let coin = Output::new(
            intent.input,
            Scheme::BONSAI,
            Commitment::from_bytes(intent.spent_commitment),
        );
        let checker = BonsaiSignatureChecker::new(*digest, tx.lock_time(), input.sequence());
        coin.verify_spend(input.script_sig(), &checker)
            .ok()
            .context("wire signature")?;
    }
    Ok(())
}

fn run(
    seed: &mut Hash,
    payer: Public,
    recipient: Public,
    case: u8,
    approve: impl FnOnce(&str) -> bool,
) -> Result<usize> {
    let fp = SeedFingerprint::from_seed(seed)
        .context("fingerprint")?
        .to_bytes();
    let (mut secret, salt) = derivation::testnet_regular(seed);
    let key = SigningKey::from_seed(KeyMode::Regular, &mut secret, salt);
    let intent = fixture(payer, recipient, case)?;
    let frame = request(CHAIN, intent, &fp).context("build")?;
    let (reviewed, sig) = authorize(frame.bytes(), intent, fp, &key, approve)?;
    Ok(finalize(frame.bytes(), &reviewed, &sig, intent)?.len())
}

// In-process demo only. Callback sees the complete public review, returns
// exactly 1 for approval. No signed bytes, key or transaction leave this crate.
#[no_mangle]
pub extern "C" fn demo_payment(
    seed: &mut Hash,
    payer: &Public,
    recipient: &Public,
    case: u8,
    review: extern "C" fn(*const u8, usize) -> u8,
) -> usize {
    run(seed, *payer, *recipient, case, |s| {
        review(s.as_ptr(), s.len()) == 1
    })
    .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn setup() -> (SigningKey, Hash, Payment) {
        let mut seed = core::array::from_fn(|i| i as u8);
        let fp = SeedFingerprint::from_seed(&seed).unwrap().to_bytes();
        let (mut k, s) = derivation::testnet_regular(&mut seed);
        let key = SigningKey::from_seed(KeyMode::Regular, &mut k, s);
        let intent = fixture(key.public_key(), [0x55; 40], 1).unwrap();
        (key, fp, intent)
    }
    #[test]
    fn multi_input_sweep() {
        use bonsai_review::{
            builder::{Extra, MAX_INPUTS},
            pczt::sweep_request,
        };
        let (key, fp, mut p) = setup();
        let mut extra = vec![];
        if !bonsai_review::LABEL_OUTPUT.is_empty() {
            assert!(sweep_request(
                CHAIN,
                p,
                &fp,
                &[Extra {
                    txid: [0x42; 32],
                    index: 0,
                    value: 10000
                }],
                0
            )
            .is_none());
            return;
        }
        for n in 2..=MAX_INPUTS {
            extra.push(Extra {
                txid: [0x22; 32],
                index: n as u32,
                value: 25000,
            });
            p.max_fee = FEE * n as u64;
            p.amount = p.input + 25000 * (n - 1) as u64 - p.max_fee;
            let build = |i| sweep_request(CHAIN, p, &fp, &extra, i).unwrap();
            let (tx, frame) = build(0);
            let mut signer = upstream(frame.bytes()).unwrap();
            let mut coins = vec![];
            for i in 0..n {
                let digest = build(i).0.review().pq_digest;
                assert_eq!(signer.pq_sighash(i).unwrap(), digest);
                let sig = key.sign(&digest, SIGNING_CONTEXT).unwrap();
                signer
                    .append_pq_signature(i, bonsai::Signature::from_bytes(&sig).unwrap())
                    .unwrap();
                coins.push((
                    Payment {
                        input: if i == 0 { p.input } else { 25000 },
                        ..p
                    },
                    digest,
                ));
            }
            let wire = extract(signer, &tx, &coins).unwrap();
            assert_eq!(wire.len(), 8000 + (n - 1) * 7903);
            assert!(sweep_request(CHAIN, p, &fp, &extra, n).is_none());
            let mut bad = extra.clone();
            bad[0].index = p.index;
            assert!(sweep_request(CHAIN, p, &fp, &bad, 0).is_none());
            assert!(sweep_request(
                CHAIN,
                Payment {
                    amount: p.amount - 1,
                    ..p
                },
                &fp,
                &extra,
                0
            )
            .is_none());
        }
    }

    #[test]
    fn reject_before_approval() {
        let (key, fp, p) = setup();
        let frame = request(CHAIN, p, &fp).unwrap();
        let bytes = frame.bytes();
        let never = |_: &str| panic!("unvalidated request reached review");
        for i in 0..bytes.len() {
            let mut altered = bytes.to_vec();
            altered[i] ^= 1;
            assert!(authorize(&altered, p, fp, &key, never).is_err());
        }
        assert!(authorize(&bytes[1..], p, fp, &key, never).is_err());
        assert!(authorize(&[bytes, &[0]].concat(), p, fp, &key, never).is_err());
        assert!(authorize(bytes, p, [0; 32], &key, never).is_err());
        assert!(authorize(
            bytes,
            Payment {
                external_zero_pk: [1; 40],
                ..p
            },
            fp,
            &key,
            never
        )
        .is_err());
        assert!(authorize(
            bytes,
            Payment {
                max_fee: FEE - 1,
                ..p
            },
            fp,
            &key,
            never
        )
        .is_err());
        assert!(authorize(bytes, p, fp, &key, |_| false).is_err());
    }
    #[test]
    fn verify_and_reject_substitution() {
        let (key, fp, p) = setup();
        let frame = request(CHAIN, p, &fp).unwrap();
        let (reviewed, mut sig) = authorize(frame.bytes(), p, fp, &key, |_| true).unwrap();
        assert_eq!(sig.len(), 7812);
        let mut wire = finalize(frame.bytes(), &reviewed, &sig, p).unwrap();
        let other = request(
            CHAIN,
            Payment {
                amount: p.amount + 1,
                ..p
            },
            &fp,
        )
        .unwrap();
        assert!(finalize(other.bytes(), &reviewed, &sig, p).is_err());
        sig[200] ^= 1;
        assert!(finalize(frame.bytes(), &reviewed, &sig, p).is_err());
        assert!(validate(&[wire.as_slice(), &[0]].concat(), &reviewed, p).is_err());
        assert!(validate(&wire[1..], &reviewed, p).is_err());
        assert!(validate(
            &wire,
            &reviewed,
            Payment {
                spent_commitment: [0; 32],
                ..p
            }
        )
        .is_err());
        wire[85] ^= 1;
        assert!(validate(&wire, &reviewed, p).is_err());
        wire[85] ^= 1;
        wire[500] ^= 1;
        assert!(validate(&wire, &reviewed, p).is_err());
    }
}
