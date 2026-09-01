// Tiny in-process background job runner.
//
// Why it exists: side effects (confirmation email / webhook) must run OFF the
// request path, with retries, and raise an alert if they ultimately fail –
// without ever blocking or failing the HTTP response that triggered them.
//
// This is deliberately in-memory (no Redis) to stay inside the $0 stack. For a
// real deployment you'd swap this module for BullMQ/pg-boss; the call site
// (`jobQueue.enqueue(...)`) would not change.

const DEFAULT_MAX_ATTEMPTS = 3;
const BASE_BACKOFF_MS = 250;

const queue = [];
let draining = false;
const stats = { enqueued: 0, succeeded: 0, failed: 0, retried: 0 };

function enqueue(name, run, { maxAttempts = DEFAULT_MAX_ATTEMPTS } = {}) {
  queue.push({ name, run, maxAttempts, attempt: 0 });
  stats.enqueued += 1;
  setImmediate(drain);
}

async function drain() {
  if (draining) return;
  draining = true;

  while (queue.length) {
    const job = queue.shift();
    job.attempt += 1;
    try {
      await job.run();
      stats.succeeded += 1;
    } catch (err) {
      if (job.attempt < job.maxAttempts) {
        stats.retried += 1;
        const delay = BASE_BACKOFF_MS * 2 ** (job.attempt - 1);
        console.warn(
          `[job] "${job.name}" attempt ${job.attempt}/${job.maxAttempts} failed: ${err.message} – retrying in ${delay}ms`
        );
        setTimeout(() => {
          queue.push(job);
          setImmediate(drain);
        }, delay);
      } else {
        stats.failed += 1;
        // Failure alert: a human/monitor needs to see this. Non-blocking:
        // the originating request already returned 2xx.
        console.error(
          `[job:ALERT] "${job.name}" permanently failed after ${job.attempt} attempts: ${err.message}`
        );
      }
    }
  }

  draining = false;
}

function getStats() {
  return { ...stats, pending: queue.length };
}

module.exports = { enqueue, getStats };
