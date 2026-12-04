import { randomUUID } from 'node:crypto';
import { CreationOptional, DataTypes, InferAttributes, InferCreationAttributes, Model } from 'sequelize';
import { database } from '../config/database.js';

export class AiModelModel extends Model<InferAttributes<AiModelModel>, InferCreationAttributes<AiModelModel>> {
  declare id: CreationOptional<string>;
  declare name: string;
  declare modelId: string;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}

AiModelModel.init({
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: () => randomUUID() },
  name: { type: DataTypes.STRING(120), allowNull: false },
  modelId: { type: DataTypes.STRING(160), allowNull: false, unique: true },
  createdAt: DataTypes.DATE,
  updatedAt: DataTypes.DATE,
}, { sequelize: database, tableName: 'ai_models', modelName: 'AiModel', underscored: true });
