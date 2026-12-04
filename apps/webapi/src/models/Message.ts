import { randomUUID } from 'node:crypto';
import type { MessageRole } from '@xhm-design/contracts';
import { CreationOptional, DataTypes, InferAttributes, InferCreationAttributes, Model } from 'sequelize';
import { database } from '../config/database.js';

export class MessageModel extends Model<InferAttributes<MessageModel>, InferCreationAttributes<MessageModel>> {
  declare id: CreationOptional<string>;
  declare conversationId: string;
  declare role: MessageRole;
  declare content: string;
  declare taskId: string | null;
  declare createdAt: CreationOptional<Date>;
}

MessageModel.init(
  {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: () => randomUUID() },
    conversationId: { type: DataTypes.UUID, allowNull: false },
    role: { type: DataTypes.STRING(20), allowNull: false },
    content: { type: DataTypes.TEXT('long'), allowNull: false },
    taskId: { type: DataTypes.UUID, allowNull: true },
    createdAt: DataTypes.DATE,
  },
  {
    sequelize: database,
    tableName: 'messages',
    modelName: 'Message',
    underscored: true,
    updatedAt: false,
    indexes: [{ fields: ['conversation_id', 'created_at'] }],
  },
);
