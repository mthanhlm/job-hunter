"use client";

import { useState, useEffect, useCallback, useRef } from "react";

type JobStatus =
  | "discovered"
  | "shortlisted"
  | "applied"
  | "interview"
  | "offer"
  | "rejected"
  | "skipped";

interface Job {
  id: string;
  source_url: string;
  source: string;
  title: string;
  company: string;
  location: string | null;
  salary_min: number | null;
  salary_max: number | null;
  description: string;
  discovered_at: number;
  match_score: number | null;
  status: JobStatus;
  applied_at: number | null;
  notes: string | null;
}

interface Preferences {
  location: string;
  remotePolicy: "remote" | "hybrid" | "onsite" | "any";
  salaryMin: number | null;
  salaryMax: number | null;
  seniority: "entry" | "mid" | "senior" | "lead" | "any";
}

type AgentEvent = {
  type: string;
  payload?: Record<string, unknown>;
  text?: string;
  toolName?: string;
  toolResult?: unknown;
  error?: string;
};

interface ChatMessage {
  id: string;
  role: "user" | "agent" | "tool" | "system" | "error";
  content: string;
  timestamp: number;
  toolName?: string;
  toolResult?: unknown;
}

const STATUS_COLORS: Record<JobStatus, string> = {
  discovered: "bg-blue-500/20 text-blue-400 border-blue-500/30",
  shortlisted: "bg-yellow-500/20 text-yellow-400 border-yellow-500/30",
  applied: "bg-green-500/20 text-green-400 border-green-500/30",
  interview: "bg-purple-500/20 text-purple-400 border-purple-500/30",
  offer: "bg-emerald-500/20 text-emerald-400 border-emerald-500/30",
  rejected: "bg-red-500/20 text-red-400 border-red-500/30",
  skipped: "bg-gray-500/20 text-gray-400 border-gray-500/30",
};

const STATUS_LABELS: Record<JobStatus, string> = {
  discovered: "Discovered",
  shortlisted: "Shortlisted",
  applied: "Applied",
  interview: "Interview",
  offer: "Offer",
  rejected: "Rejected",
  skipped: "Skipped",
};

function formatSalary(min: number | null, max: number | null): string {
  if (!min && !max) return "Not specified";
  if (min && max) return `$${(min / 1000).toFixed(0)}K – $${(max / 1000).toFixed(0)}K`;
  if (min) return `$${(min / 1000).toFixed(0)}K+`;
  return `up to $${((max ?? 0) / 1000).toFixed(0)}K`;
}

function timeAgo(ts: number): string {
  const diff = Date.now() - ts;
  const days = Math.floor(diff / 86400000);
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  return `${days}d ago`;
}

function randomId() {
  return Math.random().toString(36).slice(2);
}

