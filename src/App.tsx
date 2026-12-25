import { useCallback, useEffect, useState } from 'react';
import {
  onIdTokenChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  Activity,
  Database,
  Download,
  FileCode2,
  LogOut,
  Menu,
  Play,
  Shield,
  Terminal,
  X,
} from 'lucide-react';
import { ConfigsPanel } from './components/ConfigsPanel.tsx';
import { InspectorPanel } from './components/InspectorPanel.tsx';
import { OverviewPanel } from './components/OverviewPanel.tsx';
import { SessionsPanel } from './components/SessionsPanel.tsx';
import {
  apiFetch,
  type CatalogResponse,
  type McpRequestLogRecord,
  type McpSessionRecord,
  type ServerStatus,
  type ToolMeta,
} from './lib/api.ts';
import { auth, googleAuthProvider } from './lib/firebase.ts';

type WorkspaceTab = 'overview' | 'inspector' | 'sessions' | 'configs';

const NAV_ITEMS: Array<{
  id: WorkspaceTab;
  label: string;
  icon: typeof Activity;
}> = [
  { id: 'overview', label: 'Overview', icon: Activity },
  { id: 'inspector', label: 'MCP Inspector', icon: Terminal },
  { id: 'sessions', label: 'Session Memory', icon: Database },
  { id: 'configs', label: 'Client Configs', icon: FileCode2 },
];

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [idToken, setIdToken] = useState<string | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [status, setStatus] = useState<ServerStatus | null>(null);
  const [tools, setTools] = useState<ToolMeta[]>([]);
  const [sessions, setSessions] = useState<McpSessionRecord[]>([]);
  const [logs, setLogs] = useState<McpRequestLogRecord[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string>('default-session');
  const [loadingData, setLoadingData] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = onIdTokenChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      if (firebaseUser) {
        try {
          const token = await firebaseUser.getIdToken();
          setIdToken(token);
        } catch {
          setIdToken(null);
        }
      } else {
        setIdToken(null);
      }
      setAuthReady(true);
    });
    return () => unsubscribe();
  }, []);

  const loadWorkspaceData = useCallback(async (token: string) => {
    setLoadingData(true);
    setDataError(null);
    try {
      const [statusData, catalogData, sessionsData, logsData] = await Promise.all([
        apiFetch<ServerStatus>('/api/status', token),
        apiFetch<CatalogResponse>('/api/catalog', token),
        apiFetch<{ sessions: McpSessionRecord[] }>('/api/sessions', token),
        apiFetch<{ logs: McpRequestLogRecord[] }>('/api/logs', token),
      ]);
      setStatus(statusData);
      setTools(catalogData.tools);
      setSessions(sessionsData.sessions);
      setLogs(logsData.logs);
    } catch (err) {
      setDataError(
        err instanceof Error ? err.message : 'Failed to load workspace data.'
      );
    } finally {
      setLoadingData(false);
    }
  }, []);

  useEffect(() => {
    if (idToken) {
      loadWorkspaceData(idToken);
    }
  }, [idToken, loadWorkspaceData]);

  const refreshSessions = async () => {
    if (!idToken) return;
    const data = await apiFetch<{ sessions: McpSessionRecord[] }>(
      '/api/sessions',
      idToken
    );
    setSessions(data.sessions);
    const statusData = await apiFetch<ServerStatus>('/api/status', idToken);
    setStatus(statusData);
  };

  const handleSignIn = async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleAuthProvider);
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Google Sign-In failed.'
      );
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
    setStatus(null);
    setSessions([]);
    setLogs([]);
  };

  const handleDownloadStdio = async () => {
    if (!idToken) return;
    try {
      const res = await fetch('/api/download/stdio-server', {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (!res.ok) throw new Error('Download failed.');
      const text = await res.text();
      const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'grok-mcp-stdio.ts';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setDataError(err instanceof Error ? err.message : 'Download failed.');
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#0B0F17] flex items-center justify-center p-6">
        <div className="text-sm text-slate-400">Initializing session...</div>
      </div>
    );
  }

  if (!user || !idToken) {
    return (
      <div className="min-h-screen bg-[#0B0F17] text-slate-100 flex flex-col justify-between p-6 md:p-12">
        <header className="max-w-5xl w-full mx-auto flex items-center justify-between gap-8 pb-6 border-b border-slate-800">
          <span className="text-lg font-bold tracking-tight text-slate-100 whitespace-nowrap shrink-0">
            Grok MCP Bridge
          </span>
          <span className="text-xs text-slate-400 whitespace-nowrap shrink-0">
            Model Context Protocol · Streamable HTTP &amp; SSE
          </span>
        </header>

        <main className="max-w-5xl w-full mx-auto my-auto py-12 grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
          <div className="lg:col-span-7 space-y-6">
            <h1 className="text-3xl md:text-4xl font-bold tracking-tight text-slate-100 [text-wrap:balance]">
              Stateful MCP gateway for your Grok models
            </h1>
            <p className="text-base text-slate-300 leading-relaxed max-w-xl">
              Connect Cursor, Claude Desktop, and custom MCP clients to xAI Grok with persistent session memory and constant-time Bearer token validation.
            </p>
            <div className="pt-2 flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={handleSignIn}
                disabled={signingIn}
                className="px-5 py-2.5 text-sm font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
              >
                {signingIn ? 'Signing in...' : 'Sign in with Google'}
              </button>
              <span className="text-xs text-slate-400">
                Sign in to inspect session memory, test tools, and copy client configs
              </span>
            </div>
            {authError && (
              <p className="text-xs text-red-400">{authError}</p>
            )}
          </div>

          <div className="lg:col-span-5 border border-slate-800 rounded-lg bg-[#111827] divide-y divide-slate-800">
            <div className="p-5 flex items-start gap-3">
              <Shield className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h2 className="text-sm font-semibold text-slate-100">
                  Bearer Token Middleware
                </h2>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Validates Authorization: Bearer headers against MCP_AUTH_KEY in constant time before any Grok request runs.
                </p>
              </div>
            </div>
            <div className="p-5 flex items-start gap-3">
              <Database className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h2 className="text-sm font-semibold text-slate-100">
                  Persistent Session Memory
                </h2>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Tracks ordered user and assistant turns per session_id and injects recent history into every Grok call.
                </p>
              </div>
            </div>
            <div className="p-5 flex items-start gap-3">
              <Terminal className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h2 className="text-sm font-semibold text-slate-100">
                  Grok Tools &amp; Live Search
                </h2>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Includes stateful chat, reasoning, web_search and x_search, structured JSON extraction, and code review.
                </p>
              </div>
            </div>
          </div>
        </main>

        <footer className="max-w-5xl w-full mx-auto pt-6 border-t border-slate-800 text-xs text-slate-500">
          XAI_API_KEY and MCP_AUTH_KEY are read exclusively on the server.
        </footer>
      </div>
    );
  }

  const currentNav = NAV_ITEMS.find((n) => n.id === activeTab) ?? NAV_ITEMS[0];

  return (
    <div className="min-h-screen bg-[#0B0F17] text-slate-100 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r border-slate-800 bg-[#0F172A]">
        <div className="h-16 px-6 flex items-center border-b border-slate-800">
          <span className="text-base font-bold tracking-tight text-slate-100 whitespace-nowrap">
            Grok MCP Bridge
          </span>
        </div>

        <nav className="flex-1 px-3 py-5 space-y-1" aria-label="Workspace">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = item.id === activeTab;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-md transition-colors cursor-pointer ${
                  active
                    ? 'bg-slate-800 text-sky-400'
                    : 'text-slate-300 hover:bg-slate-800/50 hover:text-slate-100'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="whitespace-nowrap">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800 space-y-3">
          <div className="text-xs text-slate-400 truncate">
            {user.email ?? 'Signed-in operator'}
          </div>
          <button
            type="button"
            onClick={handleSignOut}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-200 border border-slate-700 hover:border-slate-500 rounded-md transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/70"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-64 max-w-full bg-[#0F172A] border-r border-slate-800 flex flex-col z-10">
            <div className="h-16 px-5 flex items-center justify-between border-b border-slate-800">
              <span className="text-base font-bold text-slate-100">
                Grok MCP Bridge
              </span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-100"
                aria-label="Close navigation"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 px-3 py-4 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = item.id === activeTab;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-md transition-colors ${
                      active
                        ? 'bg-slate-800 text-sky-400'
                        : 'text-slate-300 hover:bg-slate-800/50'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-slate-800 space-y-3">
              <div className="text-xs text-slate-400 truncate">
                {user.email ?? 'Signed-in operator'}
              </div>
              <button
                type="button"
                onClick={handleSignOut}
                className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-200 border border-slate-700 rounded-md"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        <header className="h-16 px-6 border-b border-slate-800 bg-[#0B0F17] flex items-center justify-between gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 text-slate-400 hover:text-slate-100"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm truncate">
              <span className="text-slate-400 whitespace-nowrap">
                Grok MCP Bridge
              </span>
              <span className="text-slate-600" aria-hidden="true">
                /
              </span>
              <span className="font-semibold text-slate-100 whitespace-nowrap">
                {currentNav.label}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={handleDownloadStdio}
              className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-200 border border-slate-700 hover:border-slate-500 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export Stdio
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('inspector')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              Test Tool
            </button>
          </div>
        </header>

        <main className="flex-1 p-6 md:p-8 max-w-7xl w-full mx-auto space-y-6">
          {dataError && (
            <div className="p-4 rounded-md border border-red-500/40 bg-red-950/30 text-xs text-red-200 flex items-center justify-between gap-4">
              <span>{dataError}</span>
              <button
                type="button"
                onClick={() => idToken && loadWorkspaceData(idToken)}
                className="px-3 py-1 border border-red-500/40 rounded text-red-100 hover:bg-red-900/40 shrink-0 cursor-pointer"
              >
                Retry
              </button>
            </div>
          )}

          {activeTab === 'overview' && (
            <OverviewPanel
              status={status}
              logs={logs}
              loading={loadingData}
              onRefresh={() => idToken && loadWorkspaceData(idToken)}
              onNavigate={setActiveTab}
            />
          )}

          {activeTab === 'inspector' && (
            <InspectorPanel
              token={idToken}
              tools={tools}
              sessions={sessions}
              activeSessionId={activeSessionId}
              onSelectSessionId={setActiveSessionId}
              onCallComplete={() => idToken && loadWorkspaceData(idToken)}
            />
          )}

          {activeTab === 'sessions' && (
            <SessionsPanel
              token={idToken}
              sessions={sessions}
              activeSessionId={activeSessionId}
              onSelectSessionId={setActiveSessionId}
              onRefreshSessions={refreshSessions}
              onJumpToInspector={(sid) => {
                setActiveSessionId(sid);
                setActiveTab('inspector');
              }}
            />
          )}

          {activeTab === 'configs' && (
            <ConfigsPanel
              status={status}
              onDownloadStdio={handleDownloadStdio}
            />
          )}
        </main>
      </div>
    </div>
  );
}
