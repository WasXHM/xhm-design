import './models/index.js';
import { createApp } from './app.js';
import { database } from './config/database.js';
import { env } from './config/env.js';
import { createPreviewApp } from './previewApp.js';
import { designTaskExecutor } from './services/designTasks.js';

try {
  await database.authenticate();
  const interruptedTasks = await designTaskExecutor.recoverInterruptedTasks();
  if (interruptedTasks > 0) console.warn(`Marked ${interruptedTasks} interrupted design task(s) as failed.`);
  const apiServer = createApp().listen(env.API_PORT, env.API_HOST, () => {
    console.info(`Web API listening at http://${env.API_HOST}:${env.API_PORT}/api/v1`);
  });
  const previewServer = createPreviewApp().listen(env.PREVIEW_PORT, env.PREVIEW_HOST, () => {
    console.info(`Preview gateway listening at ${env.PREVIEW_ORIGIN}`);
  });

  const shutdown = () => {
    apiServer.close();
    previewServer.close(() => {
      void designTaskExecutor.shutdown()
        .then(() => database.close())
        .finally(() => process.exit(0));
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };

  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
} catch (error) {
  console.error('Web API startup failed. Check MySQL and run pnpm db:migrate.', error instanceof Error ? error.message : error);
  await database.close();
  process.exitCode = 1;
}
