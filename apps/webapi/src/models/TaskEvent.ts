import { CreationOptional, DataTypes, InferAttributes, InferCreationAttributes, Model } from 'sequelize';
import { database } from '../config/database.js';

export class TaskEventModel extends Model<InferAttributes<TaskEventModel>, InferCreationAttributes<TaskEventModel>> {
  declare id: CreationOptional<number>;
  declare taskId: string;
  declare eventType: string;
  declare payloadJson: Record<string, unknown>;
  declare createdAt: CreationOptional<Date>;
}

TaskEventModel.init(
  {
    id: { type: DataTypes.BIGINT.UNSIGNED, primaryKey: true, autoIncrement: true },
    taskId: { type: DataTypes.UUID, allowNull: false },
    eventType: { type: DataTypes.STRING(60), allowNull: false },
    payloadJson: { type: DataTypes.JSON, allowNull: false },
    createdAt: DataTypes.DATE,
  },
  {
    sequelize: database,
    tableName: 'task_events',
    modelName: 'TaskEvent',
    underscored: true,
    updatedAt: false,
    indexes: [{ fields: ['task_id', 'id'] }],
  },
);
