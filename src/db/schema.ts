import { integer, pgTable, serial, text, timestamp } from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const mcpSessions = pgTable('mcp_sessions', {
  id: text('id').primaryKey(),
  userUid: text('user_uid'),
  title: text('title').notNull(),
  model: text('model').notNull().default('grok-3'),
  systemPrompt: text('system_prompt'),
  contextWindow: integer('context_window').notNull().default(20),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const mcpMessages = pgTable('mcp_messages', {
  id: serial('id').primaryKey(),
  sessionId: text('session_id')
    .notNull()
    .references(() => mcpSessions.id, { onDelete: 'cascade' }),
  role: text('role').notNull(), // 'system' | 'user' | 'assistant'
  content: text('content').notNull(),
  toolName: text('tool_name'),
  model: text('model'),
  tokenEstimate: integer('token_estimate').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const mcpRequestLogs = pgTable('mcp_request_logs', {
  id: serial('id').primaryKey(),
  sessionId: text('session_id'),
  method: text('method').notNull(),
  statusCode: integer('status_code').notNull(),
  durationMs: integer('duration_ms').notNull().default(0),
  source: text('source').notNull().default('mcp-http'),
  errorMessage: text('error_message'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});
