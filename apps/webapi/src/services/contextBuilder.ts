import { posix } from 'node:path';
import type { DesignTaskScope } from '@xhm-design/contracts';
import { env } from '../config/env.js';
import { AppError } from '../errors/AppError.js';
import type { DesignTaskModel } from '../models/DesignTask.js';
import { designTaskRepository } from '../repositories/designTasks.js';
import { projectRepository, type ManifestEntry } from '../repositories/projects.js';
import { blobStore, type LocalBlobStore } from '../storage/BlobStore.js';
import { assertTextPath, normalizeProjectPath } from '../storage/pathGuard.js';
import type { ProviderConversationMessage, ProviderContextFile } from '../providers/types.js';

export type DesignTaskContext = {
  scope: DesignTaskScope;
  files: ProviderContextFile[];
  projectFileManifest: Array<{ path: string; byteSize: number }>;
  recentMessages: ProviderConversationMessage[];
  allowedPaths: Set<string>;
};

type ContextTask = Pick<
  DesignTaskModel,
  'projectId' | 'conversationId' | 'scope' | 'targetPath' | 'baseRevisionId'
>;

function referencedPaths(htmlPath: string, content: string) {
  const result = new Set<string>();
  const directory = posix.dirname(htmlPath);
  const attributePattern = /\b(?:href|src)\s*=\s*["']([^"']+)["']/gi;
  for (const match of content.matchAll(attributePattern)) {
    const reference = match[1]?.split(/[?#]/, 1)[0];
    if (!reference || /^(?:[a-z]+:|\/\/|#|\/)/i.test(reference)) continue;
    try {
      const resolved = posix.normalize(posix.join(directory, reference));
      const path = normalizeProjectPath(resolved);
      assertTextPath(path);
      if (path.toLowerCase().endsWith('.html')) continue;
      result.add(path);
    } catch {
      // Invalid and binary references stay in the manifest but never enter model context.
    }
  }
  return result;
}

async function readContextFile(store: LocalBlobStore, entry: ManifestEntry): Promise<ProviderContextFile> {
  assertTextPath(entry.path);
  return {
    path: entry.path,
    content: (await store.getBuffer(entry.blobHash)).toString('utf8'),
    hash: entry.blobHash,
  };
}

export function createContextBuilder(
  store: LocalBlobStore = blobStore,
  projects: Pick<typeof projectRepository, 'revisionFiles'> = projectRepository,
  tasks: Pick<typeof designTaskRepository, 'messagesForConversation'> = designTaskRepository,
  maxContextBytes = env.MODEL_MAX_CONTEXT_BYTES,
) {
  return {
    async build(task: ContextTask): Promise<DesignTaskContext> {
      const manifest = await projects.revisionFiles(task.projectId, task.baseRevisionId);
      const scope: DesignTaskScope = task.scope === 'PAGE'
        ? { type: 'PAGE', targetPath: task.targetPath ?? '' }
        : { type: 'PROJECT' };

      let selected: ManifestEntry[];
      if (scope.type === 'PAGE') {
        const target = manifest.find(file => file.path === scope.targetPath);
        if (!target || !target.path.toLowerCase().endsWith('.html')) {
          throw new AppError(422, 'CHANGE_REJECTED', '任务目标页面不在基线版本中。');
        }
        const targetFile = await readContextFile(store, target);
        const references = referencedPaths(target.path, targetFile.content);
        selected = [target, ...manifest.filter(file => references.has(file.path))];
      } else {
        selected = manifest.filter(file => {
          try {
            assertTextPath(file.path);
            return true;
          } catch {
            return false;
          }
        });
      }

      const selectedBytes = selected.reduce((sum, file) => sum + file.byteSize, 0);
      if (selectedBytes > maxContextBytes) {
        throw new AppError(413, 'MODEL_CONTEXT_TOO_LARGE', '任务上下文超过模型输入限制，请缩小到单个页面。');
      }
      const files = await Promise.all(selected.map(file => readContextFile(store, file)));
      const messages = await tasks.messagesForConversation(task.conversationId);
      const recentMessages = messages
        .filter((message): message is typeof message & { role: 'user' | 'assistant' } => (
          message.role === 'user' || message.role === 'assistant'
        ))
        .slice(-8)
        .map(message => ({ role: message.role, content: message.content }));

      return {
        scope,
        files,
        projectFileManifest: manifest.map(file => ({ path: file.path, byteSize: file.byteSize })),
        recentMessages,
        allowedPaths: new Set(files.map(file => file.path)),
      };
    },
  };
}

export const contextBuilder = createContextBuilder();
export type ContextBuilder = ReturnType<typeof createContextBuilder>;
