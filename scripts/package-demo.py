"""Build offline downloads from a strict allowlist. Run after npm run portable."""
from argparse import ArgumentParser
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED
import subprocess
from tempfile import TemporaryDirectory
import json
import os

args = ArgumentParser()
args.add_argument("--check", action="store_true", help="Compare every download to this build")
check = args.parse_args().check


def package(name, folder, mapping):
    path = Path("downloads", name + ".zip")
    expected = {folder + "/" + key: Path(value).read_bytes() for key, value in mapping.items()}
    if not check:
        path.parent.mkdir(exist_ok=True)
        with ZipFile(path, "w") as archive:
            for key, data in sorted(expected.items()):
                entry = ZipInfo(key)
                entry.external_attr = 0o100644 << 16
                archive.writestr(entry, data, compress_type=ZIP_DEFLATED, compresslevel=9)
    with ZipFile(path) as archive:
        assert sorted(archive.namelist()) == sorted(expected), "Download has unexpected files"
        for key, data in expected.items():
            assert archive.read(key) == data, f"Rebuild {name}.zip for {key}"
    print(f"Verified {path} · {len(expected)} files")
    return path


legal = {"LICENSE": "LICENSE", "licenses/stellar.txt": "third_party/stellar/LICENSE"}
for dep in ["react", "react-dom", "scheduler", "lucide-react", "csv-parse", "@fontsource-variable/inter", "@noble/hashes"]:
    legal["licenses/" + dep.split("/")[-1] + ".txt"] = "node_modules/" + dep + "/LICENSE"

# Include the same notices in the publishable site.
Path("dist/LICENSES.txt").write_bytes(b"\n\n".join(
    key.encode() + b"\n\n" + Path(file).read_bytes() for key, file in legal.items()
))
package("PayoutDiff", "PayoutDiff", {"PayoutDiff.html": "dist/PayoutDiff.html", **legal})
sdp = package("PayoutDiff-sdp", "PayoutDiff-sdp", {
    "check.mjs": ".local/check.mjs",
    "README.md": "docs/sdp-starter.md",
    "audit.py": "examples/sdp/audit.py",
    "LICENSE": "LICENSE",
    "licenses/csv-parse.txt": "node_modules/csv-parse/LICENSE",
    "licenses/stellar.txt": "third_party/stellar/LICENSE",
    **{f"fixtures/exports/{k}.csv": f"fixtures/exports/{k}.csv"
       for k in ("instructions", "base", "change", "repair")},
    **{f"fixtures/sdp-exports/{k}.csv": f"fixtures/sdp-exports/{k}.csv"
       for k in ("instructions", "base", "change", "repair", "reordered", "filtered", "canceled",
                 "sample-instructions", "sample-base", "sample-change", "integration-base", "integration-change")},
})
with TemporaryDirectory() as tmp:
    root = Path(tmp, "PayoutDiff-sdp")
    with ZipFile(sdp) as archive:
        archive.extractall(tmp)
    env = {"PATH": os.environ["PATH"]}
    subprocess.run(["python3", "audit.py", "--bundle", "check.mjs"], cwd=root, env=env, check=True)
    subprocess.run(["node", "check.mjs"], cwd=root, env=env, check=True, stdout=subprocess.DEVNULL)
vendor = ".github/actions/payoutdiff/"
starter = package("PayoutDiff-action", "PayoutDiff-action", {
    **{vendor + item: item for item in ["action.yml", "action/index.mjs", "LICENSE"]},
    ".github/workflows/payout.yml": "examples/consumer.yml",
    "README.md": "docs/starter.md",
    "tests/payout-policy.json": "fixtures/equal/policy.json",
    "tests/credits.json": "fixtures/equal/fix.json",
    **{f"cases/{name}.json": f"fixtures/equal/{name}.json" for name in ("base", "change", "fix")},
    **{f"examples/{name}.mjs": f"examples/{name}.mjs" for name in ("record-credits", "record-example")},
})
with TemporaryDirectory() as tmp:
    root = Path(tmp, "PayoutDiff-action")
    with ZipFile(starter) as archive:
        archive.extractall(tmp)
    env = {"PATH": os.environ["PATH"]}
    subprocess.run(["node", "examples/record-example.mjs", "observed"], cwd=root, env=env, check=True)
    for name in ("base", "change", "fix"):
        def load(folder):
            return json.loads((root / folder / (name + ".json")).read_bytes())
        assert load("cases") == load("observed")
    for candidate, prior, expected in [
        ("change", "base", 1), ("fix", "base", 0), ("change", "fix", 1), ("fix", "fix", 0), ("fix", "missing", 2)
    ]:
        proc = subprocess.run(["node", vendor + "action/index.mjs", "tests/payout-policy.json",
                               "observed/" + candidate + ".json", "--baseline", "observed/" + prior + ".json"],
                              cwd=root, env=env, capture_output=True, text=True)
        assert proc.returncode == expected and ["PASS", "HOLD", "RECHECK"][expected] in proc.stdout
        if expected == 1:
            assert "Newly late rows · 2 (short by 45)" in proc.stdout
        print(f"Extracted starter · {prior} → {candidate} · exit {expected}")
