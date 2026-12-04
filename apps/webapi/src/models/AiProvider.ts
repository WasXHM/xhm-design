import { randomUUID } from 'node:crypto';
import { CreationOptional, DataTypes, InferAttributes, InferCreationAttributes, Model } from 'sequelize';
import { database } from '../config/database.js';

export class AiProviderModel extends Model<InferAttributes<AiProviderModel>, InferCreationAttributes<AiProviderModel>> {
  declare id: CreationOptional<string>;
  declare name: string;
  declare host: string;
  declare apiKeyEncrypted: string;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}

AiProviderModel.init({
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: () => randomUUID() },
  name: { type: DataTypes.STRING(120), allowNull: false },
  host: { type: DataTypes.STRING(500), allowNull: false, unique: true },
  apiKeyEncrypted: { type: DataTypes.TEXT, allowNull: false },
  createdAt: DataTypes.DATE,
  updatedAt: DataTypes.DATE,
}, { sequelize: database, tableName: 'ai_providers', modelName: 'AiProvider', underscored: true });
