"""Build a requirements-linked audit inventory from source and the effective schema."""

import collections
import json
import re
import subprocess
import sys
from pathlib import Path

BASELINE = sys.argv[3] if len(sys.argv)>3 else "7f5c94f70c6d559332747775fe3d2bfadf4fdb0e"
DOMAINS = {
    "runtime": (
        r"config|deadline|health|bootstrap|log|process|budget|version|certificate|environment|ingress|resource",
        ["D092", "D186", "D189", "D221", "D261", "ENGINEERING_STANDARDS.md", "DATABASE_SECURITY_SETUP.md"],
        ["configuration", "health", "process", "deadline", "logging", "resource", "hosted", "database"]
    ),
    "identity": (
        r"session|token|auth[-_]?controller|sign.out|password|provider|authenticat|identity|ingress|email|credential|signing",
        ["AUTHENTICATION_SPECIFICATION.md", "D170", "D171", "D189", "D320", "D326"],
        ["authentication", "password", "admission", "auth-deadlines", "staff-crypto"]
    ),
    "registration": (
        r"admission|register|registration|receipt|legal|account.lifecycle",
        ["D098", "D167", "D293", "D296", "REGISTRATION_CAPACITY_SPECIFICATION.md"],
        ["account-admission", "restricted-password", "staff-registration", "runtime-authentication"]
    ),
    "onboarding": (
        r"onboarding|profile|answer|draft|recommend",
        ["D214", "D242", "D243", "D297", "ONBOARDING_SPECIFICATION.md", "PROFILE_SPECIFICATION.md"],
        ["onboarding", "discovery-foundation", "account-admission"]
    ),
    "media": (
        r"media|asset|s3|storage|ffmpeg|ffprobe|lease",
        ["D243", "D289", "D308", "P7_T001_DISCOVERY_CONTRACT.md", "P8_1_VERIFICATION_PRIVACY_CONTRACT.md"],
        ["profile-media", "discovery", "reciprocal-discovery"]
    ),
    "discovery": (
        r"discovery|proximity|filter|presence|privacy|ranking|search|exposure|entitle|distance|tier|block",
        ["D235", "D263", "D274", "D275", "D276", "D296", "P7_T001_DISCOVERY_CONTRACT.md", "DISCOVERY_SPECIFICATION.md"],
        ["discovery", "reciprocal-discovery", "onboarding", "verification-assurance"]
    ),
    "assurance": (
        r"verif|evidence|assurance|issuer|reinstat|appeal",
        ["D275", "D276", "D279", "D281", "D286", "P8_1_VERIFICATION_PRIVACY_CONTRACT.md"],
        ["verification-assurance", "reciprocal-discovery", "discovery"]
    ),
    "location": (
        r"geo|locat|latitude|longitude|market|city|travel|trip|radius|home|observation",
        ["D243", "D297", "D298", "D303", "D304", "D317", "D325", "P8_2_T002_LOCATION_MANAGEMENT_CONTRACT.md"],
        ["location-management", "discovery-foundation", "reciprocal-discovery", "discovery", "onboarding"]
    ),
    "staff": (
        r"staff|audit|mfa|authorize|authorization|founder|admin|capabilit|delegat|restricted|grant",
        ["D090", "D109", "D186", "D248", "D304", "STAFF_SECURITY_SPECIFICATION.md", "DATABASE_SECURITY_SETUP.md"],
        ["staff-transport", "run-authorization-fixture", "staff-crypto", "staff.browser", "location-management"]
    ),
}


def matches(text, path=""):
    key = text + " " + path
    return [domain for domain, config in DOMAINS.items() if re.search(config[0], key, re.I)] or ["runtime"]


def lineage(source, pattern):
    return [
        f"{name}:{text.count(chr(10), 0, m.start()) + 1}"
        for name, text in source.items()
        for m in re.finditer(pattern, text, re.I | re.M)
    ]


