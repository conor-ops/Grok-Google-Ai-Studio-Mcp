const XAI_BASE_URL = 'https://api.x.ai/v1';

export interface GrokMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface GrokChatOptions {
  model: string;
  messages: GrokMessage[];
  temperature?: number;
  maxTokens?: number;
  reasoningEffort?: 'low' | 'high';
  responseFormat?: {
    type: 'json_schema';
    json_schema: {
      name: string;
      strict: boolean;
      schema: Record<string, unknown>;
    };
  };
}

export interface GrokChatResult {
  content: string;
  reasoningContent: string | null;
  model: string;
  usage: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  } | null;
}

export interface GrokSearchOptions {
  model: string;
  messages: GrokMessage[];
  enableWebSearch: boolean;
  enableXSearch: boolean;
}

export interface GrokSearchResult {
  content: string;
  citations: Array<{ title?: string; url: string }>;
  model: string;
}

export const CURATED_GROK_MODELS = [
  {
    id: 'grok-4',
    family: 'Grok 4',
    summary: 'Flagship reasoning and general intelligence model',
    capabilities: ['chat', 'reasoning', 'structured-output', 'live-search'],
  },
  {
    id: 'grok-3',
    family: 'Grok 3',
    summary: 'Balanced frontier chat, coding, and synthesis model',
    capabilities: ['chat', 'structured-output', 'live-search'],
  },
  {
    id: 'grok-3-fast',
    family: 'Grok 3 Fast',
    summary: 'Low-latency variant for interactive agent tool loops',
    capabilities: ['chat', 'structured-output'],
  },
  {
    id: 'grok-3-mini',
    family: 'Grok 3 Mini',
    summary: 'Fast reasoning model supporting low and high reasoning effort',
    capabilities: ['chat', 'reasoning', 'structured-output'],
  },
  {
    id: 'grok-2-vision-1212',
    family: 'Grok 2 Vision',
    summary: 'Multimodal model for visual inspection and structured extraction',
    capabilities: ['chat', 'vision'],
  },
];

function getXaiApiKey(): string {
  const apiKey = (process.env.XAI_API_KEY ?? '').trim();
  if (!apiKey) {
    throw new Error(
      'XAI_API_KEY is not configured on the server. Add XAI_API_KEY in Settings -> Secrets to enable live Grok calls.'
    );
  }
  return apiKey;
}

export function isXaiConfigured(): boolean {
  return Boolean((process.env.XAI_API_KEY ?? '').trim());
}

export async function callGrokChatCompletion(
  options: GrokChatOptions
): Promise<GrokChatResult> {
  const apiKey = getXaiApiKey();

  const payload: Record<string, unknown> = {
    model: options.model,
    messages: options.messages,
  };

  if (options.temperature !== undefined) {
    payload.temperature = options.temperature;
  }
  if (options.maxTokens !== undefined) {
    payload.max_tokens = options.maxTokens;
  }
  if (options.reasoningEffort) {
    payload.reasoning_effort = options.reasoningEffort;
  }
  if (options.responseFormat) {
    payload.response_format = options.responseFormat;
  }

  const response = await fetch(`${XAI_BASE_URL}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const errBody = await response.text().catch(() => '');
    throw new Error(
      `xAI API returned ${response.status} ${response.statusText}${errBody ? `: ${errBody.slice(0, 300)}` : ''}`
    );
  }

  const data = (await response.json()) as {
    model?: string;
    choices?: Array<{
      message?: {
        content?: string;
        reasoning_content?: string;
      };
    }>;
    usage?: {
      prompt_tokens?: number;
      completion_tokens?: number;
      total_tokens?: number;
    };
  };

  const firstChoice = data.choices?.[0]?.message;
  const content = firstChoice?.content ?? '';
  const reasoningContent = firstChoice?.reasoning_content ?? null;

  return {
    content,
    reasoningContent,
    model: data.model ?? options.model,
    usage: data.usage
      ? {
          promptTokens: data.usage.prompt_tokens ?? 0,
          completionTokens: data.usage.completion_tokens ?? 0,
          totalTokens: data.usage.total_tokens ?? 0,
        }
      : null,
  };
}

export async function callGrokResponsesWithSearch(
  options: GrokSearchOptions
): Promise<GrokSearchResult> {
  const apiKey = getXaiApiKey();

  const tools: Array<{ type: string }> = [];
  if (options.enableWebSearch) {
    tools.push({ type: 'web_search' });
  }
  if (options.enableXSearch) {
    tools.push({ type: 'x_search' });
  }
  if (tools.length === 0) {
    tools.push({ type: 'web_search' });
  }

  const input = options.messages.map((msg) => ({
    role: msg.role,
    content: msg.content,
  }));

  const response = await fetch(`${XAI_BASE_URL}/responses`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: options.model,
      input,
      tools,
    }),
  });

  if (!response.ok) {
    const errBody = await response.text().catch(() => '');
    throw new Error(
      `xAI Responses API returned ${response.status} ${response.statusText}${errBody ? `: ${errBody.slice(0, 300)}` : ''}`
    );
  }

  const data = (await response.json()) as {
    model?: string;
    output_text?: string;
    output?: Array<{
      type?: string;
      content?: Array<{
        type?: string;
        text?: string;
        annotations?: Array<{
          type?: string;
          url?: string;
          title?: string;
        }>;
      }>;
    }>;
  };

  let text = data.output_text ?? '';
  const citations: Array<{ title?: string; url: string }> = [];
  const seenUrls = new Set<string>();

  if (Array.isArray(data.output)) {
    const parts: string[] = [];
    for (const item of data.output) {
      if (!Array.isArray(item.content)) continue;
      for (const block of item.content) {
        if (typeof block.text === 'string' && block.text.length > 0) {
          parts.push(block.text);
        }
        if (Array.isArray(block.annotations)) {
          for (const ann of block.annotations) {
            if (ann.url && !seenUrls.has(ann.url)) {
              seenUrls.add(ann.url);
              citations.push({ title: ann.title, url: ann.url });
            }
          }
        }
      }
    }
    if (!text && parts.length > 0) {
      text = parts.join('\n\n');
    }
  }

  return {
    content: text || 'No response content returned by Grok.',
    citations,
    model: data.model ?? options.model,
  };
}

export async function fetchGrokModels(): Promise<{
  live: boolean;
  models: Array<{ id: string; created?: number; owned_by?: string }>;
}> {
  if (!isXaiConfigured()) {
    return {
      live: false,
      models: CURATED_GROK_MODELS.map((m) => ({ id: m.id, owned_by: 'xai' })),
    };
  }

  const apiKey = getXaiApiKey();
  const response = await fetch(`${XAI_BASE_URL}/models`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${apiKey}`,
    },
  });

  if (!response.ok) {
    throw new Error(`xAI models request failed (${response.status})`);
  }

  const data = (await response.json()) as {
    data?: Array<{ id: string; created?: number; owned_by?: string }>;
  };

  return {
    live: true,
    models: Array.isArray(data.data) ? data.data : [],
  };
}
