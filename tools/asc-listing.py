#!/usr/bin/env python3
"""Fills in the App Store listing for Gin XIII through the App Store Connect API.

Does NOT submit for review. Safe to re-run: it updates text in place and replaces screenshots.
Env: ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_PATH
"""
import hashlib, json, os, sys, time, urllib.error, urllib.request

import jwt

APP_ID = "6841500762"
API = "https://api.appstoreconnect.apple.com"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS = os.path.join(ROOT, "storekit", "apple-6.9in")
KEY = open(os.environ["ASC_KEY_PATH"]).read()
problems = []

TEXT = {
    "name": "Gin XIII",
    "subtitle": "The family card game",
    "privacyPolicyUrl": "https://gin-xiii.web.app/privacy.html",
    "promotionalText": "Thirteen hands, Ace through King, and a new wild card every hand. Play your family online, or practice against Easy, Medium and Hard computer players.",
    "keywords": "rummy,gin,card game,family,wild card,13 hands,books,runs,multiplayer,classic,cards,offline",
    "supportUrl": "https://gin-xiii.web.app/support.html",
    "marketingUrl": "https://gin-xiii.web.app",
    "copyright": "2026 Apotheosis LLC",
    "description": """Gin XIII is the rummy-style card game our family has passed down for generations, now on your phone.

Every game is 13 hands, one for each card from Ace to King. In hand one Aces are wild, in hand two 2s are wild, all the way up to Kings, and Jokers are always wild. Draw a card, lay down books and runs, play on everyone else's, and be the first to go out. Lowest score after 13 hands wins.

PLAY TOGETHER, ANYWHERE
• Start a private table and invite your family with a link and your group's code
• Everyone plays from their own phone, in any state
• Scores add up automatically across all 13 hands
• Quick reactions like "Nice play!" and "Good game!"

PLAY THE COMPUTER
• Easy, Medium and Hard computer players
• Hard remembers what you pick up and guards its discards
• Tap "Why?" to see how the computer thinks

LEARN AS YOU GO
• Learn to play: a practice game with step-by-step lessons
• Coach shows your best move and warns before risky discards

CLIMB THE RANKINGS
• Ratings and ranks from Rookie to Legend
• Win–loss record, times out, double bubbles and best game

Sign in with Apple, Google or email. Free, no ads, no tracking. Gin XIII is for players 13 and older.""",
}


def token():
    now = int(time.time())
    return jwt.encode({"iss": os.environ["ASC_ISSUER_ID"], "iat": now, "exp": now + 900, "aud": "appstoreconnect-v1"},
                      KEY, algorithm="ES256", headers={"kid": os.environ["ASC_KEY_ID"], "typ": "JWT"})


