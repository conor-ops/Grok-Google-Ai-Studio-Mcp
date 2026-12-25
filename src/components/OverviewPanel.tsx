import { useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import type { McpRequestLogRecord, ServerStatus } from '../lib/api.ts';

interface OverviewPanelProps {
  status: ServerStatus | null;
  logs: McpRequestLogRecord[];
  loading: boolean;
  onRefresh: () => void;
  onNavigate: (tab: 'overview' | 'inspector' | 'sessions' | 'configs') => void;
}

function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function OverviewPanel({
  status,
  logs,
  loading,
  onRefresh,
  onNavigate,
}: OverviewPanelProps) {
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const handleCopy = async (label: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedField(label);
    window.setTimeout(() => setCopiedField(null), 1600);
  };

  return (
    <div className="space-y-8">
      {status && (!status.xaiConfigured || !status.mcpAuthConfigured) && (
        <div className="border border-amber-500/30 bg-amber-950/20 rounded-lg p-5 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h2 className="text-sm font-semibold text-amber-200">
                Server environment secrets required
              </h2>
              <p className="text-sm text-slate-300 max-w-2xl">
                {!status.xaiConfigured && !status.mcpAuthConfigured
                  ? 'Add XAI_API_KEY and MCP_AUTH_KEY in Settings -> Secrets to enable live Grok tool calls and Bearer-authenticated external MCP connections.'
                  : !status.xaiConfigured
                    ? 'Add XAI_API_KEY in Settings -> Secrets so the MCP server can forward requests to Grok.'
                    : 'Add MCP_AUTH_KEY in Settings -> Secrets to enable external MCP client Bearer authentication.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('configs')}
            className="px-4 py-2 text-xs font-medium text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            View Client Setup
          </button>
        </div>
      )}

      <section aria-label="Server readiness summary">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 border border-slate-800 rounded-lg bg-[#111827] divide-y sm:divide-y-0 sm:divide-x divide-slate-800">
          <div className="p-5 space-y-2">
            <div className="text-xs font-medium text-slate-400">Grok Upstream Key</div>
            <div className="flex items-center gap-2">
              {status?.xaiConfigured ? (
                <>
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span className="text-base font-semibold text-emerald-400">
                    Configured
                  </span>
                </>
              ) : (
                <>
                  <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
                  <span className="text-base font-semibold text-amber-400">
                    Not Set in Secrets
                  </span>
                </>
              )}
            </div>
            <p className="text-xs text-slate-400">
              Server-side XAI_API_KEY boundary
            </p>
          </div>

          <div className="p-5 space-y-2">
            <div className="text-xs font-medium text-slate-400">MCP Bearer Gate</div>
            <div className="flex items-center gap-2">
              {status?.mcpAuthConfigured ? (
                <>
                  <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span className="text-base font-semibold text-emerald-400">
                    Enforced
                  </span>
                </>
              ) : (
                <>
                  <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
                  <span className="text-base font-semibold text-amber-400">
                    Key Unset
                  </span>
                </>
              )}
            </div>
            <p className="text-xs text-slate-400">
              Constant-time Authorization check
            </p>
          </div>

          <div className="p-5 space-y-2">
            <div className="text-xs font-medium text-slate-400">Registered Tools</div>
            <div className="text-2xl font-semibold text-slate-100 font-mono tabular-nums">
              {status ? status.counts.tools : '—'}
            </div>
            <p className="text-xs text-slate-400">
              {status
                ? `${status.counts.resources} resources · ${status.counts.prompts} prompts`
                : 'Loading capabilities'}
            </p>
          </div>

          <div className="p-5 space-y-2">
            <div className="text-xs font-medium text-slate-400">Stored Sessions</div>
            <div className="text-2xl font-semibold text-slate-100 font-mono tabular-nums">
              {status ? status.counts.sessions : '—'}
            </div>
            <p className="text-xs text-slate-400">
              Persistent multi-turn context memory
            </p>
          </div>
        </div>
      </section>

      <section className="border border-slate-800 rounded-lg bg-[#111827] overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Transport Endpoints
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Connect any MCP-compatible client using Authorization: Bearer &lt;MCP_AUTH_KEY&gt;
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('inspector')}
            className="px-3.5 py-1.5 text-xs font-medium text-slate-200 border border-slate-700 hover:border-slate-500 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Open Inspector
          </button>
        </div>

        <div className="divide-y divide-slate-800">
          <div className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="text-xs font-medium text-slate-400">
                Streamable HTTP · Recommended
              </div>
              <div className="text-sm font-mono text-slate-100 truncate">
                {status?.endpoints.streamableHttp ?? '/mcp'}
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                handleCopy('http', status?.endpoints.streamableHttp ?? '/mcp')
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 border border-slate-700 hover:border-slate-500 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copiedField === 'http' ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-slate-400" />
                  Copy URL
                </>
              )}
            </button>
          </div>

          <div className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="text-xs font-medium text-slate-400">
                Legacy SSE Transport
              </div>
              <div className="text-sm font-mono text-slate-100 truncate">
                {status?.endpoints.sse ?? '/mcp/sse'}
              </div>
            </div>
            <button
              type="button"
              onClick={() => handleCopy('sse', status?.endpoints.sse ?? '/mcp/sse')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 border border-slate-700 hover:border-slate-500 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copiedField === 'sse' ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-slate-400" />
                  Copy URL
                </>
              )}
            </button>
          </div>
        </div>
      </section>

      <section className="border border-slate-800 rounded-lg bg-[#111827] overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Recent MCP Activity
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Sanitized JSON-RPC invocations across external transports and the Studio Inspector
            </p>
          </div>
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 border border-slate-700 hover:border-slate-500 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        {loading && logs.length === 0 ? (
          <div className="divide-y divide-slate-800">
            {[1, 2, 3].map((row) => (
              <div
                key={row}
                className="px-6 py-3.5 flex items-center justify-between gap-4"
              >
                <div className="h-4 w-40 bg-slate-800 rounded" />
                <div className="h-4 w-24 bg-slate-800 rounded" />
                <div className="h-4 w-16 bg-slate-800 rounded" />
              </div>
            ))}
          </div>
        ) : logs.length === 0 ? (
          <div className="px-6 py-10 text-center space-y-3">
            <p className="text-sm text-slate-300">
              No MCP requests recorded yet.
            </p>
            <button
              type="button"
              onClick={() => onNavigate('inspector')}
              className="px-4 py-2 text-xs font-medium text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-md transition-colors cursor-pointer"
            >
              Run First Tool Call
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-800 text-xs text-slate-400 font-medium">
                  <th className="py-3 px-6">Method</th>
                  <th className="py-3 px-4">Session</th>
                  <th className="py-3 px-4">Source</th>
                  <th className="py-3 px-4 text-right">Status</th>
                  <th className="py-3 px-4 text-right">Duration</th>
                  <th className="py-3 px-6 text-right">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800 text-sm">
                {logs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-800/40 transition-colors">
                    <td className="py-2.5 px-6 font-mono text-xs text-slate-100">
                      {log.method}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-400">
                      {log.sessionId ?? 'stateless'}
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-300">
                      {log.source}
                    </td>
                    <td
                      className={`py-2.5 px-4 text-right font-mono text-xs tabular-nums ${
                        log.statusCode >= 400
                          ? 'text-red-400'
                          : 'text-emerald-400'
                      }`}
                    >
                      {log.statusCode}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono text-xs text-slate-300 tabular-nums">
                      {log.durationMs} ms
                    </td>
                    <td className="py-2.5 px-6 text-right font-mono text-xs text-slate-400 tabular-nums">
                      {formatTimestamp(log.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
