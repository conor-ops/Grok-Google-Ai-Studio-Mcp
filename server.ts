import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express from 'express';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { SSEServerTransport } from '@modelcontextprotocol/sdk/server/sse.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { isInitializeRequest } from '@modelcontextprotocol/sdk/types.js';
import {
  clearSessionMessages,
  deleteSession,
  getSessionById,
  getSessionMessages,
  listRequestLogs,
  listSessions,
  recordRequestLog,
  upsertSession,
} from './src/db/repository.ts';
import { requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import { requireMcpBearerAuth } from './src/middleware/mcpAuth.ts';
import { isXaiConfigured } from './src/server/grokClient.ts';
import { createGrokMcpServer, MCP_TOOL_CATALOG } from './src/server/grokMcp.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT ?? 3000);

app.set('trust proxy', true);
app.use(express.json({ limit: '2mb' }));

// Active stateful MCP transports keyed by session ID
const streamableSessions = new Map<
  string,
  {
    transport: StreamableHTTPServerTransport;
    server: ReturnType<typeof createGrokMcpServer>;
  }
>();

const sseSessions = new Map<
  string,
  {
    transport: SSEServerTransport;
    server: ReturnType<typeof createGrokMcpServer>;
  }
>();

function getPublicBaseUrl(req: express.Request): string {
  const configured = (process.env.APP_URL ?? '').trim();
  if (configured && configured !== 'MY_APP_URL') {
    return configured.replace(/\/$/, '');
  }
  const proto = req.headers['x-forwarded-proto']?.toString() ?? req.protocol;
  const host = req.headers['x-forwarded-host']?.toString() ?? req.get('host') ?? `localhost:${PORT}`;
  return `${proto}://${host}`;
}

function summarizeRpcMethod(body: unknown): string {
  if (Array.isArray(body) && body.length > 0) {
    return summarizeRpcMethod(body[0]);
  }
  if (body && typeof body === 'object') {
    const record = body as Record<string, unknown>;
    const method = typeof record.method === 'string' ? record.method : 'unknown';
    if (method === 'tools/call' && record.params && typeof record.params === 'object') {
      const toolName = (record.params as Record<string, unknown>).name;
      if (typeof toolName === 'string') {
        return `tools/call:${toolName}`;
      }
    }
    return method;
  }
  return 'http-request';
}

function extractSessionIdFromBody(body: unknown): string | null {
  if (body && typeof body === 'object' && !Array.isArray(body)) {
    const params = (body as Record<string, unknown>).params;
    if (params && typeof params === 'object') {
      const args = (params as Record<string, unknown>).arguments;
      if (args && typeof args === 'object') {
        const sid = (args as Record<string, unknown>).session_id;
        if (typeof sid === 'string' && sid.trim()) {
          return sid.trim();
        }
      }
    }
  }
  return null;
}

// ============================================================================
// External MCP Endpoints — Protected by Constant-Time Bearer Auth Middleware
// ============================================================================

app.all('/mcp', requireMcpBearerAuth, async (req, res) => {
  const startedAt = Date.now();
  const headerSessionId = req.headers['mcp-session-id']?.toString();
  const rpcLabel = req.method === 'POST' ? summarizeRpcMethod(req.body) : `HTTP_${req.method}`;

  try {
    if (req.method === 'POST') {
      if (headerSessionId && streamableSessions.has(headerSessionId)) {
        const sessionEntry = streamableSessions.get(headerSessionId)!;
        await sessionEntry.transport.handleRequest(req, res, req.body);
        await recordRequestLog({
          sessionId: extractSessionIdFromBody(req.body) ?? headerSessionId,
          method: rpcLabel,
          statusCode: res.statusCode,
          durationMs: Date.now() - startedAt,
          source: 'mcp-http',
        });
        return;
      }

      if (!headerSessionId && isInitializeRequest(req.body)) {
        const transport = new StreamableHTTPServerTransport({
          sessionIdGenerator: () => crypto.randomUUID(),
          enableJsonResponse: true,
          onsessioninitialized: (sid) => {
            streamableSessions.set(sid, { transport, server });
          },
          onsessionclosed: (sid) => {
            streamableSessions.delete(sid);
          },
        });
        const server = createGrokMcpServer();
        transport.onclose = () => {
          if (transport.sessionId) {
            streamableSessions.delete(transport.sessionId);
          }
        };
        await server.connect(transport);
        await transport.handleRequest(req, res, req.body);
        await recordRequestLog({
          sessionId: transport.sessionId ?? null,
          method: rpcLabel,
          statusCode: res.statusCode,
          durationMs: Date.now() - startedAt,
          source: 'mcp-http',
        });
        return;
      }

      // Stateless fallback when client sends direct JSON-RPC POST without initialize handshake
      if (!headerSessionId) {
        const statelessTransport = new StreamableHTTPServerTransport({
          sessionIdGenerator: undefined,
          enableJsonResponse: true,
        });
        const server = createGrokMcpServer();
        res.on('close', () => {
          statelessTransport.close().catch(() => {});
          server.close().catch(() => {});
        });
        await server.connect(statelessTransport);
        await statelessTransport.handleRequest(req, res, req.body);
        await recordRequestLog({
          sessionId: extractSessionIdFromBody(req.body),
          method: rpcLabel,
          statusCode: res.statusCode,
          durationMs: Date.now() - startedAt,
          source: 'mcp-http',
        });
        return;
      }

      res.status(404).json({
        jsonrpc: '2.0',
        error: { code: -32000, message: 'Unknown or expired MCP session ID.' },
        id: null,
      });
      return;
    }

    if (req.method === 'GET' || req.method === 'DELETE') {
      if (!headerSessionId || !streamableSessions.has(headerSessionId)) {
        res.status(400).json({
          jsonrpc: '2.0',
          error: { code: -32000, message: 'Valid mcp-session-id header required.' },
          id: null,
        });
        return;
      }
      const sessionEntry = streamableSessions.get(headerSessionId)!;
      await sessionEntry.transport.handleRequest(req, res);
      return;
    }

    res.status(405).json({ error: 'Method not allowed' });
  } catch (error) {
    console.error('Error handling /mcp request:', error);
    await recordRequestLog({
      sessionId: extractSessionIdFromBody(req.body) ?? headerSessionId ?? null,
      method: rpcLabel,
      statusCode: 500,
      durationMs: Date.now() - startedAt,
      source: 'mcp-http',
      errorMessage: error instanceof Error ? error.message : 'Internal MCP error',
    });
    if (!res.headersSent) {
      res.status(500).json({
        jsonrpc: '2.0',
        error: { code: -32603, message: 'Internal MCP server error.' },
        id: null,
      });
    }
  }
});

app.get('/mcp/sse', requireMcpBearerAuth, async (req, res) => {
  try {
    const transport = new SSEServerTransport('/mcp/messages', res);
    const server = createGrokMcpServer();
    sseSessions.set(transport.sessionId, { transport, server });

    res.on('close', () => {
      sseSessions.delete(transport.sessionId);
      server.close().catch(() => {});
    });

    await server.connect(transport);
    await recordRequestLog({
      sessionId: transport.sessionId,
      method: 'sse/connect',
      statusCode: 200,
      durationMs: 0,
      source: 'mcp-sse',
    });
  } catch (error) {
    console.error('Error initializing SSE MCP session:', error);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Failed to establish SSE transport.' });
    }
  }
});

