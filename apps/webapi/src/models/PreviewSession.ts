import { randomUUID } from 'node:crypto';
import { CreationOptional, DataTypes, InferAttributes, InferCreationAttributes, Model } from 'sequelize';
import { database } from '../config/database.js';

export class PreviewSessionModel extends Model<
  InferAttributes<PreviewSessionModel>,
  InferCreationAttributes<PreviewSessionModel>
> {
  declare id: CreationOptional<string>;
  declare projectId: string;
  declare revisionId: string;
  declare expiresAt: Date;
  declare revokedAt: Date | null;
  declare createdAt: CreationOptional<Date>;
}

PreviewSessionModel.init(
  {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: () => randomUUID() },
    projectId: { type: DataTypes.UUID, allowNull: false },
    revisionId: { type: DataTypes.UUID, allowNull: false },
    expiresAt: { type: DataTypes.DATE, allowNull: false },
    revokedAt: { type: DataTypes.DATE, allowNull: true },
    createdAt: DataTypes.DATE,
  },
  {
    sequelize: database,
    tableName: 'preview_sessions',
    modelName: 'PreviewSession',
    underscored: true,
    updatedAt: false,
  },
);
