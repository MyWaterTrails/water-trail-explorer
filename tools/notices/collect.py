"""Collect notices for paddlers into one file: out/notices.json.

Sources (all public, no keys):
  - NWS active alerts for the marine zones around New York Harbor, western Long Island Sound and the south shore
  - USCG Broadcast Notices to Mariners (BNM), Sector New York and Sector Long Island Sound RSS feeds
  - Federal Register: Coast Guard rules for safety zones, security zones and special local regulations in the
    Sector New York area

Each source is fetched on its own; a failed source is recorded in "sources" with its error and never stops the rest.
Text is kept as published (in a readable case); nothing is invented. Times are ISO 8601 UTC where they can be parsed.
Standard library only, so it runs on a plain GitHub Actions runner.
"""
import json
import re
import sys
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime

UA = {"User-Agent": "MyWaterTrails notices collector (github.com/MyWaterTrails/water-trail-explorer)", "Accept": "*/*"}
NWS_ZONES = ["ANZ338", "ANZ335", "ANZ345", "ANZ353", "ANZ355"]
BNM_FEEDS = {
    "Sector New York": "https://public.govdelivery.com/topics/USDHSCG_379/feed.rss",
    "Sector Long Island Sound": "https://public.govdelivery.com/topics/USDHSCG_378/feed.rss",
}
FR_API = "https://www.federalregister.gov/api/v1/documents.json"
MONTHS = {m: i + 1 for i, m in enumerate(["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"])}


def get(url, timeout=30):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


def readable(text):
    """Sentence case for all-caps notices; leaves mixed-case text alone."""
    t = re.sub(r"\s+", " ", (text or "")).strip()
    letters = [c for c in t if c.isalpha()]
    if letters and sum(c.isupper() for c in letters) / len(letters) > 0.8:
        t = t.lower()
        t = re.sub(r"(^|[.!?]\s+)([a-z])", lambda m: m.group(1) + m.group(2).upper(), t)
        for w in ["Coast Guard", "New York", "Long Island Sound", "Fire Island", "Hudson River", "East River", "Sector",
                  "Upper Bay", "Lower Bay", "Ambrose", "Kill Van Kull", "Arthur Kill", "Harlem River", "Jamaica Bay"]:
            t = re.sub(re.escape(w), w, t, flags=re.I)
        t = re.sub(r"\b(llnr|bnm|lnm|vhf|uscg|cotp|nws|nm)\b", lambda m: m.group(1).upper(), t)
    return t


def name_case(text):
    """Aid and place names: Title Case, with buoy and light numbers such as 6B kept upper case."""
    t = readable(text).title()
    return re.sub(r"\b(\d+[A-Za-z]{0,2})\b", lambda m: m.group(1).upper(), t)


def dtg(text):
    """Military date-time group such as 211707Z DEC 26 -> ISO UTC, or None."""
    m = re.search(r"(\d{2})(\d{2})(\d{2})Z\s*([A-Z]{3})\s*(\d{2,4})", text or "", re.I)
    if not m:
        return None
    day, hh, mm, mon, yr = m.groups()
    year = int(yr) + (2000 if len(yr) == 2 else 0)
    try:
        return datetime(year, MONTHS[mon.upper()], int(day), int(hh), int(mm), tzinfo=timezone.utc).isoformat().replace("+00:00", "Z")
    except (KeyError, ValueError):
        return None


def positions(text):
    """Positions written as 40-34-22.20N, 074-01-08.25W or 40-17.183N, 073-38.287W -> [[lat, lon], ...]."""
    out = []
    for m in re.finditer(r"(\d{2})-(\d{2}(?:\.\d+)?)(?:-(\d{2}(?:\.\d+)?))?\s*N[,\s]+0?(\d{2,3})-(\d{2}(?:\.\d+)?)(?:-(\d{2}(?:\.\d+)?))?\s*W", text or "", re.I):
        d1, m1, s1, d2, m2, s2 = m.groups()
        lat = int(d1) + float(m1) / 60 + (float(s1) / 3600 if s1 else 0)
        lon = -(int(d2) + float(m2) / 60 + (float(s2) / 3600 if s2 else 0))
        out.append([round(lat, 5), round(lon, 5)])
    return out


def bnm_kind(text):
    t = (text or "").upper()
    if "SECURITY ZONE" in t or "SAFETY ZONE" in t:
        return "zone"
    if re.search(r"OFF STATION|EXTINGUISHED|MISSING|DAMAGED|SUBMERGED|ADRIFT|DISCREPAN|WASHED ASHORE", t):
        return "aid-to-navigation"
    if re.search(r"DREDG|CONSTRUCTION|DIVING|SURVEY|BRIDGE", t):
        return "marine-work"
    if re.search(r"REGATTA|SWIM|RACE|FIREWORK|MARINE EVENT|PARADE", t):
        return "marine-event"
    return "general"


