"""Authenticated, read-only AI agent for the recruiter workspace.

The model can call a small allow-list of workspace tools. Every database read
uses the existing Firebase-authenticated, owner-scoped database dependency.
No arbitrary URL, Mongo query, or endpoint execution is exposed to the model.
"""
from __future__ import annotations

import json
import logging
from typing import Any

import httpx
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from app.config import settings
from app.database import get_db

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/copilot", tags=["AI Copilot"])

SYSTEM_PROMPT = """You are CareerPilot AI, an assistant inside an authenticated recruiter workspace.
Use the supplied tools for workspace candidates, saved jobs, workspace totals, and
external global job-board searches. For requests to find/discover jobs or internships,
call search_global_jobs; do not substitute search_saved_jobs. Use the selected candidate
ID supplied by the application for candidate-aware ranking. Never claim to have changed
data: this assistant is READ-ONLY. Do not invent records or metrics. Summarise tool results clearly,
distinguish an unavailable source from a successful source with zero matches, and
ask a short clarifying question when the request is ambiguous. Never request
passwords, API keys, or private Firebase credentials. Candidate personal contact
details are not provided to you.
"""

TOOLS = [
    {
        "type": "function",
        "function": {
            "name": "search_candidates",
            "description": "Search the signed-in recruiter's own candidate workspace by skill, role, location, or status.",
            "parameters": {
                "type": "object",
                "properties": {
                    "query": {
                        "type": "string",
                        "description": "Combined candidate keyword fallback."
                    },
                    "name": {"type": "string", "description": "Candidate name."},
                    "skills": {"type": "string", "description": "Comma-separated or keyword skill search."},
                    "location": {"type": "string", "description": "Preferred or current location."},
                    "job_title": {"type": "string", "description": "Current role or target job title."},
                    "experience": {"type": "string", "description": "Experience level or years, such as senior or 5 years."},
                    "status": {
                        "type": "string",
                        "description": "Optional exact status: active, on_bench, under_review, temporarily_unavailable, placed, or not_set. Map 'on the bench' to on_bench."
                    },
                    "limit": {
                        "type": "integer",
                        "minimum": 1,
                        "maximum": 10
                    }
                },
                "required": []
            }
        }
    },
    {
        "type": "function",
        "function": {
            "name": "workspace_overview",
            "description": "Get counts for the signed-in recruiter's own candidates, saved jobs, and applications.",
            "parameters": {
                "type": "object",
                "properties": {},
                "required": []
            }
        }
    },
    {
        "type": "function",
        "function": {
            "name": "search_saved_jobs",
            "description": "Search jobs already saved in the signed-in recruiter's own workspace.",
            "parameters": {
                "type": "object",
                "properties": {
                    "query": {
                        "type": "string",
                        "description": "Job title, company, location, or skill keyword."
                    },
                    "limit": {
                        "type": "integer",
                        "minimum": 1,
                        "maximum": 10
                    }
                },
                "required": []
            }
        }
    },
    {
        "type": "function",
        "function": {
            "name": "search_global_jobs",
            "description": "Search external LinkedIn, Indeed, Glassdoor, Jobicy, and Arbeitnow job boards for new listings.",
            "parameters": {
                "type": "object",
                "properties": {
                    "query": {"type": "string", "description": "Job title or skill keywords."},
                    "location": {"type": "string", "description": "City, country, region, or a global location such as Europe or India."},
                    "job_type": {"type": "string", "description": "one of: fulltime, parttime, contract, freelance, temporary, internship, perdiem, other, volunteer"},
                    "work_arrangement": {"type": "string", "description": "one of: remote, hybrid, onsite"},
                    "experience_level": {"type": "string", "description": "one of: internship, entry, associate, mid-senior, director, executive"},
                    "company": {"type": "string", "description": "Optional company name."},
                    "candidate_id": {"type": "string", "description": "The candidate selected in the recruiter workspace, when supplied by the frontend."}
                },
                "required": ["query"]
            }
        }
    }
]


class ChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=2000)
    history: list[dict[str, str]] = Field(default_factory=list, max_length=12)
    candidate_id: str | None = Field(default=None, max_length=100)


def _safe_text(value: Any) -> str:
    if isinstance(value, str):
        return value[:160]
    return ""


