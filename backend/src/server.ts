import './bootstrap.js';
import { createServer } from 'node:http';
import { createApp } from './app.js';
import { attachPriceSocket, closePriceSocket } from './ws.js';
import { alertChannels, config } from './config.js';
import { log } from './log.js';
import { startAlertWatcher } from './services/alertWatcher.js';
import { closeAlertStore } from './services/alertsStore.js';

const app = createApp();
const server = createServer(app);
const wss = attachPriceSocket(server);
const stopAlerts = startAlertWatcher();

server.headersTimeout = 20_000;
server.keepAliveTimeout = 15_000;

server.listen(config.port, () => {
  log.info('backend listening', {
    port: config.port,
    env: config.env,
    ai: config.ai.enabled ? config.ai.model : 'disabled',
    alertChannels: alertChannels(),
  });
  console.log(`🪙 CryptoPulse backend: http://localhost:${config.port}/api/health`);
  console.log(`   WS: ws://localhost:${config.port}/ws`);
});

let shuttingDown = false;

async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  log.info('shutting down', { signal });

  stopAlerts();
  closePriceSocket(wss);
  wss.close();
  closeAlertStore();

  const force = setTimeout(() => {
    log.error('graceful shutdown timed out, forcing exit');
    process.exit(1);
  }, 10_000);
  force.unref();

  server.close((err) => {
    clearTimeout(force);
    if (err) {
      log.error('server close failed', { error: err.message });
      process.exit(1);
    }
    log.info('shutdown complete');
    process.exit(0);
  });
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));

process.on('unhandledRejection', (reason) => {
  log.error('unhandled rejection', {
    error: reason instanceof Error ? reason.message : String(reason),
  });
});

process.on('uncaughtException', (err) => {
  log.error('uncaught exception', { error: err.message, stack: err.stack });
  void shutdown('uncaughtException');
});
