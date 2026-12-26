/** Minutes to wait after each failed email before trying again. */
const RETRY_MINUTES = [5, 15, 60, 180, 360]

/** When to try again after the `attempt`th failure (1 is the first). */
export const retryAt = (attempt: number, now = Date.now()) =>
  new Date(now + RETRY_MINUTES[Math.min(Math.max(attempt, 1), RETRY_MINUTES.length) - 1] * 60e3).toISOString()
