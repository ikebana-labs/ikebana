//! Public seed only; measure live allocation needs independently on the host.
use std::alloc::{GlobalAlloc,Layout,System};
use std::sync::atomic::{AtomicBool,AtomicUsize,Ordering::Relaxed};
static ACTIVE: AtomicBool=AtomicBool::new(false);
static LIVE: AtomicUsize=AtomicUsize::new(0);
static PEAK: AtomicUsize=AtomicUsize::new(0);
static LARGEST: AtomicUsize=AtomicUsize::new(0);
struct Measured;
unsafe impl GlobalAlloc for Measured {
    unsafe fn alloc(&self,l:Layout)->*mut u8 {
        let p=unsafe{System.alloc(l)};
        if !p.is_null() && ACTIVE.load(Relaxed) {
            let n=LIVE.fetch_add(l.size(),Relaxed)+l.size();
            PEAK.fetch_max(n,Relaxed);
            LARGEST.fetch_max(l.size(),Relaxed);
        }
        p
    }
    unsafe fn dealloc(&self,p:*mut u8,l:Layout) {
        if ACTIVE.load(Relaxed) { LIVE.fetch_sub(l.size(),Relaxed); }
        unsafe{System.dealloc(p,l)}
    }
}
#[global_allocator] static ALLOC:Measured=Measured;
fn main(){
    let mut seed=core::array::from_fn(|i|i as u8);
    let mut pk=[0;40];let mut sig=[0;7812];
    ACTIVE.store(true,Relaxed);
    let ok=wedgie_bonsai_native::run_demo_with_stages(&mut seed,&mut pk,&mut sig, |_|{});
    ACTIVE.store(false,Relaxed);
    assert!(ok);
    assert_eq!(LIVE.load(Relaxed),0);
    println!("public-seed host only: peak live={} largest={} remaining={}",PEAK.load(Relaxed),LARGEST.load(Relaxed),LIVE.load(Relaxed));
}
