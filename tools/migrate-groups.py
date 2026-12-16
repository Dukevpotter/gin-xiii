#!/usr/bin/env python3
"""One-time move to family groups (run in Cloud Shell: needs gcloud signed in as the project owner).
Creates groups/<old family code> named "Potter family", owned by Duke, with everyone who joined with the old code,
and tags every existing table with that group. Safe to re-run. Pass DRY=1 to only print."""
import json, os, subprocess, urllib.error, urllib.request, urllib.parse
P = "gin-xiii"
TOKEN = subprocess.check_output(["gcloud", "auth", "print-access-token"]).decode().strip()
BASE = f"https://firestore.googleapis.com/v1/projects/{P}/databases/(default)/documents"
DRY = os.environ.get("DRY") == "1"
def req(method, url, body=None):
    r = urllib.request.Request(url, method=method, data=json.dumps(body).encode() if body is not None else None,
        headers={"Authorization": "Bearer " + TOKEN, "Content-Type": "application/json", "x-goog-user-project": P})
    with urllib.request.urlopen(r) as x:
        d = x.read(); return json.loads(d) if d else {}
def val(v):
    if v is None: return None
    k, x = next(iter(v.items()))
    if k == "stringValue": return x
    if k in ("integerValue",): return int(x)
    if k == "doubleValue": return x
    if k == "booleanValue": return x
    if k == "arrayValue": return [val(i) for i in x.get("values", [])]
    if k == "mapValue": return {a: val(b) for a, b in x.get("fields", {}).items()}
    return x
def enc(x):
    if isinstance(x, bool): return {"booleanValue": x}
    if isinstance(x, int): return {"integerValue": str(x)}
    if isinstance(x, str): return {"stringValue": x}
    if isinstance(x, list): return {"arrayValue": {"values": [enc(i) for i in x]}}
    if isinstance(x, dict): return {"mapValue": {"fields": {k: enc(v) for k, v in x.items()}}}
    raise TypeError(x)
def listall(coll):
    out, tok = [], None
    while True:
        u = f"{BASE}/{coll}?pageSize=300" + (f"&pageToken={tok}" if tok else "")
        d = req("GET", u); out += d.get("documents", []); tok = d.get("nextPageToken")
        if not tok: return out

code = val(req("GET", f"{BASE}/config/secret")["fields"]["code"]).upper()
print("old family code:", code)
members = listall("members")
uids = [m["name"].split("/")[-1] for m in members]
names = {m["name"].split("/")[-1]: (val(m.get("fields", {}).get("name")) or "Player")[:20] for m in members}
look = req("POST", f"https://identitytoolkit.googleapis.com/v1/projects/{P}/accounts:lookup", {"email": ["duke.v.potter@gmail.com"]})
duke = look["users"][0]["localId"]
if duke not in uids: uids.insert(0, duke); names[duke] = names.get(duke, "Duke")
print(f"members: {len(uids)} ->", ", ".join(names[u] for u in uids))
if len(uids) > 12: print("NOTE: more than 12 people; nobody new can join until some leave.")
group = {"code": code, "name": "Potter family", "ownerId": duke, "members": uids, "names": names, "created": 1764547200000}
existing = None
try: existing = req("GET", f"{BASE}/groups/{code}")
except urllib.error.HTTPError as e:
    if e.code != 404: raise
if existing:
    print("group already exists with", len(val(existing["fields"]["members"])), "members; adding anyone missing")
    cur = val(existing["fields"]["members"]); cn = val(existing["fields"].get("names", {"mapValue": {}})) or {}
    for u in uids:
        if u not in cur: cur.append(u); cn[u] = names[u]
    group = {"code": code, "name": val(existing["fields"]["name"]), "ownerId": val(existing["fields"]["ownerId"]), "members": cur, "names": cn, "created": val(existing["fields"]["created"])}
if not DRY:
    req("PATCH", f"{BASE}/groups/{code}", {"fields": {k: enc(v) for k, v in group.items()}})
    print("group saved")
games = listall("games"); tagged = 0
for g in games:
    f = g.get("fields", {})
    if "group" in f: continue
    tagged += 1
    if not DRY:
        req("PATCH", f"https://firestore.googleapis.com/v1/{g['name']}?updateMask.fieldPaths=group&updateMask.fieldPaths=groupName",
            {"fields": {"group": enc(code), "groupName": enc(group["name"])}})
print(f"tables tagged with the group: {tagged} of {len(games)}")
print("MIGRATION_DONE" + (" (dry run)" if DRY else ""))
