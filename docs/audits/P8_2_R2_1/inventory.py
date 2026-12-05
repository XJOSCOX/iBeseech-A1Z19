"""Inventory the pinned Android checkout. Run from the repository root."""
from collections import Counter
from pathlib import Path
import json
import re
import subprocess
from xml.etree import ElementTree as ET

ROOT = Path("apps/android/app/src")
OUT = Path("docs/audits/P8_2_R2_1/inventory.json")
REVISION = "18728dc9c7e3b59ba956469ca60a63fa6e25d353"
ANDROID = "docs/ANDROID_APPLICATION_SPECIFICATION.md"
DOMAINS = {
    "entry": ("Entry|Welcome|Registration|Birthday|Connectivity|Health|Error|AuthProcess", ["docs/AUTHENTICATION_SPECIFICATION.md", "docs/ANDROID_ENTRY_EXPERIENCE.md"], ["auth", "health"]),
    "legal": ("Legal|PolicyLibrary|LoginPolicy", ["docs/LEGAL_DOCUMENT_INTEGRATION.md"], ["auth/legal-requirements", "auth/register"]),
    "onboarding": ("Onboarding", ["docs/ONBOARDING_SPECIFICATION.md"], ["auth/onboarding"]),
    "media": ("Media|PhotoCrop", ["docs/MEDIA_STORAGE_ARCHITECTURE.md", "docs/ANDROID_PERMISSION_INVENTORY.md"], ["auth/onboarding/media", "auth/discovery/media", "storage"]),
    "privacy": ("Privacy|Verification|Presence", ["docs/PRIVACY_ARCHITECTURE.md", "docs/P8_1_VERIFICATION_PRIVACY_CONTRACT.md"], ["auth/onboarding/privacy", "auth/discovery/presence"]),
    "discovery": ("Discovery", ["docs/DISCOVERY_SPECIFICATION.md", "docs/P8_1_VERIFICATION_PRIVACY_CONTRACT.md"], ["auth/discovery"]),
    "location": ("Location", ["docs/P8_2_T002_LOCATION_MANAGEMENT_CONTRACT.md", "docs/ANDROID_PERMISSION_INVENTORY.md"], ["auth/member/location", "auth/discovery/locations", "auth/discovery/cities"]),
    "preferences": ("Preference", ["docs/DATING_PREFERENCES_SPECIFICATION.md", "docs/PRIVACY_ARCHITECTURE.md"], ["auth/onboarding/preferences"]),
    "member": ("Member|Profile", ["docs/PROFILE_SPECIFICATION.md", "docs/APPLICATION_NAVIGATION.md"], ["auth/onboarding", "auth/session"]),
    "navigation": ("Route|Navigator|Navigation|TabBar|Showcase", ["docs/APPLICATION_NAVIGATION.md"], []),
    "presentation": ("Theme|Palette|Style|Actions|Feedback|Field|Design|Appearance|Locale|Language|Localization|PageFrame", ["docs/DESIGN_SYSTEM.md", "docs/LOCALIZATION_SPECIFICATION.md"], []),
    "foundation": (".*", ["docs/ANDROID_ARCHITECTURE.md", "docs/ENGINEERING_STANDARDS.md"], []),
}
# Specific classifications take precedence over broad prefixes.
ORDER = ("legal", "media", "privacy", "location", "discovery", "onboarding",
         "member", "entry", "navigation", "presentation", "preferences", "foundation")

DECL = re.compile(r"\b(?:(?:enum|data|sealed|value|annotation)\s+)?(class|interface|object|fun|typealias)\s+([A-Za-z_]\w*)\s*(?=[<(:={\n]|$)")
COMPOSE = re.compile(r"@Composable\b(?:(?!\bfun\b).){0,340}?\bfun\s+(\w+)\s*\(", re.S)
TEST = re.compile(r"@Test(?:\([^)]*\))?\s*(?:[\w@]+\s+)*?fun\s+(`[^`]+`|\w+)\s*\(")
ACTION = re.compile(r"\b(clickable|combinedClickable|detectTapGestures|detectDragGestures|detectTransformGestures|pointerInput|swipeable|anchoredDraggable|draggable|onClick|onLongClick|onValueChange|onCheckedChange|onDismissRequest|onSelectionChange|onAction|KeyboardActions|BackHandler|performClick|rememberLauncherForActivityResult|launch|navigate|popBackStack|navController|composable|dialog|bottomSheet)\b(?=\s*(?:\(|=|\{|\.))")
STATE = re.compile(r"\b(rememberSaveable(?:StateHolder)?|remember(?:UpdatedState|CoroutineScope|LazyListState|ScrollState)?|mutableStateOf|mutableStateListOf|derivedStateOf|MutableStateFlow|StateFlow|SavedStateHandle|ViewModel|viewModel|collectAsState(?:WithLifecycle)?|LaunchedEffect|DisposableEffect|SideEffect|repeatOnLifecycle|LifecycleEventObserver|DefaultLifecycleObserver|LifecycleStartEffect|lifecycleScope|Channel|Mutex|AtomicFile|preferencesDataStore|SharedPreferences|AndroidKeyStore|cacheDir|noBackupFilesDir|filesDir|LruCache|privateCache|snapshotFlow|registerNetworkCallback|delay|withTimeout(?:OrNull)?|BroadcastReceiver|WorkManager)\b")
API = re.compile(r'\b(?:request|authRequest|addPathSegments|Get|GET|POST)\(\s*(?:(?:path|value)\s*=\s*)?"([^"\n]+)"')
STR = re.compile(r"\bR\.(string|plurals|array|drawable|mipmap|font|xml|color|style)\.(\w+)")
LITERAL = re.compile(r'\bText\(\s*"([^"\n]+)"|\b(?:contentDescription|onClickLabel)\s*=\s*"([^"\n]+)"')
CAPABILITY = re.compile(r"\b(ACCESS_[A-Z_]+|Manifest\.permission\.\w+|ActivityResultContracts\.\w+|FileProvider|LocationManager|SensorManager|Camera|CredentialManager|ConnectivityManager|ContentResolver|ACTION_[A-Z_]+)\b")
ANDROID_NS = "{http://schemas.android.com/apk/res/android}"


