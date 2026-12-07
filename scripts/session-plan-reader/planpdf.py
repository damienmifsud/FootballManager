"""Read an Olympic FC session-plan PDF (the Technical Director's five-page template).

Pages: 1 = session focus + Session 1 block 1; 2 = Session 1 blocks 2 and 3;
3 = Session 2 blocks 1 and 2; 4 = Session 2 blocks 3 and 4; 5 = game day.

Everything is read from the PDF's own text objects (position, font, size, colour), so no
word is retyped. Text is returned as written; turning capitals into sentence case and
sorting the organisation line into Area / Players / Mark out happens in build_plan.py.
"""
import re

import pdfplumber

ASCENT = 0.905  # Arial: baseline = top + ASCENT * size
LEFT_CARD = (60.0, 480.0)
RIGHT_CARD = (480.0, 900.0)
LABELS = {
    "ORGANISATION": "org",
    "HOWITWORKS": "how",
    "COACHINGPOINTS": "coach",
    "LINKTOOURGAMEMODEL": "link",
    "STEPIT": "step",
}


def _colour(c):
    if c is None:
        return ""
    if isinstance(c, (int, float)):
        c = (c,)
    return "".join("%02x" % round(float(v) * 255) for v in c)


def _squash(t):
    return re.sub(r"\s+", "", t)


