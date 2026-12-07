"""Turn one of the club's session-plan PDFs into plan data (footballmgr-session-plan v1).

Usage: python3 -I build_plan.py <plan.pdf> <specs.json> <out.json> [key]
       key picks one plan's entry in specs.json, such as week2; leave it out when the
       file holds a single spec. A plan with no entry yet: give it one with "year" and
       "file" only, run this, and it stops and lists each block's organisation items so
       the letters can be written.

The words come straight from the PDF (planpdf.py). This file only applies the conventions
agreed for Cycle 1 Week 1:
  - headings the PDF sets in capitals are stored in sentence case; nothing else is reworded
  - "How it works" is stored one sentence to a line
  - the organisation line is sorted into Area / Players / Mark out. Which item goes where
    is written down by hand in the spec, one letter for each item the PDF separates with
    " · ":  A area, P players, M mark out, X the plan's own player count (kept once, as
    writtenFor). The build stops if the letters and the items do not line up.
  - the week comes from the "w/b" date printed on the plan, in the year the spec gives,
    and must be a Monday.
"""
import datetime
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import planpdf  # noqa: E402

MONTHS = {m: i for i, m in enumerate(["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], start=1)}
# Names that keep their capitals when a heading set in capitals goes to sentence case.
KEEP = ["Olympic Five", "Players' Lounge", "Step Over", "Drop of the Shoulder", "Slow & Go", "GK"]


class Stop(Exception):
    pass


def sentence(text, keep):
    """A heading set in capitals -> sentence case, names kept."""
    t = text.lower()
    for i, ch in enumerate(t):
        if ch.isalpha():
            if i == 0 or not t[i - 1].isdigit():  # "1v1 defending", "2v2 / 3v3 · decide" stay lower
                t = t[:i] + ch.upper() + t[i + 1:]
            break
        if ch.isdigit():
            break
    for name in keep:
        t = re.sub(r"(?<![A-Za-z])" + re.escape(name) + r"(?![A-Za-z])", name, t, flags=re.I)
    return t


def title_case_parts(text, keep, sep):
    return sep.join(sentence(p, keep) for p in text.split(sep))


def sentences(text):
    """One sentence to a line, as written."""
    parts = re.split(r"(?<=[.!?])\s+(?=[A-Z0-9“\"'(])", text.strip())
    return [p.strip() for p in parts if p.strip()]


def area_value(items):
    """Area items -> a string, or sizes by age band when the plan gives them."""
    banded = [re.fullmatch(r"(.+?) \((U\d+–U\d+)\)", i) for i in items]
    if len(items) > 1 and all(banded):
        return {m.group(2): m.group(1) for m in banded}
    if len(items) == 1:
        m = re.fullmatch(r"(.+?) \((U\d+–U\d+): (.+?)\)", items[0])
        if m:
            return {m.group(2): m.group(3), "default": m.group(1)}
    return " · ".join(items)


def setup_of(card, code, written_for, where):
    items = [i.strip() for i in card["org"].split(" · ")]
    if code is None or len(code) != len(items):
        raise Stop("%s: organisation has %d items, spec gives %r\n      %s" % (
            where, len(items), code, "\n      ".join("%d  %s" % (n, i) for n, i in enumerate(items, 1))))
    groups = {"A": [], "P": [], "M": []}
    for letter, item in zip(code, items):
        if letter == "X":
            if item != "%d players" % written_for:
                raise Stop("%s: %r is not the plan's player count" % (where, item))
            continue
        if letter not in groups:
            raise Stop("%s: unknown letter %r" % (where, letter))
        groups[letter].append(item)
    out = []
    if groups["A"]:
        out.append({"k": "Area", "v": area_value(groups["A"])})
    if groups["P"]:
        out.append({"k": "Players", "v": " · ".join(groups["P"])})
    if groups["M"]:
        out.append({"k": "Mark out", "v": " · ".join(groups["M"])})
    return out


def block_of(card, code, written_for, keep, where, stage_spec=None):
    b = {"n": card["n"], "tag": sentence(card["tag"], keep), "name": card["name"], "mins": card["mins"],
         "page": card["page"], "box": card["box"]}
    if not card["box"]:
        raise Stop("%s: no diagram panel found on the page" % where)
    if card["caption"]:
        b["caption"] = card["caption"]
    b["setup"] = setup_of(card, code, written_for, where)
    b["rules"] = sentences(card["how"])
    stages = [(m.group(1), int(m.group(2))) for m in re.finditer(r"(\d+v\d+) \((\d+) min\)", card["how"])]
    if stage_spec:  # stages the plan times in other words ("10 min free play, then 10 min with ...")
        stages = [(n, int(m)) for n, m in stage_spec]
    if stages:
        if sum(m for _, m in stages) != card["mins"]:
            raise Stop("%s: stage minutes %r do not add up to %d" % (where, stages, card["mins"]))
        b["stages"] = [{"name": n, "mins": m} for n, m in stages]
    b["points"] = [{"word": sentence(p["word"], keep), "line": p["line"]} for p in card["points"]]
    b["link"] = card["link"]
    m = re.fullmatch(r"Ask:\s*[“\"](.+?)[”\"]", card["ask"])
    if not m:
        raise Stop("%s: ask line not read: %r" % (where, card["ask"]))
    b["ask"] = m.group(1)
    if set(card["steps"]) != {"Easier", "Harder"}:
        raise Stop("%s: step it has %r" % (where, sorted(card["steps"])))
    b["easier"] = card["steps"]["Easier"]
    b["harder"] = card["steps"]["Harder"]
    for k in ("rules", "points", "link", "ask", "easier", "harder"):
        if not b[k]:
            raise Stop("%s: nothing read for %s" % (where, k))
    return b


def build(pdf_path, spec):
    raw = planpdf.read_plan(pdf_path)
    keep = KEEP + spec.get("keep", [])
    heads = raw["headers"]
    tiles = heads[0]["tiles"]
    for i, h in enumerate(heads, start=1):
        if h["tiles"] != tiles:
            raise Stop("the strip across the top differs on page %d" % i)
    week_label = [k for k in tiles if k.startswith("CYCLE")]
    if len(week_label) != 1:
        raise Stop("no cycle / week tile: %r" % list(tiles))
    m = re.fullmatch(r"CYCLE (\d+) · WEEK (\d+)", week_label[0])
    if not m:
        raise Stop("cycle / week not read: %r" % week_label[0])
    cycle, week = int(m.group(1)), int(m.group(2))
    m = re.fullmatch(r"(U\d+–U\d+) · w/b (\d{1,2}) ([A-Z][a-z]{2})", tiles[week_label[0]])
    if not m or m.group(3) not in MONTHS:
        raise Stop("ages / week beginning not read: %r" % tiles[week_label[0]])
    ages = m.group(1)
    week_of = datetime.date(spec["year"], MONTHS[m.group(3)], int(m.group(2)))
    if week_of.weekday() != 0:
        raise Stop("w/b %s %s %d is a %s, not a Monday" % (m.group(2), m.group(3), spec["year"], week_of.strftime("%A")))
    written_for = int(tiles["PLAYERS"])
    m = re.fullmatch(r"(\d+) min", tiles["TIME"])
    session_mins = int(m.group(1))

    # kickers: CYCLE c · WEEK w · SESSION n · KIND [· PAGE x OF y]
    kinds, titles = {}, {}
    expect = [1, 1, 2, 2, 3]
    for i, h in enumerate(heads):
        parts = h["kicker"].split(" · ")
        if parts[0] != "CYCLE %d" % cycle or parts[1] != "WEEK %d" % week or parts[2] != "SESSION %d" % expect[i]:
            raise Stop("page %d heading is %r" % (i + 1, h["kicker"]))
        kinds[expect[i]] = title_case_parts(parts[3], keep, " – ")
        t = h["title"]
        if expect[i] < 3:
            pre = "SESSION %d · " % expect[i]
            if not t.startswith(pre):
                raise Stop("page %d title is %r" % (i + 1, t))
            t = t[len(pre):]
        titles[expect[i]] = title_case_parts(t, keep, " · ")

    f = raw["focus"]
    plan = {
        "format": "footballmgr-session-plan", "version": 1,
        "title": "Cycle %d · Week %d" % (cycle, week), "cycle": cycle, "week": week,
        "weekOf": week_of.isoformat(), "ages": ages, "writtenFor": written_for,
        "kit": [i.strip()[:1].upper() + i.strip()[1:] for i in tiles["EQUIPMENT"].split(" · ")],
        "source": {"file": spec["file"], "pages": 5, "from": spec.get("from", "Olympic FC Technical Director")},
        "focus": {
            "moment": f["moment"], "momentLine": f["momentLine"],
            "skill": sentence(tiles["PRIMARY CORE SKILL"], keep), "secondary": sentence(tiles["SECONDARY"], keep),
            "principle": f["principle"], "principleLine": f["principleLine"],
            "points": [{"word": sentence(p["word"], keep), "title": p["title"], "line": p["line"]} for p in f["points"]],
        },
        "sessions": [],
    }
    if f["glance"] != "SESSIONATAGLANCE·%dMIN" % session_mins:
        raise Stop("session at a glance reads %r" % f["glance"])
    for k in ("moment", "momentLine", "principle", "principleLine"):
        if not plan["focus"][k]:
            raise Stop("focus: nothing read for %s" % k)
    if len(plan["focus"]["points"]) != 3 or not all(p["word"] and p["title"] and p["line"] for p in plan["focus"]["points"]):
        raise Stop("focus: coaching points not read: %r" % plan["focus"]["points"])
    # the tile and the panel must say the same moment and principle
    def same(a, b):
        return re.sub(r"[^a-z0-9]", "", a.lower().replace("opp.", "opposition")) == re.sub(r"[^a-z0-9]", "", b.lower())
    if not same(tiles["GAME MOMENT"], f["moment"]) or not same(tiles["KEY PRINCIPLE"], f["principle"]):
        raise Stop("strip and focus panel disagree: %r / %r · %r / %r" % (tiles["GAME MOMENT"], f["moment"], tiles["KEY PRINCIPLE"], f["principle"]))

    cards = raw["cards"]
    layout = {1: cards[0:3], 2: cards[3:7]}
    codes = spec.get("setup", {})
    problems = []
    for n in (1, 2):
        blocks = []
        for i, card in enumerate(layout[n], start=1):
            where = "s%db%d" % (n, i)
            if card["n"] != i:
                raise Stop("%s is numbered %02d on the page" % (where, card["n"]))
            try:
                blocks.append(block_of(card, codes.get(where), written_for, keep, where, spec.get("stages", {}).get(where)))
            except Stop as e:
                problems.append(str(e))
        plan["sessions"].append({"n": n, "kind": kinds[n], "title": titles[n], "mins": session_mins, "blocks": blocks})
    if problems:
        raise Stop("\n".join(problems))
    bar = " ".join("%02d %s %d'" % (b["n"], b["tag"].upper(), b["mins"]) for b in plan["sessions"][0]["blocks"])
    if bar != f["bar"]:
        raise Stop("session at a glance bar %r does not match the blocks %r" % (f["bar"], bar))

    g = raw["gameDay"]
    if [t["n"] for t in g["tiles"]] != [1, 2, 3, 4]:
        raise Stop("game day tiles: %r" % [t["n"] for t in g["tiles"]])
    want = ["LOOK FOR THIS WEEK", "GAME CONDITIONS", "COACHING STYLE"]
    if list(g["lists"]) != want:
        raise Stop("game day lists: %r" % list(g["lists"]))
    gd = {"n": 3, "kind": kinds[3], "title": titles[3], "mins": session_mins, "blocks": [
        {"n": t["n"], "tag": "", "name": sentence(t["name"], keep), "mins": t["mins"], "page": 5, "box": None, "rules": sentences(t["text"])}
        for t in g["tiles"]]}
    gd["lookFor"], gd["conditions"], gd["style"] = (g["lists"][k] for k in want)
    for k in ("lookFor", "conditions", "style"):
        if not gd[k] or not all(gd[k]):
            raise Stop("game day: empty list %s" % k)
    if not g["bannerHead"] or not g["bannerLine"]:
        raise Stop("game day: closing banner not read")
    gd["note"] = sentence(g["bannerHead"], keep) + ". " + g["bannerLine"]
    plan["sessions"].append(gd)
    return plan, raw


def main():
    pdf_path, spec_path, out_path = sys.argv[1:4]
    spec = json.load(open(spec_path, encoding="utf-8"))
    if len(sys.argv) > 4:
        spec = spec[sys.argv[4]]
    try:
        plan, _ = build(pdf_path, spec)
    except Stop as e:
        print("STOPPED:\n" + str(e))
        sys.exit(2)
    with open(out_path, "w", encoding="utf-8") as fh:
        json.dump(plan, fh, ensure_ascii=False, indent=2)
        fh.write("\n")
    print("wrote", out_path, "·", plan["title"], "· week of", plan["weekOf"])


if __name__ == "__main__":
    main()
