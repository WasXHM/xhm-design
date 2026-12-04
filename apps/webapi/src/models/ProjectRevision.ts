import { randomUUID } from 'node:crypto';
import type { RevisionSource } from '@xhm-design/contracts';
import { CreationOptional, DataTypes, InferAttributes, InferCreationAttributes, Model } from 'sequelize';
import { database } from '../config/database.js';

export class ProjectRevisionModel extends Model<
  InferAttributes<ProjectRevisionModel>,
  InferCreationAttributes<ProjectRevisionModel>
> {
  declare id: CreationOptional<string>;
  declare projectId: string;
  declare number: number;
  declare parentRevisionId: string | null;
  declare source: RevisionSource;
  declare isCheckpoint: boolean;
  declare taskId: string | null;
  declare summary: string;
  declare createdAt: CreationOptional<Date>;
}

ProjectRevisionModel.init(
  {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: () => randomUUID() },
    projectId: { type: DataTypes.UUID, allowNull: false },
    number: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
    parentRevisionId: { type: DataTypes.UUID, allowNull: true },
    source: { type: DataTypes.STRING(20), allowNull: false },
    isCheckpoint: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    taskId: { type: DataTypes.UUID, allowNull: true },
    summary: { type: DataTypes.STRING(500), allowNull: false },
    createdAt: DataTypes.DATE,
  },
  {
    sequelize: database,
    tableName: 'project_revisions',
    modelName: 'ProjectRevision',
    underscored: true,
    updatedAt: false,
    indexes: [{ unique: true, fields: ['project_id', 'number'] }],
  },
);