class Cell:
    """A stretch of text on one line in one font, size and colour."""

    def __init__(self, c):
        self.chars = [c]
        self.x0, self.x1, self.top = c["x0"], c["x1"], c["top"]
        self.size = round(c["size"], 1)
        self.base = c["top"] + ASCENT * c["size"]
        self.font = c["fontname"].split("+")[-1]
        self.col = _colour(c.get("non_stroking_color"))
        self._text = None

    def add(self, c):
        self.chars.append(c)
        self.x1 = c["x1"]
        self._text = None

    @property
    def text(self):
        """The cell's text. The PDF sometimes leaves a space as a gap instead of a character
        (after a dash or a multiplication sign); put it back. Letter-spaced headings keep
        only the spaces the PDF has, so their words come out whole."""
        if self._text is None:
            cs = self.chars
            gaps = sorted(b["x0"] - a["x1"] for a, b in zip(cs, cs[1:]) if a["text"] != " " and b["text"] != " ")
            spaced = len(gaps) >= 3 and gaps[len(gaps) // 2] > 0.12 * self.size
            t = cs[0]["text"]
            for a, b in zip(cs, cs[1:]):
                if not spaced and a["text"] != " " and b["text"] != " " and b["x0"] - a["x1"] > 0.2 * self.size:
                    t += " "
                t += b["text"]
            self._text = t
        return self._text

    @property
    def bold(self):
        return "Bold" in self.font

    @property
    def italic(self):
        return "Italic" in self.font

    def style(self):
        return (self.font, self.size, self.col)

    def __repr__(self):
        return "<%.1f,%.1f %s %.1f %s %r>" % (self.top, self.x0, self.font, self.size, self.col, self.text)


def cells_of(page):
    """All text on the page as cells, in reading order within each line."""
    chars = [c for c in page.chars if c["text"]]
    for c in chars:
        c["_base"] = c["top"] + ASCENT * c["size"]
    chars.sort(key=lambda c: (c["_base"], c["x0"]))
    # cluster into lines by baseline
    lines, cur = [], []
    for c in chars:
        if cur and abs(c["_base"] - cur[0]["_base"]) > 1.2:
            lines.append(cur)
            cur = []
        cur.append(c)
    if cur:
        lines.append(cur)
    cells = []
    for line in lines:
        line.sort(key=lambda c: c["x0"])
        cell = None
        for c in line:
            key = (c["fontname"].split("+")[-1], round(c["size"], 1), _colour(c.get("non_stroking_color")))
            if cell is not None and cell.style() == key and c["x0"] - cell.x1 <= 4.5:
                cell.add(c)
            else:
                cell = Cell(c)
                cells.append(cell)
    return [c for c in cells if c.text.strip()]


def lines_in(cells):
    """Group cells into lines (top to bottom), each line left to right."""
    cells = sorted(cells, key=lambda c: (c.base, c.x0))
    out, cur = [], []
    for c in cells:
        if cur and abs(c.base - cur[0].base) > 1.2:
            out.append(sorted(cur, key=lambda c: c.x0))
            cur = []
        cur.append(c)
    if cur:
        out.append(sorted(cur, key=lambda c: c.x0))
    return out


def join_cells(cells):
    """Text of one line: cells in order, a space only where the PDF has one or leaves a gap."""
    t = ""
    prev = None
    for c in cells:
        if prev is not None and not t.endswith(" ") and not c.text.startswith(" ") and c.x0 - prev.x1 > 0.15 * c.size:
            t += " "
        t += c.text
        prev = c
    return re.sub(r"\s+", " ", t).strip()


def join_lines(lines):
    """Join wrapped lines into one string. A line that ends inside a hyphenated word or a
    number range ("end-" / "zone", "30–" / "45") joins without a space."""
    t = ""
    for ln in lines:
        ln = ln.strip()
        if not ln:
            continue
        if not t:
            t = ln
        elif re.search(r"\w[-–]$", t):
            t += ln
        else:
            t += " " + ln
    return t


def text_of(cells):
    return join_lines([join_cells(l) for l in lines_in(cells)])


def find_labels(cells):
    """Section labels (small letter-spaced bold capitals) -> {key: cell}."""
    found = {}
    for c in cells:
        if c.bold and 6.8 <= c.size <= 7.6:
            k = LABELS.get(_squash(c.text))
            if k and k not in found:
                found[k] = c
    return found


def header(cells):
    """Top of the page: kicker, title and the strip of tiles."""
    kicker = text_of([c for c in cells if c.top < 52 and c.size > 11])
    title = text_of([c for c in cells if 52 <= c.top < 100 and c.size > 20])
    strip = [c for c in cells if 105 <= c.top < 152]
    labels = [c for c in strip if c.size < 7.0]
    tiles = {}
    for lab in labels:
        vals = [c for c in strip if c.size >= 7.5 and abs(c.x0 - lab.x0) < 1.5]
        tiles[re.sub(r"\s+", " ", lab.text).strip()] = text_of(vals)
    return {"kicker": kicker, "title": title, "tiles": tiles}


def focus_panel(cells):
    """Page 1, left card."""
    area = [c for c in cells if LEFT_CARD[0] <= c.x0 < LEFT_CARD[1] and 190 <= c.top < 480]
    lab = {}
    for c in area:
        if c.bold and 6.8 <= c.size <= 7.6:
            s = _squash(c.text)
            if s == "GAMEMOMENT":
                lab["moment"] = c
            elif s == "KEYPRINCIPLE":
                lab["principle"] = c
            elif s.startswith("THISWEEK"):
                lab["points"] = c
            elif s.startswith("SESSIONATAGLANCE"):
                lab["glance"] = c
    for k in ("moment", "principle", "points", "glance"):
        if k not in lab:
            raise ValueError("focus panel: no %s label" % k)
    split_x = lab["principle"].x0 - 3
    top_a, top_b = lab["moment"].top, lab["points"].top
    box_m = [c for c in area if top_a < c.top < top_b - 2 and c.x0 < split_x and c is not lab["moment"]]
    box_p = [c for c in area if top_a < c.top < top_b - 2 and c.x0 >= split_x and c is not lab["principle"]]

    def title_and_line(box):
        return text_of([c for c in box if c.bold]), text_of([c for c in box if not c.bold])

    moment, moment_line = title_and_line(box_m)
    principle, principle_line = title_and_line(box_p)

    rows = [c for c in area if lab["points"].top + 4 < c.top < lab["glance"].top - 2]
    points = []
    for line in lines_in([c for c in rows if c.col != "ff"]):  # the white numerals sit in the circles
        heads = [c for c in line if c.bold and c.size > 9]
        if heads:
            word = text_of([c for c in heads if c.col != "20303f"])
            ttl = text_of([c for c in heads if c.col == "20303f"])
            points.append({"word": word, "title": ttl, "lines": []})
        elif points:
            points[-1]["lines"].append(join_cells(line))
    for p in points:
        p["line"] = join_lines(p.pop("lines"))
    glance_label = re.sub(r"\s+", "", lab["glance"].text)
    bar = [join_cells(l) for l in lines_in([c for c in area if c.top > lab["glance"].top + 6 and c.size < 7.0])]
    return {"moment": moment, "momentLine": moment_line, "principle": principle, "principleLine": principle_line,
            "points": points, "glance": glance_label, "bar": " | ".join(bar)}


def diagram_boxes(page):
    """The white diagram panels on a page, as page fractions (x, y, w, h), left to right."""
    out = []
    for r in list(page.curves) + list(page.rects):
        w, h = r["x1"] - r["x0"], r["bottom"] - r["top"]
        fill = r.get("non_stroking_color")
        white = fill == 1.0 or fill == 1 or fill == (1.0,) or fill == (1,) or fill == (1.0, 1.0, 1.0) or fill == (1, 1, 1)
        if white and 180 < w < 260 and 120 < h < 190 and r["top"] > 150:
            out.append((r["x0"], r["top"], w, h))
    out = sorted(set((round(a, 1), round(b, 1), round(c, 1), round(d, 1)) for a, b, c, d in out))
    return [[round(x / page.width, 4), round(y / page.height, 4), round(w / page.width, 4), round(h / page.height, 4)] for x, y, w, h in out]


def block_card(cells, xr, page_no, boxes):
    """One practice card (title bar, diagram caption, organisation, how it works, coaching
    points, link to our game model + ask, step it)."""
    area = [c for c in cells if xr[0] <= c.x0 < xr[1] and 155 <= c.top < 480]
    bar = [c for c in area if c.top < 190]
    head = [c for c in bar if c.bold]
    name_cells = [c for c in bar if not c.bold]
    mins_cell = [c for c in head if re.fullmatch(r"\s*\d+\s*min\s*", c.text)]
    tag_cells = [c for c in head if c not in mins_cell]
    if not (mins_cell and tag_cells and name_cells):
        raise ValueError("p%d: card title bar not read: %r" % (page_no, bar))
    tag_text = text_of(tag_cells)
    m = re.match(r"^(\d+)\s+(.*)$", tag_text)
    if not m:
        raise ValueError("p%d: card number not read: %r" % (page_no, tag_text))
    name = re.sub(r"^[·\s]+", "", text_of(name_cells))
    body = [c for c in area if c.top >= 190]
    lab = find_labels(body)
    for k in ("org", "how", "coach", "link", "step"):
        if k not in lab:
            raise ValueError("p%d %s: no %s label" % (page_no, name, k))
    is_label = set(id(c) for c in lab.values())
    body = [c for c in body if id(c) not in is_label]
    up_x = lab["org"].x0 - 3
    low_x = lab["link"].x0 - 3
    low_top = min(lab["coach"].top, lab["link"].top)
    for c in body:
        outside_diagram = c.x0 >= up_x or c.top >= low_top - 1
        if outside_diagram and c.bold and 6.8 <= c.size <= 7.6 and c.col != "8391a0":
            raise ValueError("p%d %s: a section this reader does not know: %r" % (page_no, name, c.text))

    org = [c for c in body if c.x0 >= up_x and lab["org"].top < c.top < lab["how"].top]
    how = [c for c in body if c.x0 >= up_x and lab["how"].top < c.top < low_top - 1]
    cap = [c for c in body if c.x0 < up_x and c.top < low_top - 1 and c.bold and c.col == "8391a0"]
    in_diagram = [c for c in body if c.x0 < up_x and c.top < low_top - 1 and c not in cap]
    coach = [c for c in body if c.x0 < low_x and c.top > lab["coach"].top]
    link = [c for c in body if c.x0 >= low_x and lab["link"].top < c.top < lab["step"].top]
    step = [c for c in body if c.x0 >= low_x and c.top > lab["step"].top]

    # coaching points: a bold coloured word, then the line in regular weight
    points = []
    for line in lines_in(coach):
        i = 0
        while i < len(line) and line[i].bold:
            i += 1
        word_cells, rest = line[:i], line[i:]
        if word_cells:
            points.append({"word": join_cells(word_cells), "lines": []})
        if not points:
            raise ValueError("p%d %s: coaching points start without a word: %r" % (page_no, name, line))
        if any(c.bold for c in rest):
            raise ValueError("p%d %s: bold text inside a coaching line: %r" % (page_no, name, line))
        if rest:
            points[-1]["lines"].append(join_cells(rest))
    for p in points:
        p["line"] = join_lines(p.pop("lines"))

    link_text = text_of([c for c in link if c.italic and not c.bold])
    ask_text = text_of([c for c in link if c.bold])
    other = [c for c in link if not c.italic]
    if other:
        raise ValueError("p%d %s: unexpected text under link: %r" % (page_no, name, other))

    steps = {}
    cur = None
    for line in lines_in(step):
        i = 0
        while i < len(line) and line[i].bold:
            i += 1
        if i:
            cur = join_cells(line[:i])
            if cur in steps:
                raise ValueError("p%d %s: step %s twice" % (page_no, name, cur))
            steps[cur] = []
        if cur is None:
            raise ValueError("p%d %s: step text before Easier/Harder: %r" % (page_no, name, line))
        if line[i:]:
            steps[cur].append(join_cells(line[i:]))
    steps = {k: join_lines(v) for k, v in steps.items()}

    box = None
    for b in boxes:
        bx = b[0] * 959.76
        if xr[0] <= bx < xr[1]:
            box = b
    return {
        "n": int(m.group(1)), "tag": m.group(2).strip(), "name": name,
        "mins": int(re.search(r"\d+", mins_cell[0].text).group(0)), "page": page_no, "box": box,
        "caption": text_of(cap), "org": text_of(org), "how": text_of(how), "points": points,
        "link": link_text, "ask": ask_text, "steps": steps,
        "diagramText": [join_cells(l) for l in lines_in(in_diagram)],
    }


def game_day(cells):
    """Page 5: four tiles, three lists and the closing banner."""
    tiles = []
    heads = sorted([c for c in cells if 175 <= c.top < 200 and c.bold and c.size > 10], key=lambda c: c.x0)
    for h in heads:
        col = [c for c in cells if 175 <= c.top < 285 and abs(c.x0 - h.x0) < 2 and c is not h]
        mins = [c for c in col if c.bold and re.fullmatch(r"\s*\d+\s*min\s*", c.text)]
        txt = [c for c in col if not c.bold]
        m = re.match(r"^(\d+)\s+(.*)$", re.sub(r"\s+", " ", h.text).strip())
        if not (m and mins and txt):
            raise ValueError("game day tile not read: %r" % h)
        tiles.append({"n": int(m.group(1)), "name": m.group(2), "mins": int(re.search(r"\d+", mins[0].text).group(0)), "text": text_of(txt)})
    lists = {}
    heads = sorted([c for c in cells if 285 <= c.top < 305 and c.bold], key=lambda c: c.x0)
    edges = [h.x0 - 5 for h in heads] + [960]
    for i, h in enumerate(heads):
        col = [c for c in cells if 305 <= c.top < 455 and edges[i] <= c.x0 < edges[i + 1]]
        items = []
        for line in lines_in(col):
            if line[0].text.strip() == "•":
                items.append([])
                line = line[1:]
            if not items:
                raise ValueError("list %r: text before the first bullet" % h.text)
            if line:
                items[-1].append(join_cells(line))
        lists[re.sub(r"\s+", " ", h.text).strip()] = [join_lines(i) for i in items]
    banner = [c for c in cells if 455 <= c.top < 490]
    return {"tiles": tiles, "lists": lists,
            "bannerHead": text_of([c for c in banner if c.bold]), "bannerLine": text_of([c for c in banner if not c.bold])}


def read_plan(path):
    """Everything on the five pages, as written."""
    with pdfplumber.open(path) as pdf:
        if len(pdf.pages) != 5:
            raise ValueError("expected 5 pages, found %d" % len(pdf.pages))
        pages = []
        for i, page in enumerate(pdf.pages, start=1):
            if abs(page.width - 959.76) > 1 or abs(page.height - 540) > 1:
                raise ValueError("page %d is %s x %s, not the template size" % (i, page.width, page.height))
            cells = cells_of(page)
            pages.append({"n": i, "cells": cells, "boxes": diagram_boxes(page), "header": header(cells)})
    out = {"headers": [p["header"] for p in pages], "focus": focus_panel(pages[0]["cells"]), "cards": []}
    out["cards"].append(block_card(pages[0]["cells"], RIGHT_CARD, 1, pages[0]["boxes"]))
    for p in pages[1:4]:
        out["cards"].append(block_card(p["cells"], LEFT_CARD, p["n"], p["boxes"]))
        out["cards"].append(block_card(p["cells"], RIGHT_CARD, p["n"], p["boxes"]))
    out["gameDay"] = game_day(pages[4]["cells"])
    out["boxes"] = [p["boxes"] for p in pages]
    return out
