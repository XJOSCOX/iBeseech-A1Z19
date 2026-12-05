"""Compare effective Development resources and manifest against the Android source."""
from collections import Counter
from pathlib import Path
from xml.etree import ElementTree as ET
import json
import re
import sys

SRC=Path("apps/android/app/src")
OUT=Path("docs/audits/P8_2_R2_1")
LOCALES=("en","fr","ht","es","pt","de","it","nl")
FORMAT=re.compile(r"(?<!%)%(?:(\d+)\$)?([sdf])")
NS="{http://schemas.android.com/apk/res/android}"

def notes(root):
 result={}
 for path in sorted(root.glob("*.xml")):
    raw=path.read_bytes()
    try:text=raw.decode("utf-8")
    except UnicodeDecodeError:text=raw.decode("cp1252")
    for node in ET.fromstring(text):
        name=node.get("name")
        if not name or node.tag not in {"string","plurals","string-array"}:continue
        value="".join(node.itertext())
        result[(node.tag,name)]=(value,str(path).replace("\\","/"))
 return result

def overlay(locale):
 name="values" if locale=="en" else "values-"+locale
 return notes(SRC/"main/res"/name)|notes(SRC/"development/res"/name)

base=overlay("en")
summary={}
for locale in LOCALES:
 values=overlay(locale)
 missing=sorted(f"{tag}/{key}" for tag,key in base.keys()-values.keys())
 extra=sorted(f"{tag}/{key}" for tag,key in values.keys()-base.keys())
 mismatches=[]
 languagesigned=[]
 for k in sorted(base.keys()&values.keys()):
    standard,bfile=base[k]
    actual,afile=values[k]
    if Counter(FORMAT.findall(standard))!=Counter(FORMAT.findall(actual)):
      mismatches.append({"resource":"/".join(k),"base":FORMAT.findall(standard),"localized":FORMAT.findall(actual),"source":afile})
    if locale!="en" and actual.strip()==standard.strip() and len(actual.strip())>10:
      languagesigned.append("/".join(k))
 summary[locale]={"definitions":len(values),"defaultFallbackKeys":missing,"localeOnlyKeys":extra,"formatDifferences":mismatches,
   "sameLongTextAsEnglishCandidates":languagesigned}
encoding=[]
for file in sorted(SRC.glob("*/res/values*/*.xml")):
 raw=file.read_bytes()
 try:raw.decode("utf-8")
 except UnicodeDecodeError as e:
    rejected=[]
    for line,data in enumerate(raw.splitlines(),1):
        try:data.decode("utf8")
        except UnicodeDecodeError:
            m=re.search(rb'name="([^"]+)"',data)
            rejected.append({"line":line,"resource":m[1].decode("ascii") if m else None})
    encoding.append({"source":file.as_posix(),"affectedLines":rejected})
(OUT/"localization.json").write_text(json.dumps({"languages":summary,"invalidUtf8":encoding},indent=2)+"\n",encoding="utf8")

path=Path(sys.argv[1])
tree=ET.parse(path).getroot()
app=tree.find("application")
manifest={"variant":"developmentDebug","source":path.as_posix(),"permissions":sorted(x.get(NS+"name") for x in tree if x.tag.startswith("uses-permission")),
   "allowBackup":app.get(NS+"allowBackup"),"extractionRules":app.get(NS+"dataExtractionRules"),
   "usesCleartextTraffic":app.get(NS+"usesCleartextTraffic"),"debuggable":app.get(NS+"debuggable"),
   "components":[{"type":x.tag,"name":x.get(NS+"name"),"exported":x.get(NS+"exported"),
          "permission":x.get(NS+"permission"),"uriGrants":x.get(NS+"grantUriPermissions"),
          "intentActions":[n.get(NS+"name") for n in x.findall("./intent-filter/action")]}
          for x in app if x.tag in {"activity","activity-alias","provider","receiver","service"}]}
(OUT/"merged-manifest.json").write_text(json.dumps(manifest,indent=2)+"\n",encoding="utf8")
print(json.dumps({locale:[v["definitions"],len(v["defaultFallbackKeys"]),len(v["formatDifferences"])] for locale,v in summary.items()}))
print(json.dumps({"invalidUtf8":len(encoding),"permissions":manifest["permissions"],"exported":[x["name"] for x in manifest["components"] if x["exported"]=="true"]}))