def main():
    schema_path = Path(sys.argv[1])
    output = Path(sys.argv[2])
    schema = json.loads(schema_path.read_text(encoding="utf-8"))
    tracked = subprocess.check_output(["git", "ls-tree", "-r", "--name-only", BASELINE], text=True).splitlines()
    source_names = [
        name for name in tracked
        if re.match(r"(apps/api/src|database/src|packages/configuration/src)/.*\.ts$", name)
    ]
    tests = [
        name for name in tracked
        if re.match(r"(apps/api|database|packages/configuration)/tests/.*\.(mjs|ps1|sql)$", name)
        or name == "apps/founder/test/staff.browser.mjs"
    ]
    sources = {name: Path(name).read_text(encoding="utf-8") for name in source_names}
    sql = {m["path"]: Path(m["path"]).read_text(encoding="utf-8") for m in schema["migrations"]}

    def evidence(name, path=""):
        domains = matches(name, path)
        return {
            "domains": domains,

        }

    modules = []
    endpoints = []
    test_symbols = collections.defaultdict(set)
    for test in tests:
        for m in re.finditer(r"\bibeseech\.([a-z0-9_]+)\b", Path(test).read_text(encoding="utf-8")):
            test_symbols[m[1]].add(test)
    env_refs = collections.defaultdict(list)
    integrations = collections.defaultdict(list)
    background = []
    for path, text in sorted(sources.items()):
        line = lambda m: text.count("\n", 0, m.start()) + 1
        declarations = [
            {"kind": m[1], "name": m[2], "line": line(m)}
            for m in re.finditer(
                r"(?m)^(?:(?:export|default|abstract|async|declare)\s+)*(class|function|interface|type|const|enum)\s+([A-Za-z_$][\w$]*)\b",
                text
            )
        ]
        imports = sorted(set(re.findall(r"\bfrom\s+['\"]([^'\"]+)['\"]", text)))
        routines = sorted(set(re.findall(r"\bibeseech\.([a-z0-9_]+)\s*\(", text)))
        modules.append({
            "source": path, "lines": len(text.splitlines()), "declarations": declarations,
            "imports": imports, "databaseCalls": routines, **evidence("", path)
        })
        for m in re.finditer(r"\b(?:process\.env\.|input\.|raw\.|configuration\.|env\.)([A-Z][A-Z_0-9]{2,})\b", text):
            env_refs[m[1]].append(f"{path}:{line(m)}")
        for m in re.finditer(r"\breader\.[a-zA-Z]+\(\s*['\"]([A-Z][A-Z0-9_]+)['\"]", text):
            env_refs[m[1]].append(f"{path}:{line(m)}")
        for m in re.finditer(r"\b(?:setInterval|setTimeout|setImmediate)\s*\(", text):
            background.append({"source": f"{path}:{line(m)}", "operation": m[0].split("(")[0].strip(), **evidence("", path)})
        for package in imports:
            if package.startswith("@aws-sdk/") or package in {"pg", "@prisma/adapter-pg", "fastify"}:
                integrations[package].append(path)
        decorator = re.search(r"(?m)^@Controller\((.*?)\)", text)
        if not decorator:
            continue
        prefix = decorator[1].strip("'\"")
        if prefix == "staffApiPath":
            signed_path = re.search(r"staffApiPath\s*=\s*['\"]([^'\"]+)['\"]", "\n".join(sources.values()))
            assert signed_path
            prefix = signed_path[1]
        for m in re.finditer(r"(?m)^\s*@(Get|Post|Put|Patch|Delete|Head)\(([^)]*)\)", text):
            values = re.findall(r"['\"]([^'\"]+)['\"]", m[2])
            if "healthPaths" in m[2]:
                health = sources["apps/api/src/health/health-paths.ts"]
                values = [re.search(r"\b" + k + r":\s*'([^']+)'", health)[1] for k in re.findall(r"healthPaths\.(\w+)", m[2])]
            handler = re.search(r"(?m)^\s*(?:async\s+)?(\w+)\(\s*(?:@|[a-zA-Z]|\))", text[m.end():])
            for suffix in values or [""]:
                route = "/" + "/".join(x.strip("/") for x in [prefix, suffix] if x.strip("/"))
                if path.endswith("staff-controller.ts"):
                    boundary = "signed staff transport and protected command authority"
                elif path.endswith("ingress-diagnostics.ts"):
                    boundary = "guarded Development ingress diagnostics"
                elif path.endswith("auth-controller.ts"):
                    public = {"/auth/availability", "/auth/legal-requirements", "/auth/email", "/auth/register", "/auth/password"}
                    boundary = "public entry with applicable ingress, operation budget and admission controls" if route in public else "member session or refresh credential, with operation-specific database authorization"
                else:
                    boundary = "public operational metadata without member payload"
                direct_tests = [
                    t for t in tests if route in Path(t).read_text(encoding="utf-8")
                ]
                endpoints.append({"verb": m[1].upper(), "route": route, "source": f"{path}:{line(m)}",
                                  "handler": handler[1] if handler else None, "boundary": boundary,
                                  "literalRouteTestReferences": direct_tests, **evidence(route, path)})
    for name in [".env.example", ".env.render.example"]:
        for m in re.finditer(r"(?m)^([A-Z][A-Z0-9_]+)=", Path(name).read_text(encoding="utf-8")):
            env_refs[m[1]].append(f"{name}:{Path(name).read_text(encoding='utf-8').count(chr(10), 0, m.start())+1}")
    variables = [{"name": name, "sourceReferences": sorted(set(refs)), **evidence(name)} for name, refs in sorted(env_refs.items())]
    commands = []
    for path, text in {**sources, **sql}.items():
        for m in re.finditer(r"['\"]((?:location|market|verification|presence|registration|onboarding|discovery|legal|staff|consent|authorization|admission|policy|profile)\.[A-Za-z][A-Za-z0-9_.-]+)['\"]", text):
            commands.append({"name": m[1], "source": f"{path}:{text.count(chr(10),0,m.start())+1}"})
    for path in ("apps/api/src/staff/staff-controller.ts","apps/api/src/auth/location-command.ts"):
        text=sources[path]
        pattern=(r"body\.method\s*===\s*['\"](\w+)['\"]" if "staff-controller" in path else r"(?m)^  (\w+): \[")
        for m in re.finditer(pattern,text):
            commands.append({"name":m[1],"source":f"{path}:{text.count(chr(10),0,m.start())+1}"})
    grouped = collections.defaultdict(list)
    for command in commands:
        grouped[command["name"]].append(command["source"])
    command_refs = [{"name": name, "references": sorted(set(refs)), **evidence(name)} for name, refs in sorted(grouped.items())]
    constraints_by_table = {item["name"]: item["relation"] for item in schema["constraints"]}
    table_lineage = {}
    for relation in schema["relations"]:
        name = relation["name"]
        table_lineage[name] = lineage(sql, r"\b(?:CREATE\s+(?:UNLOGGED\s+)?TABLE|CREATE\s+(?:OR\s+REPLACE\s+)?(?:MATERIALIZED\s+)?VIEW|ALTER\s+TABLE|CREATE\s+SEQUENCE)\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:ibeseech\.)?"+re.escape(name)+r"\b")
    for relation in schema["relations"]:
        name = relation["name"]
        if relation["kind"] != "S" or table_lineage[name]:
            continue
        for base in sorted(table_lineage,key=len,reverse=True):
            if base!=name and name.startswith(base+"_"):
                table_lineage[name]=table_lineage[base]
                break
    groups = {k: [] for k in ["relations","columns","functions","constraints","indexes","triggers","policies","roles"]}
    for group in groups:
        for item in schema[group]:
            name = item.get("name",item.get("policyname",item.get("role","")))
            relation = item.get("table") or item.get("relation") or item.get("tablename") or constraints_by_table.get(name,"")
            if group=="relations":
                refs = table_lineage[name]
            elif group=="functions":
                refs = lineage(sql,r"\bCREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+(?:ibeseech\.)?"+re.escape(name)+r"\s*\(")
                refs += lineage(sql,r"\bRENAME\s+TO\s+"+re.escape(name)+r"\b")
            elif group in {"indexes","triggers","policies","constraints"}:
                refs = lineage(sql,r"\b"+re.escape(name)+r"\b") or table_lineage.get(relation,[])
            elif group=="columns":
                related = table_lineage.get(relation,[])
                refs = [ref for ref in related if re.search(r"\b"+re.escape(name)+r"\b",sql[ref.rsplit(":",1)[0]])]
            else:
                refs = lineage(sql,r"\b"+re.escape(name)+r"\b")
            groups[group].append({**item,"sourceCandidates":refs,"literalTestReferences":sorted(test_symbols[name]),**evidence(name+" "+relation)})
    payload = {
        "baseline": BASELINE,
        "scope": "Backend source and effective ibeseech schema on isolated PostgreSQL. No credentials or member rows included.",
        "mappingLimits": ["suiteCandidates are traceability pointers by domain, not proof of direct execution coverage.",
                          "SQL history lists textual definitions and table provenance. PostgreSQL identity arguments describe effective overloads.",
                          "Operation-like literals include command keys, audit events and capability names.",
                          "Database roles refer to fixture roles, not an inspection of provider-owned hosted roles."],
        "domainTraceability": {
            name: {"requirements": config[1], "suiteCandidates": [test for test in tests
                if any(label in Path(test).name for label in config[2])]}
            for name, config in DOMAINS.items()
        },
        "endpoints": sorted(endpoints,key=lambda x:(x["route"],x["verb"])),
        "modules":modules,"environmentVariables":variables,"backendOperationReferences":command_refs,
        "scheduledAndTimingOperations":background,
        "integrations": {
            "libraries": dict(integrations),
            "externalBoundaries": [
                {"name": "Supabase member Auth", "sources": ["apps/api/src/auth/supabase-password-adapter.ts", "apps/api/src/auth/http-supabase-transport.ts", "apps/api/src/auth/provider-token-verifier.ts"], **evidence("password provider")},
                {"name": "PostgreSQL/PostGIS via Prisma and pool", "sources": ["database/src/client.ts", "database/src/configuration.ts", "database/src/runtime-deadlines.ts"], **evidence("runtime configuration")},
                {"name": "Private S3-compatible member media", "sources": ["apps/api/src/media/s3-media-storage.ts", "packages/configuration/src/profile-media.ts"], **evidence("media")},
                {"name": "Local bounded FFmpeg/ffprobe processes", "sources": ["apps/api/src/media/media-processor.ts"], **evidence("media")},
                {"name": "Render HTTPS ingress and signed Founder gateway", "sources": ["apps/api/src/config/api-configuration.ts", "apps/api/src/staff/staff-controller.ts", "database/src/staff.ts"], **evidence("staff ingress")},
                {"name": "Versioned external GeoNames/Natural Earth catalog import", "sources": ["database/scripts/prepare-location-catalog.mjs", "database/scripts/package-worldwide-location.py"], **evidence("location catalog")},
            ]
        },
        "migrations":[{**m,**evidence(m["path"])} for m in schema["migrations"]],
        "database":groups,
        "testSuites":tests,
    }
    output.write_text(json.dumps(payload,indent=2,ensure_ascii=False)+"\n",encoding="utf-8",newline="\n")
    print(json.dumps({"endpoints":len(endpoints),"modules":len(modules),"variables":len(variables),
                     "migrations":len(payload["migrations"]),"operationReferences":len(command_refs),
                     "database":{group:len(items) for group,items in groups.items()}}))


if __name__ == "__main__":
    main()