app.post('/mcp/messages', requireMcpBearerAuth, async (req, res) => {
  const startedAt = Date.now();
  const sessionId = req.query.sessionId?.toString();
  if (!sessionId || !sseSessions.has(sessionId)) {
    res.status(404).json({ error: 'SSE session not found.' });
    return;
  }

  const entry = sseSessions.get(sessionId)!;
  try {
    await entry.transport.handlePostMessage(req, res, req.body);
    await recordRequestLog({
      sessionId: extractSessionIdFromBody(req.body) ?? sessionId,
      method: summarizeRpcMethod(req.body),
      statusCode: res.statusCode,
      durationMs: Date.now() - startedAt,
      source: 'mcp-sse',
    });
  } catch (error) {
    console.error('Error handling /mcp/messages:', error);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Failed to handle SSE message.' });
    }
  }
});

// ============================================================================
// Studio Console API Routes — Protected by Firebase Auth
// ============================================================================

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.get('/api/status', requireAuth, async (req: AuthRequest, res) => {
  try {
    const baseUrl = getPublicBaseUrl(req);
    const sessions = await listSessions(200);
    const visibleSessions = sessions.filter(
      (s) => s.userUid === req.user?.uid || s.userUid === null
    );
    const logs = await listRequestLogs(40);

    res.json({
      xaiConfigured: isXaiConfigured(),
      mcpAuthConfigured: Boolean((process.env.MCP_AUTH_KEY ?? '').trim()),
      protocolVersion: '2025-03-26',
      serverName: 'grok-mcp-bridge',
      serverVersion: '1.0.0',
      appUrl: baseUrl,
      endpoints: {
        streamableHttp: `${baseUrl}/mcp`,
        sse: `${baseUrl}/mcp/sse`,
      },
      counts: {
        tools: MCP_TOOL_CATALOG.length,
        resources: 2,
        prompts: 2,
        sessions: visibleSessions.length,
        recentRequests: logs.length,
      },
    });
  } catch (error) {
    console.error('Failed to load server status:', error);
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to load server status.',
    });
  }
});