def _run_tool(name: str, arguments: dict, db) -> dict:
    if name == "search_candidates":
        query = _safe_text(arguments.get("query", "")).strip()
        status = _safe_text(arguments.get("status", "")).strip()
        limit = max(1, min(int(arguments.get("limit", 8) or 8), 10))

        mongo_query: dict = {"archived": {"$ne": True}}

        if status:
            mongo_query["status"] = status

        import re
        filters: list[dict] = []

        def add_keyword_filter(value: str, fields: list[str]) -> None:
            value = value.strip()
            if not value:
                return
            pattern = re.compile(re.escape(value), re.IGNORECASE)
            filters.append({"$or": [{field: pattern} for field in fields]})

        add_keyword_filter(_safe_text(arguments.get("name", "")), ["full_name"])
        add_keyword_filter(_safe_text(arguments.get("skills", "")), ["skills", "experience_summary"])
        add_keyword_filter(_safe_text(arguments.get("location", "")), ["location", "preferred_location", "country"])
        add_keyword_filter(_safe_text(arguments.get("job_title", "")), ["current_job_title", "professional_headline", "target_roles"])
        add_keyword_filter(_safe_text(arguments.get("experience", "")), ["experience_summary", "current_job_title", "professional_headline"])
        add_keyword_filter(query, [
            "full_name", "current_job_title", "professional_headline", "location",
            "preferred_location", "country", "skills", "target_roles", "experience_summary",
        ])
        if filters:
            mongo_query = {"$and": [mongo_query, *filters]}

        docs = list(
            db.candidates.find(mongo_query)
            .sort("updated_at", -1)
            .limit(limit)
        )

        return {
            "count": len(docs),
            "candidates": [
                {
                    "name": _safe_text(d.get("full_name")) or "Unnamed candidate",
                    "current_role": _safe_text(
                        d.get("current_job_title")
                        or d.get("professional_headline")
                        or (d.get("target_roles") or [""])[0]
                    ),
                    "location": _safe_text(
                        d.get("preferred_location")
                        or d.get("location")
                        or d.get("country")
                    ),
                    "status": _safe_text(d.get("status")) or "not_set",
                    "skills": [
                        str(s)[:60]
                        for s in (d.get("skills") or [])[:12]
                        if isinstance(s, str)
                    ],
                    "experience_years": d.get("experience_years"),
                    "experience_summary": _safe_text(
                        d.get("experience_summary")
                    ),
                }
                for d in docs
            ],
        }

    if name == "workspace_overview":
        active_candidates = db.candidates.count_documents(
            {"archived": {"$ne": True}}
        )
        available_candidates = db.candidates.count_documents(
            {"archived": {"$ne": True}, "status": "active"}
        )
        bench_candidates = db.candidates.count_documents(
            {"archived": {"$ne": True}, "status": "on_bench"}
        )
        archived_candidates = db.candidates.count_documents(
            {"archived": True}
        )
        saved_jobs = db.jobs.count_documents({
            "$or": [
                {"is_saved": True},
                {"is_saved": {"$exists": False}},
            ]
        })
        applications = db.applications.count_documents({})

        return {
            "active_candidates": active_candidates,
            "available_candidates": available_candidates,
            "bench_candidates": bench_candidates,
            "archived_candidates": archived_candidates,
            "saved_jobs": saved_jobs,
            "applications": applications,
        }

    if name == "search_saved_jobs":
        query = _safe_text(arguments.get("query", "")).strip()
        limit = max(1, min(int(arguments.get("limit", 8) or 8), 10))

        mongo_query: dict = {
            "$or": [
                {"is_saved": True},
                {"is_saved": {"$exists": False}},
            ]
        }

        if query:
            import re
            pattern = re.compile(re.escape(query), re.IGNORECASE)
            mongo_query = {
                "$and": [
                    {
                        "$or": [
                            {"is_saved": True},
                            {"is_saved": {"$exists": False}},
                        ]
                    },
                    {
                        "$or": [
                            {"title": pattern},
                            {"company": pattern},
                            {"location": pattern},
                            {"skills": pattern},
                        ]
                    },
                ]
            }

        docs = list(
            db.jobs.find(mongo_query)
            .sort("created_at", -1)
            .limit(limit)
        )

        return {
            "count": len(docs),
            "jobs": [
                {
                    "title": _safe_text(d.get("title")),
                    "company": _safe_text(d.get("company")),
                    "location": _safe_text(d.get("location")),
                    "source": _safe_text(d.get("source")),
                    "url": _safe_text(d.get("url")),
                    "application_url": _safe_text(d.get("application_url")),
                    "job_type": d.get("employment_types") or [],
                    "work_arrangement": _safe_text(d.get("work_arrangement")),
                    "match_score": d.get("match_score"),
                }
                for d in docs
            ],
        }

    raise ValueError("Tool is not available.")


