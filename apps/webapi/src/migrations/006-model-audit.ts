import { DataTypes, type QueryInterface, type Transaction } from 'sequelize';

export const modelAuditMigration = {
  id: '006-model-audit',
  async up(q: QueryInterface, transaction: Transaction) {
    const options = { transaction };
    const taskColumns = await q.describeTable('design_tasks');
    for (const name of ['provider_id', 'model_catalog_id', 'model_name']) {
      if (!taskColumns[name]) await q.addColumn('design_tasks', name, { type: name === 'model_name' ? DataTypes.STRING(120) : DataTypes.UUID, allowNull: true }, options);
    }
    await q.sequelize.query(`UPDATE design_tasks t JOIN model_configs c ON c.id = t.model_config_id
      JOIN ai_models m ON m.id = c.model_catalog_id SET t.provider_id = c.provider_id,
      t.model_catalog_id = m.id, t.model_name = m.name WHERE t.model_catalog_id IS NULL`, options);
    // Response indexes and call snapshots survive project/configuration deletion for audit.
    const keys = await q.getForeignKeyReferencesForTable('model_responses', options) as { columnName: string; constraintName: string }[];
    for (const key of keys) if (key.columnName === 'task_id') await q.removeConstraint('model_responses', key.constraintName, options);
    const uuid = (allowNull = true) => ({ type: DataTypes.UUID, allowNull });
    const text = (length: number, allowNull = true) => ({ type: DataTypes.STRING(length), allowNull });
    const token = () => ({ type: DataTypes.BIGINT.UNSIGNED, allowNull: true });
    await q.createTable('model_calls', {
      id: { ...uuid(false), primaryKey: true }, task_id: uuid(false), project_id: uuid(false), conversation_id: uuid(false), project_name: text(120, false),
      provider_id: uuid(), provider_type: text(40, false), provider_name: text(120, false), provider_host: text(500),
      model_config_id: uuid(), model_catalog_id: uuid(), model_name: text(120, false), model_id: text(160, false),
      returned_model_id: text(160), upstream_request_id: text(255), upstream_response_id: text(255),
      status: text(20, false), http_status: { type: DataTypes.SMALLINT.UNSIGNED, allowNull: true }, error_code: text(80), error_message: text(500),
      started_at: { type: DataTypes.DATE(3), allowNull: false }, finished_at: { type: DataTypes.DATE(3), allowNull: true }, duration_ms: token(),
      capture_enabled: { type: DataTypes.BOOLEAN, allowNull: false }, response_id: { ...uuid(), unique: true },
      input_tokens: token(), output_tokens: token(), total_tokens: token(), cached_input_tokens: token(), cache_write_tokens: token(), reasoning_output_tokens: token(),
      total_tokens_source: text(20, false),
    }, { ...options, charset: 'utf8mb4', collate: 'utf8mb4_bin' });
    const indexes = await q.showIndex('model_calls', options) as { name: string }[];
    for (const fields of [['started_at', 'id'], ['provider_id', 'model_id', 'started_at'], ['status', 'started_at'], ['project_id', 'started_at'], ['conversation_id', 'started_at'], ['task_id']]) {
      const name = `model_calls_${fields.join('_')}`;
      if (!indexes.some(index => index.name === name)) await q.addIndex('model_calls', fields, { ...options, name });
    }
    // Legacy archives remain downloadable. Unknown usage/outcome stays unknown, never fabricated as zero/success.
    await q.sequelize.query(`INSERT INTO model_calls
      (id, task_id, project_id, conversation_id, project_name, provider_id, provider_type, provider_name, provider_host,
       model_config_id, model_catalog_id, model_name, model_id, status, http_status, started_at, capture_enabled, response_id, total_tokens_source)
      SELECT r.id, t.id, t.project_id, t.conversation_id, p.name, t.provider_id, r.provider_type,
       COALESCE(t.provider_name, '默认服务商'), t.provider_host, t.model_config_id, t.model_catalog_id,
       COALESCE(t.model_name, LEFT(r.model_id, 120)), r.model_id, 'LEGACY', r.http_status, r.created_at, TRUE, r.id, 'unavailable'
      FROM model_responses r JOIN design_tasks t ON t.id = r.task_id JOIN projects p ON p.id = t.project_id
      WHERE NOT EXISTS (SELECT 1 FROM model_calls c WHERE c.response_id = r.id)`, options);
  },
};
