import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  appendSessionMessage,
  clearSessionMessages,
  getSessionById,
  getSessionMessages,
  listSessions,
  upsertSession,
} from '../db/repository.ts';
import {
  CURATED_GROK_MODELS,
  type GrokMessage,
  callGrokChatCompletion,
  callGrokResponsesWithSearch,
  fetchGrokModels,
  isXaiConfigured,
} from './grokClient.ts';

export interface McpToolParameterMeta {
  name: string;
  type: 'string' | 'number' | 'boolean' | 'select' | 'json';
  required: boolean;
  description: string;
  defaultValue?: string | number | boolean;
  options?: string[];
}

export interface McpToolMeta {
  name: string;
  title: string;
  description: string;
  usesMemory: boolean;
  parameters: McpToolParameterMeta[];
}

export const MCP_TOOL_CATALOG: McpToolMeta[] = [
  {
    name: 'grok_chat',
    title: 'Grok Chat (Stateful)',
    description:
      'Send a conversational prompt to Grok with persistent session memory automatically loaded from storage and appended after each turn.',
    usesMemory: true,
    parameters: [
      {
        name: 'prompt',
        type: 'string',
        required: true,
        description: 'User prompt to send to Grok.',
      },
      {
        name: 'session_id',
        type: 'string',
        required: false,
        defaultValue: 'default-session',
        description: 'Persistent session identifier used to load and save memory.',
      },
      {
        name: 'model',
        type: 'select',
        required: false,
        defaultValue: 'grok-3',
        options: ['grok-4', 'grok-3', 'grok-3-fast', 'grok-3-mini', 'grok-2-vision-1212'],
        description: 'xAI Grok model identifier.',
      },
      {
        name: 'system_prompt',
        type: 'string',
        required: false,
        description: 'Optional system instruction saved on the session.',
      },
      {
        name: 'memory_window',
        type: 'number',
        required: false,
        defaultValue: 20,
        description: 'Maximum prior turns injected as conversation context.',
      },
      {
        name: 'temperature',
        type: 'number',
        required: false,
        defaultValue: 0.7,
        description: 'Sampling temperature (0.0 to 2.0).',
      },
      {
        name: 'reset_session',
        type: 'boolean',
        required: false,
        defaultValue: false,
        description: 'Clear prior conversation history for this session before running.',
      },
    ],
  },
  {
    name: 'grok_reason',
    title: 'Grok Reasoning',
    description:
      'Deep analytical reasoning with Grok reasoning models and persistent session context, returning both reasoning trace and synthesis.',
    usesMemory: true,
    parameters: [
      {
        name: 'prompt',
        type: 'string',
        required: true,
        description: 'Analytical question or problem statement.',
      },
      {
        name: 'session_id',
        type: 'string',
        required: false,
        defaultValue: 'default-session',
        description: 'Persistent session identifier.',
      },
      {
        name: 'model',
        type: 'select',
        required: false,
        defaultValue: 'grok-3-mini',
        options: ['grok-3-mini', 'grok-4'],
        description: 'Reasoning-capable Grok model.',
      },
      {
        name: 'reasoning_effort',
        type: 'select',
        required: false,
        defaultValue: 'high',
        options: ['low', 'high'],
        description: 'Depth of internal reasoning budget.',
      },
      {
        name: 'memory_window',
        type: 'number',
        required: false,
        defaultValue: 20,
        description: 'Number of prior turns included as context.',
      },
    ],
  },
  {
    name: 'grok_live_search',
    title: 'Grok Web & X Live Search',
    description:
      'Query real-time web pages and X posts via xAI Responses API tools (web_search & x_search) with session history continuity.',
    usesMemory: true,
    parameters: [
      {
        name: 'query',
        type: 'string',
        required: true,
        description: 'Search question or topic for Grok to investigate live.',
      },
      {
        name: 'session_id',
        type: 'string',
        required: false,
        defaultValue: 'default-session',
        description: 'Persistent session identifier.',
      },
      {
        name: 'model',
        type: 'select',
        required: false,
        defaultValue: 'grok-4',
        options: ['grok-4', 'grok-3'],
        description: 'Grok model for Responses API agentic search.',
      },
      {
        name: 'enable_web_search',
        type: 'boolean',
        required: false,
        defaultValue: true,
        description: 'Enable real-time web_search tool.',
      },
      {
        name: 'enable_x_search',
        type: 'boolean',
        required: false,
        defaultValue: true,
        description: 'Enable native x_search tool for X posts.',
      },
      {
        name: 'memory_window',
        type: 'number',
        required: false,
        defaultValue: 12,
        description: 'Number of prior turns included as context.',
      },
    ],
  },
  {
    name: 'grok_code_review',
    title: 'Grok Code Review',
    description:
      'Analyze code for security, performance, architecture, or bugs while preserving follow-up context in the session.',
    usesMemory: true,
    parameters: [
      {
        name: 'code',
        type: 'string',
        required: true,
        description: 'Source code snippet or diff to review.',
      },
      {
        name: 'language',
        type: 'string',
        required: false,
        defaultValue: 'typescript',
        description: 'Programming language of the snippet.',
      },
      {
        name: 'focus',
        type: 'select',
        required: false,
        defaultValue: 'security',
        options: ['security', 'performance', 'architecture', 'bugs'],
        description: 'Primary review dimension.',
      },
      {
        name: 'session_id',
        type: 'string',
        required: false,
        defaultValue: 'default-session',
        description: 'Persistent session identifier.',
      },
      {
        name: 'model',
        type: 'select',
        required: false,
        defaultValue: 'grok-3',
        options: ['grok-4', 'grok-3', 'grok-3-fast'],
        description: 'Grok model to perform the review.',
      },
    ],
  },
  {
    name: 'grok_structured_extract',
    title: 'Grok Structured Extract',
    description:
      'Extract strict JSON output conforming to a supplied JSON Schema, optionally grounded in session memory.',
    usesMemory: true,
    parameters: [
      {
        name: 'prompt',
        type: 'string',
        required: true,
        description: 'Unstructured source text or extraction instructions.',
      },
      {
        name: 'schema_name',
        type: 'string',
        required: true,
        defaultValue: 'extracted_record',
        description: 'Identifier for the target JSON schema.',
      },
      {
        name: 'json_schema',
        type: 'json',
        required: true,
        defaultValue:
          '{"type":"object","properties":{"summary":{"type":"string"},"entities":{"type":"array","items":{"type":"string"}}},"required":["summary","entities"],"additionalProperties":false}',
        description: 'Valid JSON Schema object defining the required output shape.',
      },
      {
        name: 'session_id',
        type: 'string',
        required: false,
        defaultValue: 'default-session',
        description: 'Persistent session identifier.',
      },
      {
        name: 'model',
        type: 'select',
        required: false,
        defaultValue: 'grok-3',
        options: ['grok-4', 'grok-3', 'grok-3-mini'],
        description: 'Grok model supporting structured outputs.',
      },
    ],
  },
  {
    name: 'grok_session_history',
    title: 'Inspect Session Memory',
    description:
      'Retrieve persisted conversation turns for a session ID, or list recent sessions when no session_id is passed.',
    usesMemory: false,
    parameters: [
      {
        name: 'session_id',
        type: 'string',
        required: false,
        description: 'Session ID to inspect (omit to list recent sessions).',
      },
      {
        name: 'limit',
        type: 'number',
        required: false,
        defaultValue: 20,
        description: 'Maximum turns or sessions to return.',
      },
    ],
  },
  {
    name: 'grok_session_clear',
    title: 'Clear Session Memory',
    description: 'Delete all persisted conversation turns for a given session ID.',
    usesMemory: false,
    parameters: [
      {
        name: 'session_id',
        type: 'string',
        required: true,
        description: 'Session ID whose stored conversation history should be cleared.',
      },
    ],
  },
  {
    name: 'grok_list_models',
    title: 'List Grok Models',
    description:
      'Query live models from https://api.x.ai/v1/models (or show the curated xAI model catalog if XAI_API_KEY is unset).',
    usesMemory: false,
    parameters: [],
  },
];

