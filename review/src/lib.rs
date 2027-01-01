//! Offline ZIP 248 effecting prefix only. No keys, signing or transport.
#![no_std]
#![forbid(unsafe_code)]
pub mod builder;
pub mod pczt;
use blake2::{
    digest::core_api::{Buffer, UpdateCore, VariableOutputCore},
    Blake2bVarCore,
};

pub type Hash = [u8; 32];
pub const MIN_OUTPUT: u64 = 57;
const MAX: u64 = 21_000_000 * 100_000_000;
const HEADER: [u8; 12] = [7, 0, 0, 128, 0x20, 0xa3, 0x87, 0x87, 0x92, 0x30, 0xe1, 0x42];

/// Synthetic stand-in for independent Testnet chain data, locally derived
/// account 0/external 0/index 0 and approved payment intent. Never trust USB
/// to populate this structure. NU8 branch ID alone cannot identify the chain.
#[derive(Clone, Copy)]
pub struct TestnetCase {
    pub prev_txid_wire: Hash,
    pub index: u32,
    pub input: u64,
    pub spent_commitment: Hash,
    pub external_zero_pk: [u8; 40],
    pub recipient: Hash,
    pub amount: u64,
    pub fee: u64,
    pub expiry: u32,
}

#[derive(Debug, PartialEq)]
pub struct Review {
    pub recipient: Hash,
    pub amount: u64,
    pub fee: u64,
    pub change: u64,
    pub txid_wire: Hash,
    pub pq_digest: Hash,
}

fn hash(person: &[u8; 16], parts: &[&[u8]]) -> Hash {
    let mut core = Blake2bVarCore::new_with_params(&[], person, 0, 32);
    let mut buf = Buffer::<Blake2bVarCore>::default();
    for part in parts {
        buf.digest_blocks(part, |blocks| core.update_blocks(blocks));
    }
    let mut out = [0; 64];
    core.finalize_variable_core(&mut buf, (&mut out).into());
    out[..32].try_into().unwrap()
}

/// ZIP 273 single-key body, format 0 scheme 1.
pub fn commitment(pk: &[u8; 40]) -> Hash {
    hash(b"ZcashIP273Script", &[&[0x28], pk, &[0xba]])
}

fn coin(value: u64, commitment: Hash) -> [u8; 42] {
    let mut out = [0; 42];
    out[..8].copy_from_slice(&value.to_le_bytes());
    out[9] = 1;
    out[10..].copy_from_slice(&commitment);
    out
}

/// Accept only the exact canonical framing for one PQ input and one or two
/// PQ outputs. Every CompactSize in this subset is a single byte.
pub fn check(b: &[u8], c: &TestnetCase) -> Option<Review> {
    let change = c.input.checked_sub(c.amount)?.checked_sub(c.fee)?;
    if c.input > MAX
        || c.amount < MIN_OUTPUT
        || (change != 0 && change < MIN_OUTPUT)
        || c.fee == 0
        || c.index == u32::MAX
        || c.prev_txid_wire == [0; 32]
        || c.expiry == 0
        || c.expiry >= 500_000_000
        || c.recipient == c.spent_commitment
    {
        return None;
    }
    let n = if change == 0 { 1 } else { 2 };
    let len = 48 + 42 * n;
    // Check the entire length before any indexing. Reject even a trailing auth count.
    if b.len() != 41 + len
        || b[..12] != HEADER
        || b[12..16] != c.expiry.to_le_bytes()
        || b[16..19] != [2, 0, 0]
        || b[19..27] != c.fee.to_le_bytes()
        || b[27..29] != [5, 0]
        || b[29..37] != (-(c.fee as i64)).to_le_bytes()
        || b[37..41] != [1, 0, 0, len as u8]
    {
        return None;
    }
    let p = &b[41..];
    if p[..3] != [0, 0, 1]
        || p[3..35] != c.prev_txid_wire
        || p[35..39] != c.index.to_le_bytes()
        || p[39..43] != [255; 4]
        || p[43] != n as u8
        || p[44..86] != coin(c.amount, c.recipient)
        || (n == 2 && p[86..128] != coin(change, c.spent_commitment))
        || p[len - 4..] != [0; 4]
    {
        return None;
    }

    if commitment(&c.external_zero_pk) != c.spent_commitment {
        return None;
    }
    let (txid_wire, pq_digest) = digests(b, &coin(c.input, c.spent_commitment), 0);
    Some(Review {
        recipient: c.recipient,
        amount: c.amount,
        fee: c.fee,
        change,
        txid_wire,
        pq_digest,
    })
}

fn digests(b: &[u8], coins: &[u8], index: usize) -> (Hash, Hash) {
    let p = &b[41..];
    let len = p.len();
    let transparent = hash(
        b"ZTxIdTranspaH_v7",
        &[
            &hash(b"ZTxIdPrevoutHash", &[]),
            &hash(b"ZTxIdSequencHash", &[]),
            &hash(b"ZTxIdOutputsHash", &[]),
            &hash(b"ZTxIdPqTrnspHash", &[&p[2..len - 4]]),
            &p[len - 4..],
        ],
    );
    let txid_wire = hash(
        b"ZcashTxHash_\x92\x30\xe1\x42",
        &[
            &hash(b"ZTxIdHeadersH_v7", &[&b[..16]]),
            &hash(b"ZTxIdVPDeltaHash", &[&b[17..37]]),
            &hash(b"ZTxIdEffBnd_Hash", &[&[0, 0], &transparent]),
        ],
    );
    let spent = &coins[index * 42..][..42];
    let input = &p[3 + 40 * index..];
    let pq_digest = hash(
        b"ZcashSigHash_v7_",
        &[
            &[0],
            &txid_wire,
            &hash(b"ZTxTrAmountsHash", &[]),
            &hash(b"ZTxTrScriptsHash", &[]),
            &hash(b"ZTxPqSpentOutHsh", &[coins]),
            &[0, 0],
            b"ZTxPqSigContext_",
            &input[..36],
            spent,
            &input[36..40],
            &(index as u16).to_le_bytes(),
        ],
    );
    (txid_wire, pq_digest)
}
