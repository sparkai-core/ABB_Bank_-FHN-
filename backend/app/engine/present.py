"""Turn a stored estimate line plus its matched norm into display + score fields."""

from decimal import Decimal

from app.engine.pricing import D, money, percent, rate_parts

_UNIT_KEY = {
    "m3": "m3", "m2": "m2", "m": "m",
    "kubm": "m3", "kvm": "m2", "pm": "m", "lm": "m",
    "pcs": "pcs", "pc": "pcs", "ed": "pcs", "sht": "pcs", "ea": "pcs", "each": "pcs",
    "t": "t", "ton": "t", "kg": "kg",
}


def _unit_key(unit: str) -> str:
    text = str(unit or "").strip().lower().replace(" ", "").replace(".", "")
    text = (
        text.replace("\u00b2", "2")
        .replace("\u00b3", "3")
        .replace("\u043c", "m")
        .replace("\u0448\u0442", "sht")
        .replace("\u0259d", "ed")
        .replace("\u043a\u0432", "kv")
        .replace("\u043a\u0443\u0431", "kub")
    )
    return _UNIT_KEY.get(text, text)


def same_unit(left, right) -> bool:
    if not str(left or "").strip() or not str(right or "").strip():
        return True
    return _unit_key(left) == _unit_key(right)


def _flag(row, reference_amount, computed_amount, prefs):
    if row.get("gap") or row.get("contractor_rate") is None:
        return "gap", None
    if reference_amount == 0:
        return "close", None
    deviation = percent((computed_amount - reference_amount) / reference_amount * 100)
    stated = row.get("contractor_amount")
    if stated is not None and str(stated) != "":
        tolerance = max(Decimal("0.05"), abs(computed_amount) * Decimal("0.0005"))
        if abs(D(stated) - computed_amount) > tolerance:
            return "arithmetic", deviation
    if deviation <= D(prefs.get("under", -15)):
        return "under", deviation
    if deviation >= D(prefs.get("over", 15)):
        return "over", deviation
    return "close", deviation


def present(row, norm, prefs):
    """row: estimate_lines dict. norm: reference_prices dict or None. prefs: pricing settings."""
    work_type = prefs.get("work_type", "construction")
    index = prefs.get("index_factor", "1")

    full = (
        rate_parts(norm["labor"], norm["machinist"], norm["machine"], norm["material"], work_type, index)
        if norm
        else {"wage": Decimal("0"), "machine": Decimal("0"), "material": Decimal("0"),
              "overhead": Decimal("0"), "profit": Decimal("0"), "total": Decimal("0")}
    )
    part = row.get("part") or ""
    if part == "labour":
        unit = {**full, "material": Decimal("0"), "total": money(full["total"] - full["material"])}
    elif part == "material":
        unit = {"wage": Decimal("0"), "machine": Decimal("0"), "overhead": Decimal("0"),
                "profit": Decimal("0"), "material": full["material"], "total": full["material"]}
    else:
        unit = full

    manual = row.get("manual_rate")
    manual = D(manual) if manual not in (None, "") else None
    if manual is not None:
        ref = {"wage": Decimal("0"), "machine": Decimal("0"), "material": Decimal("0"),
               "overhead": Decimal("0"), "profit": Decimal("0"), "other": manual, "total": money(manual)}
    else:
        ref = {**unit, "other": Decimal("0")}

    rate = ref["total"]
    qty = D(row.get("qty") or 0)
    reference_amount = money(rate * qty)
    contractor_rate = row.get("contractor_rate")
    computed_amount = None if contractor_rate in (None, "") else money(D(contractor_rate) * qty)

    unit_clash = (
        manual is None
        and bool(row.get("unit"))
        and norm is not None
        and not same_unit(row.get("unit"), norm.get("unit"))
    )
    flag, deviation = _flag(row, reference_amount, computed_amount if computed_amount is not None else reference_amount, prefs)
    if unit_clash and row.get("match_status") != "confirmed":
        flag, deviation = "unit", None

    stated = row.get("contractor_amount")
    contractor_amount = (
        money(D(stated)) if stated not in (None, "")
        else (None if computed_amount is None else computed_amount)
    )

    return {
        "id": str(row.get("id")),
        "code": row.get("suggested_code") or "",
        "name_az": row.get("source_name") or (norm["name_az"] if norm else ""),
        "name_en": row.get("source_name") or (norm["name_en"] if norm else ""),
        "section_az": norm["section_az"] if norm else "",
        "section_en": norm["section_en"] if norm else "",
        "unit": row.get("unit") or (norm["unit"] if norm else ""),
        "ref_unit": norm["unit"] if norm else "",
        "qty": format(qty, "f"),
        "contractor_rate": None if contractor_rate in (None, "") else format(money(contractor_rate), "f"),
        "contractor_amount": None if contractor_amount is None else format(contractor_amount, "f"),
        "computed_amount": None if computed_amount is None else format(computed_amount, "f"),
        "reference_rate": format(rate, "f"),
        "reference_amount": format(reference_amount, "f"),
        "deviation_pct": None if deviation is None else str(deviation),
        "flag": flag,
        "match": row.get("match_status") or "needs_review",
        "confidence": str(row.get("confidence") if row.get("confidence") is not None else 0),
        "included": bool(row.get("included")) and row.get("match_status") == "confirmed",
        "gap": bool(row.get("gap")),
        "unit_clash": unit_clash,
        "part": part,
        "manual_rate": None if manual is None else format(manual, "f"),
        "manual_reason": row.get("manual_reason") or "",
        "ai_code": row.get("ai_code"),
        "ai_confidence": None if row.get("ai_confidence") is None else str(row.get("ai_confidence")),
        "ai_rationale": row.get("ai_rationale") or "",
        "confirmed_by": row.get("confirmed_by") or "",
    }