function resolveSessionId(
  explicitSessionId: string | undefined,
  transportSessionId: string | undefined,
  fallbackSessionId?: string
): string {
  const cleaned = explicitSessionId?.trim();
  if (cleaned) return cleaned.slice(0, 120);
  if (transportSessionId?.trim()) return transportSessionId.trim().slice(0, 120);
  if (fallbackSessionId?.trim()) return fallbackSessionId.trim().slice(0, 120);
  return 'default-session';
}

async function prepareSessionContext(params: {
  sessionId: string;
  userUid?: string | null;
  model: string;
  systemPrompt?: string;
  memoryWindow: number;
  resetSession?: boolean;
}): Promise<{
  historyMessages: GrokMessage[];
  effectiveSystemPrompt: string | null;
  priorTurnCount: number;
}> {
  const session = await upsertSession({
    id: params.sessionId,
    userUid: params.userUid ?? null,
    model: params.model,
    systemPrompt: params.systemPrompt,
    contextWindow: params.memoryWindow,
  });

  if (params.resetSession) {
    await clearSessionMessages(params.sessionId);
  }

  const stored = await getSessionMessages(params.sessionId, params.memoryWindow);
  const historyMessages: GrokMessage[] = stored
    .filter(
      (msg): msg is typeof msg & { role: 'user' | 'assistant' | 'system' } =>
        msg.role === 'user' || msg.role === 'assistant' || msg.role === 'system'
    )
    .map((msg) => ({
      role: msg.role,
      content: msg.content,
    }));

  const effectiveSystemPrompt =
    params.systemPrompt ?? session.systemPrompt ?? null;

  return {
    historyMessages,
    effectiveSystemPrompt,
    priorTurnCount: historyMessages.length,
  };
}

