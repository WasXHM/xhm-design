import { DataTypes, type QueryInterface, type Transaction } from 'sequelize';

export const modelResponsesMigration = {
  id: '004-model-responses',
  async up(queryInterface: QueryInterface, transaction: Transaction) {
    await queryInterface.createTable('model_responses', {
      id: { type: DataTypes.UUID, allowNull: false, primaryKey: true },
      task_id: { type: DataTypes.UUID, allowNull: false, references: { model: 'design_tasks', key: 'id' }, onDelete: 'CASCADE', onUpdate: 'CASCADE' },
      provider_type: { type: DataTypes.STRING(40), allowNull: false },
      model_id: { type: DataTypes.STRING(160), allowNull: false },
      http_status: { type: DataTypes.SMALLINT.UNSIGNED, allowNull: true },
      content_type: { type: DataTypes.STRING(255), allowNull: true },
      body_hash: { type: DataTypes.CHAR(64), allowNull: false },
      byte_size: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      stored_byte_size: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      compression: { type: DataTypes.STRING(12), allowNull: false },
      complete: { type: DataTypes.BOOLEAN, allowNull: false },
      truncated: { type: DataTypes.BOOLEAN, allowNull: false },
      redacted: { type: DataTypes.BOOLEAN, allowNull: false },
      created_at: { type: DataTypes.DATE(3), allowNull: false },
    }, { transaction, charset: 'utf8mb4', collate: 'utf8mb4_bin' });
    await queryInterface.addIndex('model_responses', ['task_id', 'created_at'], { transaction });
    await queryInterface.addIndex('model_responses', ['body_hash'], { transaction });
  },
};
