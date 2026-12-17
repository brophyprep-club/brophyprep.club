# Builds editors.json: which sign-in emails run which club, stored only as keyed fingerprints (no emails).
# Run: python tools/build_editors.py "<path to csv>"   (needs secrets.json next to index.html)
import csv, json, re, sys, os, hmac, hashlib, importlib.util
here = os.path.dirname(os.path.abspath(__file__)); root = os.path.join(here, "..")
key = json.load(open(os.path.join(root, "secrets.json")))["EDITOR_KEY"].encode()
clubs = {c["name"]: c["slug"] for c in json.loads(open(os.path.join(root, "clubs.js"), encoding="utf-8").read().split("const CLUBS = ",1)[1].rstrip().rstrip(";"))}
out, n = {}, 0
for r in csv.reader(open(sys.argv[1], encoding="utf-8-sig")):
    if not r or r[0] == "Club Name" or not r[0].strip(): continue
    name = re.sub(r"\s+", " ", r[0]).strip()
    emails = {e.lower() for cell in r[4:9] for e in re.findall(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}", cell or "")}
    if emails:
        out[clubs[name]] = sorted(hmac.new(key, e.encode(), hashlib.sha256).hexdigest() for e in emails); n += len(emails)
json.dump(out, open(os.path.join(root, "editors.json"), "w"), separators=(",", ":"))
print(len(out), "clubs,", n, "editor entries")
