"""Reference-price arithmetic. All money math uses Decimal, never float."""

from decimal import Decimal, ROUND_HALF_UP, InvalidOperation

MONEY = Decimal("0.01")
PERCENT = Decimal("0.1")

# Cabinet Decision No. 150 of 25 May 2021, as updated by Decision No. 422.
# Overhead and profit are percents of the wage fund (workers + machinists).
WORK_TYPES = {
    "construction": {"overhead": Decimal("0.90"), "profit": Decimal("0.52")},
    "repair": {"overhead": Decimal("0.80"), "profit": Decimal("0.40")},
    "commissioning": {"overhead": Decimal("0.55"), "profit": Decimal("0.32")},
    "restoration": {"overhead": Decimal("0.90"), "profit": Decimal("0.52")},
}


def D(value) -> Decimal:
    if value is None or value == "":
        return Decimal("0")
    try:
        return Decimal(str(value))
    except (InvalidOperation, ValueError):
        return Decimal("0")


def money(value) -> Decimal:
    return D(value).quantize(MONEY, rounding=ROUND_HALF_UP)


def percent(value) -> Decimal:
    return D(value).quantize(PERCENT, rounding=ROUND_HALF_UP)


def rate_parts(labor, machinist, machine, material, work_type="construction", index_factor=1):
    """Return the full breakdown of the reference unit rate for one norm."""
    rates = WORK_TYPES.get(work_type, WORK_TYPES["construction"])
    idx = D(index_factor) if D(index_factor) != 0 else Decimal("1")
    wage_fund = D(labor) + D(machinist)
    overhead = wage_fund * rates["overhead"]
    profit = wage_fund * rates["profit"]
    parts = {
        "wage": money(wage_fund * idx),
        "machine": money(D(machine) * idx),
        "material": money(D(material) * idx),
        "overhead": money(overhead * idx),
        "profit": money(profit * idx),
    }
    total = money(sum(parts.values(), Decimal("0")))
    parts["total"] = total
    return parts


def unit_rate(labor, machinist, machine, material, work_type="construction", index_factor=1) -> Decimal:
    return rate_parts(labor, machinist, machine, material, work_type, index_factor)["total"]
