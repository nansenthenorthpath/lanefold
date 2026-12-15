import { INestApplicationContext, Logger } from '@nestjs/common';
import { ShutdownState } from './shutdown-state';

const GRACE_MS = Number(process.env.SHUTDOWN_GRACE_MS ?? 2000);
const TIMEOUT_MS = Number(process.env.SHUTDOWN_TIMEOUT_MS ?? 30_000);

export function installGracefulShutdown(app: INestApplicationContext, name: string): void {
  const logger = new Logger(name);
  let started = false;

  const stop = async (signal: string): Promise<void> => {
    if (started) return;
    started = true;
    logger.log(`${signal} received: draining`);
    const forced = setTimeout(() => {
      logger.error(`Shutdown took longer than ${TIMEOUT_MS} ms, exiting`);
      process.exit(1);
    }, TIMEOUT_MS);
    forced.unref();
    app.get(ShutdownState, { strict: false }).begin();
    await new Promise((resolve) => setTimeout(resolve, GRACE_MS));
    await app.close();
    logger.log('Stopped cleanly');
    process.exit(0);
  };

  process.once('SIGTERM', () => void stop('SIGTERM'));
  process.once('SIGINT', () => void stop('SIGINT'));
}
