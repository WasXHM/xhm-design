import { DataTypes, QueryTypes, type QueryInterface, type Transaction } from 'sequelize';
import { database } from '../config/database.js';
import { initialMigration } from './001-initial.js';
import { designTasksMigration } from './002-design-tasks.js';
import { modelSettingsMigration } from './003-model-settings.js';
import { modelResponsesMigration } from './004-model-responses.js';
import { projectLayoutMigration } from './005-project-layout.js';
import { modelAuditMigration } from './006-model-audit.js';

type Migration = {
  id: string;
  up(queryInterface: QueryInterface, transaction: Transaction): Promise<void>;
};

const migrations: Migration[] = [initialMigration, designTasksMigration, modelSettingsMigration, modelResponsesMigration, projectLayoutMigration, modelAuditMigration];

function tableName(value: unknown) {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object' && 'tableName' in value) return String(value.tableName);
  return '';
}

try {
  await database.authenticate();
  const queryInterface = database.getQueryInterface();
  const tables = await queryInterface.showAllTables();
  if (!tables.some(table => tableName(table) === 'schema_migrations')) {
    await queryInterface.createTable('schema_migrations', {
      id: { type: DataTypes.STRING(120), allowNull: false, primaryKey: true },
      applied_at: { type: DataTypes.DATE(3), allowNull: false },
    });
  }

  const rows = await database.query<{ id: string }>('SELECT id FROM schema_migrations', { type: QueryTypes.SELECT });
  const applied = new Set(rows.map(row => row.id));
  for (const migration of migrations) {
    if (applied.has(migration.id)) continue;
    await database.transaction(async transaction => {
      await migration.up(queryInterface, transaction);
      await queryInterface.bulkInsert('schema_migrations', [{ id: migration.id, applied_at: new Date() }], { transaction });
    });
    console.info(`Applied migration ${migration.id}`);
  }
} finally {
  await database.close();
}
