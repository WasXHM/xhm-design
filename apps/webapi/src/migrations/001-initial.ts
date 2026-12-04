import { DataTypes, type QueryInterface, type Transaction } from 'sequelize';

export const initialMigration = {
  id: '001-initial',
  async up(queryInterface: QueryInterface, transaction: Transaction) {
    await queryInterface.createTable('projects', {
      id: { type: DataTypes.UUID, allowNull: false, primaryKey: true },
      name: { type: DataTypes.STRING(120), allowNull: false },
      current_revision_id: { type: DataTypes.UUID, allowNull: true },
      revision_number: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, defaultValue: 0 },
      created_at: { type: DataTypes.DATE(3), allowNull: false },
      updated_at: { type: DataTypes.DATE(3), allowNull: false },
    }, { transaction, charset: 'utf8mb4', collate: 'utf8mb4_bin' });

    await queryInterface.createTable('project_revisions', {
      id: { type: DataTypes.UUID, allowNull: false, primaryKey: true },
      project_id: { type: DataTypes.UUID, allowNull: false },
      number: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      parent_revision_id: { type: DataTypes.UUID, allowNull: true },
      source: { type: DataTypes.STRING(20), allowNull: false },
      is_checkpoint: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      task_id: { type: DataTypes.UUID, allowNull: true },
      summary: { type: DataTypes.STRING(500), allowNull: false },
      created_at: { type: DataTypes.DATE(3), allowNull: false },
    }, { transaction, charset: 'utf8mb4', collate: 'utf8mb4_bin' });
    await queryInterface.addIndex('project_revisions', ['project_id', 'number'], { unique: true, transaction });

    await queryInterface.createTable('revision_files', {
      revision_id: { type: DataTypes.UUID, allowNull: false, primaryKey: true },
      path: { type: DataTypes.STRING(512), allowNull: false, primaryKey: true },
      blob_hash: { type: DataTypes.CHAR(64), allowNull: false },
      byte_size: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      mime_type: { type: DataTypes.STRING(120), allowNull: false },
    }, { transaction, charset: 'utf8mb4', collate: 'utf8mb4_bin' });

    await queryInterface.createTable('project_files', {
      id: { type: DataTypes.UUID, allowNull: false, primaryKey: true },
      project_id: { type: DataTypes.UUID, allowNull: false },
      path: { type: DataTypes.STRING(512), allowNull: false },
      blob_hash: { type: DataTypes.CHAR(64), allowNull: false },
      byte_size: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      mime_type: { type: DataTypes.STRING(120), allowNull: false },
      last_revision_id: { type: DataTypes.UUID, allowNull: false },
      created_at: { type: DataTypes.DATE(3), allowNull: false },
      updated_at: { type: DataTypes.DATE(3), allowNull: false },
    }, { transaction, charset: 'utf8mb4', collate: 'utf8mb4_bin' });
    await queryInterface.addIndex('project_files', ['project_id', 'path'], { unique: true, transaction });

    await queryInterface.createTable('preview_sessions', {
      id: { type: DataTypes.UUID, allowNull: false, primaryKey: true },
      project_id: { type: DataTypes.UUID, allowNull: false },
      revision_id: { type: DataTypes.UUID, allowNull: false },
      expires_at: { type: DataTypes.DATE(3), allowNull: false },
      revoked_at: { type: DataTypes.DATE(3), allowNull: true },
      created_at: { type: DataTypes.DATE(3), allowNull: false },
    }, { transaction, charset: 'utf8mb4', collate: 'utf8mb4_bin' });
    await queryInterface.addIndex('preview_sessions', ['project_id', 'created_at'], { transaction });
  },
};
