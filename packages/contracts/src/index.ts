import { z } from 'zod';
import { modelStreamProgressSchema } from './modelStream.js';
import { viewportOrderSchema } from './projectLayout.js';
export * from './modelSettings.js';
export * from './modelResponses.js';
export * from './modelAudit.js';
export * from './projectLayout.js';
export * from './designPlan.js';
export * from './modelStream.js';

export const revisionSourceSchema = z.enum(['INIT', 'AI', 'MANUAL', 'RESTORE']);

export const validationIssueSchema = z.object({
  path: z.string(),
  message: z.string(),
});

export const apiErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.unknown().optional(),
    requestId: z.string(),
  }),
});

export const healthResponseSchema = z.object({
  status: z.literal('ok'),
  service: z.literal('@xhm-design/webapi'),
  timestamp: z.string().datetime(),
});

export const projectFileSchema = z.object({
  path: z.string(),
  mimeType: z.string(),
  byteSize: z.number().int().nonnegative(),
  lastRevisionId: z.string().uuid(),
});

export const projectSummarySchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1).max(120),
  currentRevisionId: z.string().uuid(),
  revisionNumber: z.number().int().positive(),
  pageCount: z.number().int().nonnegative(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});

export const projectDetailSchema = projectSummarySchema.extend({
  viewportOrder: viewportOrderSchema,
  files: z.array(projectFileSchema),
});

export const projectListSchema = z.object({
  items: z.array(projectSummarySchema),
});

export const projectFileExtensions = [
  '.html', '.css', '.js', '.json', '.png', '.jpg', '.jpeg', '.webp', '.gif', '.ico', '.woff', '.woff2',
] as const;

export const createProjectSchema = z.object({
  name: z.string().trim().min(1, '请输入项目名称').max(120, '项目名称不能超过 120 个字符'),
});

export const renameProjectSchema = createProjectSchema;

const base64Schema = z.string()
  .max(14_000_000, '单个导入文件超过传输限制')
  .regex(/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/, '文件内容不是有效的 Base64');

export const importProjectFileSchema = z.object({
  path: z.string().min(1).max(512),
  contentBase64: base64Schema,
}).strict();

export const importProjectSchema = createProjectSchema.extend({
  files: z.array(importProjectFileSchema).min(1, '文件夹内没有可导入文件').max(100, '项目文件数量不能超过 100 个'),
}).strict();

export const upsertFileOperationSchema = z.object({
  type: z.literal('upsert'),
  path: z.string().min(1).max(512),
  content: z.string(),
}).strict();

export const deleteFileOperationSchema = z.object({
  type: z.literal('delete'),
  path: z.string().min(1).max(512),
}).strict();

export const fileOperationSchema = z.discriminatedUnion('type', [
  upsertFileOperationSchema,
  deleteFileOperationSchema,
]);

export const commitFilesSchema = z.object({
  baseRevisionId: z.string().uuid(),
  source: revisionSourceSchema.default('MANUAL'),
  summary: z.string().trim().min(1).max(500).default('保存文件修改'),
  createCheckpoint: z.boolean().default(false),
  operations: z.array(fileOperationSchema).min(1).max(20),
}).strict();

export const commitResultSchema = z.object({
  revisionId: z.string().uuid(),
  revisionNumber: z.number().int().positive(),
  changedFiles: z.array(z.string()),
  isCheckpoint: z.boolean(),
});

export const renameFileSchema = z.object({
  baseRevisionId: z.string().uuid(),
  path: z.string().min(1).max(512),
  name: z.string().trim().min(1, '请输入文件名').max(255, '文件名不能超过 255 个字符')
    .refine(value => !value.includes('/') && !value.includes('\\') && value !== '.' && value !== '..', '请输入文件名，不包含目录'),
}).strict();

export const renameFileResultSchema = commitResultSchema.extend({ path: z.string() });

export const fileContentSchema = z.object({
  projectId: z.string().uuid(),
  revisionId: z.string().uuid(),
  path: z.string(),
  content: z.string(),
  mimeType: z.string(),
  hash: z.string().regex(/^[a-f0-9]{64}$/),
});

export const revisionSummarySchema = z.object({
  id: z.string().uuid(),
  number: z.number().int().positive(),
  source: revisionSourceSchema,
  isCheckpoint: z.boolean(),
  summary: z.string(),
  parentRevisionId: z.string().uuid().nullable(),
  createdAt: z.string().datetime(),
});

export const revisionListSchema = z.object({
  items: z.array(revisionSummarySchema),
});

export const restoreRevisionSchema = z.object({
  baseRevisionId: z.string().uuid(),
}).strict();

export const createPreviewSessionSchema = z.object({
  revisionId: z.string().uuid(),
  path: z.string().min(1).max(512).default('index.html'),
}).strict();

export const previewSessionSchema = z.object({
  id: z.string().uuid(),
  revisionId: z.string().uuid(),
  url: z.string().url(),
  expiresAt: z.string().datetime(),
});