def domain(path):
    return next(name for name in ORDER if re.search(DOMAINS[name][0], path.stem))


def line_items(lines, parser):
    return [[i, match.start() + 1, next(g for g in match.groups() if g is not None)] for i,line in enumerate(lines,1) for match in parser.finditer(line)]


def declarations(text, pattern):
    return [[text.count("\n", 0, m.start()) + 1, *m.groups()] for m in pattern.finditer(text)]


def main():
    paths = [Path(p) for p in subprocess.check_output(
        ["git", "ls-files", "--", ROOT.as_posix()], encoding="utf-8").splitlines()]
    kotlin = {p: p.read_text(encoding="utf-8") for p in paths if p.suffix == ".kt"}
    comp_names = {name for t in kotlin.values() for _, name in declarations(t, COMPOSE)}
    comp_names.update("AlertDialog Dialog ModalBottomSheet BottomSheetScaffold DropdownMenu DropdownMenuItem Button OutlinedButton FilledTonalButton IconButton TextButton Switch Checkbox RadioButton Slider RangeSlider FilterChip AssistChip Card ListItem NavigationBar NavigationBarItem NavigationRailItem Scaffold LazyColumn LazyRow LazyVerticalGrid TextField OutlinedTextField Text Icon Image SwipeToDismissBox AndroidView".split())
    call = re.compile(r"\b(" + "|".join(sorted(comp_names)) + r")\s*(?=\(|\{)")
    tests = {p: t for p, t in kotlin.items() if set(p.parts) & {"test", "androidTest"}}
    rows = []
    for p,text in kotlin.items():
        lines = text.splitlines()
        layer = domain(p)
        symbols = declarations(text, DECL)
        names = {a[2] for a in symbols if len(a[2]) > 4 and a[2] not in {"invoke", "create", "clear", "read", "write", "draw"}}
        direct = [t.as_posix() for t, body in tests.items() if t != p and any(re.search(r"\b"+re.escape(n)+r"\b",body) for n in names)]
        related = [t.as_posix() for t in tests if t != p and domain(t)==layer]
        rows.append({"source":p.as_posix(),"sourceSet":p.parts[4],"domain":layer,
                     "declarations":symbols,"composables":declarations(text,COMPOSE),
                     "uiCalls":line_items(lines,call),"actionsAndRoutes":line_items(lines,ACTION),
                     "stateStorageLifecycle":line_items(lines,STATE),"apiLiterals":line_items(lines,API),
                     "deviceCapabilities":line_items(lines,CAPABILITY),
                     "resourceUses":[[i,m.start()+1,m[1]+"/"+m[2]] for i,line in enumerate(lines,1) for m in STR.finditer(line)],
                     "literalTextCandidates":line_items(lines,LITERAL),"tests":declarations(text,TEST),
                     "directSymbolTestReferences":direct,"relatedTestFiles":related})
    resources = []
    for p in paths:
        if p.suffix == ".kt":
            continue
        item = {"source":p.as_posix(),"sourceSet":p.parts[4],"kind":p.parent.name}
        if p.suffix == ".xml":
            raw = p.read_bytes()
            try:
                text = raw.decode("utf-8")
            except UnicodeDecodeError as error:
                item["encodingFinding"] = {"firstInvalidByteOffset": error.start,
                                           "fallback": "Windows-1252 for lexical inventory only"}
                text = raw.decode("cp1252")
            tree = ET.fromstring(text)
            item["xmlRoot"]=tree.tag
            item["declarations"]=[
                [i,m[1],m[2]] for i,line in enumerate(text.splitlines(),1)
                for m in re.finditer(r'<([\w-]+)\b[^>]*\b(?:android:)?name="([^"]+)"',line)
            ]
            if p.name=="AndroidManifest.xml":
                item["permissions"]=[(n.attrib.get(ANDROID_NS+"name"), n.attrib.get("{http://schemas.android.com/tools}node")) for n in tree if n.tag.startswith("uses-permission")]
                item["components"]=[dict(tag=n.tag,name=n.attrib.get(ANDROID_NS+"name"),
                  exported=n.attrib.get(ANDROID_NS+"exported")) for n in tree.findall("./application/*") if n.tag in {"activity","service","provider","receiver"}]
        resources.append(item)
    endpoint_map = {
        "EntryAuthApi": [
          ["GET","/auth/availability"], ["GET","/auth/legal-requirements"], ["POST","/auth/register"],
          ["POST","/auth/email"], ["POST","/auth/password"], ["POST","/auth/session/restore"],
          ["POST","/auth/session/refresh"], ["POST","/auth/session/sign-out"], ["POST","/auth/session/sign-out-all"],
          ["GET","/auth/onboarding"], ["POST","/auth/onboarding"], ["GET","/auth/onboarding/review"], ["POST","/auth/onboarding/review"],
          ["GET","/auth/member/location"], ["POST","/auth/member/location"],
          ["GET","/auth/onboarding/preferences"], ["POST","/auth/onboarding/preferences"],
          ["GET","/auth/onboarding/media"], ["POST","/auth/onboarding/media"],
          ["GET","/auth/onboarding/privacy"], ["POST","/auth/onboarding/privacy"],
          ["POST","/auth/presence/foreground"], ["GET","/auth/discovery/capabilities"],
          ["POST","/auth/discovery/cities"], ["POST","/auth/discovery/locations"],
          ["POST","/auth/discovery/saved-filters"], ["POST","/auth/discovery/query"],
          ["POST","/auth/discovery/media"], ["GET","/auth/discovery/content/:leaseId"], ["GET","/health/ready"]],
        "HealthApi": [["GET","/health"],["GET","/health/live"],["GET","/health/ready"]],
        "ProfileMediaFiles": [["PUT","protected upload URL"],["GET","protected preview URL"]],
    }
    # Only report mapped Build 17 controller endpoints after checking the accepted inventory.
    backend = json.loads(Path("docs/audits/P8_2_R1_1/r14/operation-inventory.json").read_text(encoding="utf-8"))
    server_routes = {(r["verb"],r["route"]): r["source"] for r in backend["operations"]}
    matched_backend = []
    for client, endpoints in endpoint_map.items():
        for verb, route in endpoints:
            if route.startswith("/"):
                matched_backend.append({"client": client, "method": verb, "path": route,
                                        "serverSource": server_routes[(verb, route)]})
    document = {"androidSource":REVISION,"backendSource":"7c85330423a29f6213ffb4c05f755a1eda1cb1e9",
                "conventions":{"lineRecords":"One-based source lines and columns. Pattern matches are lexical candidates; see narrative for reachability and test results.",
                  "coverage":"Symbol and same-domain references are leads, not assertions. Domains provide inherited requirements and backend families, supplemented by per-call literals and Build 17 route inventory.",
                  "sourceSets":"main/development are runtime. test/androidTest are verification. Only developmentDebug is enabled.",
                  "fallbackRequirements":[ANDROID,"docs/ENGINEERING_STANDARDS.md"],"acceptedDeviceEvidence":"docs/P8_2_OWNER_ACCEPTANCE_CHECKLIST.md"},
                "domains":{k:{"requirements":[f for f in v[1] if Path(f).exists()],"backendFamilies":v[2]} for k,v in DOMAINS.items()},
                "endpointMap":endpoint_map,"matchedBackendRoutes":matched_backend,"build17InventoryLink":"docs/audits/P8_2_R1_1/r14/operation-inventory.json",
                "build17InventoryTopLevel":sorted(backend) if isinstance(backend,dict) else ["operations"],
                "kotlin":rows,"resourcesAndManifests":resources,
                "counts":{"trackedSourceFiles":len(paths),"kotlinFiles":len(rows),"resourceFiles":len(resources),
                    "sourceSets":dict(Counter(r["sourceSet"] for r in rows)),"composables":sum(len(r["composables"]) for r in rows),
                    "actionMatches":sum(len(r["actionsAndRoutes"]) for r in rows),"testDeclarations":sum(len(r["tests"]) for r in rows)}}
    OUT.write_text(json.dumps(document,ensure_ascii=False,indent=1)+"\n",encoding="utf-8")
    print(document["counts"])


if __name__ == "__main__":
    main()
