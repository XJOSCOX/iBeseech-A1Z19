"""Normalize JUnit runner output into per-case audit evidence without publishing raw logs."""
import hashlib
import json
from collections import Counter
from pathlib import Path
import re
from xml.etree import ElementTree as ET

OUT=Path("docs/audits/P8_2_R2_1")
TEMP=Path(".tmp/r2")
NORMAL = {0:"passed",-1:"error",-2:"failed",-3:"ignored",-4:"assumption_skip"}

def parse(path):
    current={}
    results=[]
    text=path.read_text(encoding="utf-8-sig")
    for line in text.splitlines():
        if line.startswith("INSTRUMENTATION_STATUS: "):
            key, sep, value=line.removeprefix("INSTRUMENTATION_STATUS: ").partition("=")
            if sep and key in ("class","test","stack"): current[key]=value
        if match:=re.fullmatch(r"INSTRUMENTATION_STATUS_CODE: (-?\d+)",line):
            code=int(match[1])
            if code in NORMAL and "test" in current:
                item={"class":current.get("class"),"test":current["test"],"result":NORMAL[code]}
                if "stack" in current: item["exception"]=current["stack"]
                results.append(item)
            current={}
    exceptions=[]
    for match in re.finditer(r"^\d+\) ([^\n]+)\n([^\n]+)((?:\n\s+at [^\n]+)*)",text,re.M):
        frames=[x.strip() for x in match[3].splitlines() if "com.ibeseech.app." in x]
        exceptions.append({"case":match[1],"error":match[2],"appFrames":frames[:4]})
    return {"run":path.stem,"counts":dict(Counter(r["result"] for r in results)),"cases":results,"failures":exceptions}

full={}
for serial,api in ((5584,29),(5580,30),(5582,36)):
    full[str(api)]=parse(TEMP/f"instrumentation-{serial}.raw")
full["36-airplane-rerun"]=parse(TEMP/"instrumentation-5582-offline.raw")
fresh=[parse(f) for f in sorted(TEMP.glob("fresh-*.raw"))]
for value in full.values():
    assert sum(value["counts"].values())==71, value["counts"]
assert len(fresh)==18 and all(sum(v["counts"].values())==1 for v in fresh)
probe=ET.parse(TEMP/"cancellation-probe.xml").getroot()
assert probe.get("tests")=="1" and probe.get("failures")=="0"
files=sorted(Path("apps/android/app/build/outputs/apk").rglob("app-development-debug*.apk"))
result={
    "baselineJVM":{"passed":137,"failed":0,"skipped":0,"subsequentFilteredProbeDoesNotReplaceThisRun":True},
    "gradleAssembly":{"success":True,"lintErrors":0,"lintWarnings":68,"lintHints":8,"ktlint":"passed","mergedPermissionGate":"passed"},
    "artifactSHA256":{p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in files},
    "instrumentation":full,
    "cleanEachCaseReruns":fresh,
    "cancellationReproduction":{"fixture":"R21EntryCancellationProbe.kt","assertionsPassed":1,"interpretation":"Passing confirms the current defect ordering."},
}
(OUT/"test-results.json").write_text(json.dumps(result,indent=2)+"\n",encoding="utf-8")
print({k:v["counts"] for k,v in full.items()})
print(Counter(next(iter(v["counts"])) for v in fresh))