async def _run_global_job_search(arguments: dict, db, selected_candidate_id: str | None = None) -> dict:
    query = _safe_text(arguments.get("query", "jobs")).strip() or "jobs"
    location = _safe_text(arguments.get("location", "")).strip()
    company = _safe_text(arguments.get("company", "")).strip()
    if company:
        query = f"{query} {company}".strip()

    from bson import ObjectId

    requested_candidate_id = _safe_text(
        arguments.get("candidate_id") or selected_candidate_id or ""
    ).strip()
    candidate = None
    if requested_candidate_id:
        if not ObjectId.is_valid(requested_candidate_id):
            return {"error": "The selected candidate ID is invalid. Select a candidate again and retry."}
        candidate = db.candidates.find_one({
            "_id": ObjectId(requested_candidate_id),
            "archived": {"$ne": True},
        })
        if candidate is None:
            return {"error": "The selected candidate was not found in your workspace or is archived."}
    else:
        candidate = db.candidates.find_one(
            {"archived": {"$ne": True}},
            sort=[("updated_at", -1)],
        )
    if candidate is None:
        return {
            "error": "No candidate profile is available for match scoring. Add a candidate or select one. Job search cannot run through the current matching service without a candidate profile."
        }

    job_type = _safe_text(arguments.get("job_type", "")).strip().lower()
    if job_type not in {"fulltime", "parttime", "contract", "freelance", "temporary", "internship", "perdiem", "other", "volunteer"}:
        job_type = None

    work_arrangement = _safe_text(arguments.get("work_arrangement", "")).strip().lower()
    if work_arrangement not in {"remote", "hybrid", "onsite"}:
        work_arrangement = None

    experience_level = _safe_text(arguments.get("experience_level", "")).strip().lower()
    if experience_level not in {"internship", "entry", "associate", "mid-senior", "director", "executive"}:
        experience_level = None

    from app.main import _aggregate_discovery_sources

    result = await _aggregate_discovery_sources(
        scope="all",
        candidate_id=str(candidate["_id"]),
        resume_id=None,
        what=query[:100],
        where=location[:150],
        job_type=job_type,
        english_only=False,
        is_remote=(work_arrangement == "remote"),
        work_arrangement=work_arrangement,
        experience_level=experience_level,
        hours_old=None,
        sort_by="match",
        db=db,
        exclude_sources={"arbeitnow"},
    )
    # The discovery service uses successful_sources/source_failures; expose the
    # stable chat API field names expected by AgentCopilot.tsx as well.
    result["sources_succeeded"] = result.get("successful_sources", [])
    result["sources_failed"] = result.get("source_failures", [])
    result["sources_checked"] = sorted(set(
        result["sources_succeeded"] + result["sources_failed"]
    ))
    result["total_jobs"] = len(result.get("results") or [])
    return result