app.get('/api/catalog', requireAuth, (_req, res) => {
  res.json({
    tools: MCP_TOOL_CATALOG,
    resources: [
      {
        uri: 'grok://models',
        name: 'Grok Model Catalog',
        mimeType: 'application/json',
        description: 'Available xAI Grok models and capability matrix.',
      },
      {
        uri: 'grok://capabilities',
        name: 'MCP Server Capabilities',
        mimeType: 'application/json',
        description: 'Active server transports, session memory mode, and registered tools.',
      },
    ],
    prompts: [
      {
        name: 'x_trend_brief',
        description: 'Synthesize real-time X and web discourse on a topic via Grok.',
        arguments: ['topic', 'timeframe'],
      },
      {
        name: 'first_principles_audit',
        description: 'Audit a technical architecture or proposal from first principles.',
        arguments: ['subject', 'constraints'],
      },
    ],
  });
});

app.get('/api/sessions', requireAuth, async (req: AuthRequest, res) => {
  try {
    const all = await listSessions(100);
    const filtered = all.filter(
      (s) => s.userUid === req.user?.uid || s.userUid === null
    );
    res.json({ sessions: filtered });
  } catch (error) {
    console.error('Failed to list sessions:', error);
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to load sessions.',
    });
  }
});

app.post('/api/sessions', requireAuth, async (req: AuthRequest, res) => {
  const body = req.body as {
    id?: string;
    title?: string;
    model?: string;
    systemPrompt?: string;
    contextWindow?: number;
  };

  const id = (body.id?.trim() || `session-${crypto.randomUUID().slice(0, 8)}`).slice(0, 120);
  const title = (body.title?.trim() || `Session ${id}`).slice(0, 120);
  const model = (body.model?.trim() || 'grok-3').slice(0, 80);
  const contextWindow = Math.min(50, Math.max(1, Number(body.contextWindow ?? 20)));

  try {
    const existing = await getSessionById(id);
    if (existing && existing.userUid && existing.userUid !== req.user?.uid) {
      res.status(403).json({ error: 'Forbidden: Session belongs to another user.' });
      return;
    }

    const session = await upsertSession({
      id,
      userUid: req.user?.uid ?? null,
      title,
      model,
      systemPrompt: body.systemPrompt ?? null,
      contextWindow,
    });
    res.status(201).json({ session });
  } catch (error) {
    console.error('Failed to create session:', error);
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to create session.',
    });
  }
});

app.get('/api/sessions/:id/messages', requireAuth, async (req: AuthRequest, res) => {
  const sessionId = String(req.params.id);
  try {
    const session = await getSessionById(sessionId);
    if (!session) {
      res.status(404).json({ error: 'Session not found.' });
      return;
    }
    if (session.userUid && session.userUid !== req.user?.uid) {
      res.status(403).json({ error: 'Forbidden: Access denied.' });
      return;
    }
    const messages = await getSessionMessages(sessionId, 200);
    res.json({ session, messages });
  } catch (error) {
    console.error('Failed to fetch session messages:', error);
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to fetch session messages.',
    });
  }
});

