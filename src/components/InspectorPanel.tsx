import { useEffect, useState } from 'react';
import { AlertCircle, Check, Copy, Play, Terminal } from 'lucide-react';
import {
  apiFetch,
  type InspectorRpcResponse,
  type McpSessionRecord,
  type ToolMeta,
} from '../lib/api.ts';

interface InspectorPanelProps {
  token: string;
  tools: ToolMeta[];
  sessions: McpSessionRecord[];
  activeSessionId: string;
  onSelectSessionId: (id: string) => void;
  onCallComplete: () => void;
}

export function InspectorPanel({
  token,
  tools,
  sessions,
  activeSessionId,
  onSelectSessionId,
  onCallComplete,
}: InspectorPanelProps) {
  const [selectedToolName, setSelectedToolName] = useState<string>('grok_chat');
  const [formValues, setFormValues] = useState<Record<string, unknown>>({});
  const [executing, setExecuting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rpcResult, setRpcResult] = useState<InspectorRpcResponse | null>(null);
  const [wireTab, setWireTab] = useState<'formatted' | 'request' | 'response'>(
    'formatted'
  );
  const [copiedWire, setCopiedWire] = useState(false);

  const selectedTool =
    tools.find((t) => t.name === selectedToolName) ?? tools[0] ?? null;

  useEffect(() => {
    if (!selectedTool) return;
    const defaults: Record<string, unknown> = {};
    for (const param of selectedTool.parameters) {
      if (param.name === 'session_id') {
        defaults.session_id = activeSessionId || 'default-session';
      } else if (param.defaultValue !== undefined) {
        defaults[param.name] = param.defaultValue;
      } else if (param.type === 'boolean') {
        defaults[param.name] = false;
      } else {
        defaults[param.name] = '';
      }
    }
    setFormValues(defaults);
    setError(null);
  }, [selectedTool?.name]);

  useEffect(() => {
    if (selectedTool?.parameters.some((p) => p.name === 'session_id')) {
      setFormValues((prev) => ({
        ...prev,
        session_id: activeSessionId || 'default-session',
      }));
    }
  }, [activeSessionId]);

  const handleFieldChange = (name: string, value: unknown) => {
    setFormValues((prev) => ({ ...prev, [name]: value }));
    if (name === 'session_id' && typeof value === 'string') {
      onSelectSessionId(value);
    }
  };

  const buildCleanedArgs = () => {
    if (!selectedTool) return {};
    const args: Record<string, unknown> = {};
    for (const param of selectedTool.parameters) {
      const raw = formValues[param.name];
      if (raw === '' || raw === undefined) continue;
      if (param.type === 'number') {
        const parsed = Number(raw);
        if (!Number.isNaN(parsed)) args[param.name] = parsed;
      } else if (param.type === 'boolean') {
        args[param.name] = Boolean(raw);
      } else {
        args[param.name] = raw;
      }
    }
    return args;
  };

  const handleExecuteTool = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTool) return;

    setExecuting(true);
    setError(null);

    try {
      const data = await apiFetch<InspectorRpcResponse>('/api/inspector/rpc', token, {
        method: 'POST',
        body: JSON.stringify({
          method: 'tools/call',
          params: {
            name: selectedTool.name,
            arguments: buildCleanedArgs(),
          },
        }),
      });
      setRpcResult(data);
      setWireTab('formatted');
      onCallComplete();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Execution failed.');
    } finally {
      setExecuting(false);
    }
  };

  const handleProtocolProbe = async (
    method: 'tools/list' | 'resources/list' | 'prompts/list' | 'ping'
  ) => {
    setExecuting(true);
    setError(null);
    try {
      const data = await apiFetch<InspectorRpcResponse>('/api/inspector/rpc', token, {
        method: 'POST',
        body: JSON.stringify({ method, params: {} }),
      });
      setRpcResult(data);
      setWireTab('response');
      onCallComplete();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Protocol check failed.');
    } finally {
      setExecuting(false);
    }
  };

  const extractFormattedText = (): { text: string; isError: boolean } | null => {
    const result = rpcResult?.wireResponse?.result as
      | { content?: Array<{ type?: string; text?: string }>; isError?: boolean }
      | undefined;
    if (!result || !Array.isArray(result.content)) return null;
    const text = result.content
      .filter((c) => typeof c.text === 'string')
      .map((c) => c.text)
      .join('\n\n');
    return { text, isError: Boolean(result.isError) };
  };

  const formattedOutput = extractFormattedText();

  const handleCopyJson = async () => {
    if (!rpcResult) return;
    const payload =
      wireTab === 'request'
        ? JSON.stringify(rpcResult.wireRequest, null, 2)
        : JSON.stringify(rpcResult.wireResponse, null, 2);
    await navigator.clipboard.writeText(payload);
    setCopiedWire(true);
    window.setTimeout(() => setCopiedWire(false), 1500);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <aside className="lg:col-span-4 border border-slate-800 rounded-lg bg-[#111827] overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800">
          <h2 className="text-sm font-semibold text-slate-100">MCP Tools</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Select a tool to invoke over JSON-RPC 2.0
          </p>
        </div>

        <div className="divide-y divide-slate-800">
          {tools.map((tool) => {
            const active = tool.name === selectedTool?.name;
            return (
              <button
                key={tool.name}
                type="button"
                onClick={() => setSelectedToolName(tool.name)}
                className={`w-full text-left px-5 py-3.5 transition-colors cursor-pointer ${
                  active ? 'bg-slate-800/80' : 'hover:bg-slate-800/40'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`font-mono text-xs font-medium ${
                      active ? 'text-sky-400' : 'text-slate-100'
                    }`}
                  >
                    {tool.name}
                  </span>
                  {tool.usesMemory && (
                    <span className="text-[11px] text-slate-400">
                      Session Memory
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-400 mt-1 line-clamp-2">
                  {tool.description}
                </p>
              </button>
            );
          })}
        </div>

        <div className="px-5 py-4 border-t border-slate-800 space-y-2.5">
          <div className="text-xs font-medium text-slate-400">
            Protocol Discovery
          </div>
          <div className="grid grid-cols-2 gap-2">
            {(
              ['tools/list', 'resources/list', 'prompts/list', 'ping'] as const
            ).map((method) => (
              <button
                key={method}
                type="button"
                disabled={executing}
                onClick={() => handleProtocolProbe(method)}
                className="px-2.5 py-1.5 text-xs font-mono text-slate-200 border border-slate-700 hover:border-slate-500 rounded-md transition-colors text-left truncate cursor-pointer disabled:opacity-50"
              >
                {method}
              </button>
            ))}
          </div>
        </div>
      </aside>

      <div className="lg:col-span-8 space-y-6">
        {selectedTool && (
          <form
            onSubmit={handleExecuteTool}
            className="border border-slate-800 rounded-lg bg-[#111827] overflow-hidden"
          >
            <div className="px-6 py-4 border-b border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 text-xs text-slate-400">
                  <span className="font-mono text-sky-400">
                    {selectedTool.name}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {selectedTool.usesMemory
                      ? 'Persists conversation turns'
                      : 'Stateless utility'}
                  </span>
                </div>
                <h2 className="text-base font-semibold text-slate-100 mt-0.5">
                  {selectedTool.title}
                </h2>
              </div>

              <button
                type="submit"
                disabled={executing}
                className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
              >
                <Play className="w-3.5 h-3.5" />
                {executing ? 'Running...' : 'Execute MCP Call'}
              </button>
            </div>

            <div className="p-6 space-y-5">
              {selectedTool.parameters.length === 0 ? (
                <p className="text-sm text-slate-400">
                  This tool accepts no arguments. Click Execute MCP Call to run it.
                </p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  {selectedTool.parameters.map((param) => {
                    const isFullWidth =
                      param.name === 'prompt' ||
                      param.name === 'query' ||
                      param.name === 'code' ||
                      param.name === 'system_prompt' ||
                      param.type === 'json';

                    if (param.name === 'session_id') {
                      return (
                        <div key={param.name} className="space-y-1.5">
                          <label className="block text-xs font-medium text-slate-300">
                            session_id
                          </label>
                          <div className="flex gap-2">
                            <input
                              type="text"
                              value={String(formValues.session_id ?? '')}
                              onChange={(e) =>
                                handleFieldChange('session_id', e.target.value)
                              }
                              placeholder="default-session"
                              className="w-full px-3 py-2 text-xs font-mono bg-[#0B0F17] border border-slate-700 rounded-md text-slate-100 focus:outline-none focus:border-sky-400"
                            />
                            {sessions.length > 0 && (
                              <select
                                aria-label="Choose existing session"
                                value={
                                  sessions.some(
                                    (s) => s.id === formValues.session_id
                                  )
                                    ? String(formValues.session_id)
                                    : ''
                                }
                                onChange={(e) => {
                                  if (e.target.value) {
                                    handleFieldChange(
                                      'session_id',
                                      e.target.value
                                    );
                                  }
                                }}
                                className="px-2.5 py-2 text-xs bg-[#0B0F17] border border-slate-700 rounded-md text-slate-200 focus:outline-none focus:border-sky-400 max-w-[140px]"
                              >
                                <option value="">Existing...</option>
                                {sessions.map((s) => (
                                  <option key={s.id} value={s.id}>
                                    {s.id} ({s.messageCount})
                                  </option>
                                ))}
                              </select>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-400">
                            {param.description}
                          </p>
                        </div>
                      );
                    }

                    if (param.type === 'boolean') {
                      return (
                        <div
                          key={param.name}
                          className="flex items-start gap-3 pt-5"
                        >
                          <input
                            id={`param-${param.name}`}
                            type="checkbox"
                            checked={Boolean(formValues[param.name])}
                            onChange={(e) =>
                              handleFieldChange(param.name, e.target.checked)
                            }
                            className="mt-0.5 h-4 w-4 rounded border-slate-700 bg-[#0B0F17] text-sky-400 focus:ring-sky-400"
                          />
                          <div>
                            <label
                              htmlFor={`param-${param.name}`}
                              className="block text-xs font-medium text-slate-200 font-mono cursor-pointer"
                            >
                              {param.name}
                            </label>
                            <p className="text-[11px] text-slate-400 mt-0.5">
                              {param.description}
                            </p>
                          </div>
                        </div>
                      );
                    }

                    if (param.type === 'select' && param.options) {
                      return (
                        <div key={param.name} className="space-y-1.5">
                          <label className="block text-xs font-medium text-slate-300 font-mono">
                            {param.name}
                          </label>
                          <select
                            value={String(formValues[param.name] ?? '')}
                            onChange={(e) =>
                              handleFieldChange(param.name, e.target.value)
                            }
                            className="w-full px-3 py-2 text-xs bg-[#0B0F17] border border-slate-700 rounded-md text-slate-100 focus:outline-none focus:border-sky-400"
                          >
                            {param.options.map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                          <p className="text-[11px] text-slate-400">
                            {param.description}
                          </p>
                        </div>
                      );
                    }

                    if (isFullWidth) {
                      return (
                        <div
                          key={param.name}
                          className="md:col-span-2 space-y-1.5"
                        >
                          <label className="block text-xs font-medium text-slate-300 font-mono">
                            {param.name}
                            {param.required && (
                              <span className="text-sky-400 ml-1">*</span>
                            )}
                          </label>
                          <textarea
                            rows={param.name === 'code' || param.type === 'json' ? 5 : 3}
                            required={param.required}
                            value={String(formValues[param.name] ?? '')}
                            onChange={(e) =>
                              handleFieldChange(param.name, e.target.value)
                            }
                            placeholder={param.description}
                            className="w-full px-3 py-2 text-xs font-mono bg-[#0B0F17] border border-slate-700 rounded-md text-slate-100 focus:outline-none focus:border-sky-400"
                          />
                          <p className="text-[11px] text-slate-400">
                            {param.description}
                          </p>
                        </div>
                      );
                    }

                    return (
                      <div key={param.name} className="space-y-1.5">
                        <label className="block text-xs font-medium text-slate-300 font-mono">
                          {param.name}
                          {param.required && (
                            <span className="text-sky-400 ml-1">*</span>
                          )}
                        </label>
                        <input
                          type={param.type === 'number' ? 'number' : 'text'}
                          step={param.name === 'temperature' ? '0.1' : '1'}
                          required={param.required}
                          value={String(formValues[param.name] ?? '')}
                          onChange={(e) =>
                            handleFieldChange(param.name, e.target.value)
                          }
                          className="w-full px-3 py-2 text-xs font-mono bg-[#0B0F17] border border-slate-700 rounded-md text-slate-100 focus:outline-none focus:border-sky-400"
                        />
                        <p className="text-[11px] text-slate-400">
                          {param.description}
                        </p>
                      </div>
                    );
                  })}
                </div>
              )}

              {error && (
                <div className="p-3.5 rounded-md border border-red-500/40 bg-red-950/30 flex items-start gap-2.5">
                  <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                  <p className="text-xs text-red-200">{error}</p>
                </div>
              )}
            </div>
          </form>
        )}

        <section className="border border-slate-800 rounded-lg bg-[#111827] overflow-hidden">
          <div className="px-6 py-3.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 bg-[#0B0F17] rounded-md border border-slate-800">
              {(
                [
                  { id: 'formatted', label: 'Response' },
                  { id: 'request', label: 'Wire Request' },
                  { id: 'response', label: 'Wire Response' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setWireTab(tab.id)}
                  className={`px-3 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                    wireTab === tab.id
                      ? 'bg-slate-800 text-slate-100'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-3">
              {rpcResult && (
                <span className="text-xs font-mono text-slate-400 tabular-nums">
                  {rpcResult.durationMs} ms
                </span>
              )}
              {rpcResult && wireTab !== 'formatted' && (
                <button
                  type="button"
                  onClick={handleCopyJson}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs text-slate-300 border border-slate-700 hover:border-slate-500 rounded transition-colors cursor-pointer"
                >
                  {copiedWire ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5 text-slate-400" />
                      Copy JSON
                    </>
                  )}
                </button>
              )}
            </div>
          </div>

          <div className="p-6">
            {!rpcResult ? (
              <div className="py-10 text-center space-y-2">
                <Terminal className="w-6 h-6 text-slate-600 mx-auto" />
                <p className="text-sm text-slate-400">
                  Run a tool call or protocol probe to inspect live Grok responses and JSON-RPC frames.
                </p>
              </div>
            ) : wireTab === 'formatted' ? (
              formattedOutput ? (
                <div
                  className={`text-sm leading-relaxed whitespace-pre-wrap ${
                    formattedOutput.isError ? 'text-amber-300' : 'text-slate-100'
                  }`}
                >
                  {formattedOutput.text}
                </div>
              ) : (
                <pre className="text-xs font-mono text-slate-200 overflow-x-auto leading-relaxed">
                  {JSON.stringify(rpcResult.wireResponse, null, 2)}
                </pre>
              )
            ) : wireTab === 'request' ? (
              <pre className="text-xs font-mono text-slate-200 overflow-x-auto leading-relaxed">
                {JSON.stringify(rpcResult.wireRequest, null, 2)}
              </pre>
            ) : (
              <pre className="text-xs font-mono text-slate-200 overflow-x-auto leading-relaxed">
                {JSON.stringify(rpcResult.wireResponse, null, 2)}
              </pre>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
