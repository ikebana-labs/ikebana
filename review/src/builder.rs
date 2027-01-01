//! Host-side offline construction of the ZIP 248 effecting prefix.
//! No authorization bytes, secret keys, network I/O or arbitrary fee override.
use super::{check, coin, commitment, Hash, Review, TestnetCase, HEADER, MAX, MIN_OUTPUT};

pub const NU8_HEIGHT: u32 = 4_726_000;
pub const EXPIRY_DELTA: u32 = 120;

// ZIP 317 revision 3. One 7,903-byte single-key PQ input costs ten
// actions. Even two 42-byte outputs cost only three, so inputs dominate.
pub const FEE: u64 = 7_903_u64.div_ceil(800) * 1_000;

/// Snapshot supplied independently of the payment. Cannot prove freshness or chain identity.
#[derive(Clone, Copy)]
pub struct Chain<'a> {
    pub network: &'a str,
    pub branch: u32,
    pub tip: u32,
}

#[derive(Clone, Copy)]
pub struct Payment {
    /// Previous transaction ID in wire order, not explorer display order.
    pub prev_txid_wire: Hash,
    pub index: u32,
    pub input: u64,
    pub spent_commitment: Hash,
    /// Issued external index 0 for the spending account. Caller must verify origin.
    pub external_zero_pk: [u8; 40],
    /// Already decoded Testnet format 0, scheme 1 recipient commitment.
    pub recipient: Hash,
    pub amount: u64,
    pub max_fee: u64,
}

#[derive(Debug, PartialEq, Eq)]
pub enum Error {
    Network,
    Expiry,
    InvalidInput,
    WrongKey,
    InvalidRecipient,
    FeeLimit,
    InsufficientFunds,
    DustChange,
    ReviewMismatch,
}

#[derive(Debug)]
pub struct Unsigned {
    bytes: [u8; 291],
    len: usize,
    review: Review,
}

impl Unsigned {
    pub fn prefix(&self) -> &[u8] {
        &self.bytes[..self.len]
    }

    pub fn review(&self) -> &Review {
        &self.review
    }
}

/// Construct a single-key payment. The fee cap never selects a higher fee.
/// All amounts are zatoshis. A nonzero remainder must be returned in full.
pub fn build(chain: Chain<'_>, payment: Payment) -> Result<Unsigned, Error> {
    build_with_fee(chain, payment, FEE)
}

fn build_with_fee(chain: Chain<'_>, payment: Payment, fee: u64) -> Result<Unsigned, Error> {
    if chain.network != "test" || chain.branch != 0x42e13092 || chain.tip < NU8_HEIGHT {
        return Err(Error::Network);
    }
    let expiry = chain
        .tip
        .checked_add(EXPIRY_DELTA)
        .filter(|h| *h < 500_000_000)
        .ok_or(Error::Expiry)?;
    if payment.max_fee < fee {
        return Err(Error::FeeLimit);
    }
    encode(&TestnetCase {
        prev_txid_wire: payment.prev_txid_wire,
        index: payment.index,
        input: payment.input,
        spent_commitment: payment.spent_commitment,
        external_zero_pk: payment.external_zero_pk,
        recipient: payment.recipient,
        amount: payment.amount,
        fee,
        expiry,
    })
}

fn encode(c: &TestnetCase) -> Result<Unsigned, Error> {
    if c.input > MAX || c.index == u32::MAX || c.prev_txid_wire == [0; 32] {
        return Err(Error::InvalidInput);
    }
    let origin = commitment(&c.external_zero_pk);
    if origin != c.spent_commitment {
        return Err(Error::WrongKey);
    }
    if c.amount < MIN_OUTPUT || c.recipient == origin || c.recipient == [0; 32] {
        return Err(Error::InvalidRecipient);
    }
    let change = c
        .input
        .checked_sub(c.amount)
        .and_then(|v| v.checked_sub(c.fee))
        .ok_or(Error::InsufficientFunds)?;
    if change != 0 && change < MIN_OUTPUT {
        return Err(Error::DustChange);
    }

    // One transparent bundle. Every length and count fits a one-byte CompactSize.
    let outputs = if change == 0 { 1 } else { 2 };
    let bundle_len = 48 + 42 * outputs + super::LABEL_OUTPUT.len() as u8;
    let len = 41 + usize::from(bundle_len);
    let mut bytes = [0; 291];
    let mut dst = &mut bytes[..len];
    let mut put = |part: &[u8]| {
        let (field, rest) = core::mem::take(&mut dst).split_at_mut(part.len());
        field.copy_from_slice(part);
        dst = rest;
    };
    put(&HEADER);
    put(&c.expiry.to_le_bytes());
    put(&[2, 0, 0]);
    put(&c.fee.to_le_bytes());
    put(&[5, 0]);
    put(&(-(c.fee as i64)).to_le_bytes());
    put(&[1, 0, 0, bundle_len]);
    put(&[0, u8::from(!super::LABEL_OUTPUT.is_empty())]);
    put(super::LABEL_OUTPUT);
    put(&[1]); // one PQ input
    put(&c.prev_txid_wire);
    put(&c.index.to_le_bytes());
    put(&u32::MAX.to_le_bytes());
    put(&[outputs]);
    put(&coin(c.amount, c.recipient));
    if change != 0 {
        put(&coin(change, origin));
    }
    put(&0u32.to_le_bytes()); // lock time
    debug_assert!(dst.is_empty());
    let review = check(&bytes[..len], c).ok_or(Error::ReviewMismatch)?;
    Ok(Unsigned { bytes, len, review })
}