def nws():
    url = "https://api.weather.gov/alerts/active?zone=" + ",".join(NWS_ZONES)
    data = json.loads(get(url))
    out = []
    for f in data.get("features", []):
        p = f.get("properties", {})
        sev = (p.get("severity") or "").lower()
        ev = p.get("event") or "Alert"
        level = "urgent" if ("Warning" in ev or sev in ("extreme", "severe")) else "advisory" if ("Advisory" in ev or "Watch" in ev) else "info"
        out.append({
            "id": "nws:" + (p.get("id") or f.get("id", "")),
            "source": "NWS", "kind": "weather", "level": level,
            "title": ev, "area": p.get("areaDesc", ""),
            "summary": readable(p.get("headline") or ""),
            "text": (p.get("description") or "").strip(),
            "instruction": (p.get("instruction") or "").strip() or None,
            "issued": p.get("sent"), "starts": p.get("onset") or p.get("effective"), "ends": p.get("ends") or p.get("expires"),
            "zones": [z.rsplit("/", 1)[-1] for z in p.get("affectedZones", [])],
            "points": [], "url": p.get("@id") or f.get("id"),
        })
    return out


def bnm():
    out = []
    for sector, url in BNM_FEEDS.items():
        root = ET.fromstring(get(url))
        for it in root.iter("item"):
            title = (it.findtext("title") or "").strip()
            desc = re.sub(r"<[^>]+>", " ", it.findtext("description") or "")
            link = (it.findtext("link") or "").strip()
            pub = it.findtext("pubDate")
            try:
                issued = parsedate_to_datetime(pub).astimezone(timezone.utc).isoformat().replace("+00:00", "Z") if pub else None
            except (TypeError, ValueError):
                issued = None
            full = title + " " + desc
            cancel = re.search(r"CANCEL\s*AT\s*//?\s*([^/]+)//", full, re.I)
            aid = re.search(r"AID NAME:\s*(.+?)(?:\s+\d\.\s|\s+LLNR|$)", full, re.I)
            llnr = re.search(r"LLNR[:\s]*([\d.]+)", full, re.I)
            out.append({
                "id": "bnm:" + (link or title)[-120:],
                "source": "USCG " + sector, "kind": bnm_kind(full), "level": "advisory",
                "title": name_case(aid.group(1)) if aid else readable(title),
                "area": sector,
                "summary": (lambda t: re.sub(re.escape(readable(aid.group(1))), name_case(aid.group(1)), t, flags=re.I) if aid else t)(readable(desc))[:400],
                "text": re.sub(r"\s+", " ", desc).strip(),
                "issued": issued, "starts": issued, "ends": dtg(cancel.group(1)) if cancel else None,
                "llnr": llnr.group(1) if llnr else None,
                "points": positions(full), "url": link or url,
            })
    return out


def federal_register():
    q = [("conditions[agencies][]", "coast-guard"), ("conditions[type][]", "RULE"), ("conditions[term]", '"Sector New York"'),
         ("order", "newest"), ("per_page", "40")]
    for f in ["title", "abstract", "html_url", "publication_date", "effective_on", "dates", "document_number"]:
        q.append(("fields[]", f))
    data = json.loads(get(FR_API + "?" + urllib.parse.urlencode(q)))
    out = []
    for d in data.get("results", []):
        title = d.get("title") or ""
        if not re.search(r"safety zone|security zone|special local regulation|regulated navigation area", title, re.I):
            continue
        out.append({
            "id": "fr:" + (d.get("document_number") or title),
            "source": "Federal Register (Coast Guard)", "kind": "zone", "level": "advisory",
            "title": title, "area": "Sector New York",
            "summary": (d.get("abstract") or "").strip(),
            "text": (d.get("dates") or "").strip(),
            "issued": d.get("publication_date"), "starts": d.get("effective_on"), "ends": None,
            "points": positions(d.get("abstract") or ""), "url": d.get("html_url"),
        })
    return out


def main():
    now = datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")
    result = {"generated": now, "sources": [], "notices": []}
    for name, fn in [("NWS marine alerts", nws), ("USCG Broadcast Notices to Mariners", bnm), ("Federal Register, Coast Guard zones", federal_register)]:
        try:
            items = fn()
            result["notices"].extend(items)
            result["sources"].append({"name": name, "ok": True, "count": len(items)})
        except Exception as e:  # one failed source never stops the rest
            result["sources"].append({"name": name, "ok": False, "count": 0, "error": f"{type(e).__name__}: {e}"[:200]})
    result["notices"].sort(key=lambda n: {"urgent": 0, "advisory": 1, "info": 2}.get(n["level"], 3))
    import os
    os.makedirs("out", exist_ok=True)
    with open("out/notices.json", "w") as f:
        json.dump(result, f, ensure_ascii=False, indent=1)
    print(json.dumps(result["sources"]))
    return 0 if any(s["ok"] for s in result["sources"]) else 1


if __name__ == "__main__":
    sys.exit(main())
