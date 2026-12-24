use std::io::{self, Write};
fn main() {
    let mut sig = [0u8; 7812];
    let mut boundaries = Vec::new();
    assert!(wedgie_bonsai_native::run_fixture_with_stages(&mut sig, |s| boundaries.push(s)),
            "Bonsai verification failed");
    assert_eq!(boundaries, [0, 1, 2, 3], "stage boundaries must surround all three operations");
    io::stdout().lock().write_all(&sig).unwrap();
}
