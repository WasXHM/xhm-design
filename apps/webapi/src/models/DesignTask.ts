import { randomUUID } from 'node:crypto';
import type { DesignTaskStatus } from '@xhm-design/contracts';
import { CreationOptional, DataTypes, InferAttributes, InferCreationAttributes, Model } from 'sequelize';
import { database } from '../config/database.js';

export class DesignTaskModel extends Model<
  InferAttributes<DesignTaskModel>,
  InferCreationAttributes<DesignTaskModel>
> {
  declare id: CreationOptional<string>;
  declare projectId: string;
  declare conversationId: string;
  declare userMessageId: string;
  declare scope: 'PAGE' | 'PROJECT';
  declare targetPath: string | null;
  declare baseRevisionId: string;
  declare resultRevisionId: string | null;
  declare status: DesignTaskStatus;
  declare providerType: string;
  declare modelId: string;
  declare modelConfigId: string | null;
  declare providerName: string | null;
  declare providerHost: string | null;
  declare providerId: string | null;
  declare modelCatalogId: string | null;
  declare modelName: string | null;
  declare errorCode: string | null;
  declare summary: string | null;
  declare cancelRequestedAt: Date | null;
  declare startedAt: Date | null;
  declare finishedAt: Date | null;
  declare idempotencyKey: string | null;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}

DesignTaskModel.init(
  {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: () => randomUUID() },
    projectId: { type: DataTypes.UUID, allowNull: false },
    conversationId: { type: DataTypes.UUID, allowNull: false },
    userMessageId: { type: DataTypes.UUID, allowNull: false },
    scope: { type: DataTypes.STRING(20), allowNull: false },
    targetPath: { type: DataTypes.STRING(512), allowNull: true },
    baseRevisionId: { type: DataTypes.UUID, allowNull: false },
    resultRevisionId: { type: DataTypes.UUID, allowNull: true },
    status: { type: DataTypes.STRING(20), allowNull: false },
    providerType: { type: DataTypes.STRING(40), allowNull: false },
    modelId: { type: DataTypes.STRING(160), allowNull: false },
    modelConfigId: { type: DataTypes.UUID, allowNull: true },
    providerName: { type: DataTypes.STRING(120), allowNull: true },
    providerHost: { type: DataTypes.STRING(500), allowNull: true },
    providerId: { type: DataTypes.UUID, allowNull: true },
    modelCatalogId: { type: DataTypes.UUID, allowNull: true },
    modelName: { type: DataTypes.STRING(120), allowNull: true },
    errorCode: { type: DataTypes.STRING(80), allowNull: true },
    summary: { type: DataTypes.STRING(500), allowNull: true },
    cancelRequestedAt: { type: DataTypes.DATE, allowNull: true },
    startedAt: { type: DataTypes.DATE, allowNull: true },
    finishedAt: { type: DataTypes.DATE, allowNull: true },
    idempotencyKey: { type: DataTypes.STRING(160), allowNull: true },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  {
    sequelize: database,
    tableName: 'design_tasks',
    modelName: 'DesignTask',
    underscored: true,
    indexes: [
      { fields: ['project_id', 'created_at'] },
      { fields: ['status', 'created_at'] },
      { unique: true, fields: ['project_id', 'idempotency_key'] },
    ],
  },
);
