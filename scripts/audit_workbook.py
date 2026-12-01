"""Import recorded inputs and independently reconcile every populated workbook row."""
import argparse
import datetime as dt
import json
import re
from decimal import Decimal as D, ROUND_HALF_UP, getcontext
from pathlib import Path
from xml.etree import ElementTree as ET
from zipfile import ZipFile

getcontext().prec = 45
CENT = D("0.01")
TYPES = {"Initial Capital": "opening", "Deposit": "deposit", "Withdrawal": "withdrawal", "Market Update": "valuation"}


def cells(archive, sheet, strings):
    data = {}
    xml = ET.fromstring(archive.read(f"xl/worksheets/sheet{sheet}.xml"))
    for c in xml.findall(".//{*}sheetData/{*}row/{*}c"):
        v = c.findtext("{*}v")
        if c.get("t") == "inlineStr":
            v = "".join(t.text or "" for t in c.findall(".//{*}t"))
        if c.get("t") == "s" and v is not None:
            v = strings[int(v)]
        if c.get("t") == "e":
            raise ValueError(f"Formula error in sheet {sheet}, {c.get('r')}: {v}")
        if v is not None and v != "":
            data[c.get("r")] = v
    return data


def cents(value):
    result = D(value) * 100
    assert result == result.to_integral_value()
    return int(result)


def close(actual, expected, location, tolerance=D("0.00005")):
    if abs(D(actual) - expected) > tolerance:
        raise ValueError(f"{location}: workbook {actual}, independently calculated {expected}")


def read_source(path):
    with ZipFile(path) as z:
        strings = ["".join(t.text or "" for t in s.findall(".//{*}t")) for s in ET.fromstring(z.read("xl/sharedStrings.xml"))]
        overview, ledger, calc = [cells(z, n, strings) for n in (1, 2, 3)]
    members, units, net, entries, checks = [], {}, {}, [], []
    first_price = None
    last_date = None
    rows = sorted({int(re.search(r"\d+", key).group()) for key in ledger if key[0] in "ABCDEF" and int(re.search(r"\d+", key).group()) >= 10})
    for row in rows:
        field = lambda column: ledger.get(f"{column}{row}", "")
        kind, name = TYPES[field("B")], field("C")
        date = (dt.date(1899, 12, 30) + dt.timedelta(days=int(D(field("A"))))).isoformat()
        assert last_date is None or date >= last_date
        last_date = date
        amount, value = D(field("D") or "0"), D(field("E"))
        if name not in units and name:
            members.append({"id": f"p{len(members)+1}", "name": name})
            units[name] = net[name] = D(0)
        pid = next((m["id"] for m in members if m["name"] == name), None)
        flow = -amount if kind == "withdrawal" else amount
        previous_units = sum(units.values())
        if kind == "opening":
            assert not entries and amount == value and amount > 0
            first_price = value / 100
            issued = D(100)
        elif kind == "valuation":
            assert not name and not amount
            issued = D(0)
        else:
            price = (value - flow) / previous_units if previous_units else first_price
            assert price and price > 0 and amount > 0
            issued = flow / price
            if kind == "withdrawal":
                available = (units[name] * price).quantize(CENT, rounding=ROUND_HALF_UP)
                assert amount <= available
                if amount == available:
                    issued = -units[name]
        if name:
            units[name] += issued
            net[name] += flow
        total_units = sum(units.values())
        nav = value / total_units if total_units else D(0)
        assert ledger[f"G{row}"] == calc[f"N{row}"] == "OK"
        for col, expected in {"E": value, "O": issued, "R": total_units, "S": nav, "X": D(0), "Y": flow}.items():
            close(calc[f"{col}{row}"], expected, f"Calculations!{col}{row}")
        for i, member in enumerate((overview["B13"], overview["B14"])):
            held = units.get(member, D(0))
            for cols, expected in [(("P", "Q"), held), (("T", "U"), held / total_units if total_units else D(0)), (("V", "W"), held * nav), (("Z", "AA"), net.get(member, D(0)))]:
                close(calc[f"{cols[i]}{row}"], expected, f"Calculations!{cols[i]}{row}")
        entries.append({"id": f"source-{row}", "date": date, "type": kind, "person": pid, "amount": cents(amount), "value": cents(value), "note": field("F")})
        checks.append({"row": row, "units": str(total_units), "nav": str(nav), "valueCents": cents(value), "netCents": cents(sum(net.values())), "values": {m["id"]: str(units.get(m["name"], 0)*nav*100) for m in members}})
    for cell, expected in {"B6": value, "E6": sum(net.values()), "H6": value - sum(net.values()), "F15": D(1) if total_units else D(0)}.items():
        close(overview[cell], expected, f"Overview!{cell}")
    for i, member in enumerate(members, start=13):
        name = member["name"]
        assert overview[f"B{i}"] == name
        for col, expected in {"C": net[name], "D": units[name] * nav, "E": units[name] * nav - net[name], "F": units[name] / total_units}.items():
            close(overview[f"{col}{i}"], expected, f"Overview!{col}{i}")
    return {"version": 1, "people": members, "entries": entries}, checks


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("directory", type=Path)
    args = parser.parse_args()
    state, audit = read_source(args.source)
    args.directory.mkdir(parents=True, exist_ok=True)
    for filename, data in (("ledger.json", state), ("audit.json", audit)):
        (args.directory / filename).write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n")
    print(f"Reconciled {len(audit)} entries, {len(state['people'])} contributors and all overview balances.")
