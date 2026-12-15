#![no_std]
mod router;
use router::{Router, MAX, SLOTS};

#[panic_handler]
fn panic(_: &core::panic::PanicInfo) -> ! {
    core::arch::wasm32::unreachable()
}

// The browser supplies one eligibility byte per recipient. No imports,
// allocator or shared memory. A result index is zero-based.
static mut BLOCKED: [u8; MAX] = [0; MAX];
static mut ORDER: [u16; SLOTS] = [0; SLOTS];

#[no_mangle]
pub extern "C" fn blocked_ptr() -> *mut u8 {
    core::ptr::addr_of_mut!(BLOCKED).cast()
}
#[no_mangle]
pub extern "C" fn order_ptr() -> *const u16 {
    core::ptr::addr_of!(ORDER).cast()
}
#[no_mangle]
pub extern "C" fn route(count: usize, attempts: usize, limit: usize) -> usize {
    assert!((1..=SLOTS).contains(&attempts));
    let mut policy = Router::new(count, limit);
    for slot in 0..attempts {
        let Some(i) = policy.current() else {
            return slot;
        };
        // SAFETY: synchronous wasm32 call with unshared memory and no imports.
        // Indices are bounded by Router::new and the attempt limit above.
        unsafe {
            ORDER[slot] = i as u16;
            policy.record(BLOCKED[i] == 0);
        }
    }
    attempts
}
