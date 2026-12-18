# Builds clubs.js from the school's club list. Run: python tools/build_clubs.py "<path to csv>"
# Student emails are NOT copied to the site: only name, period, room, description and the teacher's last name.
import csv, json, re, sys, os
src = sys.argv[1]
here = os.path.dirname(os.path.abspath(__file__))
sites = json.load(open(os.path.join(here, 'sites.json')))

CATS = {
 "STEM & build": "AI Innovation Council|Amateur Radio|Biology Olympiad|Broncobotics|Aviators|Rocketry|Coding Club|CubeSat|EPICS|FPV Drone|Math Club|Modern Medicine|Dental Wellness|Radio Control|Science Olympiad|STEM Club|Life Savers|Research Journal",
 "Service & justice": "Advocacy Club|Amnesty|Bronco Buddies|BEACON|DEAL Club|EMPWR|Key Club|Kino Teens|Loving Library|Rise Again|Soles 2 Souls|SVDP|Veterans|Hope Squad|Voices for Life|Note By Note|First Gen|Red and White|Diplomatic Corps",
 "Culture & faith": "APIC|American Sign Language|Bible Study|Black Student Union|Blue Army|BNAC|Hermanos|Interfaith|ISSU|Jewish Student|Muslim Student|Dignity|Men's Group|Classics|SNHS|Philosophy",
 "Arts & media": "Broadcasting|Bronco Con|Film Club|Literary|Theatre|Central Avenue Sound|Mass Choir|Music Production|Music Theory|National Art|Performance Lab|Photo Video|RED Magazine|The Roundup|The Wrangler|Cooking",
 "Business & civics": "Applied Business|Civic Leadership|Law Review|MANE|Sports Business|FBLA|Finance Club|Future Educators|Mock Trial|Model United|Real Estate|Stock Market|Trade School|Young Americans|Young Democrats|Young Entrepreneurs|Young Republicans|Youth and Government|Speech and Debate",
 "Sports & outdoors": "Water Polo|Archery|Climbing|Hiking|Racing Club|Sailing|Caddie|Lifting|Mobility|Pickleball|Ping Pong|Rugby|Slope Squad|Spikeball|Fishing|Social Golf|Ultimate Frisbee|Garden",
 "Games & hobbies": "Broncos & Brotherhood|Tabletop|Chess|Cube Club|Fantasy Sports|Formula One|gAmeZ|Minecraft|Bricks",
}
SLUG = {"FPV Drone Photography":"fpv","Radio Control (RC) Club":"rc","Brophy Aviators":"aviation","Broncobotics":"robotics",
 "Brophy Rocketry":"rocketry","Brophy Racing Club":"racing","CubeSat":"cubesat","Brophy Theatre":"theatre",
 "Brophy Literary & Arts Magazine":"blam","Brophy Speech and Debate":"speech-debate","The Roundup":"roundup",
 "Central Avenue Sound (A Cappella Group!)":"central-avenue-sound","Future Business Leaders of America (FBLA)":"fbla",
 "National Art Honors Society (NAHS)":"nahs","Youth and Government (YAG)":"yag","Formula One (F1) Club":"f1",
 "Mobility - AMDG Fit":"mobility","Model United Nations":"mun","Brophy Men's Group":"mens-group","Brophy Key Club":"key-club","Cube Club":"cube-club",
 "Hermanos Unidos de Brophy":"hermanos-unidos","Bronco Cooking Club":"cooking","Bronco Water Polo Club":"water-polo"}
LOGO = {"fpv":"img/fpv-logo.svg","aviation":"img/aviation-logo.svg", **{k:f"img/{k}-logo.png" for k in ["rc","robotics","cubesat","theatre","blam","speech-debate","roundup","racing"]}}

def slug(n):
    if n in SLUG: return SLUG[n]
    s = re.sub(r"\([^)]*\)", "", n.lower())
    s = re.sub(r"\b(the|brophy|club)\b", "", s)
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-")
def cat(n):
    for c, pat in CATS.items():
        if re.search(pat, n): return c
    raise SystemExit("no category for " + n)
def clean(s): return re.sub(r"\s+", " ", (s or "").replace("\u2019","'")).strip().strip('"').strip()

out, seen = [], set()
for r in csv.reader(open(src, encoding="utf-8-sig")):
    if not r or r[0] == "Club Name" or not r[0].strip(): continue
    name = clean(r[0]); s = slug(name)
    assert s and s not in seen, (name, s); seen.add(s)
    mods = [clean(m) for m in r[5:7] if clean(m) and "@" not in m]
    mods = list(dict.fromkeys(mods))
    per = clean(r[1]); per = per if per in ("C1","C2") else ""
    d = {"slug": s, "name": name, "cat": cat(name), "per": per, "room": clean(r[2]), "blurb": re.sub(r"^Club Description:\s*", "", clean(r[3]))}
    if mods: d["mod"] = " & ".join(mods)
    if s in sites: d["url"] = sites[s]; d["img"] = f"img/{s}-card.jpg"
    if s in LOGO: d["logo"] = LOGO[s]
    out.append(d)
open(os.path.join(here, "..", "clubs.js"), "w", encoding="utf-8").write(
    "/* Made by tools/build_clubs.py from the school's club list. Edit the list, then rerun. */\nconst CLUBS = " + json.dumps(out, ensure_ascii=False, indent=1) + ";\n")
json.dump([{"slug": d["slug"], "name": d["name"], "blurb": d["blurb"], "cat": d["cat"], "per": d.get("per", ""), "room": d.get("room", "")} for d in out], open(os.path.join(here, "..", "clubs.json"), "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))  # read only by the router
from collections import Counter
print(len(out), "clubs;", sum('url' in d for d in out), "with sites"); print(Counter(d["cat"] for d in out)); print([d["slug"] for d in out])
