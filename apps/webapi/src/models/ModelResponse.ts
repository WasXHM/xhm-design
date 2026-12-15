import { randomUUID } from 'node:crypto';
import { CreationOptional, DataTypes, InferAttributes, InferCreationAttributes, Model } from 'sequelize';
import { database } from '../config/database.js';

export class ModelResponseModel extends Model<InferAttributes<ModelResponseModel>, InferCreationAttributes<ModelResponseModel>> {
  declare id: CreationOptional<string>;
  declare taskId: string;
  declare providerType: string;
  declare modelId: string;
  declare httpStatus: number | null;
  declare contentType: string | null;
  declare bodyHash: string;
  declare byteSize: number;
  declare storedByteSize: number;
  declare compression: 'gzip';
  declare complete: boolean;
  declare truncated: boolean;
  declare redacted: boolean;
  declare createdAt: CreationOptional<Date>;
}

ModelResponseModel.init({
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: () => randomUUID() },
  taskId: { type: DataTypes.UUID, allowNull: false },
  providerType: { type: DataTypes.STRING(40), allowNull: false },
  modelId: { type: DataTypes.STRING(160), allowNull: false },
  httpStatus: { type: DataTypes.SMALLINT.UNSIGNED, allowNull: true },
  contentType: { type: DataTypes.STRING(255), allowNull: true },
  bodyHash: { type: DataTypes.CHAR(64), allowNull: false },
  byteSize: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
  storedByteSize: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
  compression: { type: DataTypes.STRING(12), allowNull: false },
  complete: { type: DataTypes.BOOLEAN, allowNull: false },
  truncated: { type: DataTypes.BOOLEAN, allowNull: false },
  redacted: { type: DataTypes.BOOLEAN, allowNull: false },
  createdAt: DataTypes.DATE,
}, { sequelize: database, tableName: 'model_responses', modelName: 'ModelResponse', underscored: true, updatedAt: false });
