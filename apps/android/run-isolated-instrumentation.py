"""Run synthetic Android instrumentation on an explicitly disposable emulator."""

import argparse
import json
import re
import subprocess
from collections import Counter
from pathlib import Path

PACKAGE = "com.ibeseech.app.dev"
RUNNER = f"{PACKAGE}.test/com.ibeseech.app.SyntheticAuthRunner"
RESULT = {0: "passed", -1: "failed", -2: "failed", -3: "ignored", -4: "assumption"}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--adb", default="adb")
    parser.add_argument("--serial", required=True)
    parser.add_argument("--avd", required=True, help="Exact name of the disposable emulator")
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--reverse", action="store_true")
    parser.add_argument("--match", help="Optional regex matching class#method for focused debugging")
    args = parser.parse_args()

    def adb(*command):
        return subprocess.check_output(
            [args.adb, "-s", args.serial, *command],
            text=True, encoding="utf-8", errors="replace", stderr=subprocess.STDOUT, timeout=180,
        ).strip()

    if not re.fullmatch(r"emulator-\d+", args.serial) or adb("emu", "avd", "name").splitlines()[0] != args.avd:
        parser.error("The serial must refer to the exact disposable emulator")
    if adb("shell", "settings", "get", "global", "airplane_mode_on") != "1":
        parser.error("Run the synthetic suite with the emulator in airplane mode")
    if adb("shell", "settings", "get", "global", "wifi_on") not in ("0", "null"):
        parser.error("Turn off Wi-Fi on the isolated emulator")

    def instrumentation(*arguments):
        return adb("shell", "am", "instrument", "-w", "-r", *arguments, RUNNER)

    args.output.mkdir(parents=True, exist_ok=False)
    listing = instrumentation("-e", "log", "true")
    (args.output / "inventory.txt").write_text(listing, encoding="utf-8")
    cases = []
    current = {}
    for line in listing.splitlines():
        key, sep, value = line.partition("=")
        if sep and key in ("INSTRUMENTATION_STATUS: class", "INSTRUMENTATION_STATUS: test"):
            current[key.split()[-1]] = value
        elif line == "INSTRUMENTATION_STATUS_CODE: 1":
            cases.append(f"{current['class']}#{current['test']}")
            current.clear()
    declared = {int(n) for n in re.findall(r"INSTRUMENTATION_STATUS: numtests=(\d+)", listing)}
    if declared != {len(cases)} or not cases or len(cases) != len(set(cases)):
        raise RuntimeError("Runner did not return a complete, unique test inventory")
    if args.match:
        cases = [case for case in cases if re.search(args.match, case)]
    if not cases:
        raise RuntimeError("No matching instrumentation methods")
    if args.reverse:
        cases.reverse()
    results = []
    for index, case in enumerate(cases, 1):
        if adb("shell", "pm", "clear", PACKAGE) != "Success":
            raise RuntimeError("Failed to reset the synthetic application")
        output = instrumentation("-e", "class", case)
        filename = f"{index:03}-{case.rsplit('.', 1)[-1]}.txt"
        (args.output / filename).write_text(output, encoding="utf-8")
        codes = [int(value) for value in re.findall(r"^INSTRUMENTATION_STATUS_CODE: (-?\d+)$", output, re.M)]
        terminal = [code for code in codes if code != 1]
        status = RESULT.get(terminal[0], "invalid") if len(terminal) == 1 and codes[:1] == [1] else "invalid"
        if "INSTRUMENTATION_CODE: -1" not in output or f"INSTRUMENTATION_STATUS: test={case.split('#')[1]}" not in output:
            status = "invalid"
        results.append({"test": case, "status": status})
        print(f"{index}/{len(cases)} {status}: {case}", flush=True)
        (args.output / "results.json").write_text(json.dumps(results, indent=2) + "\n", encoding="utf-8")
    print(dict(Counter(result["status"] for result in results)))
    return int(any(result["status"] in ("failed", "invalid") for result in results))


if __name__ == "__main__":
    raise SystemExit(main())
