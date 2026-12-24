//! Only the public seed 00..1f is used here. Never run with device secrets.
#[path = "../src/derivation.rs"]
mod derivation;
fn hex(b: &[u8]) -> String { b.iter().map(|x| format!("{x:02x}")).collect() }
fn main() {
    let mut seed = core::array::from_fn(|i| i as u8);
    let (k, s) = derivation::testnet_regular(&mut seed);
    assert_eq!(seed, [0; 32]);
    let mut seed = core::array::from_fn(|i| i as u8);
    let mut pk = [0; 40];
    let mut sig = [0; 7812];
    assert!(wedgie_bonsai_native::run_demo_with_stages(&mut seed, &mut pk, &mut sig, |_| {}));
    assert_eq!(seed, [0; 32]);
    println!("{{\"public_test_seed\":\"{}\",\"k\":\"{}\",\"s\":\"{}\",\"public_key\":\"{}\",\"signature\":\"{}\"}}",
        hex(&(0..32u8).collect::<Vec<_>>()), hex(&k), hex(&s), hex(&pk), hex(&sig));
}
