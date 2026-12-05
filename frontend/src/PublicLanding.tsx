import { useEffect, useState, type FormEvent } from "react";
import { BriefcaseBusiness, ExternalLink, Search, ShieldCheck, Users } from "lucide-react";

const API = import.meta.env.VITE_API_URL || (import.meta.env.DEV ? "http://127.0.0.1:8000" : "");

type PublicJob = {
  source_job_id: string;
  title: string;
  company: string;
  location: string | null;
  source: string;
  url: string | null;
};

type PublicSearchResponse = {
  results: PublicJob[];
  source_failures: string[];
  successful_sources: string[];
};

export default function PublicLanding({ onSignIn }: { onSignIn: () => void }) {
  const [what, setWhat] = useState("software engineer");
  const [where, setWhere] = useState("Belgium");
  const [jobs, setJobs] = useState<PublicJob[]>([]);
  const [failures, setFailures] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  async function search(event?: FormEvent) {
    event?.preventDefault();
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({ what, where });
      const response = await fetch(`${API}/api/public/jobs/search?${params}`);
      const data = await response.json() as PublicSearchResponse & { detail?: string };
      if (!response.ok) throw new Error(typeof data.detail === "string" ? data.detail : "Job search failed.");
      setJobs(data.results ?? []);
      setFailures(data.source_failures ?? []);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Job search failed.");
      setJobs([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void search(); }, []);

  return (
    <main className="public-page">
      <nav className="public-nav" aria-label="Primary navigation">
        <div className="public-brand"><span className="public-brand-mark"><BriefcaseBusiness size={18} /></span>CareerPilot AI</div>
        <button type="button" className="public-signin" onClick={onSignIn}>Recruiter sign in</button>
      </nav>

      <section className="public-hero">
        <div className="public-hero-copy">
          <p className="public-eyebrow">BENCH RECRUITING WORKSPACE</p>
          <h1>Find the right candidate for the right role.</h1>
          <p>Explore public job listings, then sign in to manage candidate profiles, resumes, applications and placement progress.</p>
        </div>
        <div className="public-feature-row" aria-label="Product features">
          <span><Users size={18} />Candidate management</span>
          <span><BriefcaseBusiness size={18} />Job matching</span>
          <span><ShieldCheck size={18} />Private workspaces</span>
        </div>
      </section>

      <section className="public-jobs" aria-labelledby="public-jobs-title">
        <div className="public-jobs-head">
          <div>
            <p className="public-jobs-kicker">LIVE BOARD SEARCH</p>
            <h2 id="public-jobs-title">Explore opportunities</h2>
          </div>
        </div>
        <form className="public-search" onSubmit={search}>
          <label>
            <span>Role or keyword</span>
            <span className="public-search-input"><Search size={16} /><input value={what} onChange={(event) => setWhat(event.target.value)} minLength={2} required /></span>
          </label>
          <label>
            <span>Location</span>
            <input value={where} onChange={(event) => setWhere(event.target.value)} placeholder="Belgium" />
          </label>
          <button type="submit" disabled={loading}>{loading ? "Searching…" : "Search jobs"}</button>
        </form>

        {error && <p className="public-state public-state--error" role="alert">{error}</p>}
        {failures.length > 0 && <p className="public-state" role="status">Some boards could not be reached: {failures.join(", ")}.</p>}
        {loading ? (
          <p className="public-state" role="status">Searching public job boards…</p>
        ) : jobs.length === 0 ? (
          <p className="public-state">No listings matched this search. Try a broader role or location.</p>
        ) : (
          <div className="public-job-grid">
            {jobs.map((job) => (
              <article className="public-job-card" key={`${job.source}:${job.source_job_id || job.url}`}>
                <p className="public-job-source">{job.source}</p>
                <h3>{job.title}</h3>
                <p>{job.company}</p>
                {job.location && <p className="public-job-location">{job.location}</p>}
                {job.url ? (
                  <a href={job.url} target="_blank" rel="noreferrer">View original listing <ExternalLink size={14} /></a>
                ) : <span>Original link unavailable</span>}
              </article>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
