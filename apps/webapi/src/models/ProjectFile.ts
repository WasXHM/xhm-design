import { randomUUID } from 'node:crypto';
import { CreationOptional, DataTypes, InferAttributes, InferCreationAttributes, Model } from 'sequelize';
import { database } from '../config/database.js';

export class ProjectFileModel extends Model<InferAttributes<ProjectFileModel>, InferCreationAttributes<ProjectFileModel>> {
  declare id: CreationOptional<string>;
  declare projectId: string;
  declare path: string;
  declare blobHash: string;
  declare byteSize: number;
  declare mimeType: string;
  declare lastRevisionId: string;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}

ProjectFileModel.init(
  {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: () => randomUUID() },
    projectId: { type: DataTypes.UUID, allowNull: false },
    path: { type: DataTypes.STRING(512), allowNull: false },
    blobHash: { type: DataTypes.CHAR(64), allowNull: false },
    byteSize: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
    mimeType: { type: DataTypes.STRING(120), allowNull: false },
    lastRevisionId: { type: DataTypes.UUID, allowNull: false },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  {
    sequelize: database,
    tableName: 'project_files',
    modelName: 'ProjectFile',
    underscored: true,
    indexes: [{ unique: true, fields: ['project_id', 'path'] }],
  },
);
