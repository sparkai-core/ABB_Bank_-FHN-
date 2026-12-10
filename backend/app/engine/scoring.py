"""Traffic-light score (S1/S2/S3) from the presented lines."""

from decimal import Decimal

from app.engine.pricing import D, money, percent


def _fmt_pct(value) -> str:
    return format(abs(D(value)), "f").rstrip("0").rstrip(".")


def sentence(lines, lang, sections):
    """Plain summary of the worst sections and any gaps or arithmetic errors."""
    grouped = {}
    for line in lines:
        reference = D(line.get("reference_amount"))
        if reference == 0 or line.get("flag") == "gap":
            continue
        key = line.get("section_en") or line.get("name_en") or ""
        bucket = grouped.setdefault(key, {
            "name_en": line.get("section_en") or line.get("name_en") or "",
            "name_az": line.get("section_az") or line.get("name_az") or "",
            "contractor": Decimal("0"),
            "reference": Decimal("0"),
        })
        bucket["contractor"] += D(line.get("contractor_amount"))
        bucket["reference"] += reference

    def deviation(bucket):
        return (bucket["contractor"] - bucket["reference"]) / bucket["reference"] * 100

    parts = []
    under = sorted(
        ({**b, "dev": deviation(b)} for b in grouped.values() if deviation(b) <= -5),
        key=lambda b: b["dev"],
    )
    if under:
        worst = under[0]
        name = worst["name_az"] if lang == "az" else worst["name_en"]
        shown = _fmt_pct(percent(worst["dev"]))
        parts.append(
            f"{name} istinad qiym\u0259tind\u0259n {shown}% a\u015fa\u011f\u0131d\u0131r."
            if lang == "az"
            else f"{name} is {shown}% under the reference price."
        )
    over = sorted(
        ({**b, "dev": deviation(b)} for b in grouped.values() if deviation(b) > 0),
        key=lambda b: b["dev"],
        reverse=True,
    )
    if not under and over and over[0]["dev"] >= 5:
        worst = over[0]
        name = worst["name_az"] if lang == "az" else worst["name_en"]
        shown = _fmt_pct(percent(worst["dev"]))
        parts.append(
            f"{name} istinad qiym\u0259tind\u0259n {shown}% yuxar\u0131d\u0131r."
            if lang == "az"
            else f"{name} is {shown}% over the reference price."
        )

    gaps = sum(1 for line in lines if line.get("flag") == "gap")
    arithmetic = sum(1 for line in lines if line.get("flag") == "arithmetic")
    if gaps:
        parts.append(
            f"{gaps} i\u015f smetada yoxdur." if lang == "az"
            else f"{gaps} item{'s' if gaps != 1 else ''} missing from the estimate."
        )
    if arithmetic:
        parts.append(
            f"{arithmetic} s\u0259tird\u0259 hesab s\u0259hvi var." if lang == "az"
            else f"{arithmetic} line{'s' if arithmetic != 1 else ''} with an arithmetic error."
        )
    if not parts:
        return (
            "Yoxlan\u0131lan s\u0259tirl\u0259r istinad qiym\u0259tin\u0259 yax\u0131nd\u0131r."
            if lang == "az"
            else "Checked lines sit close to the reference price."
        )
    return " ".join(parts)


def offer_totals(lines) -> dict:
    """Bid totals from every priced line, including ones still waiting for confirmation."""
    contractor = money(sum((D(line.get("contractor_amount")) for line in lines), Decimal("0")))
    reference = money(sum((D(line.get("reference_amount")) for line in lines), Decimal("0")))
    deviation = None if reference == 0 else percent((contractor - reference) / reference * 100)
    return {
        "contractor_total": str(contractor),
        "reference_total": str(reference),
        "deviation_pct": None if deviation is None else str(deviation),
    }


def score_lines(lines, prefs=None):
    prefs = prefs or {}
    under = D(prefs.get("under", -15))
    over = D(prefs.get("over", 15))
    severe = D(prefs.get("severe", -30))
    red_arith = prefs.get("redArithmetic", True)
    red_gap = prefs.get("redGap", True)

    included = [line for line in lines if line.get("included")]
    if not included:
        return {
            "light": "amber",
            "contractor_total": "0.00",
            "reference_total": "0.00",
            "deviation_pct": None,
            "sentence_az": "H\u0259l\u0259 t\u0259sdiql\u0259nmi\u015f s\u0259tir yoxdur. Uy\u011funluqlar\u0131 t\u0259sdiq edin.",
            "sentence_en": "No confirmed lines yet. Confirm the matches to get a score.",
            "empty": True,
        }

    contractor = money(sum((D(line.get("contractor_amount")) for line in included), Decimal("0")))
    reference = money(sum((D(line.get("reference_amount")) for line in included), Decimal("0")))
    deviation = None if reference == 0 else percent((contractor - reference) / reference * 100)

    has_arith = red_arith and any(line.get("flag") == "arithmetic" for line in included)
    has_gap = red_gap and any(line.get("flag") == "gap" for line in included)
    severe_under = any(
        line.get("flag") == "under" and line.get("deviation_pct") is not None and D(line["deviation_pct"]) <= severe
        for line in included
    )
    any_under = any(line.get("flag") == "under" for line in included)

    if has_arith or has_gap or severe_under or (deviation is not None and deviation <= under):
        light = "red"
    elif any_under or (deviation is not None and (deviation < under / 3 or deviation > over)):
        light = "amber"
    else:
        light = "green"

    return {
        "light": light,
        "contractor_total": str(contractor),
        "reference_total": str(reference),
        "deviation_pct": None if deviation is None else str(deviation),
        "sentence_az": sentence(included, "az", None),
        "sentence_en": sentence(included, "en", None),
    }
