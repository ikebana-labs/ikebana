// Public emulator input only. The host checks the chain before handing off these fields.
use bonsai_review::{
    builder::{Chain, Payment},
    commitment,
};

pub fn bind(bytes: &[u8; 76], chain: &mut Chain<'_>, p: &mut Payment) -> Option<()> {
    p.prev_txid_wire = bytes[..32].try_into().ok()?;
    p.index = u32::from_le_bytes(bytes[32..36].try_into().ok()?);
    p.input = u32::from_le_bytes(bytes[36..40].try_into().ok()?).into();
    chain.tip = u32::from_le_bytes(bytes[40..44].try_into().ok()?);
    p.spent_commitment = bytes[44..].try_into().ok()?;
    (p.index <= i32::MAX as u32 && p.spent_commitment == commitment(&p.external_zero_pk))
        .then_some(())
}
