import { useEffect, useState, type CSSProperties, type FormEvent } from "react";
import { firebaseAuth } from "./firebase";
import {
  ArrowUpRight,
  BriefcaseBusiness,
  ExternalLink,
  Filter,
  MapPin,
  Search,
  Sparkles,
  FileText,
  UploadCloud,
  Target,
  LockKeyhole,
  CheckCircle2,
  AlertCircle,
  BarChart3,
} from "lucide-react";

const API = import.meta.env.VITE_API_URL || (import.meta.env.DEV ? "http://127.0.0.1:8000" : "");

type PublicJob = {
  source_job_id?: string;
  title: string;
  company: string;
  location?: string | null;
  url: string;
  application_url?: string | null;
  description?: string | null;
  employment_types?: string[];
  published_at?: string | null;
  work_arrangement?: string | null;
  experience_level?: string | null;
  salary_min?: number | null;
  salary_max?: number | null;
  salary_currency?: string | null;
  salary_period?: string | null;
};

type SearchResponse = { source: string; results: PublicJob[] };
type ResumeAnalysis = {
  score: number;
  score_label: string;
  skills: string[];
  experience_count: number;
  project_count: number;
  education_count: number;
  certification_count?: number;
  experience_years?: number | null;
  seniority_level: string;
  headline?: string;
  checks: Record<string, boolean>;
  suggestions: string[];
  privacy: string;
  scoring_note: string;
  analysis_provider?: string;
  analysis_model?: string;
  ai_analysis?: {
    overall_score: number;
    ats_readiness_score: number;
    content_quality_score: number;
    impact_score: number;
    keyword_optimization_score: number;
    score_label: string;
    professional_summary: string;
    likely_target_roles: string[];
    experience_level: string;
    section_scores: { section: string; score: number; feedback: string }[];
    strengths: string[];
    improvement_areas: string[];
    recommendations: string[];
    missing_keywords: string[];
    detected_skills: string[];
    metrics: {
      experience_entries: number;
      project_entries: number;
      education_entries: number;
      certification_entries: number;
      quantified_achievements: number;
    };
    analysis_note: string;
    ats_verdict?: string;
  };
};


type JobMatchReport = {
  match_score: number; match_label: string; summary: string; matched_skills: string[]; missing_skills: string[];
  experience_alignment: string; education_alignment: string; strengths: string[]; gaps: string[]; recommendations: string[];
  score_breakdown: Record<string, number>; analysis_note: string; free_matches_used?: number; free_matches_remaining?: number | null;
};

const SOURCES = [
  { value: "linkedin", label: "LinkedIn" },
  { value: "indeed", label: "Indeed" },
  { value: "glassdoor", label: "Glassdoor" },
] as const;

function readableError(payload: unknown): string {
  if (typeof payload === "object" && payload !== null && "detail" in payload) {
    const detail = (payload as { detail?: unknown }).detail;
    if (typeof detail === "string") return detail;
  }
  return "Job search is temporarily unavailable. Please try another source or search again.";
}

