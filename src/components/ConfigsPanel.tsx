import { useState } from 'react';
import { Check, Copy, Download, Shield } from 'lucide-react';
import type { ServerStatus } from '../lib/api.ts';

interface ConfigsPanelProps {
  status: ServerStatus | null;
  onDownloadStdio: () => void;
}

type ClientTab = 'claude' | 'cursor' | 'vscode' | 'curl';

export function ConfigsPanel({ status, onDownloadStdio }: ConfigsPanelProps) {
  const [clientTab, setClientTab] = useState<ClientTab>('cursor');
  const [copied, setCopied] = useState(false);

  const mcpUrl = status?.endpoints.streamableHttp ?? 'https://your-app-url/mcp';

  const getSnippet = (): { filename: string; content: string } => {
    switch (clientTab) {
      case 'claude':
        return {
          filename: 'claude_desktop_config.json',
          content: JSON.stringify(
            {
              mcpServers: {
                'grok-memory': {
                  type: 'http',
                  url: mcpUrl,
                  headers: {
                    Authorization: 'Bearer YOUR_MCP_AUTH_KEY',
                  },
                },
              },
            },
            null,
            2
          ),
        };
      case 'cursor':
        return {
          filename: '.cursor/mcp.json',
          content: JSON.stringify(
            {
              mcpServers: {
                'grok-memory': {
                  url: mcpUrl,
                  headers: {
                    Authorization: 'Bearer YOUR_MCP_AUTH_KEY',
                  },
                },
              },
            },
            null,
            2
          ),
        };
      case 'vscode':
        return {
          filename: '.vscode/mcp.json',
          content: JSON.stringify(
            {
              servers: {
                'grok-memory': {
                  type: 'http',
                  url: mcpUrl,
                  headers: {
                    Authorization: 'Bearer YOUR_MCP_AUTH_KEY',
                  },
                },
              },
            },
            null,
            2
          ),
        };
      case 'curl':
        return {
          filename: 'Terminal HTTP Test',
          content: `curl -X POST "${mcpUrl}" \\
  -H "Content-Type: application/json" \\
  -H "Accept: application/json, text/event-stream" \\
  -H "Authorization: Bearer YOUR_MCP_AUTH_KEY" \\
  -d '{
    "jsonrpc": "2.0",
    "id": 1,
    "method": "tools/call",
    "params": {
      "name": "grok_chat",
      "arguments": {
        "session_id": "my-workspace",
        "model": "grok-3",
        "prompt": "Summarize the key principles of MCP in 3 bullets."
      }
    }
  }'`,
        };
    }
  };

  const snippet = getSnippet();

  const handleCopy = async () => {
    await navigator.clipboard.writeText(snippet.content);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="space-y-6">
      <section className="border border-slate-800 rounded-lg bg-[#111827] overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-800 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              MCP Client Configuration
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Use your MCP_AUTH_KEY as the Bearer token; XAI_API_KEY stays strictly on this server
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 bg-[#0B0F17] rounded-md border border-slate-800">
            {(
              [
                { id: 'cursor', label: 'Cursor' },
                { id: 'claude', label: 'Claude' },
                { id: 'vscode', label: 'VS Code' },
                { id: 'curl', label: 'cURL' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setClientTab(tab.id)}
                className={`px-3 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                  clientTab === tab.id
                    ? 'bg-slate-800 text-slate-100'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="px-6 py-3 border-b border-slate-800 bg-[#0B0F17]/50 flex items-center justify-between gap-4">
          <span className="font-mono text-xs text-slate-300">
            {snippet.filename}
          </span>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium text-slate-200 border border-slate-700 hover:border-slate-500 rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-400" />
                Copied
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5 text-slate-400" />
                Copy Config
              </>
            )}
          </button>
        </div>

        <pre className="p-6 text-xs font-mono text-slate-200 overflow-x-auto leading-relaxed bg-[#0B0F17]">
          {snippet.content}
        </pre>
      </section>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <section className="border border-slate-800 rounded-lg bg-[#111827] p-6 space-y-3">
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-sky-400 shrink-0" />
            <h3 className="text-sm font-semibold text-slate-100">
              Environment Secrets Checklist
            </h3>
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">
            Configure both server secrets in AI Studio Settings -&gt; Secrets. Clients only ever present MCP_AUTH_KEY; the server validates it with constant-time comparison before calling Grok with XAI_API_KEY.
          </p>
          <div className="border-t border-slate-800 pt-3 space-y-2 text-xs font-mono">
            <div className="flex items-center justify-between">
              <span className="text-slate-300">XAI_API_KEY</span>
              <span
                className={
                  status?.xaiConfigured ? 'text-emerald-400' : 'text-amber-400'
                }
              >
                {status?.xaiConfigured ? 'Set on server' : 'Not set'}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-300">MCP_AUTH_KEY</span>
              <span
                className={
                  status?.mcpAuthConfigured ? 'text-emerald-400' : 'text-amber-400'
                }
              >
                {status?.mcpAuthConfigured ? 'Set on server' : 'Not set'}
              </span>
            </div>
          </div>
        </section>

        <section className="border border-slate-800 rounded-lg bg-[#111827] p-6 flex flex-col justify-between gap-4">
          <div className="space-y-2">
            <h3 className="text-sm font-semibold text-slate-100">
              Local Stdio Bridge Export
            </h3>
            <p className="text-xs text-slate-400 leading-relaxed">
              Prefer running a local stdio MCP process on your workstation? Download the standalone TypeScript stdio bridge with local JSON session memory.
            </p>
          </div>
          <div>
            <button
              type="button"
              onClick={onDownloadStdio}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-md transition-colors whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Download grok-mcp-stdio.ts
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
