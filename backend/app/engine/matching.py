"""Match a free-text estimate line to an FHN norm code.

Two layers: a deterministic stem-overlap suggestion that always works offline,
and an OpenAI pass that adds a confidence and a short rationale when a key is set.
"""

import json
import re
from math import sqrt

import httpx

_STOP = {
    "of", "and", "the", "for", "with", "by", "to", "in", "on", "a",
    "v\u0259", "il\u0259", "\u00fc\u00e7\u00fcn", "work", "works", "i\u015f", "i\u015fl\u0259ri", "i\u015fi",
}
_WORD = re.compile(r"[0-9a-z\u0259\u00f6\u00fc\u011f\u0131\u015f\u00e7\u0430-\u044f]+")


def _stem(word: str) -> str:
    return word[:5] if len(word) > 5 else word


def _tokens(text: str):
    return {
        _stem(word)
        for word in _WORD.findall(str(text).lower())
        if len(word) > 1 and word not in _STOP
    }


def suggest(name: str, norms):
    """Deterministic best guess. Returns (code, confidence 0..1)."""
    words = _tokens(name)
    best_code = norms[0]["code"] if norms else ""
    best_score = 0.0
    for norm in norms:
        target = _tokens(f"{norm['name_en']} {norm['name_az']}")
        shared = len(words & target)
        score = shared / sqrt(len(words) * len(target)) if words and target else 0.0
        if score > best_score:
            best_score = score
            best_code = norm["code"]
    return best_code, round(best_score, 2)


def _norm_catalogue(norms):
    return [
        {"code": n["code"], "name_en": n["name_en"], "name_az": n["name_az"], "unit": n["unit"]}
        for n in norms
    ]


async def ai_match(lines, norms, *, api_key: str, model: str):
    """Ask OpenAI to map each line to a norm code. Returns {line_id: {...}}.

    Falls back to the deterministic suggestion for any line the model skips.
    Never raises: on any failure every line gets the deterministic suggestion.
    """
    deterministic = {}
    for line in lines:
        code, score = suggest(line["name"], norms)
        deterministic[line["id"]] = {"code": code, "confidence": score, "rationale": "", "source": "rule"}

    if not api_key or not lines:
        return deterministic

    catalogue = _norm_catalogue(norms)
    system = (
        "You map construction estimate line descriptions (Azerbaijani or English) to the single best "
        "FHN norm code from the provided catalogue. Only use codes that exist in the catalogue. "
        "Return strict JSON."
    )
    user = json.dumps(
        {
            "catalogue": catalogue,
            "lines": [{"id": line["id"], "description": line["name"], "unit": line.get("unit", "")} for line in lines],
            "instructions": (
                "For each line return {id, code, confidence (0-1), rationale (max 12 words)}. "
                "confidence reflects how certain the match is. Respond as {\"matches\": [...]}"
            ),
        },
        ensure_ascii=False,
    )

    try:
        async with httpx.AsyncClient(timeout=60) as client:
            resp = await client.post(
                "https://api.openai.com/v1/chat/completions",
                headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
                json={
                    "model": model,
                    "temperature": 0,
                    "response_format": {"type": "json_object"},
                    "messages": [
                        {"role": "system", "content": system},
                        {"role": "user", "content": user},
                    ],
                },
            )
        resp.raise_for_status()
        content = resp.json()["choices"][0]["message"]["content"]
        parsed = json.loads(content)
    except Exception:
        return deterministic

    valid_codes = {n["code"] for n in norms}
    result = dict(deterministic)
    for match in parsed.get("matches", []):
        line_id = str(match.get("id"))
        code = str(match.get("code") or "")
        if line_id in result and code in valid_codes:
            try:
                confidence = round(float(match.get("confidence", 0)), 2)
            except (TypeError, ValueError):
                confidence = result[line_id]["confidence"]
            result[line_id] = {
                "code": code,
                "confidence": max(0.0, min(1.0, confidence)),
                "rationale": str(match.get("rationale") or "")[:160],
                "source": "ai",
            }
    return result
