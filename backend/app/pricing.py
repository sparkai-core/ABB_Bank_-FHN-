"""Reference prices. Overhead and profit follow Cabinet Decision No. 150."""

from decimal import Decimal, ROUND_HALF_UP

MONEY = Decimal("0.01")
PERCENT = Decimal("0.1")

WORK_NORMS = {
    "construction": {"overhead": Decimal("0.90"), "profit": Decimal("0.52")},
    "repair": {"overhead": Decimal("0.80"), "profit": Decimal("0.40")},
    "commissioning": {"overhead": Decimal("0.55"), "profit": Decimal("0.32")},
    "restoration": {"overhead": Decimal("0.90"), "profit": Decimal("0.52")},
}


def D(value) -> Decimal:
    if value is None or value == "":
        return Decimal("0")
    return Decimal(str(value))


def money(value) -> Decimal:
    return D(value).quantize(MONEY, rounding=ROUND_HALF_UP)


def percent(value) -> Decimal:
    return D(value).quantize(PERCENT, rounding=ROUND_HALF_UP)


def unit_rate(labor, machinist, machine, material, work_type="construction", index_factor=1):
    rates = WORK_NORMS.get(work_type, WORK_NORMS["construction"])
    wage_fund = D(labor) + D(machinist)
    direct = wage_fund + D(machine) + D(material)
    overhead = wage_fund * rates["overhead"]
    profit = wage_fund * rates["profit"]
    return money((direct + overhead + profit) * D(index_factor))


def rate_parts(labor, machinist, machine, material, work_type="construction", index_factor=1):
    rates = WORK_NORMS.get(work_type, WORK_NORMS["construction"])
    factor = D(index_factor)
    wage = money((D(labor) + D(machinist)) * factor)
    mach = money(D(machine) * factor)
    mat = money(D(material) * factor)
    wage_fund = D(labor) + D(machinist)
    overhead = money(wage_fund * rates["overhead"] * factor)
    profit = money(wage_fund * rates["profit"] * factor)
    total = money(wage + mach + mat + overhead + profit)
    return {
        "wage": wage,
        "machine": mach,
        "material": mat,
        "overhead": overhead,
        "profit": profit,
        "other": Decimal("0"),
        "total": total,
    }
