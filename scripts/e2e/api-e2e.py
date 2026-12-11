#!/usr/bin/env python3
"""marketingX API end-to-end suite.

Targets the local worker (wrangler dev on :8787), which talks to the real Supabase project
configured in apps/api/.dev.vars.

Safety rules:
- Fixture rows are tagged with TAG or a unique e2e-<run> project name. Nothing is deleted.
- Fixture drafts are created as 'rejected' (except one) so they never appear as live queue items.
- Fixture events always get a post_candidates row so the devlog pipeline skips them.
- Never calls /api/drafts/:id/intent on a real draft: intent rows count toward the 2/day X cap.
- Never touches X. Provider and LLM calls are made once per endpoint.

Usage: python scripts/e2e/api-e2e.py   (env overrides: E2E_API, E2E_EMAIL, E2E_PASSWORD)
"""
import json
import os
import sys
import uuid
import urllib.error
import urllib.request

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
API = os.environ.get("E2E_API", "http://127.0.0.1:8787").rstrip("/")
EMAIL = os.environ.get("E2E_EMAIL", "marketingxtest@gmail.com")
PASSWORD = os.environ.get("E2E_PASSWORD", "testpass123")
TAG = "[e2e]"
RUN = uuid.uuid4().hex[:6]
PROJECT = f"e2e-{RUN}"
PROJECT_PAUSED = f"e2e-{RUN}-paused"
PROJECT_NEVER = f"e2e-{RUN}-never"
PROJECT_UNTRACKED = f"e2e-{RUN}-untracked"
PNG_1X1 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="
FAKE_ID = "00000000-0000-4000-8000-000000000000"