@router.post("/chat")
async def copilot_chat(payload: ChatRequest, db=Depends(get_db)):
    if not settings.openrouter_api_key:
        raise HTTPException(
            status_code=503,
            detail="AI assistant is not configured. Add OPENROUTER_API_KEY to the backend environment.",
        )

    history = []

    for item in payload.history[-10:]:
        role = item.get("role")
        content = item.get("content")

        if role in ("user", "assistant") and isinstance(content, str):
            history.append({
                "role": role,
                "content": content[:2000],
            })

    messages = [
        {"role": "system", "content": SYSTEM_PROMPT},
        *history,
        {"role": "user", "content": payload.message},
    ]

    url = (
        f"{settings.openrouter_base_url.rstrip('/')}"
        "/chat/completions"
    )

    headers = {
        "Authorization": f"Bearer {settings.openrouter_api_key}",
        "Content-Type": "application/json",
    }

    tools_used = False
    tool_results: list[dict] = []
    response_jobs: list[dict] = []
    response_candidates: list[dict] = []
    response_overview: dict | None = None
    sources_checked: list[str] = []
    sources_succeeded: list[str] = []
    sources_failed: list[str] = []

    try:
        async with httpx.AsyncClient(
            timeout=httpx.Timeout(35.0, connect=10.0)
        ) as client:

            max_tool_rounds = 4
            for tool_round in range(max_tool_rounds + 1):
                final_response_round = tool_round == max_tool_rounds
                response = await client.post(
                    url,
                    headers=headers,
                    json={
                        "model": settings.openrouter_model,
                        "messages": messages,
                        "tools": TOOLS,
                        "tool_choice": "none" if final_response_round else "auto",
                        "temperature": 0.2,
                        "max_tokens": 900,
                    },
                )

                if response.is_error:
                    logger.warning(
                        "Copilot provider error status=%s",
                        response.status_code,
                    )

                    if response.status_code in (401, 403):
                        raise HTTPException(
                            status_code=503,
                            detail="The configured AI provider rejected the request. Check the backend API key.",
                        )

                    raise HTTPException(
                        status_code=502,
                        detail="The AI assistant provider is temporarily unavailable. Please try again.",
                    )

                data = response.json()
                choice = (data.get("choices") or [{}])[0]
                message = choice.get("message") or {}
                tool_calls = message.get("tool_calls") or []

                if tool_calls and final_response_round:
                    answer = message.get("content")
                    if isinstance(answer, list):
                        answer = "\n".join(
                            part.get("text", "")
                            for part in answer
                            if isinstance(part, dict)
                        )
                    if not isinstance(answer, str) or not answer.strip():
                        answer = (
                            "I completed the available lookups. See any results below; "
                            "you can narrow the search by specifying a city or role."
                        )
                    return {
                        "reply": answer.strip(),
                        "used_tools": tools_used,
                        "tool_results": tool_results,
                        "jobs": response_jobs or None,
                        "candidates": response_candidates or None,
                        "workspace_overview": response_overview,
                        "sources_checked": sources_checked,
                        "sources_succeeded": sources_succeeded,
                        "sources_failed": sources_failed,
                        "total_jobs": len(response_jobs) if response_jobs else 0,
                    }

                if not tool_calls:
                    answer = message.get("content")

                    if isinstance(answer, list):
                        answer = "\n".join(
                            part.get("text", "")
                            for part in answer
                            if isinstance(part, dict)
                        )

                    if not isinstance(answer, str) or not answer.strip():
                        raise HTTPException(
                            status_code=502,
                            detail="The AI assistant returned an empty response. Please try again.",
                        )

                    return {
                        "reply": answer.strip(),
                        "used_tools": tools_used,
                        "tool_results": tool_results,
                        "jobs": response_jobs or None,
                        "candidates": response_candidates or None,
                        "workspace_overview": response_overview,
                        "sources_checked": sources_checked,
                        "sources_succeeded": sources_succeeded,
                        "sources_failed": sources_failed,
                        "total_jobs": len(response_jobs) if response_jobs else 0,
                    }

                messages.append({
                    "role": "assistant",
                    "content": message.get("content"),
                    "tool_calls": tool_calls,
                })

                for call in tool_calls:
                    fn = call.get("function") or {}
                    name = fn.get("name")

                    try:
                        args = json.loads(fn.get("arguments") or "{}")

                        if not isinstance(args, dict):
                            raise ValueError(
                                "Tool arguments must be an object."
                            )

                        if name == "search_global_jobs":
                            result = await _run_global_job_search(args, db, payload.candidate_id)
                        else:
                            result = _run_tool(name, args, db)

                    except Exception as exc:
                        logger.warning(
                            "Copilot tool rejected name=%s category=%s",
                            name,
                            type(exc).__name__,
                        )
                        result = {
                            "error": "That workspace lookup could not be completed."
                        }

                    tool_results.append({"tool": name, "result": result})
                    if not result.get("error"):
                        tools_used = True
                        if name == "search_candidates":
                            response_candidates = result.get("candidates") or []
                        elif name == "workspace_overview":
                            response_overview = result
                        elif name == "search_saved_jobs":
                            response_jobs = result.get("jobs") or []
                        elif name == "search_global_jobs":
                            response_jobs = result.get("results") or []
                            sources_checked = sorted(set(
                                (result.get("sources_succeeded") or [])
                                + (result.get("sources_failed") or [])
                            ))
                            sources_succeeded = result.get("sources_succeeded") or []
                            sources_failed = result.get("sources_failed") or []

                    messages.append({
                        "role": "tool",
                        "tool_call_id": call.get("id"),
                        "content": json.dumps(
                            result,
                            default=str
                        )[:12000],
                    })

            raise HTTPException(
                status_code=502,
                detail="The AI assistant could not produce a final response. Please try again.",
            )

    except httpx.TimeoutException as exc:
        raise HTTPException(
            status_code=504,
            detail="The AI assistant took too long to respond. Please try again.",
        ) from exc

    except httpx.HTTPError as exc:
        raise HTTPException(
            status_code=502,
            detail="Could not connect to the AI assistant provider.",
        ) from exc
                                                                                                                                                                                                                                                                                                                                                                                                                            