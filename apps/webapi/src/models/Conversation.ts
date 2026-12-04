import { randomUUID } from 'node:crypto';
import { CreationOptional, DataTypes, InferAttributes, InferCreationAttributes, Model } from 'sequelize';
import { database } from '../config/database.js';

export class ConversationModel extends Model<
  InferAttributes<ConversationModel>,
  InferCreationAttributes<ConversationModel>
> {
  declare id: CreationOptional<string>;
  declare projectId: string;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}

ConversationModel.init(
  {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: () => randomUUID() },
    projectId: { type: DataTypes.UUID, allowNull: false },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  {
    sequelize: database,
    tableName: 'conversations',
    modelName: 'Conversation',
    underscored: true,
    indexes: [{ fields: ['project_id', 'created_at'] }],
  },
);
