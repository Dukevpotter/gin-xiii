#!/usr/bin/env python3
"""Turns off China mainland availability, then submits the drafted App Store review submission.
Env: ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_PATH; SUBMIT=1 to actually submit."""
import json, os, sys, time, urllib.error, urllib.request
import jwt
APP_ID = "6841500762"; API = "https://api.appstoreconnect.apple.com"
KEY = open(os.environ["ASC_KEY_PATH"]).read()
def token():
    n = int(time.time())
    return jwt.encode({"iss": os.environ["ASC_ISSUER_ID"], "iat": n, "exp": n + 900, "aud": "appstoreconnect-v1"}, KEY,
                      algorithm="ES256", headers={"kid": os.environ["ASC_KEY_ID"], "typ": "JWT"})
def call(m, p, b=None):
    r = urllib.request.Request(p if p.startswith("http") else API + p, method=m, data=json.dumps(b).encode() if b is not None else None,
                               headers={"Authorization": "Bearer " + token(), "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(r) as x:
            d = x.read(); return x.status, (json.loads(d) if d else {})
    except urllib.error.HTTPError as e:
        return e.code, {"err": e.read().decode()[:1500]}

# 1. China mainland off
code, av = call("GET", f"/v1/apps/{APP_ID}/appAvailabilityV2")
print("availability", code, str(av.get("err", ""))[:120].replace("\n"," "))
if code == 404:
    terrs, url = [], "/v1/territories?limit=200"
    while url:
        c, t = call("GET", url); terrs += [x["id"] for x in t.get("data", [])]; url = t.get("links", {}).get("next")
    print("territories:", len(terrs))
    c, d = call("POST", "/v2/appAvailabilities", {
        "data": {"type": "appAvailabilities", "attributes": {"availableInNewTerritories": False},
                 "relationships": {"app": {"data": {"type": "apps", "id": APP_ID}},
                                   "territoryAvailabilities": {"data": [{"type": "territoryAvailabilities", "id": "${t%d}" % i} for i in range(len(terrs))]}}},
        "included": [{"type": "territoryAvailabilities", "id": "${t%d}" % i, "attributes": {"available": t != "CHN"},
                      "relationships": {"territory": {"data": {"type": "territories", "id": t}}}} for i, t in enumerate(terrs)]})
    print("availability created:", c, d.get("err", "")[:600])
elif code == 200:
    avid = av["data"]["id"]
    url = f"/v2/appAvailabilities/{avid}/territoryAvailabilities?limit=200&include=territory"
    found = False
    while url:
        c, ta = call("GET", url)
        for t in ta.get("data", []):
            terr = t["relationships"]["territory"]["data"]["id"]
            if terr == "CHN":
                found = True
                print("CHN available:", t["attributes"].get("available"))
                if t["attributes"].get("available"):
                    c2, d2 = call("PATCH", f"/v1/territoryAvailabilities/{t['id']}", {"data": {"type": "territoryAvailabilities", "id": t["id"], "attributes": {"available": False}}})
                    print("CHN off:", c2, d2.get("err", "")[:400])
        url = ta.get("links", {}).get("next")
    print("CHN found:", found)

# Version status
c, vs = call("GET", f"/v1/apps/{APP_ID}/appStoreVersions?filter[platform]=IOS&limit=5")
for v in vs.get("data", []):
    print("version", v["attributes"]["versionString"], v["attributes"].get("appStoreState"), v["attributes"].get("appVersionState"))

# 2. Submit the draft review submission
c, subs = call("GET", f"/v1/reviewSubmissions?filter[app]={APP_ID}&filter[platform]=IOS&limit=10")
for s in subs.get("data", []):
    print("submission", s["id"], s["attributes"].get("state"))
# Release an approved version waiting on us
if os.environ.get("RELEASE") == "1":
    for v in vs.get("data", []):
        if v["attributes"].get("appStoreState") == "PENDING_DEVELOPER_RELEASE":
            c, d = call("POST", "/v1/appStoreVersionReleaseRequests", {"data": {"type": "appStoreVersionReleaseRequests",
                "relationships": {"appStoreVersion": {"data": {"type": "appStoreVersions", "id": v["id"]}}}}})
            print("RELEASE", v["attributes"]["versionString"], c, d.get("err", "")[:400])
    sys.exit(0)

# Pull a waiting submission back so a newer build can go in its place
if os.environ.get("CANCEL") == "1":
    for s in subs.get("data", []):
        if s["attributes"].get("state") in ("WAITING_FOR_REVIEW", "READY_FOR_REVIEW"):
            c, d = call("PATCH", f"/v1/reviewSubmissions/{s['id']}", {"data": {"type": "reviewSubmissions", "id": s["id"], "attributes": {"canceled": True}}})
            print("CANCEL", s["id"], c, d.get("err", "")[:400])
    for i in range(30):
        time.sleep(20)
        c, vs = call("GET", f"/v1/apps/{APP_ID}/appStoreVersions?limit=5")
        st = [v["attributes"].get("appStoreState") for v in vs.get("data", [])]
        print("states", st)
        if "DEVELOPER_REJECTED" in st or "PREPARE_FOR_SUBMISSION" in st: break
    c, subs = call("GET", f"/v1/reviewSubmissions?filter[app]={APP_ID}&filter[platform]=IOS&limit=10")

# Make sure the editable version has the newest processed build
ver = next((v for v in vs.get("data", []) if (v["attributes"].get("appStoreState") in ("PREPARE_FOR_SUBMISSION", "DEVELOPER_REJECTED", "REJECTED"))), None)
NEWV = os.environ.get("NEW_VERSION", "").strip()
if not ver and NEWV:
    c, d = call("POST", "/v1/appStoreVersions", {"data": {"type": "appStoreVersions", "attributes": {"platform": "IOS", "versionString": NEWV, "releaseType": "MANUAL"},
        "relationships": {"app": {"data": {"type": "apps", "id": APP_ID}}}}})
    print("create version", NEWV, c, d.get("err", "")[:400]); ver = d.get("data")
if ver and NEWV:
    for i in range(40):  # wait up to ~20 min for Apple to finish processing the build
        c, b = call("GET", f"/v1/builds?filter[app]={APP_ID}&filter[preReleaseVersion.version]={NEWV}&filter[processingState]=VALID&sort=-uploadedDate&limit=1")
        if b.get("data"): break
        print("waiting for build", NEWV, "to finish processing..."); time.sleep(30)
    wn = os.environ.get("WHATS_NEW", "").strip()
    if wn:
        c, ls = call("GET", f"/v1/appStoreVersions/{ver['id']}/appStoreVersionLocalizations")
        for l in ls.get("data", []):
            c2, d2 = call("PATCH", f"/v1/appStoreVersionLocalizations/{l['id']}", {"data": {"type": "appStoreVersionLocalizations", "id": l["id"], "attributes": {"whatsNew": wn}}})
            print("what's new", l["attributes"]["locale"], c2, d2.get("err", "")[:300])
if ver:
    q = f"&filter[preReleaseVersion.version]={NEWV}" if NEWV else ""
    c, b = call("GET", f"/v1/builds?filter[app]={APP_ID}&filter[processingState]=VALID{q}&sort=-uploadedDate&limit=1")
    if b.get("data"):
        bd = b["data"][0]
        c2, d2 = call("PATCH", f"/v1/appStoreVersions/{ver['id']}/relationships/build", {"data": {"type": "builds", "id": bd["id"]}})
        print("attach build", bd["attributes"]["version"], c2, d2.get("err", "")[:300])
draft = next((s for s in subs.get("data", []) if s["attributes"].get("state") in ("READY_FOR_REVIEW",)), None)
if not draft and ver and os.environ.get("SUBMIT") == "1":
    c, d = call("POST", "/v1/reviewSubmissions", {"data": {"type": "reviewSubmissions", "attributes": {"platform": "IOS"},
        "relationships": {"app": {"data": {"type": "apps", "id": APP_ID}}}}})
    print("new submission", c, d.get("err", "")[:400])
    if c == 201:
        draft = d["data"]
        c, d = call("POST", "/v1/reviewSubmissionItems", {"data": {"type": "reviewSubmissionItems",
            "relationships": {"reviewSubmission": {"data": {"type": "reviewSubmissions", "id": draft["id"]}},
                              "appStoreVersion": {"data": {"type": "appStoreVersions", "id": ver["id"]}}}}})
        print("add version to submission", c, d.get("err", "")[:600])
if not draft:
    sys.exit("no ready submission found")
if os.environ.get("SUBMIT") == "1":
    c, d = call("PATCH", f"/v1/reviewSubmissions/{draft['id']}", {"data": {"type": "reviewSubmissions", "id": draft["id"], "attributes": {"submitted": True}}})
    print("SUBMIT", c, d.get("err", "")[:1500] or d.get("data", {}).get("attributes", {}).get("state"))
