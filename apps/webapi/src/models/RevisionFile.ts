import { DataTypes, InferAttributes, InferCreationAttributes, Model } from 'sequelize';
import { database } from '../config/database.js';

export class RevisionFileModel extends Model<
  InferAttributes<RevisionFileModel>,
  InferCreationAttributes<RevisionFileModel>
> {
  declare revisionId: string;
  declare path: string;
  declare blobHash: string;
  declare byteSize: number;
  declare mimeType: string;
}

RevisionFileModel.init(
  {
    revisionId: { type: DataTypes.UUID, allowNull: false, primaryKey: true },
    path: { type: DataTypes.STRING(512), allowNull: false, primaryKey: true },
    blobHash: { type: DataTypes.CHAR(64), allowNull: false },
    byteSize: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
    mimeType: { type: DataTypes.STRING(120), allowNull: false },
  },
  {
    sequelize: database,
    tableName: 'revision_files',
    modelName: 'RevisionFile',
    underscored: true,
    timestamps: false,
  },
);