export const designTaskStatusSchema = z.enum([
  'QUEUED',
  'RUNNING',
  'VALIDATING',
  'COMMITTING',
  'SUCCEEDED',
  'FAILED',
  'CANCELLED',
  'CONFLICT',
]);

export const designTaskScopeSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('PAGE'), targetPath: z.string().min(1).max(512) }).strict(),
  z.object({ type: z.literal('PROJECT') }).strict(),
]);

export const createDesignTaskSchema = z.object({
  modelConfigId: z.string().uuid().nullable().optional(),
  conversationId: z.string().uuid().optional(),
  baseRevisionId: z.string().uuid(),
  instruction: z.string().trim().min(1, '请输入设计要求').max(8_000, '设计要求不能超过 8000 个字符'),
  scope: designTaskScopeSchema,
}).strict();

export const candidateFileChangesSchema = z.object({
  summary: z.string().trim().min(1).max(500),
  operations: z.array(fileOperationSchema).min(1).max(20),
}).strict();

export const createDesignTaskResponseSchema = z.object({
  taskId: z.string().uuid(),
  conversationId: z.string().uuid(),
  status: designTaskStatusSchema,
  eventsUrl: z.string(),
});

export const designTaskSchema = z.object({
  streamEvents: z.array(modelStreamProgressSchema).max(40).default([]),
  id: z.string().uuid(),
  projectId: z.string().uuid(),
  conversationId: z.string().uuid(),
  scope: z.enum(['PAGE', 'PROJECT']),
  targetPath: z.string().nullable(),
  baseRevisionId: z.string().uuid(),
  resultRevisionId: z.string().uuid().nullable(),
  status: designTaskStatusSchema,
  providerType: z.string(),
  modelId: z.string(),
  modelConfigId: z.string().uuid().nullable().optional(),
  providerName: z.string().nullable().optional(),
  providerHost: z.string().nullable().optional(),
  errorCode: z.string().nullable(),
  summary: z.string().nullable(),
  cancelRequestedAt: z.string().datetime().nullable(),
  startedAt: z.string().datetime().nullable(),
  finishedAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});

export const messageRoleSchema = z.enum(['user', 'assistant', 'system-event']);

export const conversationMessageSchema = z.object({
  id: z.string().uuid(),
  conversationId: z.string().uuid(),
  role: messageRoleSchema,
  content: z.string(),
  taskId: z.string().uuid().nullable(),
  taskScope: designTaskScopeSchema.nullable().default(null),
  createdAt: z.string().datetime(),
});

export const conversationMessagesSchema = z.object({
  conversationId: z.string().uuid().nullable(),
  items: z.array(conversationMessageSchema),
});

export const taskEventSchema = z.object({
  id: z.number().int().positive(),
  taskId: z.string().uuid(),
  eventType: z.string(),
  payload: z.record(z.unknown()),
  createdAt: z.string().datetime(),
});

export const modelStatusSchema = z.object({
  providerType: z.string(),
  modelId: z.string(),
  configured: z.boolean(),
  mode: z.enum(['development', 'external']),
});

export type RevisionSource = z.infer<typeof revisionSourceSchema>;
export type ValidationIssue = z.infer<typeof validationIssueSchema>;
export type ApiErrorBody = z.infer<typeof apiErrorSchema>;
export type HealthResponse = z.infer<typeof healthResponseSchema>;
export type ProjectFile = z.infer<typeof projectFileSchema>;
export type ProjectSummary = z.infer<typeof projectSummarySchema>;
export type ProjectDetail = z.infer<typeof projectDetailSchema>;
export type CreateProjectInput = z.infer<typeof createProjectSchema>;
export type ImportProjectFile = z.infer<typeof importProjectFileSchema>;
export type ImportProjectInput = z.infer<typeof importProjectSchema>;
export type FileOperation = z.infer<typeof fileOperationSchema>;
export type CommitFilesInput = z.infer<typeof commitFilesSchema>;
export type CommitResult = z.infer<typeof commitResultSchema>;
export type RenameFileInput = z.infer<typeof renameFileSchema>;
export type RenameFileResult = z.infer<typeof renameFileResultSchema>;
export type FileContent = z.infer<typeof fileContentSchema>;
export type RevisionSummary = z.infer<typeof revisionSummarySchema>;
export type CreatePreviewSessionInput = z.infer<typeof createPreviewSessionSchema>;
export type PreviewSession = z.infer<typeof previewSessionSchema>;
export type DesignTaskStatus = z.infer<typeof designTaskStatusSchema>;
export type DesignTaskScope = z.infer<typeof designTaskScopeSchema>;
export type CreateDesignTaskInput = z.infer<typeof createDesignTaskSchema>;
export type CandidateFileChanges = z.infer<typeof candidateFileChangesSchema>;
export type CreateDesignTaskResponse = z.infer<typeof createDesignTaskResponseSchema>;
export type DesignTask = z.infer<typeof designTaskSchema>;
export type MessageRole = z.infer<typeof messageRoleSchema>;
export type ConversationMessage = z.infer<typeof conversationMessageSchema>;
export type TaskEvent = z.infer<typeof taskEventSchema>;
export type ModelStatus = z.infer<typeof modelStatusSchema>;