def call(method, path, body=None):
    url = path if path.startswith("http") else API + path
    req = urllib.request.Request(url, method=method, data=json.dumps(body).encode() if body is not None else None,
                                 headers={"Authorization": "Bearer " + token(), "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req) as r:
            d = r.read()
            return r.status, (json.loads(d) if d else {})
    except urllib.error.HTTPError as e:
        return e.code, {"errors_raw": e.read().decode()[:1500]}


def step(label, method, path, body=None, ok=(200, 201, 204)):
    code, d = call(method, path, body)
    if code in ok:
        print(f"OK   {label}")
    else:
        print(f"FAIL {label}: {code} {d.get('errors_raw', '')}")
        problems.append(label)
    return code, d


# --- App: content rights (public-domain card art + open-license fonts) ---
step("content rights", "PATCH", f"/v1/apps/{APP_ID}", {"data": {"type": "apps", "id": APP_ID,
     "attributes": {"contentRightsDeclaration": "USES_THIRD_PARTY_CONTENT"}}})

# --- App info: category, name, subtitle, privacy URL, age rating ---
_, infos = call("GET", f"/v1/apps/{APP_ID}/appInfos")
info = None
for i in infos.get("data", []):
    st = i["attributes"].get("appStoreState") or i["attributes"].get("state")
    print("appInfo", i["id"], st)
    if st not in ("READY_FOR_SALE", "READY_FOR_DISTRIBUTION", "REPLACED_WITH_NEW_INFO"):
        info = i
info = info or (infos.get("data") or [None])[0]
if info:
    iid = info["id"]
    step("category Games > Card", "PATCH", f"/v1/appInfos/{iid}", {"data": {"type": "appInfos", "id": iid, "relationships": {
        "primaryCategory": {"data": {"type": "appCategories", "id": "GAMES"}},
        "primarySubcategoryOne": {"data": {"type": "appCategories", "id": "GAMES_CARD"}}}}})
    _, locs = call("GET", f"/v1/appInfos/{iid}/appInfoLocalizations")
    for l in locs.get("data", []):
        if l["attributes"]["locale"].startswith("en"):
            step(f"name/subtitle/privacy ({l['attributes']['locale']})", "PATCH", f"/v1/appInfoLocalizations/{l['id']}",
                 {"data": {"type": "appInfoLocalizations", "id": l["id"], "attributes": {
                     "name": TEXT["name"], "subtitle": TEXT["subtitle"], "privacyPolicyUrl": TEXT["privacyPolicyUrl"]}}})
    code, ar = call("GET", f"/v1/appInfos/{iid}/ageRatingDeclaration")
    if code == 200:
        arid = ar["data"]["id"]
        current = ar["data"]["attributes"]
        print("age rating fields:", ",".join(sorted(current.keys())))
        ENUMS = {"alcoholTobaccoOrDrugUseOrReferences", "contests", "gamblingSimulated", "horrorOrFearThemes",
                 "matureOrSuggestiveThemes", "medicalOrTreatmentInformation", "profanityOrCrudeHumor",
                 "sexualContentGraphicAndNudity", "sexualContentOrNudity", "violenceCartoonOrFantasy", "violenceRealistic",
                 "violenceRealisticProlongedGraphicOrSadistic", "gunsOrOtherWeapons"}
        SKIP = {"kidsAgeBand", "ageRatingOverride", "ageRatingOverrideV2", "koreaAgeRatingOverride", "developerAgeRatingInfoUrl",
                "gracRatingClassificationNumber"}
        want = {}
        for k, v in current.items():
            if k in SKIP: continue
            want[k] = "NONE" if k in ENUMS else False
        step("age rating (all none)", "PATCH", f"/v1/ageRatingDeclarations/{arid}",
             {"data": {"type": "ageRatingDeclarations", "id": arid, "attributes": want}})
    else:
        print("age rating read failed", code, ar)

# --- Version 1.0 ---
_, vers = call("GET", f"/v1/apps/{APP_ID}/appStoreVersions?filter[platform]=IOS&limit=10")
ver = None
for v in vers.get("data", []):
    st = v["attributes"].get("appStoreState") or v["attributes"].get("appVersionState")
    print("version", v["attributes"]["versionString"], st)
    if st in ("PREPARE_FOR_SUBMISSION", "DEVELOPER_REJECTED", "REJECTED", "METADATA_REJECTED"):
        ver = v
if not ver:
    code, d = step("create version 1.0", "POST", "/v1/appStoreVersions", {"data": {"type": "appStoreVersions",
        "attributes": {"platform": "IOS", "versionString": "1.0"},
        "relationships": {"app": {"data": {"type": "apps", "id": APP_ID}}}}})
    ver = d.get("data")
if not ver:
    sys.exit("no editable version")
vid = ver["id"]
step("copyright", "PATCH", f"/v1/appStoreVersions/{vid}", {"data": {"type": "appStoreVersions", "id": vid,
     "attributes": {"copyright": TEXT["copyright"]}}})

# Attach the newest processed build
code, builds = call("GET", f"/v1/builds?filter[app]={APP_ID}&filter[processingState]=VALID&sort=-uploadedDate&limit=1")
if builds.get("data"):
    b = builds["data"][0]
    print("newest build", b["attributes"]["version"])
    step(f"attach build {b['attributes']['version']}", "PATCH", f"/v1/appStoreVersions/{vid}/relationships/build",
         {"data": {"type": "builds", "id": b["id"]}})

_, vlocs = call("GET", f"/v1/appStoreVersions/{vid}/appStoreVersionLocalizations")
vloc = next((l for l in vlocs.get("data", []) if l["attributes"]["locale"].startswith("en")), None)
if not vloc:
    _, d = step("create en-US version text", "POST", "/v1/appStoreVersionLocalizations", {"data": {"type": "appStoreVersionLocalizations",
        "attributes": {"locale": "en-US"}, "relationships": {"appStoreVersion": {"data": {"type": "appStoreVersions", "id": vid}}}}})
    vloc = d.get("data")
lid = vloc["id"]
step("description/keywords/promo/support URL", "PATCH", f"/v1/appStoreVersionLocalizations/{lid}", {"data": {
    "type": "appStoreVersionLocalizations", "id": lid, "attributes": {k: TEXT[k] for k in
        ("description", "keywords", "promotionalText", "supportUrl", "marketingUrl")}}})

# --- Screenshots (6.9" iPhone) ---
_, sets = call("GET", f"/v1/appStoreVersionLocalizations/{lid}/appScreenshotSets")
sset = next((s for s in sets.get("data", []) if s["attributes"]["screenshotDisplayType"] == "APP_IPHONE_67"), None)
if not sset:
    _, d = step("create 6.9in screenshot set", "POST", "/v1/appScreenshotSets", {"data": {"type": "appScreenshotSets",
        "attributes": {"screenshotDisplayType": "APP_IPHONE_67"},
        "relationships": {"appStoreVersionLocalization": {"data": {"type": "appStoreVersionLocalizations", "id": lid}}}}})
    sset = d.get("data")
if sset:
    sid = sset["id"]
    _, old = call("GET", f"/v1/appScreenshotSets/{sid}/appScreenshots")
    for s in old.get("data", []):
        call("DELETE", f"/v1/appScreenshots/{s['id']}")
    ids = []
    for fn in sorted(os.listdir(SHOTS)):
        if not fn.endswith(".png"):
            continue
        data = open(os.path.join(SHOTS, fn), "rb").read()
        code, d = step(f"reserve {fn}", "POST", "/v1/appScreenshots", {"data": {"type": "appScreenshots",
            "attributes": {"fileName": fn, "fileSize": len(data)},
            "relationships": {"appScreenshotSet": {"data": {"type": "appScreenshotSets", "id": sid}}}}})
        if code != 201:
            continue
        shot = d["data"]
        for op in shot["attributes"]["uploadOperations"]:
            chunk = data[op["offset"]: op["offset"] + op["length"]]
            r = urllib.request.Request(op["url"], method=op["method"], data=chunk,
                                       headers={h["name"]: h["value"] for h in op.get("requestHeaders", [])})
            urllib.request.urlopen(r).read()
        step(f"commit {fn}", "PATCH", f"/v1/appScreenshots/{shot['id']}", {"data": {"type": "appScreenshots", "id": shot["id"],
             "attributes": {"uploaded": True, "sourceFileChecksum": hashlib.md5(data).hexdigest()}}})
        ids.append(shot["id"])
    if ids:
        step("screenshot order", "PATCH", f"/v1/appScreenshotSets/{sid}/relationships/appScreenshots",
             {"data": [{"type": "appScreenshots", "id": i} for i in ids]})

# --- Price: free ---
code, pp = call("GET", f"/v1/apps/{APP_ID}/appPricePoints?filter[territory]=USA&limit=200")
free = next((p for p in pp.get("data", []) if float(p["attributes"].get("customerPrice", "1")) == 0.0), None)
if free:
    step("price: free", "POST", "/v1/appPriceSchedules", {
        "data": {"type": "appPriceSchedules", "relationships": {
            "app": {"data": {"type": "apps", "id": APP_ID}},
            "baseTerritory": {"data": {"type": "territories", "id": "USA"}},
            "manualPrices": {"data": [{"type": "appPrices", "id": "${p0}"}]}}},
        "included": [{"type": "appPrices", "id": "${p0}", "attributes": {"startDate": None},
                      "relationships": {"appPricePoint": {"data": {"type": "appPricePoints", "id": free["id"]}}}}]})
else:
    print("price points read failed", code, str(pp)[:300])
    problems.append("price")

print("PROBLEMS:", problems or "none")
print("LISTING_DONE")
