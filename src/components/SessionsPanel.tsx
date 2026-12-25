import { useEffect, useState } from 'react';
import {
  AlertCircle,
  MessageSquare,
  Plus,
  Search,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  apiFetch,
  type McpMessageRecord,
  type McpSessionRecord,
} from '../lib/api.ts';

interface SessionsPanelProps {
  token: string;
  sessions: McpSessionRecord[];
  activeSessionId: string;
  onSelectSessionId: (id: string) => void;
  onRefreshSessions: () => Promise<void>;
  onJumpToInspector: (sessionId: string) => void;
}

export function SessionsPanel({
  token,
  sessions,
  activeSessionId,
  onSelectSessionId,
  onRefreshSessions,
  onJumpToInspector,
}: SessionsPanelProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [messages, setMessages] = useState<McpMessageRecord[]>([]);
  const [selectedSession, setSelectedSession] =
    useState<McpSessionRecord | null>(null);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [creating, setCreating] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newModel, setNewModel] = useState('grok-3');
  const [newSystemPrompt, setNewSystemPrompt] = useState('');

  const filteredSessions = sessions.filter((session) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      session.id.toLowerCase().includes(q) ||
      session.title.toLowerCase().includes(q) ||
      session.model.toLowerCase().includes(q)
    );
  });

  const loadMessages = async (sessionId: string) => {
    if (!sessionId) return;
    setLoadingMessages(true);
    setError(null);
    try {
      const data = await apiFetch<{
        session: McpSessionRecord;
        messages: McpMessageRecord[];
      }>(`/api/sessions/${encodeURIComponent(sessionId)}/messages`, token);
      setSelectedSession(data.session);
      setMessages(data.messages);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to load session messages.'
      );
      setMessages([]);
    } finally {
      setLoadingMessages(false);
    }
  };

  useEffect(() => {
    if (sessions.length === 0) {
      setSelectedSession(null);
      setMessages([]);
      return;
    }
    const target = sessions.some((s) => s.id === activeSessionId)
      ? activeSessionId
      : sessions[0].id;
    if (target !== activeSessionId) {
      onSelectSessionId(target);
    }
    loadMessages(target);
  }, [activeSessionId, sessions.length]);

  const handleCreateSession = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const res = await apiFetch<{ session: McpSessionRecord }>('/api/sessions', token, {
        method: 'POST',
        body: JSON.stringify({
          title: newTitle.trim() || undefined,
          model: newModel,
          systemPrompt: newSystemPrompt.trim() || undefined,
        }),
      });
      setNewTitle('');
      setNewSystemPrompt('');
      setCreating(false);
      await onRefreshSessions();
      onSelectSessionId(res.session.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create session.');
    }
  };

  const handleClearMessages = async () => {
    if (!selectedSession) return;
    setError(null);
    try {
      await apiFetch(
        `/api/sessions/${encodeURIComponent(selectedSession.id)}/messages`,
        token,
        { method: 'DELETE' }
      );
      await onRefreshSessions();
      await loadMessages(selectedSession.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to clear history.');
    }
  };

  const handleDeleteSession = async () => {
    if (!selectedSession) return;
    setError(null);
    try {
      await apiFetch(
        `/api/sessions/${encodeURIComponent(selectedSession.id)}`,
        token,
        { method: 'DELETE' }
      );
      await onRefreshSessions();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete session.');
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <aside className="lg:col-span-4 border border-slate-800 rounded-lg bg-[#111827] overflow-hidden">
        <div className="p-4 border-b border-slate-800 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-100">
              Memory Sessions
            </h2>
            <button
              type="button"
              onClick={() => setCreating((prev) => !prev)}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-950 bg-sky-400 hover:bg-sky-300 rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              New Session
            </button>
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter sessions by ID or model..."
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-[#0B0F17] border border-slate-700 rounded-md text-slate-100 focus:outline-none focus:border-sky-400"
            />
          </div>
        </div>

        {creating && (
          <form
            onSubmit={handleCreateSession}
            className="p-4 border-b border-slate-800 bg-[#0B0F17] space-y-3"
          >
            <input
              type="text"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Session title (e.g. Security Review)"
              className="w-full px-3 py-1.5 text-xs bg-[#111827] border border-slate-700 rounded-md text-slate-100 focus:outline-none focus:border-sky-400"
            />
            <select
              value={newModel}
              onChange={(e) => setNewModel(e.target.value)}
              className="w-full px-3 py-1.5 text-xs bg-[#111827] border border-slate-700 rounded-md text-slate-100 focus:outline-none focus:border-sky-400"
            >
              <option value="grok-3">grok-3</option>
              <option value="grok-4">grok-4</option>
              <option value="grok-3-mini">grok-3-mini</option>
              <option value="grok-3-fast">grok-3-fast</option>
            </select>
            <textarea
              rows={2}
              value={newSystemPrompt}
              onChange={(e) => setNewSystemPrompt(e.target.value)}
              placeholder="Optional system prompt for this session"
              className="w-full px-3 py-1.5 text-xs bg-[#111827] border border-slate-700 rounded-md text-slate-100 focus:outline-none focus:border-sky-400"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCreating(false)}
                className="px-3 py-1 text-xs text-slate-300 border border-slate-700 rounded hover:border-slate-500 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-3 py-1 text-xs font-medium text-slate-950 bg-sky-400 hover:bg-sky-300 rounded cursor-pointer"
              >
                Create
              </button>
            </div>
          </form>
        )}

        {filteredSessions.length === 0 ? (
          <div className="p-6 text-center space-y-2">
            <p className="text-xs text-slate-400">
              {sessions.length === 0
                ? 'No sessions stored yet. Create a session or invoke grok_chat with a session_id.'
                : 'No sessions match your filter.'}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-800 max-h-[560px] overflow-y-auto">
            {filteredSessions.map((session) => {
              const active = session.id === selectedSession?.id;
              return (
                <button
                  key={session.id}
                  type="button"
                  onClick={() => {
                    onSelectSessionId(session.id);
                    loadMessages(session.id);
                  }}
                  className={`w-full text-left px-4 py-3.5 transition-colors cursor-pointer ${
                    active ? 'bg-slate-800/80' : 'hover:bg-slate-800/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium text-slate-100 truncate">
                      {session.title}
                    </span>
                    <span className="text-xs font-mono text-slate-400 tabular-nums shrink-0">
                      {session.messageCount} turns
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-xs text-slate-400 mt-1 font-mono truncate">
                    <span>{session.id}</span>
                    <span aria-hidden="true">·</span>
                    <span>{session.model}</span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </aside>

      <section className="lg:col-span-8 border border-slate-800 rounded-lg bg-[#111827] overflow-hidden">
        {!selectedSession ? (
          <div className="px-6 py-16 text-center space-y-3">
            <MessageSquare className="w-7 h-7 text-slate-600 mx-auto" />
            <h3 className="text-sm font-semibold text-slate-200">
              No active session selected
            </h3>
            <p className="text-xs text-slate-400 max-w-md mx-auto">
              Sessions automatically accumulate conversation history as Grok MCP tools run with a shared session_id.
            </p>
            <button
              type="button"
              onClick={() => setCreating(true)}
              className="px-4 py-2 text-xs font-medium text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-md transition-colors cursor-pointer"
            >
              Create First Session
            </button>
          </div>
        ) : (
          <>
            <div className="px-6 py-4 border-b border-slate-800 flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-slate-100">
                  {selectedSession.title}
                </h2>
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 mt-0.5 font-mono">
                  <span>{selectedSession.id}</span>
                  <span aria-hidden="true">·</span>
                  <span>{selectedSession.model}</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">
                    Window: {selectedSession.contextWindow} turns
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onJumpToInspector(selectedSession.id)}
                  className="px-3 py-1.5 text-xs font-medium text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Continue in Inspector
                </button>
                <button
                  type="button"
                  onClick={handleClearMessages}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 border border-slate-700 hover:border-slate-500 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <XCircle className="w-3.5 h-3.5 text-slate-400" />
                  Clear History
                </button>
                <button
                  type="button"
                  onClick={handleDeleteSession}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-300 border border-red-900/60 hover:border-red-500/70 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete
                </button>
              </div>
            </div>

            {selectedSession.systemPrompt && (
              <div className="px-6 py-3 border-b border-slate-800 bg-[#0B0F17]/60 text-xs text-slate-300">
                <span className="font-mono text-slate-400 mr-2">System:</span>
                {selectedSession.systemPrompt}
              </div>
            )}

            {error && (
              <div className="mx-6 mt-4 p-3 rounded-md border border-red-500/40 bg-red-950/30 flex items-center gap-2 text-xs text-red-200">
                <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
                {error}
              </div>
            )}

            {loadingMessages ? (
              <div className="p-6 space-y-4">
                {[1, 2, 3].map((idx) => (
                  <div key={idx} className="space-y-2">
                    <div className="h-3 w-32 bg-slate-800 rounded" />
                    <div className="h-12 w-full bg-slate-800/70 rounded" />
                  </div>
                ))}
              </div>
            ) : messages.length === 0 ? (
              <div className="px-6 py-12 text-center space-y-3">
                <p className="text-sm text-slate-400">
                  This session has no persisted conversation turns yet.
                </p>
                <button
                  type="button"
                  onClick={() => onJumpToInspector(selectedSession.id)}
                  className="px-4 py-2 text-xs font-medium text-slate-200 border border-slate-700 hover:border-slate-500 rounded-md transition-colors cursor-pointer"
                >
                  Send First Prompt
                </button>
              </div>
            ) : (
              <div className="divide-y divide-slate-800 max-h-[600px] overflow-y-auto">
                {messages.map((msg) => (
                  <div key={msg.id} className="px-6 py-4 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2">
                        <span
                          className={`font-semibold ${
                            msg.role === 'assistant'
                              ? 'text-sky-400'
                              : 'text-slate-100'
                          }`}
                        >
                          {msg.role === 'assistant' ? 'Grok' : 'User'}
                        </span>
                        {msg.toolName && (
                          <>
                            <span className="text-slate-600" aria-hidden="true">
                              ·
                            </span>
                            <span className="font-mono text-slate-400">
                              {msg.toolName}
                            </span>
                          </>
                        )}
                        {msg.model && (
                          <>
                            <span className="text-slate-600" aria-hidden="true">
                              ·
                            </span>
                            <span className="font-mono text-slate-400">
                              {msg.model}
                            </span>
                          </>
                        )}
                      </div>
                      <span className="font-mono text-slate-500 tabular-nums">
                        ~{msg.tokenEstimate} tok ·{' '}
                        {new Date(msg.createdAt).toLocaleTimeString()}
                      </span>
                    </div>
                    <div className="text-sm text-slate-200 whitespace-pre-wrap leading-relaxed">
                      {msg.content}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
