// A single-threaded, bounded dispatcher for independent claims.
// Feedback is a committed payment or a refusal. The caller supplies the clock.
pub const MAX: usize = 1000;
pub const SLOTS: usize = MAX * 4;

pub struct Router {
    paid: [bool; MAX],
    n: usize,
    remaining: usize,
    cursor: usize,
    retries: usize,
    limit: usize,
}

impl Router {
    pub fn new(n: usize, limit: usize) -> Self {
        assert!((1..=MAX).contains(&n) && limit <= SLOTS);
        Self {
            paid: [false; MAX],
            n,
            remaining: n,
            cursor: 0,
            retries: 0,
            limit,
        }
    }
    pub fn current(&self) -> Option<usize> {
        (self.remaining > 0).then_some(self.cursor)
    }
    pub fn record(&mut self, success: bool) {
        assert!(self.remaining > 0);
        if success {
            self.paid[self.cursor] = true;
            self.remaining -= 1;
            if self.remaining == 0 {
                return;
            }
        } else if self.retries < self.limit {
            self.retries += 1;
            return;
        }
        self.retries = 0;
        loop {
            self.cursor = (self.cursor + 1) % self.n;
            if !self.paid[self.cursor] {
                break;
            }
        }
    }
}