function formatDate(value?: string | null): string {
  if (!value) return "Date not provided";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Date not provided"
    : date.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

export default function PublicExperience() {
  const [keyword, setKeyword] = useState("Software Developer");
  const [location, setLocation] = useState("Bangalore, India");
  const [source, setSource] = useState<(typeof SOURCES)[number]["value"]>("linkedin");
  const [jobType, setJobType] = useState("");
  const [remoteOnly, setRemoteOnly] = useState(false);
  const [hoursOld, setHoursOld] = useState("");
  const [jobs, setJobs] = useState<PublicJob[]>([]);
  const [searched, setSearched] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [resume, setResume] = useState<ResumeAnalysis | null>(null);
  const [resumeLoading, setResumeLoading] = useState(false);
  const [resumeLoadingStage, setResumeLoadingStage] = useState(0);
  const [resumeAnalysesRemaining, setResumeAnalysesRemaining] = useState(2);
  const [showResumeLogin, setShowResumeLogin] = useState(false);
  const [resumeError, setResumeError] = useState("");
  const [matchReport, setMatchReport] = useState<Record<string, JobMatchReport>>({});
  const [matchingJob, setMatchingJob] = useState("");
  const [matchErrors, setMatchErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    let active = true;
    window.fetch(`${API}/api/public/resume/analyze/usage`, { credentials: "include" })
      .then((response) => response.ok ? response.json() : null)
      .then((payload) => { if (active && typeof payload?.free_analyses_remaining === "number") setResumeAnalysesRemaining(payload.free_analyses_remaining); })
      .catch(() => undefined);
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!resumeLoading) { setResumeLoadingStage(0); return; }
    const timer = window.setInterval(() => setResumeLoadingStage((stage) => (stage + 1) % 4), 1800);
    return () => window.clearInterval(timer);
  }, [resumeLoading]);

  async function searchJobs(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (keyword.trim().length < 2) {
      setError("Enter at least two characters for the job title or keyword.");
      return;
    }

    setLoading(true);
    setError("");
    setSearched(true);
    setJobs([]);

    const params = new URLSearchParams({
      site: source,
      what: keyword.trim(),
      where: location.trim(),
    });
    if (jobType) params.set("job_type", jobType);
    if (remoteOnly) params.set("is_remote", "true");
    if (hoursOld) params.set("hours_old", hoursOld);

    try {
      const response = await window.fetch(`${API}/api/public/jobs/search?${params.toString()}`);
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(readableError(payload));
      const data = payload as SearchResponse;
      setJobs(Array.isArray(data.results) ? data.results : []);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to search jobs right now.");
    } finally {
      setLoading(false);
    }
  }

  async function analyzeResume(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const input = form.elements.namedItem("resume") as HTMLInputElement | null;
    const file = input?.files?.[0];
    if (!file) { setResumeError("Choose a PDF or DOCX resume first."); return; }
    if (file.size > 5 * 1024 * 1024) { setResumeError("Please upload a file smaller than 5 MB."); return; }
    if (resumeAnalysesRemaining <= 0 && !firebaseAuth?.currentUser) { setShowResumeLogin(true); return; }
    setResumeLoading(true); setResumeLoadingStage(0); setResumeError(""); setResume(null);
    const body = new FormData(); body.append("file", file);
    try {
      const headers: Record<string, string> = {};
      const user = firebaseAuth?.currentUser;
      if (user) headers.Authorization = `Bearer ${await user.getIdToken()}`;
      const response = await window.fetch(`${API}/api/public/resume/analyze`, { method: "POST", body, headers, credentials: "include" });
      const payload = await response.json().catch(() => null);
      if (response.status === 401) { setShowResumeLogin(true); throw new Error(readableError(payload)); }
      if (!response.ok) throw new Error(readableError(payload));
      setResume(payload as ResumeAnalysis);
      if (typeof payload?.free_analyses_remaining === "number") setResumeAnalysesRemaining(payload.free_analyses_remaining);
    } catch (reason) {
      setResumeError(reason instanceof Error ? reason.message : "Resume analysis failed. Please try again.");
    } finally { setResumeLoading(false); }
  }

  async function matchJob(job: PublicJob, jobKey: string, file?: File) {
    if (!file) { setMatchErrors((current) => ({ ...current, [jobKey]: "Choose a PDF or DOCX resume to match this job." })); return; }
    if (file.size > 5 * 1024 * 1024) { setMatchErrors((current) => ({ ...current, [jobKey]: "Please choose a resume smaller than 5 MB." })); return; }
    if (!job.description || job.description.trim().length < 40) { setMatchErrors((current) => ({ ...current, [jobKey]: "This listing does not include enough job-description text to calculate a reliable match." })); return; }
    setMatchingJob(jobKey); setMatchErrors((current) => ({ ...current, [jobKey]: "" }));
    const body = new FormData(); body.append("file", file); body.append("job_title", job.title); body.append("company", job.company || ""); body.append("job_description", job.description);
    try {
      const headers: Record<string, string> = {};
      const user = firebaseAuth?.currentUser;
      if (user) headers.Authorization = `Bearer ${await user.getIdToken()}`;
      const response = await window.fetch(`${API}/api/public/jobs/match`, { method: "POST", headers, body, credentials: "include" });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(readableError(payload));
      const report = payload as JobMatchReport;
      setMatchReport((current) => ({ ...current, [jobKey]: report }));
    } catch (reason) {
      setMatchErrors((current) => ({ ...current, [jobKey]: reason instanceof Error ? reason.message : "AI job matching failed. Please try again." }));
    } finally { setMatchingJob(""); }
  }

  function openLogin() {
    window.location.hash = "#/login";
  }

  return (
    <main className="public-demo-page">
      <header className="public-demo-header">
        <a className="public-demo-brand" href="#/" aria-label="CareerPilot AI home">
          <span className="public-demo-brand-mark"><Sparkles size={18} /></span>
          <span>CareerPilot AI</span>
        </a>
        <div className="public-demo-header-actions">
          <span className="public-demo-access-label">Interactive public demo</span>
          <button type="button" className="public-demo-login" onClick={openLogin}>Recruiter login</button>
        </div>
      </header>

      <section className="public-demo-hero">
        <div className="public-demo-eyebrow"><BriefcaseBusiness size={15} /> GLOBAL JOB DISCOVERY</div>
        <h1>Find opportunities.<br /><span>Anywhere in the world.</span></h1>
        <p>Search supported job sources by role, city or country. Try Bangalore, Hyderabad, London, Berlin, Toronto or any location.</p>
      </section>

      <section className="public-demo-search-panel" aria-label="Public job search">
        <form onSubmit={searchJobs}>
          <div className="public-demo-fields">
            <label className="public-demo-field">
              <span>Job title or keyword</span>
              <div><Search size={17} /><input value={keyword} onChange={(event) => setKeyword(event.target.value)} placeholder="e.g. Python Developer" /></div>
            </label>
            <label className="public-demo-field">
              <span>Location</span>
              <div><MapPin size={17} /><input value={location} onChange={(event) => setLocation(event.target.value)} placeholder="City, country or leave blank" /></div>
            </label>
            <label className="public-demo-field">
              <span>Job source</span>
              <select value={source} onChange={(event) => setSource(event.target.value as typeof source)}>
                {SOURCES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
              </select>
            </label>
          </div>

          <div className="public-demo-filters">
            <label><Filter size={15} /><span>Filters</span></label>
            <select aria-label="Job type" value={jobType} onChange={(event) => setJobType(event.target.value)}>
              <option value="">All job types</option>
              <option value="fulltime">Full-time</option>
              <option value="parttime">Part-time</option>
              <option value="contract">Contract</option>
              <option value="internship">Internship</option>
              <option value="temporary">Temporary</option>
            </select>
            <select aria-label="Posted date" value={hoursOld} onChange={(event) => setHoursOld(event.target.value)}>
              <option value="">Any posting date</option>
              <option value="24">Last 24 hours</option>
              <option value="72">Last 3 days</option>
              <option value="168">Last 7 days</option>
              <option value="720">Last 30 days</option>
            </select>
            <label className="public-demo-checkbox"><input type="checkbox" checked={remoteOnly} onChange={(event) => setRemoteOnly(event.target.checked)} /> Remote only</label>
            <button className="public-demo-search-button" type="submit" disabled={loading}>
              <Search size={17} /> {loading ? "Searching…" : "Search jobs"}
            </button>
          </div>
        </form>
        <p className="public-demo-source-note">Results are fetched from the selected supported job source. Availability and coverage vary by source and location.</p>
      </section>

      {error && <div className="public-demo-error" role="alert">{error}</div>}

      {searched && !loading && !error && (
        <section className="public-demo-results" aria-live="polite">
          <div className="public-demo-results-heading">
            <div><h2>Search results</h2><p>{jobs.length} result{jobs.length === 1 ? "" : "s"} from {SOURCES.find((item) => item.value === source)?.label} · AI matching available</p></div>
            <span>{keyword} · {location || "All locations"}</span>
          </div>
          {jobs.length === 0 ? (
            <div className="public-demo-empty"><Search size={25} /><strong>No jobs returned for this search</strong><p>Try another keyword, location or job source. A source may not provide listings for every region.</p></div>
          ) : (
            <div className="public-demo-job-list">
              {jobs.map((job, index) => {
                const jobKey = `${job.url}-${job.source_job_id ?? index}`;
                const report = matchReport[jobKey];
                return <article className="public-demo-job-card" key={jobKey}>
                  <div className="public-demo-job-topline"><span>{SOURCES.find((item) => item.value === source)?.label}</span><span>{formatDate(job.published_at)}</span></div>
                  <h3>{job.title}</h3>
                  <p className="public-demo-company">{job.company}</p>
                  <div className="public-demo-job-meta">
                    {job.location && <span><MapPin size={14} />{job.location}</span>}
                    {job.work_arrangement && <span>{job.work_arrangement}</span>}
                    {job.employment_types?.slice(0, 2).map((type) => <span key={type}>{type}</span>)}
                  </div>
                  {job.description && <p className="public-demo-job-description">{job.description.slice(0, 280)}{job.description.length > 280 ? "…" : ""}</p>}
                  <div className="public-demo-job-actions">
                    <a className="public-demo-job-link" href={job.url} target="_blank" rel="noopener noreferrer">View original posting <ExternalLink size={15} /></a>
                    <label className="public-demo-match-upload-button"><Target size={15} /><span>Match with my resume</span><input type="file" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" disabled={matchingJob === jobKey} onChange={(event) => { const file = event.currentTarget.files?.[0]; if (file) void matchJob(job, jobKey, file); event.currentTarget.value = ""; }} /></label>
                  </div>
                  {matchingJob === jobKey && <p className="public-demo-match-status">Comparing your resume with this job using AI…</p>}
                  {matchErrors[jobKey] && <p className="public-demo-inline-error" role="alert">{matchErrors[jobKey]}</p>}
                  {report && <div className="public-demo-job-match-report">
                    <div className="public-demo-match-report-heading"><div><span>AI compatibility score</span><strong>{report.match_score}<small>/100</small></strong><em>{report.match_label}</em></div><div className="public-demo-score-ring" style={{ "--score": `${report.match_score}%` } as CSSProperties}><span>{report.match_score}</span></div></div>
                    <p>{report.summary}</p>
                    <div className="public-demo-match-breakdown">{Object.entries(report.score_breakdown).map(([key, value]) => <div key={key}><span>{key.replace(/_/g, " ")}</span><b>{value}/100</b></div>)}</div>
                    <h4>Skills matched</h4><div className="public-demo-skill-list">{report.matched_skills.length ? report.matched_skills.map((skill) => <span key={skill}>{skill}</span>) : <span>No direct matches identified</span>}</div>
                    <h4>Skills to strengthen</h4><div className="public-demo-skill-list">{report.missing_skills.length ? report.missing_skills.map((skill) => <span key={skill}>{skill}</span>) : <span>No clear missing required skills identified</span>}</div>
                    <h4>Recommendations</h4><ul className="public-demo-suggestions">{report.recommendations.map((item) => <li key={item}><AlertCircle size={14} />{item}</li>)}</ul>
                    <p className="public-demo-privacy-note">{report.analysis_note}</p>
                  </div>}
                </article>;
              })}
            </div>
          )}
        </section>
      )}

      {!searched && (
        <section className="public-demo-quick-searches">
          <span>Try a search</span>
          {[
            ["Python Developer", "Bangalore, India"],
            ["React Developer", "Hyderabad, India"],
            ["Data Analyst", "London, UK"],
            ["Software Engineer", "Toronto, Canada"],
          ].map(([role, place]) => (
            <button key={`${role}-${place}`} type="button" onClick={() => { setKeyword(role); setLocation(place); }}>
              {role} · {place} <ArrowUpRight size={13} />
            </button>
          ))}
        </section>
      )}

      <section className="public-demo-tools" id="resume-analyzer">
        <div className="public-demo-section-heading">
          <div><div className="public-demo-eyebrow"><Sparkles size={14} /> CAREER TOOLS</div><h2>More than job searching.</h2><p>Try CareerPilot's resume insights and see how your skills align with a job.</p></div>
        </div>
        <div className="public-demo-tools-grid public-demo-tools-grid-single">
          <article className="public-demo-tool-card public-demo-resume-card">
            <div className="public-demo-tool-title"><span className="public-demo-tool-icon"><FileText size={20} /></span><div><h3>Resume Analyzer</h3><p>Get an instant, private resume review.</p></div></div>
            <div className="public-demo-analyzer-quota"><span>{firebaseAuth?.currentUser ? "Signed-in access" : `${resumeAnalysesRemaining} of 2 free resume analyses remaining`}</span><span>PDF / DOCX · Max 5 MB</span></div>
            <form className="public-demo-upload-form" onSubmit={analyzeResume}>
              <label className="public-demo-upload-zone"><UploadCloud size={25} /><strong>Upload your resume</strong><span>PDF or DOCX · Maximum 5 MB</span><input name="resume" type="file" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" /></label>
              <button className="public-demo-search-button" type="submit" disabled={resumeLoading || (resumeAnalysesRemaining <= 0 && !firebaseAuth?.currentUser)}>{resumeLoading ? "Analyzing…" : "Analyze resume"}</button>
            </form>
            {resumeLoading && <div className="public-demo-ai-loader" role="status" aria-live="polite"><div className="public-demo-ai-orb"><span /><i /><b /></div><div className="public-demo-ai-loader-copy"><strong>CareerPilot AI is reviewing your resume</strong><span>{["Extracting resume text", "Reading experience and skills", "Checking ATS compatibility", "Preparing your recommendations"][resumeLoadingStage]}</span><div className="public-demo-ai-loader-track"><span /></div></div><div className="public-demo-ai-loader-steps"><span className={resumeLoadingStage >= 0 ? "active" : ""}>Extract</span><span className={resumeLoadingStage >= 1 ? "active" : ""}>Review</span><span className={resumeLoadingStage >= 2 ? "active" : ""}>ATS check</span><span className={resumeLoadingStage >= 3 ? "active" : ""}>Report</span></div></div>}
            {resumeError && <p className="public-demo-inline-error" role="alert">{resumeError}</p>}
            {resume && <div className="public-demo-analysis-result">
              <div className="public-demo-score-row"><div><span>AI resume score</span><strong>{resume.score}<small>/100</small></strong><em>{resume.score_label}</em></div><div className="public-demo-score-ring" style={{ "--score": `${resume.score}%` } as CSSProperties}><span>{resume.score}</span></div></div>
              {resume.ai_analysis && <div className="public-demo-ats-verdict"><div><span>ATS compatibility estimate</span><strong>{resume.ai_analysis.ats_verdict || (resume.ai_analysis.ats_readiness_score >= 75 ? "Likely ATS-ready" : resume.ai_analysis.ats_readiness_score >= 50 ? "Needs improvement" : "Significant improvements needed")}</strong></div><b>{resume.ai_analysis.ats_readiness_score}/100</b><small>This is a general compatibility estimate, not a guarantee from a specific employer's ATS.</small></div>}
              {resume.ai_analysis && <div className="public-demo-ai-score-grid">
                <div><strong>{resume.ai_analysis.ats_readiness_score}/100</strong><span>ATS readiness</span></div>
                <div><strong>{resume.ai_analysis.content_quality_score}/100</strong><span>Content quality</span></div>
                <div><strong>{resume.ai_analysis.impact_score}/100</strong><span>Achievement impact</span></div>
                <div><strong>{resume.ai_analysis.keyword_optimization_score}/100</strong><span>Keyword optimization</span></div>
              </div>}
              <div className="public-demo-resume-stats"><span><strong>{resume.skills.length}</strong> skills</span><span><strong>{resume.experience_count}</strong> experience entries</span><span><strong>{resume.project_count}</strong> projects</span><span><strong>{resume.education_count}</strong> education entries</span><span><strong>{resume.certification_count ?? 0}</strong> certifications</span></div>
              {resume.ai_analysis?.professional_summary && <div className="public-demo-ai-summary"><h4>AI professional assessment</h4><p>{resume.ai_analysis.professional_summary}</p></div>}
              {resume.ai_analysis?.section_scores?.length ? <><h4>Section-by-section assessment</h4><div className="public-demo-section-scores">{resume.ai_analysis.section_scores.map((item) => <div key={item.section}><div><strong>{item.section}</strong><b>{item.score}/100</b></div><p>{item.feedback}</p><div className="public-demo-mini-track"><span style={{ width: `${item.score}%` }} /></div></div>)}</div></> : null}
              {resume.skills.length > 0 && <><h4>Skills detected</h4><div className="public-demo-skill-list">{resume.skills.slice(0, 18).map((skill) => <span key={skill}>{skill}</span>)}</div></>}
              {resume.ai_analysis?.strengths?.length ? <><h4>Resume strengths</h4><ul className="public-demo-ai-list">{resume.ai_analysis.strengths.map((item) => <li key={item}><CheckCircle2 size={14} />{item}</li>)}</ul></> : null}
              {resume.ai_analysis?.improvement_areas?.length ? <><h4>Areas to improve</h4><ul className="public-demo-suggestions">{resume.ai_analysis.improvement_areas.map((item) => <li key={item}><AlertCircle size={14} />{item}</li>)}</ul></> : null}
              {resume.ai_analysis?.missing_keywords?.length ? <><h4>Potential missing keywords</h4><div className="public-demo-skill-list">{resume.ai_analysis.missing_keywords.map((item) => <span key={item}>{item}</span>)}</div></> : null}
              <h4>AI recommendations</h4>
              {resume.suggestions.length ? <ul className="public-demo-suggestions">{resume.suggestions.slice(0, 6).map((item) => <li key={item}><AlertCircle size={14} />{item}</li>)}</ul> : <p className="public-demo-positive"><CheckCircle2 size={14} /> No additional recommendations were returned.</p>}
              <p className="public-demo-privacy-note">{resume.privacy} {resume.scoring_note} Analysis provider: {resume.analysis_provider || "AI"}.</p>
            </div>}
          </article>

        </div>
        {resume && <article className="public-demo-insights-card"><div className="public-demo-tool-title"><span className="public-demo-tool-icon"><BarChart3 size={20} /></span><div><h3>Your Career Snapshot</h3><p>Insights derived from this resume analysis.</p></div></div><div className="public-demo-insight-grid"><div><strong>{resume.seniority_level}</strong><span>Estimated career level</span></div><div><strong>{resume.experience_years ?? "Not identified"}{resume.experience_years != null ? " yrs" : ""}</strong><span>Experience identified</span></div><div><strong>{resume.education_count}</strong><span>Education entries</span></div><div><strong>{resume.skills.length}</strong><span>Skills detected</span></div></div></article>}
        {showResumeLogin && <div className="public-demo-login-overlay" role="dialog" aria-modal="true" aria-labelledby="resume-login-title"><div className="public-demo-login-modal"><button className="public-demo-modal-close" type="button" onClick={() => setShowResumeLogin(false)} aria-label="Close">×</button><span className="public-demo-tool-icon"><LockKeyhole size={20} /></span><h3 id="resume-login-title">Your 2 free resume analyses are used</h3><p>Sign in or create a free CareerPilot account to continue analyzing resumes.</p><button className="public-demo-search-button" type="button" onClick={openLogin}>Sign in / Create account</button></div></div>}
      </section>

      <footer className="public-demo-footer">
        <span>CareerPilot AI · Public job discovery</span>
        <button type="button" onClick={openLogin}>Sign in for saved jobs and application tracking</button>
      </footer>
    </main>
  );
}
