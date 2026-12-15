import type { CreationAttributes } from 'sequelize';
import { ModelResponseModel } from '../models/ModelResponse.js';

export const modelResponseRepository = {
  create: (input: CreationAttributes<ModelResponseModel>) => ModelResponseModel.create(input),
  getById: (id: string) => ModelResponseModel.findByPk(id),
  list: (taskId: string) => ModelResponseModel.findAll({ where: { taskId }, order: [['createdAt', 'ASC']] }),
  get: (taskId: string, id: string) => ModelResponseModel.findOne({ where: { id, taskId } }),
};
