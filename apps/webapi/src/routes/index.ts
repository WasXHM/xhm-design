import Router from '@koa/router';
import { createExportController } from '../controllers/exports.js';
import { createFileController } from '../controllers/files.js';
import { createPreviewController } from '../controllers/previews.js';
import { createProjectController } from '../controllers/projects.js';
import { createRevisionController } from '../controllers/revisions.js';
import { createDesignTaskController } from '../controllers/designTasks.js';
import { createModelSettingsController } from '../controllers/modelSettings.js';
import { createModelResponseController } from '../controllers/modelResponses.js';
import { createModelAuditController } from '../controllers/modelAudit.js';

export function createRouter() {
  const router = new Router({ prefix: '/api/v1' });
  const projects = createProjectController();
  const files = createFileController();
  const revisions = createRevisionController();
  const previews = createPreviewController();
  const exports = createExportController();
  const designTasks = createDesignTaskController();
  const modelSettings = createModelSettingsController();
  const modelResponses = createModelResponseController();
  const modelAudit = createModelAuditController();

  router.get('/health', ctx => {
    ctx.body = {
      status: 'ok',
      service: '@xhm-design/webapi',
      timestamp: new Date().toISOString(),
    };
  });
  router.get('/model/status', designTasks.modelStatus);
  router.get('/model-settings', modelSettings.list);
  router.get('/model-settings/calls', modelAudit.list);
  router.get('/model-settings/usage', modelAudit.usage);
  router.get('/model-settings/audit-options', modelAudit.options);
  router.get('/model-settings/calls/:id', modelAudit.detail);
  router.get('/model-settings/calls/:id/response', modelAudit.download);
  router.post('/model-settings/providers', modelSettings.createProvider);
  router.put('/model-settings/providers/:id', modelSettings.updateProvider);
  router.delete('/model-settings/providers/:id', modelSettings.removeProvider);
  router.post('/model-settings/models', modelSettings.createModel);
  router.put('/model-settings/models/:id', modelSettings.updateModel);
  router.delete('/model-settings/models/:id', modelSettings.removeModel);
  router.post('/model-settings/configs', modelSettings.createConfig);
  router.put('/model-settings/configs/:id', modelSettings.updateConfig);
  router.delete('/model-settings/configs/:id', modelSettings.removeConfig);
  router.get('/projects/:projectId/model-selection', modelSettings.getSelection);
  router.put('/projects/:projectId/model-selection', modelSettings.saveSelection);

  router.get('/projects', projects.list);
  router.post('/projects', projects.create);
  router.post('/projects/import', projects.importFolder);
  router.get('/projects/:projectId', projects.get);
  router.patch('/projects/:projectId', projects.rename);
  router.put('/projects/:projectId/layout', projects.saveLayout);
  router.delete('/projects/:projectId', projects.remove);
  router.get('/projects/:projectId/files', projects.listFiles);
  router.get('/projects/:projectId/file', files.read);
  router.post('/projects/:projectId/file/rename', files.rename);
  router.post('/projects/:projectId/file-operations', files.commit);
  router.get('/projects/:projectId/revisions', revisions.list);
  router.post('/projects/:projectId/revisions/:revisionId/restore', revisions.restore);
  router.post('/projects/:projectId/preview-sessions', previews.create);
  router.get('/projects/:projectId/export', exports.download);
  router.get('/projects/:projectId/messages', designTasks.messages);
  router.post('/projects/:projectId/design-tasks', designTasks.create);
  router.get('/design-tasks/:taskId', designTasks.get);
  router.get('/design-tasks/:taskId/model-responses', modelResponses.list);
  router.get('/design-tasks/:taskId/model-responses/:responseId/body', modelResponses.download);
  router.get('/design-tasks/:taskId/events', designTasks.events);
  router.post('/design-tasks/:taskId/cancel', designTasks.cancel);

  return router;
}
