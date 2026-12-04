import { DataTypes, type QueryInterface, type Transaction } from 'sequelize';

export const designTasksMigration = {
  id: '002-design-tasks',
  async up(queryInterface: QueryInterface, transaction: Transaction) {
    await queryInterface.createTable('conversations', {
      id: { type: DataTypes.UUID, allowNull: false, primaryKey: true },
      project_id: { type: DataTypes.UUID, allowNull: false },
      created_at: { type: DataTypes.DATE(3), allowNull: false },
      updated_at: { type: DataTypes.DATE(3), allowNull: false },
    }, { transaction, charset: 'utf8mb4', collate: 'utf8mb4_bin' });
    await queryInterface.addIndex('conversations', ['project_id', 'created_at'], { transaction });

    await queryInterface.createTable('messages', {
      id: { type: DataTypes.UUID, allowNull: false, primaryKey: true },
      conversation_id: { type: DataTypes.UUID, allowNull: false },
      role: { type: DataTypes.STRING(20), allowNull: false },
      content: { type: DataTypes.TEXT('long'), allowNull: false },
      task_id: { type: DataTypes.UUID, allowNull: true },
      created_at: { type: DataTypes.DATE(3), allowNull: false },
    }, { transaction, charset: 'utf8mb4', collate: 'utf8mb4_bin' });
    await queryInterface.addIndex('messages', ['conversation_id', 'created_at'], { transaction });

    await queryInterface.createTable('design_tasks', {
      id: { type: DataTypes.UUID, allowNull: false, primaryKey: true },
      project_id: { type: DataTypes.UUID, allowNull: false },
      conversation_id: { type: DataTypes.UUID, allowNull: false },
      user_message_id: { type: DataTypes.UUID, allowNull: false },
      scope: { type: DataTypes.STRING(20), allowNull: false },
      target_path: { type: DataTypes.STRING(512), allowNull: true },
      base_revision_id: { type: DataTypes.UUID, allowNull: false },
      result_revision_id: { type: DataTypes.UUID, allowNull: true },
      status: { type: DataTypes.STRING(20), allowNull: false },
      provider_type: { type: DataTypes.STRING(40), allowNull: false },
      model_id: { type: DataTypes.STRING(160), allowNull: false },
      error_code: { type: DataTypes.STRING(80), allowNull: true },
      summary: { type: DataTypes.STRING(500), allowNull: true },
      cancel_requested_at: { type: DataTypes.DATE(3), allowNull: true },
      started_at: { type: DataTypes.DATE(3), allowNull: true },
      finished_at: { type: DataTypes.DATE(3), allowNull: true },
      idempotency_key: { type: DataTypes.STRING(160), allowNull: true },
      created_at: { type: DataTypes.DATE(3), allowNull: false },
      updated_at: { type: DataTypes.DATE(3), allowNull: false },
    }, { transaction, charset: 'utf8mb4', collate: 'utf8mb4_bin' });
    await queryInterface.addIndex('design_tasks', ['project_id', 'created_at'], { transaction });
    await queryInterface.addIndex('design_tasks', ['status', 'created_at'], { transaction });
    await queryInterface.addIndex('design_tasks', ['project_id', 'idempotency_key'], { unique: true, transaction });

    await queryInterface.createTable('task_events', {
      id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, primaryKey: true, autoIncrement: true },
      task_id: { type: DataTypes.UUID, allowNull: false },
      event_type: { type: DataTypes.STRING(60), allowNull: false },
      payload_json: { type: DataTypes.JSON, allowNull: false },
      created_at: { type: DataTypes.DATE(3), allowNull: false },
    }, { transaction, charset: 'utf8mb4', collate: 'utf8mb4_bin' });
    await queryInterface.addIndex('task_events', ['task_id', 'id'], { transaction });
  },
};
