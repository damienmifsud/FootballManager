"""Check plan data against the club's PDF, string by string. Independent of the reader:
the reader uses pdfplumber's text objects; this uses pdftotext's page text.

Usage: python3 -I check_plan.py <plan.json> <plan.pdf>

For every string in the data, on the page it says it comes from:
  exact  - the words are on the page with the same punctuation (case and line breaks aside)
  loose  - the letters and digits are on the page in the same order (headings the PDF
           letter-spaces, or text pdftotext reads across two columns)
  missing - neither. Any missing string fails the plan.
Set-up values may join items the plan separates with " · "; each item is checked.
Also adds up each session and each staged block, and checks the week is a Monday.
"""
import datetime
import json
import re
import subprocess
import sys

plan = json.load(open(sys.argv[1], encoding="utf-8"))
pdf = sys.argv[2]


def squash(t):
    return re.sub(r"[^a-z0-9×]", "", t.lower().replace("&", "and"))


def flat(t):
    return re.sub(r"\s+", " ", t).strip().lower()


def unwrap(t):
    # a line that broke inside a hyphenated word or a number range
    return re.sub(r"(\w[-–]) (?=\w)", r"\1", t)


loose_pages, exact_pages = {}, {}
for n in range(1, plan["source"]["pages"] + 1):
    raw = subprocess.run(["pdftotext", "-f", str(n), "-l", str(n), pdf, "-"], capture_output=True, text=True, check=True).stdout
    loose_pages[n] = squash(raw)
    f = flat(raw)
    # pdftotext drops the hyphen when a hyphenated word breaks across lines ("one-" / "touch")
    exact_pages[n] = (f, unwrap(f), f.replace("-", ""))
loose_all = "".join(loose_pages.values())
exact_all = tuple(" ".join(v[i] for v in exact_pages.values()) for i in range(3))

exact, loose, missing = 0, [], []


def need(text, page, where):
    global exact
    f = flat(text)
    hay = exact_pages[page] if page else exact_all
    if f in hay[0] or f in hay[1] or f.replace("-", "") in hay[2]:
        exact += 1
        return
    if squash(text) in (loose_pages[page] if page else loose_all):
        loose.append((where, page, text))
        return
    missing.append((where, page, text))


fo = plan["focus"]
for k in ("moment", "momentLine", "skill", "secondary", "principle", "principleLine"):
    need(fo[k], 1, "focus." + k)
for p in fo["points"]:
    for k in ("word", "title", "line"):
        need(p[k], 1, "focus.points." + k)
for item in plan["kit"]:
    need(item, 1, "kit")
need(plan["ages"], 1, "ages")
need("Cycle %d" % plan["cycle"], 1, "cycle")
need("Week %d" % plan["week"], 1, "week")
d = datetime.date.fromisoformat(plan["weekOf"])
need("w/b %d %s" % (d.day, d.strftime("%b")), 1, "weekOf")
need("%d" % plan["writtenFor"], 1, "writtenFor")

ok = d.weekday() == 0
for s in plan["sessions"]:
    need(s["title"], None, "s%d.title" % s["n"])
    need(s["kind"], None, "s%d.kind" % s["n"])
    total = 0
    for b in s["blocks"]:
        w = "s%db%d" % (s["n"], b["n"])
        pg = b["page"]
        total += b["mins"]
        need(b["name"], pg, w + ".name")
        if b["tag"]:
            need(b["tag"], pg, w + ".tag")
        need("%d min" % b["mins"], pg, w + ".mins")
        if b.get("caption"):
            need(b["caption"], pg, w + ".caption")
        for fact in b.get("setup", []):
            vals = fact["v"].values() if isinstance(fact["v"], dict) else [fact["v"]]
            for v in vals:
                for item in v.split(" · "):
                    need(item, pg, w + ".setup." + fact["k"])
        for r in b["rules"]:
            need(r, pg, w + ".rules")
        for p in b.get("points", []):
            need(p["word"], pg, w + ".points.word")
            need(p["line"], pg, w + ".points.line")
        for k in ("link", "ask", "easier", "harder"):
            if b.get(k):
                need(b[k], pg, w + "." + k)
        if b.get("stages"):
            for st in b["stages"]:
                a, c = "%s (%d min)" % (st["name"], st["mins"]), "%d min %s" % (st["mins"], st["name"])
                if squash(a) in loose_pages[pg]:
                    need(a, pg, w + ".stages")
                else:
                    need(c, pg, w + ".stages")
            if sum(st["mins"] for st in b["stages"]) != b["mins"]:
                ok = False
                print("  %s: stages do not add up to the block" % w)
        if b["box"] is not None:
            x, y, bw, bh = b["box"]
            if not (0 <= x and 0 <= y and x + bw <= 1 and y + bh <= 1 and bw > 0.1 and bh > 0.1):
                ok = False
                print("  %s: diagram box off the page" % w)
        elif s["n"] != 3:
            ok = False
            print("  %s: no diagram box" % w)
    for k in ("lookFor", "conditions", "style"):
        for t in s.get(k, []):
            need(t, 5, "s%d.%s" % (s["n"], k))
    if s.get("note"):
        head, _, rest = s["note"].partition(". ")
        need(head, 5, "s%d.note" % s["n"])
        need(rest, 5, "s%d.note" % s["n"])
    print("  session %d: %d blocks, %d min of blocks in a %d min session" % (s["n"], len(s["blocks"]), total, s["mins"]))

print("  week of %s (%s) | strings: %d exact, %d loose, %d missing" % (plan["weekOf"], d.strftime("%A"), exact, len(loose), len(missing)))
for where, page, text in loose:
    print("    loose   %-22s p%s :: %s" % (where, page, text[:100]))
for where, page, text in missing:
    print("    MISSING %-22s p%s :: %s" % (where, page, text[:100]))
sys.exit(0 if ok and not missing else 1)
