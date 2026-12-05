"""Measure isolated offline Welcome performance. No member session is used."""
import argparse
from collections import Counter
import json
from pathlib import Path
import re
import statistics
import subprocess
import time
from xml.etree import ElementTree as ET

PACKAGE = "com.ibeseech.app.dev"
ACTIVITY = PACKAGE + "/com.ibeseech.app.MainActivity"

def main():
    a = argparse.ArgumentParser()
    a.add_argument("--adb", required=True)
    a.add_argument("--serial", required=True, choices=("emulator-5580", "emulator-5582"))
    a.add_argument("--output", type=Path, required=True)
    args = a.parse_args()

    def run(*cmd):
        return subprocess.check_output([args.adb,"-s",args.serial,*cmd], encoding="utf-8", errors="replace",timeout=25).strip()
    def shell(*cmd):
        return run("shell",*cmd)
    def launch():
        report=shell("am","start","-W","-n",ACTIVITY)
        fields=dict(re.findall(r"^(LaunchState|TotalTime|WaitTime):\s*(\S+)",report,re.M))
        return {"state":fields.get("LaunchState"),"totalMs":int(fields["TotalTime"]) if "TotalTime" in fields else None,
                "waitMs":int(fields["WaitTime"]) if "WaitTime" in fields else None}
    def hierarchy():
        shell("uiautomator","dump","/sdcard/r21-ui.xml")
        return ET.fromstring(shell("cat","/sdcard/r21-ui.xml"))
    def control(tree,text):
        node=next(n for n in tree.iter("node") if text in {n.get("text"),n.get("content-desc")})
        left,top,right,bottom=map(int,re.findall(r"\d+",node.get("bounds","")))
        return str((left+right)//2),str((top+bottom)//2)
    def frame_values():
        raw=shell("dumpsys","gfxinfo",PACKAGE,"framestats")
        summaries=dict((key,int(value)) for key,value in re.findall(r"^(Total frames rendered|Janky frames):\s*(\d+)",raw,re.M))
        columns=[]; records=[]
        for line in raw.splitlines():
            if line.startswith("Flags,"):
                columns=line.strip(",").split(",")
            elif columns and re.match(r"^\d+,\d+",line):
                values=dict(zip(columns,line.split(",")))
                if values.get("Flags")!="0": continue
                intended=int(values.get("IntendedVsync","0"))
                completed=int(values.get("FrameCompleted","0"))
                if 0<completed-intended<10**10: records.append((completed-intended)/10**6)
        return {"summary":summaries,"recordedFrameMs":[round(f,2) for f in records]}
    def mem():
        raw=shell("dumpsys","meminfo",PACKAGE)
        values=re.search(r"TOTAL PSS:\s*(\d+)\s+TOTAL RSS:\s*(\d+)",raw)
        if not values:
            values=re.search(r"^\s*TOTAL\s+(\d+)",raw,re.M)
        return {"totalPssKiB":int(values[1]) if values else None,
                "totalRssKiB":int(values[2]) if values and values.lastindex==2 else None}

    expected={"emulator-5580":"ibeseech_r21_30","emulator-5582":"ibeseech_r21_36"}[args.serial]
    assert run("emu","avd","name").splitlines()[0]==expected
    assert shell("settings","get","global","airplane_mode_on")=="1"
    info={"avd":expected,"sdk":shell("getprop","ro.build.version.sdk"),"size":shell("wm","size"),
          "density":shell("wm","density"),"variant":"developmentDebug",
          "network":"airplane mode, Welcome and bundled text only"}
    shell("cmd","uimode","night","no")
    cold=[]; hot=[]
    for i in range(7):
        shell("am","force-stop",PACKAGE)
        sample=launch()
        if i: cold.append(sample)
        old=shell("pidof",PACKAGE)
        shell("input","keyevent","KEYCODE_HOME")
        time.sleep(0.35)
        sample=launch()
        sample["sameProcess"]=shell("pidof",PACKAGE)==old
        if i: hot.append(sample)
    initial=mem()
    tree=hierarchy()
    language=control(tree,"Language")
    policy=control(tree,"Terms of Service")
    shell("dumpsys","gfxinfo",PACKAGE,"reset")
    transitions=[]
    xc,yc=language
    for i in range(4):
        begin=time.perf_counter()
        shell("input","tap",xc,yc)
        menu=hierarchy()
        observation=(time.perf_counter()-begin)*1000
        transitions.append({"observedWithinMsIncludingHierarchyDump":round(observation,1),
                            "visibleLanguageLabels":sum(n.get("text") in {"English","Français","Español","Deutsch","Italiano","Nederlands","Português"} for n in menu.iter("node"))})
        shell("input","keyevent","KEYCODE_BACK")
        time.sleep(0.22)
    transitionFrames=frame_values()
    shell("input","tap",*policy)
    document=hierarchy()
    policyTitle=any("Terms of Service" in (n.get("text") or "") for n in document.iter("node"))
    shell("dumpsys","gfxinfo",PACKAGE,"reset")
    for i in range(6):
        x=str(int(info["size"].split("x")[0].split()[-1])//2)
        height=int(info["size"].split("x")[-1].splitlines()[0])
        y1,y2=(str(int(height*.75)),str(int(height*.33)))
        if i % 2: y1,y2=y2,y1
        shell("input","swipe",x,y1,x,y2,"350")
        time.sleep(0.12)
    scrollFrames=frame_values()
    cpu=shell("dumpsys","cpuinfo")
    usage=next((line.strip() for line in cpu.splitlines() if "/"+PACKAGE+":" in line),None)
    shell("input","keyevent","KEYCODE_BACK")
    end=mem()
    shell("cmd","uimode","night","yes")
    dark=hierarchy()
    darkWelcome=any("Welcome to iBeseech" in (n.get("text") or "") for n in dark.iter("node"))
    shell("cmd","uimode","night","no")
    def median(samples,key):
        x=[i[key] for i in samples if i[key] is not None]
        return statistics.median(x) if x else None
    payload={"device":info,"cold":cold,"warmHomeResume":hot,"coldMedianTotalMs":median(cold,"totalMs"),
             "resumeMedianTotalMs":median(hot,"totalMs"),"resumeMedianWaitMs":median(hot,"waitMs"),
             "languageSheet":transitions,"languageSheetFrames":transitionFrames,"policyTitlePresent":policyTitle,
             "policyScrollFrames":scrollFrames,"welcomeMemoryBefore":initial,"welcomeMemoryAfter":end,
             "cpuSnapshot":usage,"darkWelcomeObserved":darkWelcome}
    args.output.write_text(json.dumps(payload,indent=2)+"\n",encoding="utf-8")
    print(json.dumps({k:payload[k] for k in ("device","coldMedianTotalMs","resumeMedianTotalMs","resumeMedianWaitMs","policyTitlePresent","welcomeMemoryBefore","welcomeMemoryAfter","darkWelcomeObserved")}))
if __name__=="__main__":
    main()
