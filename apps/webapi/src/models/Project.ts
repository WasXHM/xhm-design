import { randomUUID } from 'node:crypto';
import { defaultViewportOrder, type ViewportOrder } from '@xhm-design/contracts';
import { CreationOptional, DataTypes, InferAttributes, InferCreationAttributes, Model } from 'sequelize';
import { database } from '../config/database.js';

export class ProjectModel extends Model<InferAttributes<ProjectModel>, InferCreationAttributes<ProjectModel>> {
  declare id: CreationOptional<string>;
  declare name: string;
  declare modelConfigId: string | null;
  declare viewportOrder: CreationOptional<ViewportOrder>;
  declare currentRevisionId: string | null;
  declare revisionNumber: CreationOptional<number>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}

ProjectModel.init(
  {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: () => randomUUID() },
    name: { type: DataTypes.STRING(120), allowNull: false },
    modelConfigId: { type: DataTypes.UUID, allowNull: true },
    viewportOrder: { type: DataTypes.JSON, allowNull: false, defaultValue: () => [...defaultViewportOrder] },
    currentRevisionId: { type: DataTypes.UUID, allowNull: true },
    revisionNumber: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, defaultValue: 0 },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  { sequelize: database, tableName: 'projects', modelName: 'Project', underscored: true },
);
