"""Recompute the synthetic SDP exercise with Python's CSV reader and Decimal."""

import argparse
import csv
import subprocess
from collections import Counter
from decimal import Decimal
from pathlib import Path


def check(value, label):
    if not value:
        raise SystemExit("Unexpected fixture or comparison result · " + label)


def read(path):
    with path.open(newline="", encoding="utf-8-sig") as f:
        return list(csv.DictReader(f))


def snapshot(path, roster):
    data = read(path)
    check(len(data) == 102 and len(data[0]) == 20, "complete capture")
    check(Counter(x["Type"] for x in data) == {"DIRECT": 1, "DISBURSEMENT": 101}, "payment types")
    by_batch = Counter(x["Disbursement.ID"] for x in data if x["Type"] == "DISBURSEMENT")
    check(sorted(by_batch.values()) == [1, 100], "batch sizes")
    # For this fixture alone the test disbursement is the unique 100-row group.
    group = by_batch.most_common(1)[0][0]
    target = [v for v in data if v["Disbursement.ID"] == group]
    by_id = {v["ExternalPaymentID"]: v for v in target}
    check(len(by_id) == 100 and set(by_id) == {r["paymentID"] for r in roster}, "instruction keys")
    statuses = []
    for item in roster:
        row = by_id[item["paymentID"]]
        check(item["id"] == row["Receiver.ExternalID"], "external receiver")
        check(Decimal(item["amount"]) == Decimal(row["Amount"]), "amount")
        check(row["Asset.Code"] == "DEMO" and row["Asset.Issuer"] == "G" + "A" * 52 + "WHF", "asset")
        statuses.append(row["Status"])
    return statuses


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("data", nargs="?", type=Path, default=Path("fixtures/sdp-exports"))
    parser.add_argument("--browser", type=Path, help="Optional Row CSV from Same total")
    parser.add_argument("--bundle", type=Path, help="Run a standalone CLI instead of the source")
    args = parser.parse_args()
    command = ["node", str(args.bundle)] if args.bundle else ["node", "--import", "tsx", "engine/check-exports.ts"]

    def file(name):
        return args.data / (name + ".csv")

    roster = read(file("instructions"))
    amounts = [Decimal(r["amount"]) for r in roster]
    check(amounts == list(range(1, 101)), "100 test instructions")
    states = {k: snapshot(file(k), roster) for k in ("base", "change", "repair", "reordered", "canceled")}
    check(read(file("base")) == list(reversed(read(file("reordered")))), "exactly reversed export")
    filtered = read(file("filtered"))
    check(len(filtered) == 99 and all(v["Status"] == "SUCCESS" for v in filtered), "success filter")
    check({v["ID"] for v in filtered} == {v["ID"] for v in read(file("change")) if v["Status"] == "SUCCESS"}, "filtered IDs")
    for name, open_rows in (("base", [1, 100]), ("change", [50, 51]), ("reordered", [1, 100]), ("repair", []), ("canceled", [50, 51])):
        expected = dict(zip(open_rows, ("CANCELED" if name == "canceled" else "PENDING", "FAILED")))
        check({i: s for i, s in enumerate(states[name], 1) if s != "SUCCESS"} == expected, name)
    print("Local SDP handler · synthetic states · 100 instructions per comparison")
    for old, new, code in (("base", "change", 1), ("change", "repair", 0), ("base", "reordered", 1), ("change", "canceled", 1), ("base", "filtered", 2)):
        result = subprocess.run(command + [str(file(k)) for k in ("instructions", old, new)], capture_output=True, text=True, timeout=30)
        check(result.returncode == code, new + " exit code")
        if code == 2:
            check("RECHECK" in result.stderr and "Missing disbursement match at instruction 50." in result.stderr and not result.stdout, "filtered")
            print("filtered   · RECHECK · missing instructions · no verdict on payment status")
            continue
        before, after = states[old], states[new]
        totals = [sum(v for v, s in zip(amounts, series) if s == "SUCCESS") for series in (before, after)]
        rows = []
        new_gaps = []
        for i, (value, a, b) in enumerate(zip(amounts, before, after), 1):
            label = {
                (True, True): "Still successful", (True, False): "New gap",
                (False, True): "Now successful", (False, False): "Still open" if a == b else "Status changed",
            }[a == "SUCCESS", b == "SUCCESS"]
            if label == "New gap":
                new_gaps.append(i)
            rows.append([str(i), str(value), a, b, label])
        check(f"Reported success {totals[0]} → {totals[1]} of 5050." in result.stdout, "amounts")
        check(f"New gaps {sum(new_gaps)} ·" in result.stdout, "new amount")
        recovered = sum(v for v, a, b in zip(amounts, before, after) if a != "SUCCESS" and b == "SUCCESS")
        check(f"Newly successful {recovered} ·" in result.stdout, "newly successful amount")
        check(f"Changed statuses · {sum(a != b for a, b in zip(before, after))}\n" in result.stdout, "changed statuses")
        changed = [r[0] for r in rows if r[-1] == "Status changed"]
        check(changed == (["50"] if new == "canceled" else []), "open status differences")
        check(f"Open in both runs with a different status · {len(changed)}\n" in result.stdout, "open status count")
        check(result.stdout.count("100 of 102 matched") == 2, "scope")
        expected_rows = ["| " + " | ".join(row) + " |" for row in rows]
        check([s for s in result.stdout.splitlines() if s.startswith("| ")][2:] == expected_rows, "all CLI rows")
        if args.browser and new == "change":
            check([list(r.values()) for r in read(args.browser)] == [row + ["DEMO"] for row in rows], "all browser rows and asset code")
            print("Browser    · all 100 downloaded rows match the raw files")
        print(f"{new:10} · {before.count('SUCCESS')} → {after.count('SUCCESS')} successful · {totals[0]} → {totals[1]} DEMO · new gaps {new_gaps} · exit {code}")
    print("PASS · 400 CLI rows verified plus one incomplete export rejected")


if __name__ == "__main__":
    main()
