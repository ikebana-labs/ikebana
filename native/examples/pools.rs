//! Run real public-seed cryptography with the exact C bounded allocator on host.
use std::alloc::{GlobalAlloc, Layout, System};
use std::sync::atomic::{AtomicBool, Ordering::Relaxed};
static ACTIVE: AtomicBool = AtomicBool::new(false);
extern "C" {
    fn bonsai_test_reset();
    fn bonsai_test_live() -> usize;
    fn bonsai_test_peak() -> usize;
    fn bonsai_alloc(n: usize, alignment: usize) -> *mut u8;
    fn bonsai_dealloc(p: *mut u8, n: usize);
}
struct Pools;
unsafe impl GlobalAlloc for Pools {
    unsafe fn alloc(&self, l: Layout) -> *mut u8 {
        if ACTIVE.load(Relaxed) { unsafe { bonsai_alloc(l.size(), l.align()) } }
        else { unsafe { System.alloc(l) } }
    }
    unsafe fn dealloc(&self, p: *mut u8, l: Layout) {
        if ACTIVE.load(Relaxed) { unsafe { bonsai_dealloc(p, l.size()) } }
        else { unsafe { System.dealloc(p, l) } }
    }
}
#[global_allocator] static ALLOC: Pools = Pools;
fn main() {
    let mut sig = [0; 7812];
    for n in 0..4 {
        unsafe { bonsai_test_reset(); }
        ACTIVE.store(true, Relaxed);
        let ok = if n == 0 {
            wedgie_bonsai_native::run_fixture(&mut sig)
        } else {
            let mut seed = core::array::from_fn(|i| (i as u8).wrapping_add(31 * (n-1)));
            let mut pk = [0;40];
            wedgie_bonsai_native::run_demo_with_stages(&mut seed, &mut pk, &mut sig, |_|{})
        };
        ACTIVE.store(false, Relaxed);
        assert!(ok);
        assert_eq!(unsafe { bonsai_test_live() }, 0);
        println!("public host case {n}: verified, live=0, peak={}", unsafe { bonsai_test_peak() });
    }
}
