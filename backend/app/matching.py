"""Line-to-norm matching: OpenAI when available, stem cosine otherwise."""

from __future__ import annotations

import json
import math
import re
from typing import Any

from app.config import get_settings
from app.db import get_supabase

STOP = {
    "of", "and", "the", "for", "with", "by", "to", "in", "on", "a",
    "və", "ilə", "üçün", "work", "works", "iş", "işləri", "işi",
}


def _stem(word: str) -> str:
    return word[:5] if len(word) > 5 else word


def _tokens(text: str) -> set[str]:
    words = re.findall(r"[0-9a-zəöüğışçа-я]+", (text or "").lower())
    return {_stem(word) for word in words if len(word) > 1 and word not in STOP}


def list_norms() -> list[dict[str, Any]]:
    result = get_supabase().table("reference_prices").select("*").order("code").execute()
    return result.data or []


def norm_by_code(code: str | None) -> dict[str, Any] | None:
    if not code:
        return None
    result = get_supabase().table("reference_prices").select("*").eq("code", code).limit(1).execute()
    rows = result.data or []
    return rows[0] if rows else None


def suggest(name: str) -> dict[str, Any]:
    words = _tokens(name)
    book = list_norms()
    if not book:
        return {"norm": None, "score": 0.0, "rationale": "No reference prices loaded"}
    best = book[0]
    best_score = 0.0
    for norm in book:
        target = _tokens(f"{norm.get('name_en', '')} {norm.get('name_az', '')}")
        shared = len(words & target)
        score = shared / math.sqrt(len(words) * len(target)) if words and target else 0.0
        if score > best_score:
            best = norm
            best_score = score
    return {
        "norm": best,
        "score": round(best_score, 2),
        "rationale": f"Word overlap {round(best_score * 100)}% with {best.get('code')}",
    }


def match_lines_deterministic(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    out = []
    for row in rows:
        exact = norm_by_code(row.get("code") or "")
        if exact:
            out.append({
                **row,
                "suggested_code": exact["code"],
                "ai_code": exact["code"],
                "ai_confidence": 1.0,
                "ai_rationale": "Exact code from the file",
                "confidence": 1.0,
                "match_status": "confirmed",
                "included": True,
            })
            continue
        hit = suggest(row.get("name") or row.get("source_name") or "")
        norm = hit["norm"]
        score = float(hit["score"] or 0)
        out.append({
            **row,
            "suggested_code": (norm or {}).get("code") or "",
            "ai_code": (norm or {}).get("code") or "",
            "ai_confidence": score,
            "ai_rationale": hit.get("rationale") or "",
            "confidence": score,
            "match_status": "needs_review",
            "included": False,
        })
    return out


def match_lines_ai(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    settings = get_settings()
    if not settings.openai_api_key:
        return match_lines_deterministic(rows)

    try:
        from openai import OpenAI
    except ImportError:
        return match_lines_deterministic(rows)

    norms = list_norms()
    catalog = [
        {
            "code": n["code"],
            "name_en": n.get("name_en"),
            "name_az": n.get("name_az"),
            "unit": n.get("unit"),
            "section_en": n.get("section_en"),
        }
        for n in norms
    ]
    client = OpenAI(api_key=settings.openai_api_key)
    payload = [
        {"i": index, "name": row.get("name") or row.get("source_name") or "", "unit": row.get("unit") or "", "code": row.get("code") or ""}
        for index, row in enumerate(rows)
    ]
    prompt = (
        "You match construction estimate line items to FHN-style reference codes.\n"
        "Return ONLY a JSON array. Each item: {\"i\": number, \"code\": string|null, \"confidence\": 0..1, \"rationale\": short string}.\n"
        "Prefer an exact code from the line when valid. Otherwise pick the closest catalog code or null.\n"
        f"Catalog: {json.dumps(catalog, ensure_ascii=False)}\n"
        f"Lines: {json.dumps(payload, ensure_ascii=False)}"
    )
    try:
        response = client.chat.completions.create(
            model=settings.openai_model,
            temperature=0,
            response_format={"type": "json_object"},
            messages=[
                {"role": "system", "content": "You are a careful cost-estimator matching assistant. Reply with JSON object {\"matches\": [...]}."},
                {"role": "user", "content": prompt},
            ],
        )
        content = response.choices[0].message.content or "{}"
        parsed = json.loads(content)
        matches = parsed.get("matches") if isinstance(parsed, dict) else parsed
        by_index = {int(item["i"]): item for item in matches if isinstance(item, dict) and "i" in item}
    except Exception:
        return match_lines_deterministic(rows)

    out = []
    for index, row in enumerate(rows):
        exact = norm_by_code(row.get("code") or "")
        if exact:
            out.append({
                **row,
                "suggested_code": exact["code"],
                "ai_code": exact["code"],
                "ai_confidence": 1.0,
                "ai_rationale": "Exact code from the file",
                "confidence": 1.0,
                "match_status": "confirmed",
                "included": True,
            })
            continue
        item = by_index.get(index) or {}
        code = item.get("code") or ""
        norm = norm_by_code(code)
        if not norm:
            hit = suggest(row.get("name") or "")
            norm = hit["norm"]
            confidence = float(hit["score"] or 0)
            rationale = hit.get("rationale") or "Fallback word match"
        else:
            confidence = float(item.get("confidence") or 0.6)
            rationale = str(item.get("rationale") or "AI suggestion")
        out.append({
            **row,
            "suggested_code": (norm or {}).get("code") or "",
            "ai_code": (norm or {}).get("code") or "",
            "ai_confidence": confidence,
            "ai_rationale": rationale,
            "confidence": confidence,
            "match_status": "needs_review",
            "included": False,
        })
    return out
