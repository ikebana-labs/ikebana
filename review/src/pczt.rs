//! ZIP 374 v3 constrained profile. Validate by exact comparison with a
//! canonical request reconstructed from independently supplied facts.
//! No allocation, payment authorization, secret keys or transport.
use crate::{
    builder::{self, Chain, Payment, Unsigned},
    Hash,
};

pub const LIMIT: usize = 384;

pub const SWEEP_LIMIT: usize = 1280;

pub struct Request<const N: usize = LIMIT> {
    bytes: [u8; N],
    n: usize,
}
impl<const N: usize> Request<N> {
    pub fn bytes(&self) -> &[u8] {
        &self.bytes[..self.n]
    }

    fn put(&mut self, data: &[u8]) -> Option<()> {
        let end = self.n.checked_add(data.len())?;
        self.bytes.get_mut(self.n..end)?.copy_from_slice(data);
        self.n = end;
        Some(())
    }

    // Postcard unsigned integers wider than u8 use minimal unsigned LEB128.
    fn integer(&mut self, mut v: u64) -> Option<()> {
        while v >= 128 {
            self.put(&[(v as u8) | 128])?;
            v >>= 7;
        }
        self.put(&[v as u8])
    }

    fn coin(&mut self, value: u64, commitment: &Hash) -> Option<()> {
        self.integer(value)?;
        self.put(&[0, 1])?;
        self.put(commitment)
    }

    fn output(&mut self, value: u64, commitment: &Hash) -> Option<()> {
        self.coin(value, commitment)?;
        self.put(&[0; 4]) // no body, origins, address or proprietary data
    }
}

/// Build the unsigned request for the fixed ZIP 333 Testnet path. A caller
/// must supply a verified public key and the corresponding seed fingerprint.
pub fn request(chain: Chain<'_>, p: Payment, fingerprint: &Hash) -> Option<Request> {
    let unsigned = builder::build(chain, p).ok()?;
    canonical(&unsigned, chain, p, fingerprint, &[])
}

pub fn sweep_request(
    chain: Chain<'_>,
    p: Payment,
    fp: &Hash,
    extra: &[builder::Extra],
    selected: usize,
) -> Option<(Unsigned, Request<SWEEP_LIMIT>)> {
    let tx = builder::sweep(chain, p, extra, selected).ok()?;
    let frame = canonical(&tx, chain, p, fp, extra)?;
    Some((tx, frame))
}

fn canonical<const N: usize>(
    u: &Unsigned,
    chain: Chain<'_>,
    p: Payment,
    fp: &Hash,
    extra: &[builder::Extra],
) -> Option<Request<N>> {
    let mut r = Request {
        bytes: [0; N],
        n: 0,
    };
    r.put(b"PCZT\x03\0\0\0")?;
    r.integer(7)?;
    r.integer(0x8787a320)?;
    r.integer(chain.branch.into())?;
    r.put(&[0])?; // no fallback lock time
    r.integer(chain.tip.checked_add(builder::EXPIRY_DELTA)?.into())?;
    r.integer(u.review().fee)?;
    // ZIP 233 amount, Testnet coin type, immutable flags, empty map.
    r.put(&[0, 1, 0, 0])?;
    r.put(&[1, 0, u8::from(!crate::LABEL_OUTPUT.is_empty())])?;
    #[cfg(feature = "dev-label")]
    {
        r.integer(0)?;
        r.put(&crate::LABEL_OUTPUT[8..])?;
        r.put(&[0; 4])?; // no redeem script, origins, address or proprietary data
    }
    r.put(&[1 + extra.len() as u8])?;
    let inputs = core::iter::once((&p.prev_txid_wire, p.index, p.input))
        .chain(extra.iter().map(|e| (&e.txid, e.index, u64::from(e.value))));
    for (txid, index, value) in inputs {
        r.put(txid)?;
        r.integer(index.into())?;
        r.put(&[0; 4])?; // implicit final sequence, no required locks or input script
        r.coin(value, &p.spent_commitment)?;
        r.put(&[1, 42, 0x28])?;
        r.put(&p.external_zero_pk)?;
        r.put(&[0xba, 0, 1])?; // end body, no signatures, one origin
        r.put(&p.external_zero_pk)?;
        r.put(fp)?;
        r.integer(333)?;
        r.put(&[4, 1, 0, 0, 0, 1, 0, 0])?; // path, scheme, regular mode, empty map
    }
    let change = u.review().change;
    r.put(&[if change == 0 { 1 } else { 2 }])?;
    r.output(p.amount, &p.recipient)?;
    if change != 0 {
        r.output(change, &p.spent_commitment)?;
    }
    r.put(&[0; 3])?; // no Sapling, Orchard or Ironwood
    Some(r)
}

/// Reject the entire request on any discrepancy, including metadata. Never
/// obtain the expected payment, chain or fingerprint from the input bytes.
pub fn check_request(
    bytes: &[u8],
    chain: Chain<'_>,
    expected: Payment,
    fingerprint: &Hash,
) -> Option<Unsigned> {
    if bytes.len() > LIMIT {
        return None;
    }
    let unsigned = builder::build(chain, expected).ok()?;
    let canonical: Request = canonical(&unsigned, chain, expected, fingerprint, &[])?;
    (bytes == canonical.bytes()).then_some(unsigned)
}
