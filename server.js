import { createStandaloneBackend, initBackendStorage } from './app.js';
import { env } from './config/env.js';

async function start() {
  await initBackendStorage();
  const { httpServer } = createStandaloneBackend();

  httpServer.listen(env.port, '0.0.0.0', () => {
    console.log(`Sahulat standalone backend listening on http://localhost:${env.port}`);
  });
}

start().catch((err) => {
  console.error('Failed to start Sahulat standalone backend:', err);
  process.exit(1);
});
