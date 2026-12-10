
import { FormEvent, useEffect, useRef, useState } from "react";
import { Activity, ArrowUp, Bot, Sparkles, UserRound, X } from "lucide-react";
import { apiFetch } from "./api";

const API =
  import.meta.env.VITE_API_URL ||
  (import.meta.env.DEV ? "http://127.0.0.1:8000" : "");

type Message = {
  role: "user" | "assistant";
  content: string;
};

type Mode = "idle" | "thinking" | "error";

const START: Message = {
  role: "assistant",
  content:
    "Hi! I'm CareerPilot AI. I can search your recruiter workspace, find candidates by skills or location, look up saved jobs, and summarise your workspace. What would you like to do?",
};

function LegacyAgentCopilot() {
  const [messages, setMessages] = useState<Message[]>([START]);
  const [draft, setDraft] = useState("");
  const [mode, setMode] = useState<Mode>("idle");
  const [error, setError] = useState("");
  const thread = useRef<HTMLDivElement>(null);

  useEffect(() => {
    thread.current?.scrollTo({
      top: thread.current.scrollHeight,
      behavior: "smooth",
    });
  }, [messages, mode]);

  async function send(text = draft) {
    const prompt = text.trim();

    if (!prompt || mode === "thinking") return;

    const prior = messages.slice(-10).map(({ role, content }) => ({
      role,
      content,
    }));

    const next = [
      ...messages,
      { role: "user" as const, content: prompt },
    ];

    setMessages(next);
    setDraft("");
    setError("");
    setMode("thinking");

    try {
      const response = await apiFetch(`${API}/api/copilot/chat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          message: prompt,
          history: prior,
        }),
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(
          data.detail || "The assistant couldn't complete that request."
        );
      }

      setMessages((current) => [
        ...current,
        {
          role: "assistant",
          content: data.reply || "I couldn't generate a response.",
        },
      ]);

      setMode("idle");
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Something went wrong.";

      setError(message);
      setMode("error");

      setMessages((current) => [
        ...current,
        {
          role: "assistant",
          content:
            "I couldn't complete that just now. Please check the message below and try again.",
        },
      ]);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void send();
  }

  return (
    <section className="agent-copilot page-view">
      <div className="agent-main panel">
        <header className="agent-header">
          <div
            className={`agent-orb agent-orb--${mode}`}
            aria-label={
              mode === "thinking"
                ? "Assistant is thinking"
                : "CareerPilot AI assistant"
            }
          >
            <span className="agent-orb-core">
              <Bot size={27} />
            </span>

            <i className="agent-orb-ring agent-orb-ring--one" />
            <i className="agent-orb-ring agent-orb-ring--two" />
            <i className="agent-orb-spark agent-orb-spark--one" />
            <i className="agent-orb-spark agent-orb-spark--two" />
          </div>

          <div className="agent-heading-copy">
            <div className="agent-kicker">
              <span /> AI RECRUITER ASSISTANT
            </div>

            <h1>CareerPilot AI</h1>

            <p>
              {mode === "thinking"
                ? "Thinking · Checking your workspace"
                : "Your workspace, one conversation away"}
            </p>
          </div>

          <div className="agent-live">
            <Activity size={14} /> Connected
          </div>
        </header>

        <div
          className="agent-thread"
          ref={thread}
          aria-live="polite"
          aria-label="Conversation"
        >
          {messages.map((message, index) => (
            <div
              className={`agent-message agent-message--${message.role}`}
              key={`${index}-${message.role}`}
            >
              <span className="agent-message-avatar">
                {message.role === "assistant" ? (
                  <Sparkles size={15} />
                ) : (
                  <UserRound size={15} />
                )}
              </span>

              <div className="agent-message-content">
                <small>
                  {message.role === "assistant"
                    ? "CAREERPILOT AI"
                    : "YOU"}
                </small>

                <p>{message.content}</p>
              </div>
            </div>
          ))}

          {mode === "thinking" && (
            <div className="agent-thinking">
              <span />
              <span />
              <span />
              <small>Working with your workspace tools…</small>
            </div>
          )}
        </div>

        {error && (
          <div className="agent-error" role="alert">
            <span>{error}</span>

            <button
              type="button"
              onClick={() => setError("")}
              aria-label="Dismiss error"
            >
              <X size={15} />
            </button>
          </div>
        )}

        <div className="agent-suggestions" aria-label="Suggested prompts">
          <button
            type="button"
            onClick={() =>
              void send("Give me an overview of my recruiter workspace")
            }
          >
            Workspace overview
          </button>

          <button
            type="button"
            onClick={() =>
              void send("Find Java developers in Bengaluru")
            }
          >
            Find Java developers
          </button>

          <button
            type="button"
            onClick={() => void send("Show my saved jobs")}
          >
            My saved jobs
          </button>

          <button
            type="button"
            onClick={() =>
              void send("Find candidates who are on the bench")
            }
          >
            Bench candidates
          </button>
        </div>

        <form className="agent-composer" onSubmit={submit}>
          <input
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="Ask CareerPilot to find, check, or summarise…"
            aria-label="Message CareerPilot AI"
            disabled={mode === "thinking"}
            maxLength={2000}
          />

          <button
            type="submit"
            disabled={!draft.trim() || mode === "thinking"}
            aria-label="Send message"
          >
            <ArrowUp size={19} />
          </button>
        </form>

        <p className="agent-disclaimer">
          Read-only assistant · It can search and summarise your workspace,
          but won't change records or submit applications.
        </p>
      </div>

      <aside className="agent-side">
        <div className="panel agent-side-panel">
          <div className="agent-side-icon">
            <Sparkles size={18} />
          </div>

          <h2>What can I help with?</h2>

          <ul>
            <li>Find candidates by skills, role, location, or status</li>
            <li>Search saved jobs by title, company, or skill</li>
            <li>Summarise candidates, saved jobs, and applications</li>
            <li>Answer questions using your own workspace data</li>
          </ul>
        </div>

        <div className="panel agent-side-panel agent-safety-panel">
          <div className="agent-side-icon">
            <Activity size={18} />
          </div>

          <h2>Secure by design</h2>

          <p>
            The assistant uses your signed-in Firebase identity. Backend
            tools only read records belonging to your workspace. Changes
            and application submissions are not enabled.
          </p>
        </div>
      </aside>
    </section>
  );
}

type FloatingMessage = {
  id: number;
  role: "user" | "assistant";
  content: string;
  jobs?: CopilotJob[];
  candidates?: CopilotCandidate[];
  overview?: Record<string, number> | null;
  sourcesSucceeded?: string[];
  sourcesFailed?: string[];
  sourcesChecked?: string[];
};

type CopilotJob = {
  title?: string;
  company?: string;
  location?: string | null;
  source?: string;
  url?: string | null;
  application_url?: string | null;
  description?: string;
  skills?: string[];
  employment_types?: string[];
  job_type?: string[];
  work_arrangement?: string;
  experience_level?: string;
  salary_min?: number | null;
  salary_max?: number | null;
  salary_currency?: string;
  salary_period?: string;
  published_at?: string | null;
  match_score?: number;
};

type CopilotCandidate = {
  name?: string;
  current_role?: string;
  location?: string;
  status?: string;
  skills?: string[];
  experience_years?: number | null;
  experience_summary?: string;
};

const FLOATING_WELCOME =
  "Hi! I'm your ThoughtLabs AI Assistant. I can help you search candidates, discover jobs across available job boards, explore saved jobs, and understand your recruiter workspace. What would you like to do?";

const FLOATING_PROMPTS = [
  "Give me an overview of my workspace.",
  "Find React developers in Bangalore.",
  "Find Python internships in India.",
  "Show my saved jobs.",
  "Find remote developer jobs.",
  "How many candidates are currently available?",
];

export default function AgentCopilot() {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<FloatingMessage[]>([
    { id: 0, role: "assistant", content: FLOATING_WELCOME },
  ]);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [lastPrompt, setLastPrompt] = useState("");
  const thread = useRef<HTMLDivElement>(null);

  useEffect(() => {
    thread.current?.scrollTo({
      top: thread.current.scrollHeight,
      behavior: "smooth",
    });
  }, [messages, loading, open]);

  async function send(promptText = draft) {
    const prompt = promptText.trim();
    if (!prompt || loading) return;

    setLastPrompt(prompt);
    setDraft("");
    setError("");
    setLoading(true);
    setMessages((current) => [
      ...current,
      { id: current.length + 1, role: "user", content: prompt },
    ]);

    const history = messages.slice(-10).map((message) => ({
      role: message.role,
      content: message.content,
    }));

    try {
      const response = await apiFetch(`${API}/api/copilot/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: prompt, history }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.detail || "The assistant could not complete that request.");
      }

      setMessages((current) => [
        ...current,
        {
          id: current.length + 1,
          role: "assistant",
          content:
            typeof data.reply === "string" && data.reply.trim()
              ? data.reply.trim()
              : "I couldn't generate a response. Please try again.",
          jobs: Array.isArray(data.jobs) ? data.jobs : undefined,
          candidates: Array.isArray(data.candidates) ? data.candidates : undefined,
          overview:
            data.workspace_overview && typeof data.workspace_overview === "object"
              ? data.workspace_overview
              : null,
          sourcesSucceeded: Array.isArray(data.sources_succeeded)
            ? data.sources_succeeded
            : [],
          sourcesFailed: Array.isArray(data.sources_failed)
            ? data.sources_failed
            : [],
          sourcesChecked: Array.isArray(data.sources_checked)
            ? data.sources_checked
            : [],
        },
      ]);
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : "Something went wrong.";
      setError(message);
      setMessages((current) => [
        ...current,
        {
          id: current.length + 1,
          role: "assistant",
          content: "I couldn't complete that request. Review the error and try again.",
        },
      ]);
    } finally {
      setLoading(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void send();
  }

  const formatSalary = (job: CopilotJob) => {
    if (job.salary_min == null && job.salary_max == null) return null;
    const low = job.salary_min?.toLocaleString() ?? "—";
    const high = job.salary_max?.toLocaleString() ?? "—";
    return `${job.salary_currency ? `${job.salary_currency} ` : ""}${low}–${high}${job.salary_period ? ` / ${job.salary_period}` : ""}`;
  };

  return (
    <div className="career-copilot-floating">
      {open && (
        <section className="career-copilot-panel" role="dialog" aria-label="CareerPilot AI Assistant">
          <header className="career-copilot-header">
            <div className="career-copilot-header-icon">
              <Bot size={18} />
              <span className="career-copilot-status-dot" />
            </div>
            <div className="career-copilot-heading">
              <strong>ThoughtLabs AI Assistant</strong>
              <small><span /> Online · ready</small>
            </div>
            <button type="button" onClick={() => setOpen(false)} aria-label="Minimize AI Assistant" title="Minimize">
              <ArrowUp size={17} />
            </button>
            <button type="button" onClick={() => setOpen(false)} aria-label="Close AI Assistant" title="Close">
              <X size={17} />
            </button>
          </header>

          <div className="career-copilot-thread" ref={thread} aria-live="polite">
            {messages.map((message) => (
              <div className={`career-copilot-message career-copilot-message--${message.role}`} key={message.id}>
                {message.role === "assistant" && (
                  <span className="career-copilot-avatar"><Sparkles size={14} /></span>
                )}
                <div className="career-copilot-bubble">
                  <p>{message.content}</p>

                  {message.overview && (
                    <div className="career-copilot-overview">
                      {Object.entries(message.overview).map(([key, value]) => (
                        <div key={key}>
                          <strong>{String(value)}</strong>
                          <span>{key.replace(/_/g, " ")}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {message.candidates && message.candidates.length > 0 && (
                    <div className="career-copilot-result-list">
                      {message.candidates.map((candidate, index) => (
                        <article className="career-copilot-result-card" key={`${candidate.name}-${index}`}>
                          <strong>{candidate.name || "Unnamed candidate"}</strong>
                          {candidate.current_role && <span>{candidate.current_role}</span>}
                          {candidate.location && <small>{candidate.location}</small>}
                          {candidate.status && <small>Status: {candidate.status.replace(/_/g, " ")}</small>}
                          {candidate.experience_years != null && <small>{candidate.experience_years} years experience</small>}
                          {candidate.skills?.length ? (
                            <div className="career-copilot-tags">
                              {candidate.skills.slice(0, 8).map((skill) => <span key={skill}>{skill}</span>)}
                            </div>
                          ) : null}
                        </article>
                      ))}
                    </div>
                  )}

                  {message.jobs && message.jobs.length > 0 && (
                    <div className="career-copilot-source-summary">
                      {message.sourcesChecked?.length ? (
                        <span>{message.sourcesChecked.length} source(s) checked</span>
                      ) : null}
                      {message.sourcesSucceeded?.length ? (
                        <span>{message.sourcesSucceeded.length} succeeded</span>
                      ) : null}
                      {message.sourcesFailed?.length ? (
                        <span>{message.sourcesFailed.length} failed</span>
                      ) : null}
                    </div>
                  )}
                  {message.jobs && message.jobs.length > 0 && (
                    <div className="career-copilot-result-list">
                      {message.jobs.slice(0, 20).map((job, index) => {
                        const url = job.application_url || job.url;
                        const salary = formatSalary(job);
                        return (
                          <article className="career-copilot-job-card" key={`${job.source}-${job.title}-${index}`}>
                            <div>
                              <strong>{job.title || "Job title unavailable"}</strong>
                              <span>{job.company || "Company unavailable"}</span>
                            </div>
                            <div className="career-copilot-job-meta">
                              {job.location && <small>{job.location}</small>}
                              {(job.job_type?.length || job.employment_types?.length) && (
                                <small>{(job.job_type || job.employment_types || []).slice(0, 2).join(", ")}</small>
                              )}
                              {job.work_arrangement && <small>{job.work_arrangement}</small>}
                              {job.experience_level && <small>{job.experience_level}</small>}
                              {salary && <small>{salary}</small>}
                              {job.published_at && <small>Posted {job.published_at}</small>}
                              {job.source && <small>Source: {job.source}</small>}
                            </div>
                            {job.description && (
                              <p className="career-copilot-job-description">
                                {job.description.slice(0, 240)}{job.description.length > 240 ? "…" : ""}
                              </p>
                            )}
                            {url && (
                              <a href={url} target="_blank" rel="noreferrer">
                                View Job <ArrowUp size={13} />
                              </a>
                            )}
                          </article>
                        );
                      })}
                    </div>
                  )}
                  {message.sourcesFailed?.length ? (
                    <p className="career-copilot-source-failure">
                      Unavailable sources: {message.sourcesFailed.join(", ")}
                    </p>
                  ) : null}
                </div>
              </div>
            ))}

            {loading && (
              <div className="career-copilot-typing" aria-label="Assistant is working">
                <span /><span /><span /><small>Checking workspace and available tools…</small>
              </div>
            )}
          </div>

          {error && (
            <div className="career-copilot-error" role="alert">
              <span>{error}</span>
              <button type="button" onClick={() => void send(lastPrompt)} disabled={loading || !lastPrompt}>Retry</button>
            </div>
          )}

          {messages.length === 1 && (
            <div className="career-copilot-prompts">
              {FLOATING_PROMPTS.map((prompt) => (
                <button type="button" key={prompt} onClick={() => void send(prompt)} disabled={loading}>
                  {prompt}
                </button>
              ))}
            </div>
          )}

          <form className="career-copilot-composer" onSubmit={submit}>
            <textarea
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  void send();
                }
              }}
              placeholder="Ask the AI Assistant…"
              aria-label="Message the AI Assistant"
              rows={1}
              maxLength={2000}
              disabled={loading}
            />
            <button type="submit" disabled={!draft.trim() || loading} aria-label="Send message">
              <ArrowUp size={18} />
            </button>
          </form>
        </section>
      )}

      <button
        type="button"
        className="career-copilot-launcher"
        onClick={() => setOpen((current) => !current)}
        aria-label={open ? "Close AI Assistant" : "Open AI Assistant"}
        aria-expanded={open}
        title="ThoughtLabs AI Assistant"
      >
        {open ? <X size={22} /> : <><Sparkles size={20} /><Bot size={20} /></>}
      </button>
    </div>
  );
}
