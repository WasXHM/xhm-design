import { DataTypes, type QueryInterface, type Transaction } from 'sequelize';

export const modelSettingsMigration = {
  id: '003-model-settings',
  async up(queryInterface: QueryInterface, transaction: Transaction) {
    const options = { transaction, charset: 'utf8mb4', collate: 'utf8mb4_bin' };
    const timestamps = () => ({
      created_at: { type: DataTypes.DATE(3), allowNull: false },
      updated_at: { type: DataTypes.DATE(3), allowNull: false },
    });
    await queryInterface.createTable('ai_providers', {
      id: { type: DataTypes.UUID, allowNull: false, primaryKey: true },
      name: { type: DataTypes.STRING(120), allowNull: false },
      host: { type: DataTypes.STRING(500), allowNull: false, unique: true },
      api_key_encrypted: { type: DataTypes.TEXT, allowNull: false },
      ...timestamps(),
    }, options);
    await queryInterface.createTable('ai_models', {
      id: { type: DataTypes.UUID, allowNull: false, primaryKey: true },
      name: { type: DataTypes.STRING(120), allowNull: false },
      model_id: { type: DataTypes.STRING(160), allowNull: false, unique: true },
      ...timestamps(),
    }, options);
    await queryInterface.createTable('model_configs', {
      id: { type: DataTypes.UUID, allowNull: false, primaryKey: true },
      name: { type: DataTypes.STRING(120), allowNull: false },
      provider_id: {
        type: DataTypes.UUID, allowNull: false,
        references: { model: 'ai_providers', key: 'id' }, onDelete: 'RESTRICT', onUpdate: 'CASCADE',
      },
      model_catalog_id: {
        type: DataTypes.UUID, allowNull: false,
        references: { model: 'ai_models', key: 'id' }, onDelete: 'RESTRICT', onUpdate: 'CASCADE',
      },
      ...timestamps(),
    }, options);
    await queryInterface.addIndex('model_configs', ['provider_id', 'model_catalog_id'], { unique: true, transaction });
    await queryInterface.addColumn('projects', 'model_config_id', {
      type: DataTypes.UUID, allowNull: true,
      references: { model: 'model_configs', key: 'id' }, onDelete: 'SET NULL', onUpdate: 'CASCADE',
    }, { transaction });
    // Task snapshots survive configuration edits and deletion; credentials stay in ai_providers only.
    await queryInterface.addColumn('design_tasks', 'model_config_id', { type: DataTypes.UUID, allowNull: true }, { transaction });
    await queryInterface.addColumn('design_tasks', 'provider_name', { type: DataTypes.STRING(120), allowNull: true }, { transaction });
    await queryInterface.addColumn('design_tasks', 'provider_host', { type: DataTypes.STRING(500), allowNull: true }, { transaction });
  },
};
