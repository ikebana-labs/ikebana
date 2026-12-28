//! Display adapter for the two public fixtures in the Wedgie emulator.
#![no_std]
#[path = "../src/fixture.rs"]
mod fixture;

use bonsai_review::pczt::LIMIT;

// C supplies separate fixed-size input and output buffers. The only output
// is a recipient commitment, three bounded amounts and the expiry height.
// Fail the build if the PCZT limit changes without updating the C buffer.
const _: () = assert!(LIMIT == 384);
#[no_mangle]
pub extern "C" fn review_display(
    input: &[u8; LIMIT],
    len: usize,
    case: u32,
    out: &mut [u8; 48],
) -> u32 {
    let Some(tx) = input.get(..len).and_then(|b| fixture::checked(b, case)) else {
        return 0;
    };
    let r = tx.review();
    out[..32].copy_from_slice(&r.recipient);
    for (dst, amount) in out[32..44]
        .chunks_exact_mut(4)
        .zip([r.amount, r.fee, r.change])
    {
        let Ok(value) = u32::try_from(amount) else {
            return 0;
        };
        dst.copy_from_slice(&value.to_le_bytes());
    }
    out[44..].copy_from_slice(&tx.prefix()[12..16]);
    1
}
