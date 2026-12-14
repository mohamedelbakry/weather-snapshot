import { refreshAll } from './refresh.js';

/**
 * Run refreshAll on an interval. A slow run never overlaps the next one:
 * if a refresh is still in flight, the tick is skipped.
 */
export function startPoller(db, cities, { intervalMs, logger = console, options = {} }) {
  let running = false;

  const tick = async () => {
    if (running) {
      logger.warn('previous refresh still running, skipping this tick');
      return;
    }
    running = true;
    try {
      const result = await refreshAll(db, cities, options);
      logger.log(
        `refresh run ${result.run_id}: ${result.cities_ok} ok, ${result.cities_failed} failed`,
      );
      for (const error of result.errors) logger.warn(error);
    } catch (err) {
      logger.error('refresh crashed', err);
    } finally {
      running = false;
    }
  };

  const timer = setInterval(tick, intervalMs);
  timer.unref();
  return { stop: () => clearInterval(timer), tick };
}