// Five inputs keep the effecting bundle below the CompactSize boundary (250 bytes).
pub const MAX_INPUTS: usize = 5;

#[derive(Clone, Copy, Default)]
pub struct Extra {
    pub txid: Hash,
    pub index: u32,
    pub value: u32,
}

/// Same owner, one output and no change. Each digest binds every spent coin.
pub fn sweep(
    chain: Chain<'_>,
    mut p: Payment,
    extra: &[Extra],
    selected: usize,
) -> Result<Unsigned, Error> {
    if !super::LABEL_OUTPUT.is_empty()
        || extra.len() >= MAX_INPUTS
        || selected > extra.len()
        || p.input == 0
        || p.index > i32::MAX as u32
    {
        return Err(Error::InvalidInput);
    }
    let n = extra.len() + 1;
    let mut coins = [0; 42 * MAX_INPUTS];
    coins[..42].copy_from_slice(&coin(p.input, p.spent_commitment));
    for (i, e) in extra.iter().enumerate() {
        if e.value == 0
            || e.txid == [0; 32]
            || e.index > i32::MAX as u32
            || (e.txid, e.index) == (p.prev_txid_wire, p.index)
            || extra[..i]
                .iter()
                .any(|x| (x.txid, x.index) == (e.txid, e.index))
        {
            return Err(Error::InvalidInput);
        }
        p.input = p
            .input
            .checked_add(e.value as u64)
            .ok_or(Error::InvalidInput)?;
        coins[42 * (i + 1)..][..42].copy_from_slice(&coin(e.value.into(), p.spent_commitment));
    }
    let fee = FEE * n as u64;
    if p.input > u32::MAX as u64 || p.input.checked_sub(fee) != Some(p.amount) {
        return Err(Error::InsufficientFunds);
    }
    let mut tx = build_with_fee(chain, p, fee)?;
    let b = &mut tx.bytes;
    let offset = 40 * extra.len();
    b.copy_within(84..tx.len, 84 + offset);
    tx.len += offset;
    b[40] += offset as u8;
    b[43] = n as u8;
    for (input, e) in b[84..].chunks_exact_mut(40).zip(extra) {
        input[..32].copy_from_slice(&e.txid);
        input[32..36].copy_from_slice(&e.index.to_le_bytes());
        input[36..].fill(255);
    }
    (tx.review.txid_wire, tx.review.pq_digest) =
        super::digests(&b[..tx.len], &coins[..42 * n], selected);
    Ok(tx)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reconstruct_mined_testnet_prefix_without_adopting_historical_fee() {
        let b = include_bytes!("../../fixtures/nu8-testnet/candidate.bin");
        let spent = include_bytes!("../../fixtures/nu8-testnet/spent.bin");
        let mut prev = [0; 32];
        for (i, byte) in "2eb05529db9d84762662c0d8b6473b1b0def9569302e447c689c8768c3b4cb8f"
            .as_bytes()
            .chunks_exact(2)
            .enumerate()
        {
            prev[31 - i] = u8::from_str_radix(core::str::from_utf8(byte).unwrap(), 16).unwrap();
        }
        let historical = TestnetCase {
            prev_txid_wire: prev,
            index: 0,
            input: u64::from_le_bytes(spent[..8].try_into().unwrap()),
            spent_commitment: spent[8..].try_into().unwrap(),
            external_zero_pk: b[7959..7999].try_into().unwrap(),
            recipient: b[95..127].try_into().unwrap(),
            amount: 25_246_666,
            fee: 250_000,
            expiry: 4_727_760,
        };
        let tx = encode(&historical).unwrap();
        if cfg!(feature = "dev-label") {
            assert!(check(&b[..131], &historical).is_none());
        } else {
            assert_eq!(tx.prefix(), &b[..131]);
        }
    }
}