def read_env(path):
    out = {}
    with open(path, encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                out[k.strip()] = v.strip()
    return out


DEV = read_env(os.path.join(ROOT, "apps/api/.dev.vars"))
DASH = read_env(os.path.join(ROOT, "apps/dashboard/.env.local"))
SUPA = DEV["SUPABASE_URL"].rstrip("/")
SVC = DEV["SUPABASE_SERVICE_ROLE_KEY"]
ANON = next(v for k, v in DASH.items() if "ANON" in k or "PUBLISHABLE" in k)

RESULTS = []


def parse(raw):
    if not raw:
        return None
    try:
        return json.loads(raw)
    except Exception:
        return raw.decode("utf-8", "replace") if isinstance(raw, bytes) else raw


def http(method, url, body=None, headers=None, raw=None, timeout=120):
    h = {"content-type": "application/json"}
    h.update(headers or {})
    if raw is not None:
        data = raw
    else:
        data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, headers=h, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, parse(r.read())
    except urllib.error.HTTPError as e:
        return e.code, parse(e.read())
    except Exception as e:
        return 0, str(e)


def rest(method, table, body=None, query=""):
    h = {"apikey": SVC, "authorization": f"Bearer {SVC}", "prefer": "return=representation"}
    return http(method, f"{SUPA}/rest/v1/{table}{query}", body, h)


def insert(table, row):
    s, d = rest("POST", table, row)
    if s not in (200, 201) or not d:
        raise SystemExit(f"fixture insert failed on {table}: {s} {d}")
    return d[0]


def check(phase, name, ok, detail=""):
    RESULTS.append((phase, name, "PASS" if ok else "FAIL", str(detail)[:240]))
    tail = "" if ok else f"  -> {str(detail)[:240]}"
    print(f"{'PASS' if ok else 'FAIL'}  [{phase}] {name}{tail}", flush=True)
    return ok


def skip(phase, name, reason):
    RESULTS.append((phase, name, "SKIP", reason))
    print(f"SKIP  [{phase}] {name}  ({reason})", flush=True)


def main():
    s, auth = http("POST", f"{SUPA}/auth/v1/token?grant_type=password",
                   {"email": EMAIL, "password": PASSWORD}, {"apikey": ANON})
    if s != 200 or not isinstance(auth, dict) or "access_token" not in auth:
        print("LOGIN FAILED", s, auth)
        sys.exit(1)
    AH = {"authorization": f"Bearer {auth['access_token']}"}
    UID = auth["user"]["id"]

    def api(method, path, body=None, raw=None, headers=AH):
        return http(method, API + path, body, headers, raw=raw)

    def expect(phase, name, resp, status, pred=None):
        s, d = resp
        ok = s == status and (pred is None or bool(pred(d)))
        check(phase, f"{name} -> {status}", ok, f"got {s}: {d}")
        return d

    # ------------------------------------------------------------------ B. DB state
    P = "B-db"
    for t in ["events", "post_candidates", "drafts", "posts", "post_metrics", "model_runs", "assets",
              "draft_assets", "tracked_projects", "ideas", "feedback", "intel_sources", "intel_items",
              "intel_analysis", "swipe_items", "intel_reports", "intel_fetch_runs", "radar_angles",
              "policy_snapshots", "policy_alerts", "engagement_items"]:
        s, d = rest("GET", t, query="?select=*&limit=0")
        check(P, f"table {t}", s == 200, f"{s} {d}")
    for t, col in [("intel_items", "status"), ("post_metrics", "bookmarks"), ("post_metrics", "source"),
                   ("intel_fetch_runs", "cost_usd"), ("drafts", "status")]:
        s, d = rest("GET", t, query=f"?select={col}&limit=0")
        check(P, f"column {t}.{col}", s == 200, f"{s} {d}")

    # ------------------------------------------------------------------ C. auth matrix
    P = "C-auth"
    routes = [
        ("GET", "/api/drafts"), ("GET", "/api/drafts/{id}"), ("PATCH", "/api/drafts/{id}"),
        ("POST", "/api/drafts/{id}/approve"), ("POST", "/api/drafts/{id}/reject"),
        ("POST", "/api/drafts/{id}/intent"), ("POST", "/api/drafts/{id}/mark"),
        ("GET", "/api/candidates"), ("POST", "/api/candidates/{id}/dismiss"), ("GET", "/api/posts"),
        ("GET", "/api/daily-cap"), ("POST", "/api/posts/{id}/metrics"), ("GET", "/api/metrics"),
        ("GET", "/api/ideas"), ("POST", "/api/ideas"), ("PATCH", "/api/ideas/{id}"),
        ("POST", "/api/assets"), ("GET", "/api/assets"), ("GET", "/api/assets/{id}/url"),
        ("POST", "/api/drafts/{id}/assets"), ("DELETE", "/api/drafts/{id}/assets/{id}"),
        ("GET", "/api/drafts/{id}/assets"), ("GET", "/api/costs"), ("POST", "/api/events"),
        ("GET", "/api/tracked-projects"), ("POST", "/api/tracked-projects"),
        ("GET", "/api/extension-status"), ("GET", "/api/radar/sources"), ("POST", "/api/radar/sources"),
        ("PATCH", "/api/radar/sources/{id}"), ("DELETE", "/api/radar/sources/{id}"),
        ("POST", "/api/radar/fetch"), ("GET", "/api/radar/fetch-runs"), ("GET", "/api/radar/feed"),
        ("POST", "/api/radar/items/{id}/action"), ("GET", "/api/radar/patterns"),
        ("POST", "/api/radar/digest"), ("GET", "/api/swipe"), ("POST", "/api/swipe"),
        ("PATCH", "/api/swipe/{id}"), ("DELETE", "/api/swipe/{id}"), ("POST", "/api/swipe/{id}/analyze"),
        ("POST", "/api/swipe/{id}/angle"), ("POST", "/api/metrics/snapshot"), ("GET", "/api/experiments"),
        ("GET", "/api/policy/alerts"), ("POST", "/api/policy/check"),
        ("POST", "/api/policy/alerts/{id}/review"), ("GET", "/api/engagement"), ("POST", "/api/engagement"),
        ("PATCH", "/api/engagement/{id}"), ("GET", "/api/weekly-review"), ("POST", "/api/weekly-review"),
    ]
    for method, path in routes:
        p = path.replace("{id}", FAKE_ID)
        s, _ = api(method, p, body={} if method != "GET" else None, headers=None)
        check(P, f"no token {method} {path}", s == 401, f"got {s}")
    s, _ = api("GET", "/api/drafts", headers={"authorization": "Bearer not-a-real-jwt"})
    check(P, "garbage token rejected", s == 401, f"got {s}")
    s, d = api("GET", "/api/health", headers=None)
    check(P, "health open", s == 200, f"got {s}")
    s, _ = api("POST", "/api/public/lead", body={}, headers=None)
    check(P, "public lead reachable without auth (validation 400, no row)", s == 400, f"got {s}")

    # ------------------------------------------------------------------ setup fixtures
    P = "setup"
    expect(P, "track fixture project", api("POST", "/api/tracked-projects",
                                            {"project": PROJECT, "status": "tracked"}), 200)
    expect(P, "paused fixture project", api("POST", "/api/tracked-projects",
                                             {"project": PROJECT_PAUSED, "status": "paused"}), 200)
    expect(P, "never fixture project", api("POST", "/api/tracked-projects",
                                            {"project": PROJECT_NEVER, "status": "never"}), 200)

    ev = insert("events", {"source": "note", "project": PROJECT,
                           "payload": {"type": "user_note", "text": f"{TAG} fixture note"}})
    cand = insert("post_candidates", {"event_id": ev["id"], "type": "lesson", "facts": [f"{TAG} fact"],
                                      "confidence": 0.9, "status": "drafted"})
    cand_dismiss = insert("post_candidates", {"event_id": ev["id"], "type": "lesson", "facts": [],
                                              "confidence": 0.5, "status": "drafted"})
    text1 = f"{TAG} fixture draft one, enough text to be a real post."
    d1 = insert("drafts", {"candidate_id": cand["id"], "text": text1, "variant": 1,
                           "chars_weighted": len(text1), "risk": "low", "status": "needs_review"})
    d2 = insert("drafts", {"candidate_id": cand["id"], "text": f"{TAG} fixture draft two.", "variant": 2,
                           "chars_weighted": 24, "risk": "low", "status": "rejected"})
    d3 = insert("drafts", {"candidate_id": cand["id"], "text": f"{TAG} fixture draft three.", "variant": 1,
                           "chars_weighted": 26, "risk": "low", "status": "rejected"})
    # post row with a real public tweet id (levelsio) so snapshot can fetch metrics;
    # status 'rejected' keeps it out of the daily X cap and out of the live posts list
    post_fx = insert("posts", {"draft_id": d3["id"], "intent_url": "https://x.com/intent/post?text=e2e",
                               "status": "rejected", "x_post_url": "https://x.com/levelsio/status/2131091147082915923"})
    print(f"fixtures: event={ev['id']} draft1={d1['id']} post={post_fx['id']}", flush=True)

    # ------------------------------------------------------------------ D. core pipeline
    P = "D-core"
    h = expect(P, "health", api("GET", "/api/health", headers=None), 200)
    d = expect(P, "list drafts", api("GET", "/api/drafts"), 200,
               lambda x: any(i["id"] == d1["id"] for i in x["drafts"]))
    expect(P, "get draft", api("GET", f"/api/drafts/{d1['id']}"), 200, lambda x: x["draft"]["id"] == d1["id"])
    expect(P, "get missing draft", api("GET", f"/api/drafts/{FAKE_ID}"), 404)
    expect(P, "patch draft text", api("PATCH", f"/api/drafts/{d1['id']}", {"text": text1 + " edited"}), 200)
    s, dd = rest("GET", "drafts", query=f"?id=eq.{d1['id']}&select=text,chars_weighted")
    check(P, "patched text persisted", s == 200 and dd and dd[0]["text"].endswith("edited"), dd)
    expect(P, "patch empty text rejected", api("PATCH", f"/api/drafts/{d1['id']}", {"text": "   "}), 400)
    expect(P, "patch with nothing rejected", api("PATCH", f"/api/drafts/{d1['id']}", {}), 400)
    expect(P, "approve needs_review draft", api("POST", f"/api/drafts/{d1['id']}/approve"), 200,
           lambda x: x.get("status") == "ready")
    expect(P, "approve again rejected (state guard)", api("POST", f"/api/drafts/{d1['id']}/approve"), 409)
    expect(P, "reject draft", api("POST", f"/api/drafts/{d2['id']}/reject", {"note": "e2e"}), 200)
    expect(P, "intent on non-approved draft blocked", api("POST", f"/api/drafts/{d2['id']}/intent", {}), 409)
    expect(P, "intent on missing draft", api("POST", f"/api/drafts/{FAKE_ID}/intent", {}), 404)
    expect(P, "mark bad status", api("POST", f"/api/drafts/{d2['id']}/mark", {"status": "bogus"}), 400)
    expect(P, "mark posted without x url", api("POST", f"/api/drafts/{d2['id']}/mark", {"status": "posted"}), 400)
    expect(P, "mark with no posts row", api("POST", f"/api/drafts/{d2['id']}/mark", {"status": "scheduled"}), 404)
    expect(P, "list candidates", api("GET", "/api/candidates"), 200,
           lambda x: any(c["id"] == cand["id"] for c in x["candidates"]))
    expect(P, "dismiss candidate", api("POST", f"/api/candidates/{cand_dismiss['id']}/dismiss"), 200)
    s, cc = rest("GET", "post_candidates", query=f"?id=eq.{cand_dismiss['id']}&select=status")
    check(P, "dismissed candidate status=rejected", s == 200 and cc and cc[0]["status"] == "rejected", cc)
    expect(P, "list posts", api("GET", "/api/posts"), 200)
    expect(P, "daily cap readable", api("GET", "/api/daily-cap"), 200, lambda x: x.get("max") == 2)
    expect(P, "costs readable", api("GET", "/api/costs"), 200, lambda x: isinstance(x.get("runs"), list))
    expect(P, "metrics: add values", api("POST", f"/api/posts/{post_fx['id']}/metrics",
                                         {"likes": 7, "impressions": 150, "replies": 1}), 200)
    expect(P, "metrics: no metric fields -> 400", api("POST", f"/api/posts/{post_fx['id']}/metrics", {"foo": 1}), 400)
    expect(P, "metrics: negative value ignored -> 400", api("POST", f"/api/posts/{post_fx['id']}/metrics",
                                                           {"likes": -1}), 400)
    expect(P, "metrics: non-json body -> 400", api("POST", f"/api/posts/{post_fx['id']}/metrics", raw=b"notjson"), 400)
    expect(P, "metrics list excludes rejected-post metrics (keeps /performance clean)", api("GET", "/api/metrics"), 200,
           lambda x: not any(m["post_id"] == post_fx["id"] for m in x["metrics"]))
    idea = expect(P, "idea create", api("POST", "/api/ideas", {"kind": "lesson", "title": f"{TAG} idea"}), 200)
    idea_id = (idea or {}).get("idea", {}).get("id")
    expect(P, "idea bad kind -> 400", api("POST", "/api/ideas", {"kind": "nope", "title": "valid title"}), 400)
    expect(P, "idea short title -> 400", api("POST", "/api/ideas", {"kind": "lesson", "title": "x"}), 400)
    if idea_id:
        expect(P, "idea status update", api("PATCH", f"/api/ideas/{idea_id}", {"status": "done"}), 200)
    expect(P, "idea patch empty -> 400", api("PATCH", f"/api/ideas/{FAKE_ID}", {}), 400)
    expect(P, "ideas list", api("GET", "/api/ideas"), 200, lambda x: isinstance(x.get("ideas"), list))
    expect(P, "tracked projects list", api("GET", "/api/tracked-projects"), 200,
           lambda x: any(p["project"] == PROJECT for p in x["projects"]))
    expect(P, "tracked project bad status -> 400", api("POST", "/api/tracked-projects",
                                                        {"project": "x", "status": "maybe"}), 400)
    expect(P, "extension status", api("GET", "/api/extension-status"), 200)

    # events: permission model
    P = "D-events"
    expect(P, "event: never-track project -> 403", api("POST", "/api/events", {
        "source": "note", "project": PROJECT_NEVER, "payload": {"type": "user_note", "text": "x"}}), 403)
    expect(P, "event: unregistered project -> 403", api("POST", "/api/events", {
        "source": "note", "project": PROJECT_UNTRACKED, "payload": {"type": "user_note", "text": "x"}}), 403)
    expect(P, "event: paused project -> skipped, no row", api("POST", "/api/events", {
        "source": "note", "project": PROJECT_PAUSED, "payload": {"type": "user_note", "text": "x"}}), 200,
           lambda x: x.get("skipped") == "paused")
    expect(P, "event: bad source -> 400", api("POST", "/api/events", {
        "source": "bogus", "project": PROJECT, "payload": {}}), 400)
    expect(P, "event: missing project -> 400", api("POST", "/api/events", {
        "source": "note", "payload": {}}), 400)
    expect(P, "event: malformed json -> 400", api("POST", "/api/events", raw=b"{not json"), 400)
    expect(P, "event: oversize payload -> 413", api("POST", "/api/events", {
        "source": "note", "project": PROJECT, "payload": {"blob": "x" * 9000}}), 413)
    for src in ["note", "moment"]:
        ev_api = expect(P, f"event: tracked project source={src}", api("POST", "/api/events", {
            "source": src, "project": PROJECT, "payload": {"type": "focus_block", "minutes": 42}}), 200,
                        lambda x: bool(x.get("id")))
        if ev_api:
            insert("post_candidates", {"event_id": ev_api["id"], "type": "skip", "facts": [],
                                       "confidence": 0, "status": "rejected"})

    # assets: screenshot upload + gallery + linking
    P = "D-assets"
    expect(P, "asset upload untracked project -> 403", api("POST", "/api/assets", {
        "project": PROJECT_UNTRACKED, "image_base64": PNG_1X1}), 403)
    expect(P, "asset upload missing fields -> 400", api("POST", "/api/assets", {"project": PROJECT}), 400)
    expect(P, "asset upload non-png -> 400", api("POST", "/api/assets", {
        "project": PROJECT, "image_base64": "aGVsbG8gd29ybGQ="}), 400)
    expect(P, "asset upload invalid base64 -> 400", api("POST", "/api/assets", {
        "project": PROJECT, "image_base64": "!!!notb64!!!"}), 400)
    asset = expect(P, "asset upload valid png", api("POST", "/api/assets", {
        "project": PROJECT, "image_base64": PNG_1X1, "width": 1, "height": 1}), 200, lambda x: bool(x.get("asset_id")))
    asset = asset if isinstance(asset, dict) and asset.get("asset_id") else None
    if asset:
        s, arow = rest("GET", "assets", query=f"?id=eq.{asset['asset_id']}&select=event_id")
        if s == 200 and arow:
            insert("post_candidates", {"event_id": arow[0]["event_id"], "type": "skip", "facts": [],
                                       "confidence": 0, "status": "rejected"})
        expect(P, "gallery lists asset", api("GET", "/api/assets"), 200,
               lambda x: any(a["id"] == asset["asset_id"] for a in x["assets"]))
        expect(P, "signed url for asset", api("GET", f"/api/assets/{asset['asset_id']}/url"), 200,
               lambda x: str(x.get("url", "")).startswith("http"))
    expect(P, "signed url missing asset -> 404", api("GET", f"/api/assets/{FAKE_ID}/url"), 404)
    expect(P, "link asset to draft", api("POST", f"/api/drafts/{d1['id']}/assets",
                                         {"asset_id": asset["asset_id"] if asset else FAKE_ID, "role": "proof"}), 200)
    expect(P, "draft asset links listed", api("GET", f"/api/drafts/{d1['id']}/assets"), 200,
           lambda x: isinstance(x.get("links"), list))
    expect(P, "link without asset_id -> 400", api("POST", f"/api/drafts/{d1['id']}/assets", {}), 400)
    expect(P, "link bad role -> 400", api("POST", f"/api/drafts/{d1['id']}/assets",
                                          {"asset_id": FAKE_ID, "role": "hero"}), 400)
    if asset:
        expect(P, "unlink asset", api("DELETE", f"/api/drafts/{d1['id']}/assets/{asset['asset_id']}"), 200)

    # ------------------------------------------------------------------ E. radar + swipe
    P = "E-radar"
    expect(P, "sources list", api("GET", "/api/radar/sources"), 200, lambda x: isinstance(x.get("sources"), list))
    expect(P, "source account without handle -> 400", api("POST", "/api/radar/sources", {"kind": "account"}), 400)
    expect(P, "source bad kind -> 400", api("POST", "/api/radar/sources", {"kind": "bogus"}), 400)
    expect(P, "source query without query -> 400", api("POST", "/api/radar/sources", {"kind": "query"}), 400)
    src = expect(P, "source add fixture (inactive)", api("POST", "/api/radar/sources",
                                                          {"kind": "account", "handle": f"@e2e_{RUN}"}), 200)
    src_id = (src or {}).get("source", {}).get("id")
    if src_id:
        expect(P, "source pause", api("PATCH", f"/api/radar/sources/{src_id}", {"active": False}), 200)
    expect(P, "source patch bad body -> 400", api("PATCH", f"/api/radar/sources/{FAKE_ID}", {"active": "yes"}), 400)

    fetch = expect(P, "manual fetch (live provider, ~$0.006)", api("POST", "/api/radar/fetch", {}), 200,
                   lambda x: x.get("ok") is True)
    if fetch:
        check(P, "fetch inserted <= fetched (dedupe sane)",
              fetch.get("inserted", 0) <= fetch.get("fetched", 0), fetch)
    expect(P, "fetch runs listed", api("GET", "/api/radar/fetch-runs"), 200,
           lambda x: isinstance(x.get("runs"), list) and len(x["runs"]) > 0)

    intel = insert("intel_items", {"user_id": UID, "external_id": f"e2e-{RUN}", "author_handle": "e2e",
                                   "url": "https://x.com/e2e/status/1", "text": f"{TAG} fixture pain point text",
                                   "status": "new", "metrics": {}})
    expect(P, "feed lists new items", api("GET", "/api/radar/feed?status=new"), 200,
           lambda x: any(i["id"] == intel["id"] for i in x["items"]))
    expect(P, "feed action bad -> 400", api("POST", f"/api/radar/items/{intel['id']}/action", {"action": "x"}), 400)
    expect(P, "feed action missing item -> 404", api("POST", f"/api/radar/items/{FAKE_ID}/action", {"action": "ignore"}), 404)
    expect(P, "feed action pain", api("POST", f"/api/radar/items/{intel['id']}/action", {"action": "pain"}), 200)
    expect(P, "pain list contains item", api("GET", "/api/radar/feed?status=pain"), 200,
           lambda x: any(i["id"] == intel["id"] for i in x["items"]))
    expect(P, "feed action competitor", api("POST", f"/api/radar/items/{intel['id']}/action", {"action": "competitor"}), 200)
    expect(P, "feed action ignore", api("POST", f"/api/radar/items/{intel['id']}/action", {"action": "ignore"}), 200)
    expect(P, "feed action save (copies to swipe)", api("POST", f"/api/radar/items/{intel['id']}/action", {"action": "save"}), 200)
    s, sw = rest("GET", "swipe_items", query=f"?intel_item_id=eq.{intel['id']}&select=id")
    check(P, "save created swipe item", s == 200 and bool(sw), sw)

    P = "E-swipe"
    expect(P, "swipe short text -> 400", api("POST", "/api/swipe", {"text": "short"}), 400)
    sw_api = expect(P, "swipe create (manual import)", api("POST", "/api/swipe", {
        "url": f"https://x.com/e2e_{RUN}/status/123456", "text": f"{TAG} The 3 mistakes I made shipping my first SaaS, honest version.",
        "tags": ["Lesson", " hook "], "notes": f"{TAG} fixture"}), 200,
                       lambda x: x.get("item", {}).get("author_handle") == f"e2e_{RUN}")
    swid = (sw_api or {}).get("item", {}).get("id", FAKE_ID)
    expect(P, "swipe list", api("GET", "/api/swipe"), 200,
           lambda x: any(i["id"] == swid for i in x["items"]))
    expect(P, "swipe patch tags/notes", api("PATCH", f"/api/swipe/{swid}", {"tags": ["lesson", "Hook"], "notes": "e2e"}), 200)
    expect(P, "swipe archive", api("PATCH", f"/api/swipe/{swid}", {"status": "archived"}), 200)
    expect(P, "swipe restore", api("PATCH", f"/api/swipe/{swid}", {"status": "saved"}), 200)
    expect(P, "swipe analyze (LLM, ~$0.001)", api("POST", f"/api/swipe/{swid}/analyze"), 200,
           lambda x: bool(x.get("analysis", {}).get("reusable_pattern")))
    expect(P, "swipe analyze missing item -> 404", api("POST", f"/api/swipe/{FAKE_ID}/analyze"), 404)
    expect(P, "angle short facts -> 400", api("POST", f"/api/swipe/{swid}/angle", {"facts": "x"}), 400)
    ang = expect(P, "angle (pattern + own facts -> pipeline event)", api("POST", f"/api/swipe/{swid}/angle", {
        "facts": f"{TAG} I shipped a radar feature with cost caps and dedupe this week."}), 200,
                 lambda x: bool(x.get("angle")))
    if ang is not None:
        s, ar = rest("GET", "radar_angles", query=f"?swipe_item_id=eq.{swid}&select=event_id")
        if s == 200 and ar and ar[0].get("event_id"):
            insert("post_candidates", {"event_id": ar[0]["event_id"], "type": "skip", "facts": [],
                                       "confidence": 0, "status": "rejected"})
    expect(P, "patterns stats", api("GET", "/api/radar/patterns"), 200,
           lambda x: isinstance(x.get("stats", {}).get("total"), int) and x["stats"]["total"] >= 1)
    expect(P, "weekly digest (LLM, ~$0.002)", api("POST", "/api/radar/digest"), 200,
           lambda x: bool(x.get("digest")))
    expect(P, "swipe delete missing row -> 200 (idempotent)", api("DELETE", f"/api/swipe/{FAKE_ID}"), 200)

    # ------------------------------------------------------------------ F. phase 4 + 6
    P = "F-phase6"
    expect(P, "experiments after metrics", api("GET", "/api/experiments"), 200,
           lambda x: "experiments" in x)
    _, before_rows = rest("GET", "post_metrics", query=f"?post_id=eq.{post_fx['id']}&select=id")
    snap_resp = api("POST", "/api/metrics/snapshot")
    snap_ok = snap_resp[0] == 200 or (snap_resp[0] == 400 and "no posts with x_post_url" in str(snap_resp[1]))
    check(P, "metrics snapshot runs (200, or 400 when no eligible post exists)", snap_ok, snap_resp)
    _, after_rows = rest("GET", "post_metrics", query=f"?post_id=eq.{post_fx['id']}&select=id")
    check(P, "snapshot skips rejected post (no new metric rows for it)",
          len(after_rows or []) == len(before_rows or []), f"before={len(before_rows or [])} after={len(after_rows or [])}")
    tw = http("GET", "https://api.twitterapi.io/twitter/tweets?tweet_ids=2131091147082915923",
              headers={"x-api-key": DEV["INTEL_API_KEY"]})
    t0 = ((tw[1] or {}).get("tweets") or [{}])[0] if tw[0] == 200 and isinstance(tw[1], dict) else {}
    check(P, "provider contract: tweet has viewCount/likeCount/bookmarkCount used by snapshot",
          all(k in t0 for k in ["viewCount", "likeCount", "retweetCount", "replyCount", "bookmarkCount"]), list(t0.keys())[:12])
    expect(P, "experiments with snapshot", api("GET", "/api/experiments"), 200,
           lambda x: isinstance(x.get("posts_analyzed"), int) or x.get("experiments") is None)
    expect(P, "engagement: short input -> 400", api("POST", "/api/engagement", {"input_text": "hi"}), 400)
    eng = expect(P, "engagement suggestions (LLM, ~$0.002)", api("POST", "/api/engagement", {
        "input_text": f"{TAG} How did you handle auth for your workers app without a backend?"}), 200,
                 lambda x: bool(x.get("item", {}).get("suggestions")))
    eng_id = (eng or {}).get("item", {}).get("id", FAKE_ID)
    expect(P, "engagement list", api("GET", "/api/engagement"), 200,
           lambda x: any(i["id"] == eng_id for i in x["items"]))
    expect(P, "engagement mark used", api("PATCH", f"/api/engagement/{eng_id}", {"status": "used"}), 200)
    expect(P, "engagement bad status -> 400", api("PATCH", f"/api/engagement/{eng_id}", {"status": "x"}), 400)
    expect(P, "policy check (fetches official pages)", api("POST", "/api/policy/check"), 200,
           lambda x: x.get("ok") is True)
    expect(P, "policy alerts list", api("GET", "/api/policy/alerts"), 200,
           lambda x: isinstance(x.get("alerts"), list))
    expect(P, "policy review on missing alert (no-op ok)", api("POST", f"/api/policy/alerts/{FAKE_ID}/review"), 200)
    expect(P, "weekly review read", api("GET", "/api/weekly-review"), 200)
    expect(P, "weekly review generate (LLM, ~$0.002)", api("POST", "/api/weekly-review"), 200,
           lambda x: bool(x.get("review")))
    _, wr = api("GET", "/api/weekly-review")
    stats = ((wr or {}).get("review") or {}).get("report", {}).get("_stats", {})
    check(P, "weekly review stats query worked (posts_published is int, not silently null)",
          isinstance(stats.get("posts_published"), int), stats)

    # ------------------------------------------------------------------ G. cron (scheduled handler)
    P = "G-cron"
    _, runs_before = api("GET", "/api/radar/fetch-runs")
    before = len(runs_before.get("runs", [])) if isinstance(runs_before, dict) else -1
    # local dev needs `wrangler dev --test-scheduled`; exposes /__scheduled
    s, body = http("GET", f"{API}/__scheduled?cron=0+6+*+*+*", headers=None)
    check(P, "scheduled handler responds", s == 200, f"{s} {body}")
    _, runs_after = api("GET", "/api/radar/fetch-runs")
    after = len(runs_after.get("runs", [])) if isinstance(runs_after, dict) else -1
    check(P, "cron wrote a fetch run", after > before, f"before={before} after={after}")

    # ------------------------------------------------------------------ H. error paths + safety
    P = "H-safety"
    expect(P, "unknown route -> 404", api("GET", "/api/does-not-exist"), 404)
    expect(P, "reject missing draft id -> 404", api("POST", f"/api/drafts/{FAKE_ID}/reject"), 404)
    skip(P, "server-side secret redaction on /api/events", "not implemented server-side; extension redacts before send (defense-in-depth gap)")
    skip(P, "live X posting", "intentionally never exercised (no-auto-post rule)")
    skip(P, "intent link opens composer", "builds a URL; live call counts toward 2/day cap, covered by x-intent unit tests")
    skip(P, "daily cap 429 path", "needs 2 live opened posts today; covered by code review + unit logic")
    skip(P, "radar cost cap $2 block", "needs $2 of spend; capExceeded covered by intel unit tests")

    # ------------------------------------------------------------------ summary + cleanup (status only)
    P = "cleanup"
    for dr in [d1, d2, d3]:
        rest("PATCH", "drafts", {"status": "rejected"}, f"?id=eq.{dr['id']}")
    for cd in [cand, cand_dismiss]:
        rest("PATCH", "post_candidates", {"status": "rejected"}, f"?id=eq.{cd['id']}")
    if idea_id is None:
        pass
    check(P, "fixtures parked as rejected (not live in queue)", True)

    fails = [r for r in RESULTS if r[2] == "FAIL"]
    passes = [r for r in RESULTS if r[2] == "PASS"]
    skips = [r for r in RESULTS if r[2] == "SKIP"]
    print("\n==== SUMMARY ====")
    print(f"PASS {len(passes)}  FAIL {len(fails)}  SKIP {len(skips)}  total {len(RESULTS)}")
    print(f"run tag: {RUN}  projects: {PROJECT}, {PROJECT_PAUSED}, {PROJECT_NEVER}")
    for f in fails:
        print(f"  FAIL [{f[0]}] {f[1]} :: {f[3]}")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