export default function HomePage() {
  const [activeTab, setActiveTab] = useState<"jobs" | "agent" | "settings">("agent");
  const [jobs, setJobs] = useState<Job[]>([]);
  const [filter, setFilter] = useState<JobStatus | "all">("all");
  const [selectedJob, setSelectedJob] = useState<Job | null>(null);
  const [cvText, setCvText] = useState("");
  const [cvFile, setCvFile] = useState<File | null>(null);
  const [prefs, setPrefs] = useState<Partial<Preferences>>({});
  const [localPrefs, setLocalPrefs] = useState<Partial<Preferences>>({});
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [agentActivity, setAgentActivity] = useState<string[]>([]);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const activityRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  // ── Data fetching ─────────────────────────────────────────────────────────

  const fetchJobs = useCallback(async () => {
    const res = await fetch("/api/jobs");
    const data = await res.json();
    setJobs(data.jobs ?? []);
  }, []);

  const fetchUser = useCallback(async () => {
    const res = await fetch("/api/jobs", {
      method: "POST",
      body: JSON.stringify({ action: "get_user" }),
    });
    const data = await res.json();
    setCvText(data.user?.cv_text ?? "");
  }, []);

  const fetchPrefs = useCallback(async () => {
    const res = await fetch("/api/jobs", {
      method: "POST",
      body: JSON.stringify({ action: "get_preferences" }),
    });
    const data = await res.json();
    const p = data.prefs ?? {};
    setPrefs(p);
    setLocalPrefs(p);
  }, []);

  useEffect(() => {
    fetchJobs();
    fetchUser();
    fetchPrefs();
  }, [fetchJobs, fetchUser, fetchPrefs]);

  // ── Chat ─────────────────────────────────────────────────────────────────

  const appendMessage = useCallback(
    (msg: Omit<ChatMessage, "id" | "timestamp">) => {
      setMessages((prev) => [...prev, { ...msg, id: randomId(), timestamp: Date.now() }]);
    },
    []
  );

  const appendActivity = useCallback((line: string) => {
    setAgentActivity((prev) => [...prev.slice(-50), line]);
  }, []);

  const scrollChat = useCallback(() => {
    setTimeout(() => chatEndRef.current?.scrollIntoView({ behavior: "smooth" }), 50);
  }, []);

  const handleStatusChange = async (jobId: string, status: JobStatus) => {
    await fetch("/api/jobs", {
      method: "POST",
      body: JSON.stringify({ action: "update_status", jobId, status }),
    });
    await fetchJobs();
  };

  const handleSavePrefs = async () => {
    await fetch("/api/jobs", {
      method: "POST",
      body: JSON.stringify({ action: "update_preferences", preferences: localPrefs }),
    });
    await fetchPrefs();
  };

  const handleUploadCv = async () => {
    if (cvFile) {
      const text = await cvFile.text();
      await fetch("/api/jobs", {
        method: "POST",
        body: JSON.stringify({ action: "update_cv", cvText: text, pdfPath: cvFile.name }),
      });
    } else {
      await fetch("/api/jobs", {
        method: "POST",
        body: JSON.stringify({ action: "update_cv", cvText, pdfPath: null }),
      });
    }
    await fetchUser();
  };

  const handleAgentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || isLoading) return;

    const prompt = input.trim();
    setInput("");
    appendMessage({ role: "user", content: prompt });
    scrollChat();
    setIsLoading(true);
    appendActivity(`You: ${prompt.slice(0, 60)}`);

    abortRef.current = new AbortController();

    try {
      const res = await fetch("/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt }),
        signal: abortRef.current.signal,
      });

      if (!res.ok) {
        const err = await res.text();
        appendMessage({ role: "error", content: `Request failed: ${err}` });
        appendActivity(`Error: ${res.status}`);
        setIsLoading(false);
        return;
      }

      const reader = res.body?.getReader();
      if (!reader) throw new Error("No response body");

      const decoder = new TextDecoder();
      let buffer = "";

      appendMessage({ role: "agent", content: "" });

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n\n");
        buffer = lines.pop() ?? "";

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line.startsWith("data: ")) continue;

          try {
            const event = JSON.parse(line.slice(6)) as AgentEvent;

            if (event.type === "tool_execution_start") {
              appendActivity(`[Tool] ${(event.payload as any)?.toolName ?? "unknown"} started`);
            } else if (event.type === "tool_execution_end") {
              appendActivity(`[Tool] ${(event.payload as any)?.toolName ?? "unknown"} done`);
            } else if (event.type === "message_update") {
              const delta = (event.payload as any)?.assistantMessageEvent?.delta;
              if (delta?.type === "text_delta") {
                setMessages((prev) => {
                  const last = prev[prev.length - 1];
                  if (last?.role === "agent") {
                    return [...prev.slice(0, -1), { ...last, content: last.content + delta.delta }];
                  }
                  return prev;
                });
              }
            } else if (event.type === "tool_result") {
              const toolName = (event.payload as any)?.toolName ?? "tool";
              const toolContent = (event.payload as any)?.result?.content?.[0]?.text ?? "";
              appendMessage({ role: "tool", content: `[${toolName}] ${toolContent.slice(0, 200)}`, toolName });
              appendActivity(`[Result] ${toolName}`);
            } else if (event.type === "done") {
              appendActivity("Session complete.");
              await fetchJobs(); // refresh job list
            } else if (event.type === "error") {
              appendMessage({ role: "error", content: `Error: ${event.error}` });
              appendActivity(`Error: ${event.error}`);
            }
          } catch {
            // ignore parse errors
          }
        }
      }
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        appendMessage({ role: "error", content: String(err) });
        appendActivity(`Error: ${err}`);
      }
    } finally {
      setIsLoading(false);
      scrollChat();
    }
  };

  const handleAbort = () => {
    abortRef.current?.abort();
  };

  const filteredJobs = filter === "all" ? jobs : jobs.filter((j) => j.status === filter);
  const statusCounts = jobs.reduce(
    (acc, j) => { acc[j.status] = (acc[j.status] ?? 0) + 1; return acc; },
    {} as Record<JobStatus, number>
  );

  return (
    <main className="flex flex-col h-screen bg-[--color-bg] text-[--color-text] overflow-hidden">
      {/* Header */}
      <header className="flex-shrink-0 border-b border-[--color-border] px-6 py-3 flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-white">Job Hunter</h1>
        </div>
        <nav className="flex gap-1">
          {(["agent", "jobs", "settings"] as const).map((tab) => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`px-4 py-1.5 rounded-lg text-sm font-medium transition-colors ${
                activeTab === tab
                  ? "bg-[--color-primary] text-white"
                  : "text-[--color-muted] hover:text-white hover:bg-[--color-surface]"
              }`}
            >
              {tab === "agent" ? "Agent" : tab === "jobs" ? "Jobs" : "Settings"}
            </button>
          ))}
        </nav>
      </header>

      {/* ── Agent Tab ─────────────────────────────────────────────────── */}
      {activeTab === "agent" && (
        <div className="flex flex-1 overflow-hidden">
          {/* Activity log */}
          <div className="w-72 border-r border-[--color-border] flex flex-col bg-[--color-surface]/30">
            <div className="px-4 py-3 border-b border-[--color-border] flex-shrink-0">
              <h2 className="text-xs font-semibold text-[--color-muted] uppercase tracking-wider">Activity</h2>
            </div>
            <div ref={activityRef} className="flex-1 overflow-y-auto p-3 space-y-1">
              {agentActivity.length === 0 ? (
                <p className="text-xs text-[--color-muted]">No activity yet. Send a message to start.</p>
              ) : (
                agentActivity.map((line, i) => (
                  <p key={i} className="text-xs text-[--color-muted] font-mono leading-relaxed">
                    {line}
                  </p>
                ))
              )}
            </div>
          </div>

          {/* Chat area */}
          <div className="flex flex-col flex-1 overflow-hidden">
            {/* Messages */}
            <div className="flex-1 overflow-y-auto p-6 space-y-4">
              {messages.length === 0 && (
                <div className="flex flex-col items-center justify-center h-full text-[--color-muted]">
                  <p className="text-sm">Send a message to start discovering jobs.</p>
                  <p className="text-xs mt-1">e.g. "Find me React developer jobs in New York"</p>
                </div>
              )}
              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex flex-col ${
                    msg.role === "user"
                      ? "items-end"
                      : msg.role === "error"
                      ? "items-start"
                      : "items-start"
                  }`}
                >
                  {msg.role !== "user" && (
                    <span className="text-xs text-[--color-muted] mb-1 uppercase tracking-wider">
                      {msg.role === "agent" ? "Agent" : msg.role === "tool" ? `Tool: ${msg.toolName}` : "Error"}
                    </span>
                  )}
                  <div
                    className={`max-w-[75%] rounded-xl px-4 py-2.5 text-sm leading-relaxed ${
                      msg.role === "user"
                        ? "bg-[--color-primary] text-white rounded-br-sm"
                        : msg.role === "error"
                        ? "bg-red-500/20 text-red-400 border border-red-500/30 rounded-bl-sm"
                        : "bg-[--color-surface] border border-[--color-border] rounded-bl-sm"
                    }`}
                  >
                    <pre className="whitespace-pre-wrap font-sans">{msg.content || (msg.role === "agent" ? "..." : "")}</pre>
                  </div>
                </div>
              ))}
              <div ref={chatEndRef} />
            </div>

            {/* Input */}
            <form
              onSubmit={handleAgentSubmit}
              className="flex-shrink-0 border-t border-[--color-border] p-4 flex gap-3"
            >
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Ask the agent to find jobs, update status, etc..."
                disabled={isLoading}
                className="flex-1 text-sm bg-[--color-surface] border border-[--color-border] rounded-xl px-4 py-2.5 focus:outline-none focus:border-[--color-primary] disabled:opacity-50"
              />
              {isLoading ? (
                <button
                  type="button"
                  onClick={handleAbort}
                  className="px-4 py-2.5 bg-red-500/20 text-red-400 border border-red-500/30 rounded-xl text-sm font-medium hover:bg-red-500/30 transition-colors"
                >
                  Stop
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!input.trim()}
                  className="px-5 py-2.5 bg-[--color-primary] text-white rounded-xl text-sm font-medium hover:opacity-90 transition-opacity disabled:opacity-50"
                >
                  Send
                </button>
              )}
            </form>
          </div>
        </div>
      )}

      {/* ── Jobs Tab ───────────────────────────────────────────────────── */}
      {activeTab === "jobs" && (
        <div className="flex flex-1 overflow-hidden">
          <aside className="w-64 flex-shrink-0 border-r border-[--color-border] p-4 overflow-y-auto">
            <h2 className="text-xs font-semibold text-[--color-muted] uppercase tracking-wider mb-3">Status</h2>
            <div className="space-y-1">
              <button
                onClick={() => setFilter("all")}
                className={`w-full text-left px-3 py-2 rounded-lg text-sm flex justify-between items-center ${
                  filter === "all" ? "bg-[--color-surface]" : "hover:bg-[--color-surface]/50"
                }`}
              >
                <span>All Jobs</span>
                <span className="text-[--color-muted]">{jobs.length}</span>
              </button>
              {(Object.keys(STATUS_COLORS) as JobStatus[]).map((s) => (
                <button
                  key={s}
                  onClick={() => setFilter(s)}
                  className={`w-full text-left px-3 py-2 rounded-lg text-sm flex justify-between items-center ${
                    filter === s ? "bg-[--color-surface]" : "hover:bg-[--color-surface]/50"
                  }`}
                >
                  <span>{STATUS_LABELS[s]}</span>
                  <span className="text-[--color-muted]">{statusCounts[s] ?? 0}</span>
                </button>
              ))}
            </div>
            {cvText && (
              <div className="mt-6">
                <h2 className="text-xs font-semibold text-[--color-muted] uppercase tracking-wider mb-2">CV</h2>
                <p className="text-xs text-[--color-muted] line-clamp-6">{cvText.slice(0, 300)}...</p>
              </div>
            )}
          </aside>

          <section className="flex-1 overflow-y-auto">
            {filteredJobs.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full text-[--color-muted]">
                <p className="text-lg">No jobs found</p>
                <p className="text-sm mt-1">Switch to the Agent tab to discover jobs.</p>
              </div>
            ) : (
              <ul className="divide-y divide-[--color-border]">
                {filteredJobs.map((job) => (
                  <li
                    key={job.id}
                    onClick={() => setSelectedJob(job)}
                    className={`px-6 py-4 hover:bg-[--color-surface]/50 cursor-pointer transition-colors ${
                      selectedJob?.id === job.id ? "bg-[--color-surface]" : ""
                    }`}
                  >
                    <div className="flex items-start justify-between gap-4">
                      <div className="flex-1 min-w-0">
                        <h3 className="font-medium text-white truncate">{job.title}</h3>
                        <p className="text-sm text-[--color-muted]">{job.company}</p>
                        <div className="flex items-center gap-3 mt-1 text-xs text-[--color-muted]">
                          {job.location && <span>{job.location}</span>}
                          <span>{formatSalary(job.salary_min, job.salary_max)}</span>
                          <span className="uppercase text-[10px] font-medium tracking-wider bg-[--color-surface] px-2 py-0.5 rounded">
                            {job.source}
                          </span>
                        </div>
                      </div>
                      <div className="flex flex-col items-end gap-2">
                        <span className={`text-xs px-2 py-1 rounded border ${STATUS_COLORS[job.status]}`}>
                          {STATUS_LABELS[job.status]}
                        </span>
                        <span className="text-xs text-[--color-muted]">{timeAgo(job.discovered_at)}</span>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {selectedJob && (
            <aside className="w-96 flex-shrink-0 border-l border-[--color-border] p-5 overflow-y-auto">
              <div className="flex items-start justify-between mb-4">
                <div>
                  <h2 className="text-lg font-semibold text-white">{selectedJob.title}</h2>
                  <p className="text-sm text-[--color-muted]">{selectedJob.company}</p>
                </div>
                <button
                  onClick={() => setSelectedJob(null)}
                  className="text-[--color-muted] hover:text-white text-xl leading-none"
                >
                  ×
                </button>
              </div>
              <div className="space-y-3 mb-5">
                {selectedJob.location && (
                  <div>
                    <span className="text-xs text-[--color-muted] uppercase tracking-wider">Location</span>
                    <p className="text-sm">{selectedJob.location}</p>
                  </div>
                )}
                <div>
                  <span className="text-xs text-[--color-muted] uppercase tracking-wider">Salary</span>
                  <p className="text-sm">{formatSalary(selectedJob.salary_min, selectedJob.salary_max)}</p>
                </div>
                <div>
                  <span className="text-xs text-[--color-muted] uppercase tracking-wider">Source</span>
                  <p className="text-sm">
                    <a href={selectedJob.source_url} target="_blank" rel="noopener noreferrer" className="text-[--color-primary] hover:underline break-all">
                      {selectedJob.source_url.slice(0, 80)}...
                    </a>
                  </p>
                </div>
                {selectedJob.applied_at && (
                  <div>
                    <span className="text-xs text-[--color-muted] uppercase tracking-wider">Applied</span>
                    <p className="text-sm">{new Date(selectedJob.applied_at).toLocaleDateString()}</p>
                  </div>
                )}
              </div>
              <div className="mb-5">
                <span className="text-xs text-[--color-muted] uppercase tracking-wider block mb-2">Status</span>
                <div className="flex flex-wrap gap-2">
                  {(Object.keys(STATUS_COLORS) as JobStatus[]).map((s) => (
                    <button
                      key={s}
                      onClick={() => handleStatusChange(selectedJob.id, s)}
                      className={`text-xs px-3 py-1.5 rounded-full border transition-all ${
                        selectedJob.status === s
                          ? STATUS_COLORS[s]
                          : "border-[--color-border] text-[--color-muted] hover:border-[--color-muted]"
                      }`}
                    >
                      {STATUS_LABELS[s]}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <span className="text-xs text-[--color-muted] uppercase tracking-wider">Notes</span>
                <p className="text-sm text-[--color-muted] mt-1">{selectedJob.notes ?? "No notes yet."}</p>
              </div>
            </aside>
          )}
        </div>
      )}

      {/* ── Settings Tab ─────────────────────────────────────────────── */}
      {activeTab === "settings" && (
        <section className="flex-1 overflow-y-auto p-8 max-w-2xl mx-auto">
          <h2 className="text-lg font-semibold text-white mb-6">Settings</h2>
          <div className="space-y-6">
            {/* CV Upload */}
            <div className="bg-[--color-surface] rounded-xl p-5 border border-[--color-border]">
              <h3 className="font-medium text-white mb-1">CV / Resume</h3>
              <p className="text-xs text-[--color-muted] mb-4">Upload PDF or paste resume text.</p>
              <div className="space-y-3">
                <div>
                  <label className="block text-xs text-[--color-muted] mb-1">PDF File</label>
                  <input
                    type="file"
                    accept=".pdf"
                    onChange={(e) => setCvFile(e.target.files?.[0] ?? null)}
                    className="w-full text-sm bg-[--color-bg] border border-[--color-border] rounded-lg px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[--color-muted] mb-1">Or paste resume text</label>
                  <textarea
                    value={cvText}
                    onChange={(e) => setCvText(e.target.value)}
                    rows={6}
                    placeholder="Paste your resume text here..."
                    className="w-full text-sm bg-[--color-bg] border border-[--color-border] rounded-lg px-3 py-2 resize-none"
                  />
                </div>
                <button
                  onClick={handleUploadCv}
                  className="px-4 py-2 bg-[--color-primary] text-white text-sm font-medium rounded-lg hover:opacity-90 transition-opacity"
                >
                  Save CV
                </button>
              </div>
            </div>

            {/* Preferences */}
            <div className="bg-[--color-surface] rounded-xl p-5 border border-[--color-border]">
              <h3 className="font-medium text-white mb-1">Job Preferences</h3>
              <p className="text-xs text-[--color-muted] mb-4">Used by the agent to find matching jobs.</p>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-[--color-muted] mb-1">Location</label>
                  <input
                    type="text"
                    value={localPrefs.location ?? ""}
                    onChange={(e) => setLocalPrefs((p) => ({ ...p, location: e.target.value }))}
                    placeholder="e.g. New York, NY"
                    className="w-full text-sm bg-[--color-bg] border border-[--color-border] rounded-lg px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[--color-muted] mb-1">Remote Policy</label>
                  <select
                    value={localPrefs.remotePolicy ?? "any"}
                    onChange={(e) => setLocalPrefs((p) => ({ ...p, remotePolicy: e.target.value as any }))}
                    className="w-full text-sm bg-[--color-bg] border border-[--color-border] rounded-lg px-3 py-2"
                  >
                    <option value="any">Any</option>
                    <option value="remote">Remote Only</option>
                    <option value="hybrid">Hybrid</option>
                    <option value="onsite">On-site</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-[--color-muted] mb-1">Min Salary ($)</label>
                  <input
                    type="number"
                    value={localPrefs.salaryMin ?? ""}
                    onChange={(e) => setLocalPrefs((p) => ({ ...p, salaryMin: e.target.value ? Number(e.target.value) : null }))}
                    placeholder="e.g. 80000"
                    className="w-full text-sm bg-[--color-bg] border border-[--color-border] rounded-lg px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[--color-muted] mb-1">Max Salary ($)</label>
                  <input
                    type="number"
                    value={localPrefs.salaryMax ?? ""}
                    onChange={(e) => setLocalPrefs((p) => ({ ...p, salaryMax: e.target.value ? Number(e.target.value) : null }))}
                    placeholder="e.g. 150000"
                    className="w-full text-sm bg-[--color-bg] border border-[--color-border] rounded-lg px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[--color-muted] mb-1">Seniority</label>
                  <select
                    value={localPrefs.seniority ?? "any"}
                    onChange={(e) => setLocalPrefs((p) => ({ ...p, seniority: e.target.value as any }))}
                    className="w-full text-sm bg-[--color-bg] border border-[--color-border] rounded-lg px-3 py-2"
                  >
                    <option value="any">Any</option>
                    <option value="entry">Entry</option>
                    <option value="mid">Mid</option>
                    <option value="senior">Senior</option>
                    <option value="lead">Lead</option>
                  </select>
                </div>
              </div>
              <button
                onClick={handleSavePrefs}
                className="mt-4 px-4 py-2 bg-[--color-primary] text-white text-sm font-medium rounded-lg hover:opacity-90 transition-opacity"
              >
                Save Preferences
              </button>
            </div>
          </div>
        </section>
      )}
    </main>
  );
}
