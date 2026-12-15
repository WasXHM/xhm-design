import { candidateFileChangesSchema, type DesignTaskScope, type MessageRole, type TokenUsage, type ModelStreamProgress } from '@xhm-design/contracts';
import { z } from 'zod';

export type ProviderContextFile = {
  path: string;
  content: string;
  hash: string;
};

export type ProviderManifestEntry = {
  path: string;
  byteSize: number;
};

export type ProviderConversationMessage = {
  role: Extract<MessageRole, 'user' | 'assistant'>;
  content: string;
};

export type ProviderResponseCapture = {
  body: string;
  httpStatus: number | null;
  contentType: string | null;
  complete: boolean;
  truncated: boolean;
  redacted: boolean;
  usage?: TokenUsage;
  returnedModelId?: string | null;
  upstreamResponseId?: string | null;
  upstreamRequestId?: string | null;
};

export type ProviderRequest = {
  instruction: string;
  scope: DesignTaskScope;
  files: ProviderContextFile[];
  projectFileManifest: ProviderManifestEntry[];
  recentMessages: ProviderConversationMessage[];
  signal: AbortSignal;
  onProgress?: (message: string) => void;
  onStreamProgress?: (progress: ModelStreamProgress) => Promise<void>;
  onResponse?: (response: ProviderResponseCapture) => Promise<void>;
};

// Adapters append usage metadata after validating the model's strict file-change payload.
export const providerResultSchema = candidateFileChangesSchema.extend({
  usage: z.object({
    inputTokens: z.number().int().nonnegative().optional(),
    outputTokens: z.number().int().nonnegative().optional(),
  }).strict().optional(),
});

export type ProviderResult = z.infer<typeof providerResultSchema>;

export interface ProviderAdapter {
  readonly providerType: string;
  readonly modelId: string;
  readonly configured: boolean;
  generateFileChanges(input: ProviderRequest): Promise<ProviderResult>;
}

export class ProviderError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly retryable = false,
  ) {
    super(message);
    this.name = 'ProviderError';
  }
}
