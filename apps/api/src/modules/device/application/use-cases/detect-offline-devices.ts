import { ConcurrencyConflictError } from '../../../../shared/errors/concurrency-conflict-error.js';
import type { Clock, ConnectivityRepository, ConnectivitySettings } from '../ports.js';

const BATCH_SIZE = 500;

/**
 * Marks ONLINE devices that have been silent too long as OFFLINE (TIMEOUT).
 * Safe to run on several instances at once: the version check lets exactly
 * one of them save a given device; the others skip it.
 */
export class DetectOfflineDevices {
  constructor(
    private readonly connectivity: ConnectivityRepository,
    private readonly clock: Clock,
    private readonly settings: ConnectivitySettings,
  ) {}

  async execute(): Promise<{ markedOffline: number }> {
    const now = this.clock.now();
    const cutoff = new Date(now.getTime() - this.settings.offlineAfterMs);
    const silent = await this.connectivity.findOnlineSilentSince(cutoff, BATCH_SIZE);

    let markedOffline = 0;
    for (const device of silent) {
      device.timeOut(now, this.settings.offlineAfterMs);
      try {
        await this.connectivity.save(device);
        markedOffline++;
      } catch (error) {
        if (!(error instanceof ConcurrencyConflictError)) throw error;
      }
    }
    return { markedOffline };
  }
}
