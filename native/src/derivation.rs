//! Fixed Testnet/account 0/external 0/index 0/regular branch of draft ZIP 333.
//! The device never accepts a host-supplied origin or exports derived secrets.
use blake2::{Blake2bVarCore, digest::core_api::{Buffer, UpdateCore, VariableOutputCore}};
use zeroize::Zeroize;

fn hash(person: &[u8; 16], parts: &[&[u8]]) -> [u8; 64] {
    let mut core = Blake2bVarCore::new_with_params(&[], person, 0, 64);
    let mut buffer = Buffer::<Blake2bVarCore>::default();
    for part in parts {
        buffer.digest_blocks(part, |blocks| core.update_blocks(blocks));
    }
    let mut out = [0; 64];
    core.finalize_variable_core(&mut buffer, (&mut out).into());
    out
}

fn child(parent: &[u8; 64], index: u32, tail: &[u8]) -> [u8; 64] {
    // PRF^expand is unkeyed BLAKE2b with the secret prepended, not HMAC.
    hash(b"Zcash_ExpandSeed", &[&parent[32..], &[0xac], &parent[..32],
        &(index | 0x8000_0000).to_le_bytes(), tail])
}

pub fn testnet_regular(seed: &mut [u8; 32]) -> ([u8; 40], [u8; 20]) {
    let mut c = hash(b"ZIPRegistered_KD", &[&[25], b"Zcash PQ transparent keys", &[32], seed]);
    seed.zeroize();
    // RegKD adds 333'; then Testnet coin_type 1', account 0', scope 0'.
    for i in [333, 1, 0, 0] {
        let next = child(&c, i, &[]);
        c.zeroize();
        c = next;
    }
    // Full-width final derivation: lead 1, tag [scheme=1, mode=0].
    let mut final_value = child(&c, 0, &[1, 1, 0]);
    c.zeroize();
    let mut k = [0; 40];
    let mut s = [0; 20];
    k.copy_from_slice(&final_value[..40]);
    s.copy_from_slice(&final_value[40..60]);
    final_value.zeroize();
    (k, s)
}
