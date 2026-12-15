import { database } from '../config/database.js';
import { backfillModelAudit } from '../services/modelAuditBackfill.js';

try {
  await database.authenticate();
  console.info('Model audit historical usage backfill:', await backfillModelAudit());
} catch {
  console.error('Model audit backfill failed. Check database connectivity and run db:migrate first.');
  process.exitCode = 1;
} finally {
  await database.close();
}
