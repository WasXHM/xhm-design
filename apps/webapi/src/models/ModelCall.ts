import { randomUUID } from 'node:crypto';
import type { ModelCallStatus, TokenUsage } from '@xhm-design/contracts';
import { CreationOptional, DataTypes, InferAttributes, InferCreationAttributes, Model } from 'sequelize';
import { database } from '../config/database.js';

export class ModelCallModel extends Model<InferAttributes<ModelCallModel>, InferCreationAttributes<ModelCallModel>> {
  declare id: CreationOptional<string>;
  declare taskId: string; declare projectId: string; declare conversationId: string; declare projectName: string;
  declare providerId: string | null; declare providerType: string; declare providerName: string; declare providerHost: string | null;
  declare modelConfigId: string | null; declare modelCatalogId: string | null; declare modelName: string; declare modelId: string;
  declare returnedModelId: string | null; declare upstreamRequestId: string | null; declare upstreamResponseId: string | null;
  declare status: ModelCallStatus; declare httpStatus: number | null;
  declare errorCode: string | null; declare errorMessage: string | null;
  declare startedAt: Date; declare finishedAt: Date | null; declare durationMs: number | null;
  declare captureEnabled: boolean; declare responseId: string | null;
  declare inputTokens: number | null; declare outputTokens: number | null; declare totalTokens: number | null;
  declare cachedInputTokens: number | null; declare cacheWriteTokens: number | null; declare reasoningOutputTokens: number | null;
  declare totalTokensSource: TokenUsage['totalTokensSource'];
}
const uuid = () => ({ type: DataTypes.UUID, allowNull: true });
const token = () => ({ type: DataTypes.BIGINT.UNSIGNED, allowNull: true });
ModelCallModel.init({
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: () => randomUUID() },
  taskId: { type: DataTypes.UUID, allowNull: false }, projectId: { type: DataTypes.UUID, allowNull: false },
  conversationId: { type: DataTypes.UUID, allowNull: false }, projectName: { type: DataTypes.STRING(120), allowNull: false },
  providerId: uuid(), providerType: { type: DataTypes.STRING(40), allowNull: false },
  providerName: { type: DataTypes.STRING(120), allowNull: false }, providerHost: { type: DataTypes.STRING(500), allowNull: true },
  modelConfigId: uuid(), modelCatalogId: uuid(), modelName: { type: DataTypes.STRING(120), allowNull: false }, modelId: { type: DataTypes.STRING(160), allowNull: false },
  returnedModelId: { type: DataTypes.STRING(160), allowNull: true },
  upstreamRequestId: { type: DataTypes.STRING(255), allowNull: true }, upstreamResponseId: { type: DataTypes.STRING(255), allowNull: true },
  status: { type: DataTypes.STRING(20), allowNull: false }, httpStatus: { type: DataTypes.SMALLINT.UNSIGNED, allowNull: true },
  errorCode: { type: DataTypes.STRING(80), allowNull: true }, errorMessage: { type: DataTypes.STRING(500), allowNull: true },
  startedAt: { type: DataTypes.DATE(3), allowNull: false }, finishedAt: { type: DataTypes.DATE(3), allowNull: true }, durationMs: token(),
  captureEnabled: { type: DataTypes.BOOLEAN, allowNull: false }, responseId: { ...uuid(), unique: true },
  inputTokens: token(), outputTokens: token(), totalTokens: token(), cachedInputTokens: token(), cacheWriteTokens: token(), reasoningOutputTokens: token(),
  totalTokensSource: { type: DataTypes.STRING(20), allowNull: false },
}, { sequelize: database, tableName: 'model_calls', modelName: 'ModelCall', underscored: true, timestamps: false });