app.delete('/api/sessions/:id/messages', requireAuth, async (req: AuthRequest, res) => {
  const sessionId = String(req.params.id);
  try {
    const session = await getSessionById(sessionId);
    if (!session) {
      res.status(404).json({ error: 'Session not found.' });
      return;
    }
    if (session.userUid && session.userUid !== req.user?.uid) {
      res.status(403).json({ error: 'Forbidden: Access denied.' });
      return;
    }
    await clearSessionMessages(sessionId);
    res.json({ ok: true });
  } catch (error) {
    console.error('Failed to clear session messages:', error);
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to clear session messages.',
    });
  }
});

app.delete('/api/sessions/:id', requireAuth, async (req: AuthRequest, res) => {
  const sessionId = String(req.params.id);
  try {
    const session = await getSessionById(sessionId);
    if (!session) {
      res.status(404).json({ error: 'Session not found.' });
      return;
    }
    if (session.userUid && session.userUid !== req.user?.uid) {
      res.status(403).json({ error: 'Forbidden: Access denied.' });
      return;
    }
    await deleteSession(sessionId);
    res.json({ ok: true });
  } catch (error) {
    console.error('Failed to delete session:', error);
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to delete session.',
    });
  }
});

app.get('/api/logs', requireAuth, async (_req: AuthRequest, res) => {
  try {
    const logs = await listRequestLogs(40);
    res.json({ logs });
  } catch (error) {
    console.error('Failed to fetch MCP request logs:', error);
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to load request activity.',
    });
  }
});

app.post('/api/inspector/rpc', requireAuth, async (req: AuthRequest, res) => {
  const startedAt = Date.now();
  const body = req.body as {
    method?: string;
    params?: Record<string, unknown>;
  };

  const method = body.method?.trim();
  const params = body.params ?? {};

  if (!method) {
    res.status(400).json({ error: 'JSON-RPC method is required.' });
    return;
  }

  const requestedSessionId =
    method === 'tools/call' &&
    params.arguments &&
    typeof params.arguments === 'object' &&
    typeof (params.arguments as Record<string, unknown>).session_id === 'string'
      ? ((params.arguments as Record<string, unknown>).session_id as string).trim()
      : undefined;

  if (requestedSessionId) {
    const existing = await getSessionById(requestedSessionId).catch(() => null);
    if (existing && existing.userUid && existing.userUid !== req.user?.uid) {
      res.status(403).json({ error: 'Forbidden: Session belongs to another user.' });
      return;
    }
  }

  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const mcpServer = createGrokMcpServer({
    userUid: req.user?.uid ?? null,
    defaultSessionId: requestedSessionId || 'studio-session',
  });
  const mcpClient = new Client(
    { name: 'grok-mcp-studio-inspector', version: '1.0.0' },
    { capabilities: {} }
  );

  const wireRequest = {
    jsonrpc: '2.0',
    id: crypto.randomUUID().slice(0, 8),
    method,
    params,
  };

  const logMethod =
    method === 'tools/call' && typeof params.name === 'string'
      ? `tools/call:${params.name}`
      : method;

  try {
    await Promise.all([
      mcpServer.connect(serverTransport),
      mcpClient.connect(clientTransport),
    ]);

    let result: unknown;
    switch (method) {
      case 'tools/list':
        result = await mcpClient.listTools();
        break;
      case 'tools/call':
        result = await mcpClient.callTool({
          name: String(params.name ?? ''),
          arguments: (params.arguments as Record<string, unknown>) ?? {},
        });
        break;
      case 'resources/list':
        result = await mcpClient.listResources();
        break;
      case 'resources/read':
        result = await mcpClient.readResource({
          uri: String(params.uri ?? ''),
        });
        break;
      case 'prompts/list':
        result = await mcpClient.listPrompts();
        break;
      case 'prompts/get':
        result = await mcpClient.getPrompt({
          name: String(params.name ?? ''),
          arguments: (params.arguments as Record<string, string>) ?? {},
        });
        break;
      case 'ping':
        result = await mcpClient.ping();
        break;
      default:
        res.status(400).json({ error: `Unsupported inspector method: ${method}` });
        return;
    }

    const durationMs = Date.now() - startedAt;
    await recordRequestLog({
      sessionId: requestedSessionId ?? null,
      method: logMethod,
      statusCode: 200,
      durationMs,
      source: 'inspector',
    });

    res.json({
      durationMs,
      wireRequest,
      wireResponse: {
        jsonrpc: '2.0',
        id: wireRequest.id,
        result,
      },
    });
  } catch (error) {
    const durationMs = Date.now() - startedAt;
    const message = error instanceof Error ? error.message : 'MCP execution failed.';
    await recordRequestLog({
      sessionId: requestedSessionId ?? null,
      method: logMethod,
      statusCode: 500,
      durationMs,
      source: 'inspector',
      errorMessage: message,
    });
    res.status(500).json({
      durationMs,
      wireRequest,
      wireResponse: {
        jsonrpc: '2.0',
        id: wireRequest.id,
        error: { code: -32603, message },
      },
    });
  } finally {
    await mcpClient.close().catch(() => {});
    await mcpServer.close().catch(() => {});
  }
});