function buildFinalMessages(
  systemPrompt: string | null,
  history: GrokMessage[],
  userPrompt: string
): GrokMessage[] {
  const messages: GrokMessage[] = [];
  if (systemPrompt && systemPrompt.trim().length > 0) {
    messages.push({ role: 'system', content: systemPrompt.trim() });
  }
  for (const item of history) {
    if (item.role !== 'system') {
      messages.push(item);
    }
  }
  messages.push({ role: 'user', content: userPrompt });
  return messages;
}

export function createGrokMcpServer(options?: {
  userUid?: string | null;
  defaultSessionId?: string;
}): McpServer {
  const server = new McpServer({
    name: 'grok-mcp-bridge',
    version: '1.0.0',
  });

  server.registerTool(
    'grok_chat',
    {
      title: 'Grok Chat (Stateful)',
      description:
        'Send a prompt to Grok with persistent session memory automatically loaded and saved across turns.',
      inputSchema: {
        prompt: z.string().min(1).describe('User prompt to send to Grok'),
        session_id: z
          .string()
          .optional()
          .describe('Session ID for persistent conversation memory'),
        model: z
          .string()
          .default('grok-3')
          .describe('Grok model ID (e.g. grok-4, grok-3, grok-3-fast, grok-3-mini)'),
        system_prompt: z
          .string()
          .optional()
          .describe('Optional system prompt stored on the session'),
        memory_window: z
          .number()
          .int()
          .min(0)
          .max(50)
          .default(20)
          .describe('Number of recent messages to inject as conversation context'),
        temperature: z.number().min(0).max(2).optional(),
        max_tokens: z.number().int().min(1).max(32768).optional(),
        reset_session: z
          .boolean()
          .default(false)
          .describe('Clear previous session history before calling Grok'),
      },
    },
    async (args, extra) => {
      const sessionId = resolveSessionId(
        args.session_id,
        extra.sessionId,
        options?.defaultSessionId
      );

      try {
        const ctx = await prepareSessionContext({
          sessionId,
          userUid: options?.userUid,
          model: args.model,
          systemPrompt: args.system_prompt,
          memoryWindow: args.memory_window,
          resetSession: args.reset_session,
        });

        const messages = buildFinalMessages(
          ctx.effectiveSystemPrompt,
          ctx.historyMessages,
          args.prompt
        );

        const result = await callGrokChatCompletion({
          model: args.model,
          messages,
          temperature: args.temperature,
          maxTokens: args.max_tokens,
        });

        await appendSessionMessage({
          sessionId,
          role: 'user',
          content: args.prompt,
          toolName: 'grok_chat',
          model: args.model,
        });
        await appendSessionMessage({
          sessionId,
          role: 'assistant',
          content: result.content,
          toolName: 'grok_chat',
          model: result.model,
        });

        return {
          content: [
            {
              type: 'text',
              text: `${result.content}\n\n---\nSession: ${sessionId} · Model: ${result.model} · Context turns injected: ${ctx.priorTurnCount}`,
            },
          ],
        };
      } catch (error) {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: error instanceof Error ? error.message : 'Grok request failed.',
            },
          ],
        };
      }
    }
  );

  server.registerTool(
    'grok_reason',
    {
      title: 'Grok Reasoning',
      description:
        'Run deep reasoning with Grok reasoning models and persistent session memory.',
      inputSchema: {
        prompt: z.string().min(1),
        session_id: z.string().optional(),
        model: z.string().default('grok-3-mini'),
        reasoning_effort: z.enum(['low', 'high']).default('high'),
        memory_window: z.number().int().min(0).max(50).default(20),
      },
    },
    async (args, extra) => {
      const sessionId = resolveSessionId(
        args.session_id,
        extra.sessionId,
        options?.defaultSessionId
      );

      try {
        const ctx = await prepareSessionContext({
          sessionId,
          userUid: options?.userUid,
          model: args.model,
          memoryWindow: args.memory_window,
        });

        const messages = buildFinalMessages(
          ctx.effectiveSystemPrompt,
          ctx.historyMessages,
          args.prompt
        );

        const result = await callGrokChatCompletion({
          model: args.model,
          messages,
          reasoningEffort: args.reasoning_effort,
        });

        await appendSessionMessage({
          sessionId,
          role: 'user',
          content: args.prompt,
          toolName: 'grok_reason',
          model: args.model,
        });
        await appendSessionMessage({
          sessionId,
          role: 'assistant',
          content: result.content,
          toolName: 'grok_reason',
          model: result.model,
        });

        const reasoningSection = result.reasoningContent
          ? `### Reasoning Trace\n${result.reasoningContent}\n\n### Final Answer\n`
          : '';

        return {
          content: [
            {
              type: 'text',
              text: `${reasoningSection}${result.content}\n\n---\nSession: ${sessionId} · Model: ${result.model} · Effort: ${args.reasoning_effort} · Context turns: ${ctx.priorTurnCount}`,
            },
          ],
        };
      } catch (error) {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: error instanceof Error ? error.message : 'Grok reasoning failed.',
            },
          ],
        };
      }
    }
  );

  server.registerTool(
    'grok_live_search',
    {
      title: 'Grok Web & X Live Search',
      description:
        'Search real-time web pages and X posts using xAI Responses API tools with session memory.',
      inputSchema: {
        query: z.string().min(1),
        session_id: z.string().optional(),
        model: z.string().default('grok-4'),
        enable_web_search: z.boolean().default(true),
        enable_x_search: z.boolean().default(true),
        memory_window: z.number().int().min(0).max(50).default(12),
      },
    },
    async (args, extra) => {
      const sessionId = resolveSessionId(
        args.session_id,
        extra.sessionId,
        options?.defaultSessionId
      );

      try {
        const ctx = await prepareSessionContext({
          sessionId,
          userUid: options?.userUid,
          model: args.model,
          memoryWindow: args.memory_window,
        });

        const messages = buildFinalMessages(
          ctx.effectiveSystemPrompt,
          ctx.historyMessages,
          args.query
        );

        const result = await callGrokResponsesWithSearch({
          model: args.model,
          messages,
          enableWebSearch: args.enable_web_search,
          enableXSearch: args.enable_x_search,
        });

        const citationsBlock =
          result.citations.length > 0
            ? `\n\n### Sources\n${result.citations
                .map((c) => `- ${c.title ? `${c.title}: ` : ''}${c.url}`)
                .join('\n')}`
            : '';

        await appendSessionMessage({
          sessionId,
          role: 'user',
          content: args.query,
          toolName: 'grok_live_search',
          model: args.model,
        });
        await appendSessionMessage({
          sessionId,
          role: 'assistant',
          content: `${result.content}${citationsBlock}`,
          toolName: 'grok_live_search',
          model: result.model,
        });

        return {
          content: [
            {
              type: 'text',
              text: `${result.content}${citationsBlock}\n\n---\nSession: ${sessionId} · Model: ${result.model} · Context turns: ${ctx.priorTurnCount}`,
            },
          ],
        };
      } catch (error) {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: error instanceof Error ? error.message : 'Grok live search failed.',
            },
          ],
        };
      }
    }
  );

  server.registerTool(
    'grok_code_review',
    {
      title: 'Grok Code Review',
      description:
        'Perform a focused code review using Grok and persist findings in session memory.',
      inputSchema: {
        code: z.string().min(1),
        language: z.string().default('typescript'),
        focus: z
          .enum(['security', 'performance', 'architecture', 'bugs'])
          .default('security'),
        session_id: z.string().optional(),
        model: z.string().default('grok-3'),
      },
    },
    async (args, extra) => {
      const sessionId = resolveSessionId(
        args.session_id,
        extra.sessionId,
        options?.defaultSessionId
      );

      const prompt = `Review the following ${args.language} code with a primary focus on ${args.focus}. Provide concrete findings, severity, and minimal remediation code.\n\n\`\`\`${args.language}\n${args.code}\n\`\`\``;

      try {
        const ctx = await prepareSessionContext({
          sessionId,
          userUid: options?.userUid,
          model: args.model,
          memoryWindow: 12,
        });

        const messages = buildFinalMessages(
          ctx.effectiveSystemPrompt ??
            'You are a principal software engineer delivering concise, high-signal code reviews.',
          ctx.historyMessages,
          prompt
        );

        const result = await callGrokChatCompletion({
          model: args.model,
          messages,
          temperature: 0.2,
        });

        await appendSessionMessage({
          sessionId,
          role: 'user',
          content: prompt,
          toolName: 'grok_code_review',
          model: args.model,
        });
        await appendSessionMessage({
          sessionId,
          role: 'assistant',
          content: result.content,
          toolName: 'grok_code_review',
          model: result.model,
        });

        return {
          content: [
            {
              type: 'text',
              text: `${result.content}\n\n---\nSession: ${sessionId} · Model: ${result.model} · Focus: ${args.focus}`,
            },
          ],
        };
      } catch (error) {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: error instanceof Error ? error.message : 'Code review failed.',
            },
          ],
        };
      }
    }
  );

  server.registerTool(
    'grok_structured_extract',
    {
      title: 'Grok Structured Extract',
      description:
        'Extract JSON conforming strictly to a JSON Schema using Grok with session context.',
      inputSchema: {
        prompt: z.string().min(1),
        schema_name: z.string().min(1).default('extracted_record'),
        json_schema: z.union([z.string(), z.record(z.string(), z.unknown())]),
        session_id: z.string().optional(),
        model: z.string().default('grok-3'),
      },
    },
    async (args, extra) => {
      const sessionId = resolveSessionId(
        args.session_id,
        extra.sessionId,
        options?.defaultSessionId
      );

      let parsedSchema: Record<string, unknown>;
      try {
        parsedSchema =
          typeof args.json_schema === 'string'
            ? (JSON.parse(args.json_schema) as Record<string, unknown>)
            : args.json_schema;
      } catch {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: 'Invalid json_schema argument: must be a valid JSON Schema object.',
            },
          ],
        };
      }

      try {
        const ctx = await prepareSessionContext({
          sessionId,
          userUid: options?.userUid,
          model: args.model,
          memoryWindow: 12,
        });

        const messages = buildFinalMessages(
          ctx.effectiveSystemPrompt,
          ctx.historyMessages,
          args.prompt
        );

        const result = await callGrokChatCompletion({
          model: args.model,
          messages,
          temperature: 0.1,
          responseFormat: {
            type: 'json_schema',
            json_schema: {
              name: args.schema_name,
              strict: true,
              schema: parsedSchema,
            },
          },
        });

        await appendSessionMessage({
          sessionId,
          role: 'user',
          content: args.prompt,
          toolName: 'grok_structured_extract',
          model: args.model,
        });
        await appendSessionMessage({
          sessionId,
          role: 'assistant',
          content: result.content,
          toolName: 'grok_structured_extract',
          model: result.model,
        });

        return {
          content: [
            {
              type: 'text',
              text: result.content,
            },
          ],
        };
      } catch (error) {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text:
                error instanceof Error ? error.message : 'Structured extraction failed.',
            },
          ],
        };
      }
    }
  );

  server.registerTool(
    'grok_session_history',
    {
      title: 'Inspect Session Memory',
      description: 'Read stored conversation history for a session or list active sessions.',
      inputSchema: {
        session_id: z.string().optional(),
        limit: z.number().int().min(1).max(100).default(20),
      },
    },
    async (args) => {
      try {
        if (!args.session_id) {
          const sessions = await listSessions(args.limit);
          return {
            content: [
              {
                type: 'text',
                text: JSON.stringify(
                  {
                    sessions: sessions.map((s) => ({
                      id: s.id,
                      title: s.title,
                      model: s.model,
                      messageCount: s.messageCount,
                      contextWindow: s.contextWindow,
                      updatedAt: s.updatedAt,
                    })),
                  },
                  null,
                  2
                ),
              },
            ],
          };
        }

        const session = await getSessionById(args.session_id);
        const messages = await getSessionMessages(args.session_id, args.limit);
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  session: session ?? null,
                  messages: messages.map((m) => ({
                    id: m.id,
                    role: m.role,
                    content: m.content,
                    toolName: m.toolName,
                    model: m.model,
                    createdAt: m.createdAt,
                  })),
                },
                null,
                2
              ),
            },
          ],
        };
      } catch (error) {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text:
                error instanceof Error
                  ? error.message
                  : 'Failed to inspect session history.',
            },
          ],
        };
      }
    }
  );

  server.registerTool(
    'grok_session_clear',
    {
      title: 'Clear Session Memory',
      description: 'Clear all persisted conversation messages for a session ID.',
      inputSchema: {
        session_id: z.string().min(1),
      },
    },
    async (args) => {
      try {
        await clearSessionMessages(args.session_id);
        return {
          content: [
            {
              type: 'text',
              text: `Cleared conversation history for session "${args.session_id}".`,
            },
          ],
        };
      } catch (error) {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text:
                error instanceof Error
                  ? error.message
                  : 'Failed to clear session history.',
            },
          ],
        };
      }
    }
  );

  server.registerTool(
    'grok_list_models',
    {
      title: 'List Grok Models',
      description: 'Fetch available Grok models from xAI.',
      inputSchema: {},
    },
    async () => {
      try {
        const result = await fetchGrokModels();
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(result, null, 2),
            },
          ],
        };
      } catch (error) {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text:
                error instanceof Error ? error.message : 'Failed to list Grok models.',
            },
          ],
        };
      }
    }
  );

  server.registerResource(
    'grok-models',
    'grok://models',
    {
      title: 'Grok Model Catalog',
      description: 'Available xAI Grok models and capabilities.',
      mimeType: 'application/json',
    },
    async () => {
      const liveData = await fetchGrokModels().catch(() => ({
        live: false,
        models: CURATED_GROK_MODELS.map((m) => ({ id: m.id, owned_by: 'xai' })),
      }));
      return {
        contents: [
          {
            uri: 'grok://models',
            mimeType: 'application/json',
            text: JSON.stringify(
              {
                live: liveData.live,
                models: liveData.models,
                curated: CURATED_GROK_MODELS,
              },
              null,
              2
            ),
          },
        ],
      };
    }
  );

  server.registerResource(
    'grok-capabilities',
    'grok://capabilities',
    {
      title: 'MCP Server Capabilities',
      description: 'Server transport, persistent memory, and tool catalog metadata.',
      mimeType: 'application/json',
    },
    async () => ({
      contents: [
        {
          uri: 'grok://capabilities',
          mimeType: 'application/json',
          text: JSON.stringify(
            {
              server: 'grok-mcp-bridge',
              version: '1.0.0',
              xaiConfigured: isXaiConfigured(),
              sessionMemory: 'persistent-sliding-window',
              tools: MCP_TOOL_CATALOG.map((t) => t.name),
            },
            null,
            2
          ),
        },
      ],
    })
  );

  server.registerPrompt(
    'x_trend_brief',
    {
      title: 'X & Web Discourse Brief',
      description: 'Synthesize real-time X and web sentiment on a topic via Grok.',
      argsSchema: {
        topic: z.string().min(1),
        timeframe: z.string().default('last 48 hours'),
      },
    },
    async ({ topic, timeframe }) => ({
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: `Use grok_live_search with both web_search and x_search enabled to summarize key arguments, credible sources, and emerging consensus on "${topic}" over the ${timeframe}.`,
          },
        },
      ],
    })
  );

  server.registerPrompt(
    'first_principles_audit',
    {
      title: 'First-Principles Architecture Audit',
      description: 'Audit a technical design or system proposal from first principles.',
      argsSchema: {
        subject: z.string().min(1),
        constraints: z.string().default('latency, security, and operational simplicity'),
      },
    },
    async ({ subject, constraints }) => ({
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: `Analyze "${subject}" from first principles using grok_reason. Evaluate bottlenecks, failure modes, and trade-offs against these constraints: ${constraints}.`,
          },
        },
      ],
    })
  );

  return server;
}
