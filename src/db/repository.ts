import { asc, count, desc, eq } from 'drizzle-orm';
import { db } from './index.ts';
import { mcpMessages, mcpRequestLogs, mcpSessions, users } from './schema.ts';

export type StoredMessageRole = 'system' | 'user' | 'assistant';

export interface SessionSummary {
  id: string;
  userUid: string | null;
  title: string;
  model: string;
  systemPrompt: string | null;
  contextWindow: number;
  messageCount: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface StoredMessage {
  id: number;
  sessionId: string;
  role: string;
  content: string;
  toolName: string | null;
  model: string | null;
  tokenEstimate: number;
  createdAt: Date;
}

export async function getOrCreateUser(uid: string, email: string) {
  try {
    const result = await db
      .insert(users)
      .values({ uid, email })
      .onConflictDoUpdate({
        target: users.uid,
        set: { email },
      })
      .returning();
    return result[0];
  } catch (error) {
    console.error('Failed to upsert user:', error);
    throw new Error('Failed to synchronize user profile.', { cause: error });
  }
}

export async function upsertSession(params: {
  id: string;
  userUid?: string | null;
  title?: string;
  model?: string;
  systemPrompt?: string | null;
  contextWindow?: number;
}) {
  try {
    const now = new Date();
    const existing = await db
      .select()
      .from(mcpSessions)
      .where(eq(mcpSessions.id, params.id))
      .limit(1);

    if (existing.length > 0) {
      const current = existing[0];
      const updated = await db
        .update(mcpSessions)
        .set({
          model: params.model ?? current.model,
          systemPrompt:
            params.systemPrompt !== undefined
              ? params.systemPrompt
              : current.systemPrompt,
          contextWindow: params.contextWindow ?? current.contextWindow,
          updatedAt: now,
        })
        .where(eq(mcpSessions.id, params.id))
        .returning();
      return updated[0];
    }

    const inserted = await db
      .insert(mcpSessions)
      .values({
        id: params.id,
        userUid: params.userUid ?? null,
        title: params.title ?? `Session ${params.id.slice(0, 24)}`,
        model: params.model ?? 'grok-3',
        systemPrompt: params.systemPrompt ?? null,
        contextWindow: params.contextWindow ?? 20,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    return inserted[0];
  } catch (error) {
    console.error('Failed to upsert MCP session:', error);
    throw new Error('Failed to save session state.', { cause: error });
  }
}

export async function getSessionById(sessionId: string) {
  try {
    const rows = await db
      .select()
      .from(mcpSessions)
      .where(eq(mcpSessions.id, sessionId))
      .limit(1);
    return rows[0] ?? null;
  } catch (error) {
    console.error('Failed to fetch MCP session:', error);
    throw new Error('Failed to retrieve session details.', { cause: error });
  }
}

export async function listSessions(limit = 50): Promise<SessionSummary[]> {
  try {
    const sessionRows = await db
      .select()
      .from(mcpSessions)
      .orderBy(desc(mcpSessions.updatedAt))
      .limit(limit);

    const counts = await db
      .select({
        sessionId: mcpMessages.sessionId,
        total: count(),
      })
      .from(mcpMessages)
      .groupBy(mcpMessages.sessionId);

    const countMap = new Map<string, number>();
    for (const row of counts) {
      countMap.set(row.sessionId, Number(row.total));
    }

    return sessionRows.map((row) => ({
      ...row,
      messageCount: countMap.get(row.id) ?? 0,
    }));
  } catch (error) {
    console.error('Failed to list MCP sessions:', error);
    throw new Error('Failed to load session list.', { cause: error });
  }
}

export async function getSessionMessages(
  sessionId: string,
  limit = 100
): Promise<StoredMessage[]> {
  try {
    const rows = await db
      .select()
      .from(mcpMessages)
      .where(eq(mcpMessages.sessionId, sessionId))
      .orderBy(desc(mcpMessages.id))
      .limit(limit);
    return rows.reverse();
  } catch (error) {
    console.error('Failed to load session messages:', error);
    throw new Error('Failed to retrieve conversation history.', { cause: error });
  }
}

export async function getAllSessionMessagesAsc(
  sessionId: string
): Promise<StoredMessage[]> {
  try {
    return await db
      .select()
      .from(mcpMessages)
      .where(eq(mcpMessages.sessionId, sessionId))
      .orderBy(asc(mcpMessages.id));
  } catch (error) {
    console.error('Failed to load full session history:', error);
    throw new Error('Failed to retrieve conversation history.', { cause: error });
  }
}

export async function appendSessionMessage(params: {
  sessionId: string;
  role: StoredMessageRole;
  content: string;
  toolName?: string | null;
  model?: string | null;
}) {
  try {
    const tokenEstimate = Math.max(1, Math.ceil(params.content.length / 4));
    const inserted = await db
      .insert(mcpMessages)
      .values({
        sessionId: params.sessionId,
        role: params.role,
        content: params.content,
        toolName: params.toolName ?? null,
        model: params.model ?? null,
        tokenEstimate,
      })
      .returning();

    await db
      .update(mcpSessions)
      .set({ updatedAt: new Date() })
      .where(eq(mcpSessions.id, params.sessionId));

    return inserted[0];
  } catch (error) {
    console.error('Failed to append message to session:', error);
    throw new Error('Failed to persist conversation turn.', { cause: error });
  }
}

export async function clearSessionMessages(sessionId: string) {
  try {
    await db.delete(mcpMessages).where(eq(mcpMessages.sessionId, sessionId));
    await db
      .update(mcpSessions)
      .set({ updatedAt: new Date() })
      .where(eq(mcpSessions.id, sessionId));
  } catch (error) {
    console.error('Failed to clear session messages:', error);
    throw new Error('Failed to clear conversation history.', { cause: error });
  }
}

export async function deleteSession(sessionId: string) {
  try {
    await db.delete(mcpSessions).where(eq(mcpSessions.id, sessionId));
  } catch (error) {
    console.error('Failed to delete session:', error);
    throw new Error('Failed to delete session.', { cause: error });
  }
}

export async function recordRequestLog(params: {
  sessionId?: string | null;
  method: string;
  statusCode: number;
  durationMs: number;
  source: 'mcp-http' | 'mcp-sse' | 'inspector';
  errorMessage?: string | null;
}) {
  try {
    await db.insert(mcpRequestLogs).values({
      sessionId: params.sessionId ?? null,
      method: params.method,
      statusCode: params.statusCode,
      durationMs: params.durationMs,
      source: params.source,
      errorMessage: params.errorMessage ?? null,
    });
  } catch (error) {
    console.error('Failed to record MCP request log:', error);
  }
}

export async function listRequestLogs(limit = 40) {
  try {
    return await db
      .select()
      .from(mcpRequestLogs)
      .orderBy(desc(mcpRequestLogs.id))
      .limit(limit);
  } catch (error) {
    console.error('Failed to fetch MCP request logs:', error);
    throw new Error('Failed to load request activity.', { cause: error });
  }
}