app.get('/api/download/stdio-server', requireAuth, (_req, res) => {
  const script = `#!/usr/bin/env node
/**
 * Standalone Local Stdio MCP Server for xAI Grok with local JSON session memory.
 * Usage:
 *   npm install @modelcontextprotocol/sdk zod
 *   XAI_API_KEY="xai-..." npx tsx grok-mcp-stdio.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';

const XAI_API_KEY = process.env.XAI_API_KEY || '';
const STORE_PATH = path.resolve(process.cwd(), '.grok-mcp-sessions.json');

type Turn = { role: 'user' | 'assistant'; content: string; ts: string };

function loadStore(): Record<string, Turn[]> {
  if (!fs.existsSync(STORE_PATH)) return {};
  try {
    return JSON.parse(fs.readFileSync(STORE_PATH, 'utf8'));
  } catch {
    return {};
  }
}

function saveStore(data: Record<string, Turn[]>) {
  fs.writeFileSync(STORE_PATH, JSON.stringify(data, null, 2), 'utf8');
}

const server = new McpServer({ name: 'grok-mcp-stdio', version: '1.0.0' });

server.registerTool(
  'grok_chat',
  {
    description: 'Chat with Grok with local persistent session memory.',
    inputSchema: {
      prompt: z.string().min(1),
      session_id: z.string().default('default'),
      model: z.string().default('grok-3'),
      memory_window: z.number().int().min(0).max(50).default(20),
    },
  },
  async ({ prompt, session_id, model, memory_window }) => {
    if (!XAI_API_KEY) {
      return { isError: true, content: [{ type: 'text', text: 'Set XAI_API_KEY in environment.' }] };
    }
    const store = loadStore();
    const history = (store[session_id] || []).slice(-memory_window);
    const messages = [
      ...history.map((h) => ({ role: h.role, content: h.content })),
      { role: 'user', content: prompt },
    ];
    const resp = await fetch('https://api.x.ai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: \`Bearer \${XAI_API_KEY}\`,
      },
      body: JSON.stringify({ model, messages }),
    });
    const data = await resp.json() as any;
    const reply = data?.choices?.[0]?.message?.content || JSON.stringify(data);
    store[session_id] = [
      ...(store[session_id] || []),
      { role: 'user', content: prompt, ts: new Date().toISOString() },
      { role: 'assistant', content: reply, ts: new Date().toISOString() },
    ];
    saveStore(store);
    return { content: [{ type: 'text', text: reply }] };
  }
);

const transport = new StdioServerTransport();
await server.connect(transport);
`;

  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="grok-mcp-stdio.ts"');
  res.send(script);
});

// ============================================================================
// Vite Dev Middleware / Production Static Assets
// ============================================================================

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Grok MCP Bridge listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
