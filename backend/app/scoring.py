"""Traffic-light score from presented estimate lines."""

from decimal import Decimal

from app.pricing import D, money, percent


def score_lines(lines, prefs=None):
    prefs = prefs or {}
    under_cut = D(prefs.get("under", -15))
    over_cut = D(prefs.get("over", 15))
    severe_cut = D(prefs.get("severe", -30))
    red_arithmetic = prefs.get("redArithmetic", True) is not False
    red_gap = prefs.get("redGap", True) is not False

    included = [line for line in lines if line.get("included")]
    if not included:
        return {
            "light": "amber",
            "contractor_total": "0.00",
            "reference_total": "0.00",
            "deviation_pct": None,
            "sentence_az": "Hələ təsdiqlənmiş sətir yoxdur. Uyğunluqları təsdiq edin.",
            "sentence_en": "No confirmed lines yet. Confirm the matches to get a score.",
            "parts": {"wage": 0, "machine": 0, "material": 0, "overhead": 0, "profit": 0, "other": 0},
            "empty": True,
        }

    def sum_field(pick):
        return money(sum((D(pick(line) or 0) for line in included), Decimal("0")))

    contractor = sum_field(lambda line: line.get("contractor_amount"))
    reference = sum_field(lambda line: line.get("reference_amount"))
    parts = {
        "wage": float(sum_field(lambda line: (line.get("parts") or {}).get("wage"))),
        "machine": float(sum_field(lambda line: (line.get("parts") or {}).get("machine"))),
        "material": float(sum_field(lambda line: (line.get("parts") or {}).get("material"))),
        "overhead": float(sum_field(lambda line: (line.get("parts") or {}).get("overhead"))),
        "profit": float(sum_field(lambda line: (line.get("parts") or {}).get("profit"))),
        "other": float(sum_field(lambda line: (line.get("parts") or {}).get("other"))),
    }
    deviation = None if reference == 0 else percent((contractor - reference) / reference * 100)
    has_arithmetic = red_arithmetic and any(line.get("flag") == "arithmetic" for line in included)
    has_gap = red_gap and any(line.get("flag") == "gap" for line in included)
    severe_under = any(
        line.get("flag") == "under" and line.get("deviation_pct") is not None and D(line["deviation_pct"]) <= severe_cut
        for line in included
    )
    any_under = any(line.get("flag") == "under" for line in included)

    light = "green"
    if has_arithmetic or has_gap or severe_under or (deviation is not None and deviation <= under_cut):
        light = "red"
    elif any_under or (deviation is not None and deviation < under_cut / 3) or (deviation is not None and deviation > over_cut):
        light = "amber"

    return {
        "light": light,
        "contractor_total": f"{contractor:.2f}",
        "reference_total": f"{reference:.2f}",
        "deviation_pct": None if deviation is None else str(deviation),
        "sentence_az": _sentence(included, "az"),
        "sentence_en": _sentence(included, "en"),
        "parts": parts,
        "empty": False,
    }


def _sentence(lines, lang):
    sections = {}
    for line in lines:
        reference = D(line.get("reference_amount") or 0)
        if not reference or line.get("flag") == "gap":
            continue
        key = line.get("section_en") or line.get("name_en") or "Work"
        current = sections.setdefault(key, {
            "name_en": line.get("section_en") or line.get("name_en") or "Work",
            "name_az": line.get("section_az") or line.get("name_az") or "İş",
            "contractor": Decimal("0"),
            "reference": Decimal("0"),
        })
        current["contractor"] += D(line.get("contractor_amount") or 0)
        current["reference"] += reference

    under = []
    for section in sections.values():
        if section["reference"] == 0:
            continue
        deviation = (section["contractor"] - section["reference"]) / section["reference"] * 100
        if deviation <= -5:
            under.append({**section, "deviation": deviation})
    under.sort(key=lambda item: item["deviation"])

    parts = []
    if under:
        worst = under[0]
        name = worst["name_az"] if lang == "az" else worst["name_en"]
        shown = str(abs(percent(worst["deviation"]))).replace(".0", "")
        parts.append(
            f"{name} istinad qiymətindən {shown}% aşağıdır." if lang == "az"
            else f"{name} is {shown}% under the reference price."
        )
    gaps = sum(1 for line in lines if line.get("flag") == "gap")
    arithmetic = sum(1 for line in lines if line.get("flag") == "arithmetic")
    if gaps:
        parts.append(f"{gaps} iş smetada yoxdur." if lang == "az" else f"{gaps} item{'s' if gaps != 1 else ''} missing from the estimate.")
    if arithmetic:
        parts.append(f"{arithmetic} sətirdə hesab səhvi var." if lang == "az" else f"{arithmetic} line{'s' if arithmetic != 1 else ''} with an arithmetic error.")
    if not parts:
        return "Yoxlanılan sətirlər istinad qiymətinə yaxındır." if lang == "az" else "Checked lines sit close to the reference price."
    return " ".join(parts)
