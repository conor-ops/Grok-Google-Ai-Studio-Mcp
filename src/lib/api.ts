export interface ServerStatus {
  xaiConfigured: boolean;
  mcpAuthConfigured: boolean;
  protocolVersion: string;
  serverName: string;
  serverVersion: string;
  appUrl: string;
  endpoints: {
    streamableHttp: string;
    sse: string;
  };
  counts: {
    tools: number;
    resources: number;
    prompts: number;
    sessions: number;
    recentRequests: number;
  };
}

export interface ToolParameterMeta {
  name: string;
  type: 'string' | 'number' | 'boolean' | 'select' | 'json';
  required: boolean;
  description: string;
  defaultValue?: string | number | boolean;
  options?: string[];
}

export interface ToolMeta {
  name: string;
  title: string;
  description: string;
  usesMemory: boolean;
  parameters: ToolParameterMeta[];
}

export interface ResourceMeta {
  uri: string;
  name: string;
  mimeType: string;
  description: string;
}

export interface PromptMeta {
  name: string;
  description: string;
  arguments: string[];
}

export interface CatalogResponse {
  tools: ToolMeta[];
  resources: ResourceMeta[];
  prompts: PromptMeta[];
}

export interface McpSessionRecord {
  id: string;
  userUid: string | null;
  title: string;
  model: string;
  systemPrompt: string | null;
  contextWindow: number;
  messageCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface McpMessageRecord {
  id: number;
  sessionId: string;
  role: 'system' | 'user' | 'assistant';
  content: string;
  toolName: string | null;
  model: string | null;
  tokenEstimate: number;
  createdAt: string;
}

export interface McpRequestLogRecord {
  id: number;
  sessionId: string | null;
  method: string;
  statusCode: number;
  durationMs: number;
  source: string;
  errorMessage: string | null;
  createdAt: string;
}

export interface InspectorRpcResponse {
  durationMs: number;
  wireRequest: Record<string, unknown>;
  wireResponse: {
    jsonrpc: string;
    id: string;
    result?: unknown;
    error?: { code: number; message: string };
  };
}

export async function apiFetch<T>(
  path: string,
  token: string,
  init?: RequestInit
): Promise<T> {
  const headers = new Headers(init?.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (init?.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(path, {
    ...init,
    headers,
  });

  if (!res.ok) {
    const errPayload = (await res.json().catch(() => null)) as
      | { error?: string; wireResponse?: { error?: { message?: string } } }
      | null;
    const message =
      errPayload?.error ||
      errPayload?.wireResponse?.error?.message ||
      `Request failed (${res.status})`;
    throw new Error(message);
  }

  return (await res.json()) as T;
}
