//! Emulator only. This is a test entry, not firmware or a signing ABI.
#![no_main]
#![no_std]

mod fixture;
use bonsai_review::pczt::LIMIT;

#[no_mangle]
pub extern "C" fn ikebana_review(
    input: &[u8; LIMIT + 1],
    len: usize,
    case: u32,
    output: &mut [u8; 32],
) -> u32 {
    let Some(frame) = input.get(..len) else {
        return 0;
    };
    match fixture::checked(frame, case) {
        Some(u) => {
            *output = u.review().pq_digest;
            u.prefix().len() as u32
        }
        None => 0,
    }
}
