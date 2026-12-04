import { PassThrough } from 'node:stream';
import archiver from 'archiver';
import { projectRepository } from '../repositories/projects.js';
import { blobStore, type LocalBlobStore } from '../storage/BlobStore.js';

function safeArchiveName(name: string) {
  const withoutControls = [...name.normalize('NFC')]
    .filter(character => character.charCodeAt(0) >= 32)
    .join('');
  const value = withoutControls.replace(/[\\/:*?"<>|]/g, '-').trim();
  return value.slice(0, 80) || 'xhm-design-project';
}

export function createExportService(store: LocalBlobStore = blobStore) {
  return {
    async createArchive(projectId: string, revisionId?: string) {
      const project = await projectRepository.requireProject(projectId);
      const fixedRevisionId = revisionId ?? project.currentRevisionId!;
      const manifest = await projectRepository.revisionFiles(projectId, fixedRevisionId);
      const archive = archiver('zip', { zlib: { level: 9 } });
      const stream = new PassThrough();
      archive.on('error', error => stream.destroy(error));
      archive.pipe(stream);
      const root = safeArchiveName(project.name);
      for (const file of manifest) {
        archive.append(store.getStream(file.blobHash), { name: `${root}/${file.path}` });
      }
      void archive.finalize();
      return {
        stream,
        fileName: `${root}.zip`,
        revisionId: fixedRevisionId,
      };
    },
  };
}

export const exportService = createExportService();
export type ExportService = ReturnType<typeof createExportService>;
