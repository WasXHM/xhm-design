import { randomUUID } from 'node:crypto';
import { CreationOptional, DataTypes, InferAttributes, InferCreationAttributes, Model } from 'sequelize';
import { database } from '../config/database.js';

export class ModelConfigModel extends Model<InferAttributes<ModelConfigModel>, InferCreationAttributes<ModelConfigModel>> {
  declare id: CreationOptional<string>;
  declare name: string;
  declare providerId: string;
  declare modelCatalogId: string;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}

ModelConfigModel.init({
  id: { type: DataTypes.UUID, primaryKey: true, defaultValue: () => randomUUID() },
  name: { type: DataTypes.STRING(120), allowNull: false },
  providerId: { type: DataTypes.UUID, allowNull: false },
  modelCatalogId: { type: DataTypes.UUID, allowNull: false },
  createdAt: DataTypes.DATE,
  updatedAt: DataTypes.DATE,
}, {
  sequelize: database, tableName: 'model_configs', modelName: 'ModelConfig', underscored: true,
  indexes: [{ unique: true, fields: ['provider_id', 'model_catalog_id'] }],
});
