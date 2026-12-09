"""
Builds the starter library for Theology Assistant.

What it does:
  1. Downloads a small set of PUBLIC-DOMAIN texts (cached in library-build/raw/).
  2. Cleans them (removes Project Gutenberg headers/footers, page headers, etc.).
  3. Cuts them into passages of about 300-500 words, each with author, work and section.
  4. Writes library-build/out/chunks.jsonl  (then scripts/build-index.mjs makes the search index).

Run from the project folder:   python library-build/build_library.py
Needs only standard Python 3.11+ (no extra packages).
"""
from __future__ import annotations

import json
import re
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent
RAW = ROOT / "raw"
OUT = ROOT / "out"
UA = "Mozilla/5.0 (theology-assistant library builder)"

TARGET_WORDS = 350
MAX_WORDS = 500


# ----------------------------------------------------------------- helpers
def download(url: str, name: str) -> str:
    RAW.mkdir(parents=True, exist_ok=True)
    path = RAW / name
    if not path.exists():
        print(f"  downloading {url}")
        req = urllib.request.Request(url, headers={"User-Agent": UA})
        with urllib.request.urlopen(req, timeout=180) as r:
            path.write_bytes(r.read())
        time.sleep(1)  # be polite to the servers
    return path.read_text(encoding="utf-8", errors="replace").replace("\r\n", "\n")


def strip_gutenberg(text: str) -> str:
    start = re.search(r"^\*\*\* ?START OF (THE|THIS) PROJECT GUTENBERG.*$", text, re.M)
    end = re.search(r"^\*\*\* ?END OF (THE|THIS) PROJECT GUTENBERG.*$", text, re.M)
    return text[start.end() if start else 0 : end.start() if end else len(text)]


def clean(s: str) -> str:
    s = s.replace("_", "")  # Gutenberg italics markers
    s = re.sub(r"\[\d+\]", "", s)  # footnote markers like [12]
    s = re.sub(r"[ \t]+", " ", s)
    return s.strip()


def words(s: str) -> int:
    return len(s.split())


def split_long(text: str, max_words: int = MAX_WORDS) -> list[str]:
    """Split a long paragraph at sentence ends."""
    if words(text) <= max_words:
        return [text]
    parts, cur = [], []
    for sent in re.split(r"(?<=[.?!;:])\s+", text):
        cur.append(sent)
        if words(" ".join(cur)) >= TARGET_WORDS:
            parts.append(" ".join(cur))
            cur = []
    if cur:
        if parts and words(" ".join(cur)) < 80:
            parts[-1] += " " + " ".join(cur)
        else:
            parts.append(" ".join(cur))
    return parts


def group(paragraphs: list[str]) -> list[str]:
    """Join paragraphs into passages of about TARGET_WORDS."""
    out, cur = [], []
    for p in paragraphs:
        for piece in split_long(p):
            if cur and words(" ".join(cur)) + words(piece) > MAX_WORDS:
                out.append("\n\n".join(cur))
                cur = []
            cur.append(piece)
            if words("\n\n".join(cur)) >= TARGET_WORDS:
                out.append("\n\n".join(cur))
                cur = []
    if cur:
        if out and words("\n\n".join(cur)) < 80:
            out[-1] += "\n\n" + "\n\n".join(cur)
        else:
            out.append("\n\n".join(cur))
    return out


def paragraphs_of(lines: list[str]) -> list[str]:
    text = "\n".join(lines)
    return [clean(p.replace("\n", " ")) for p in re.split(r"\n\s*\n", text) if clean(p.replace("\n", " "))]


ROMAN = {"I": 1, "V": 5, "X": 10, "L": 50, "C": 100}


def roman(s: str) -> int | None:
    s = s.upper()
    if not s or any(c not in ROMAN for c in s):
        return None
    total = 0
    for i, c in enumerate(s):
        v = ROMAN[c]
        total += -v if i + 1 < len(s) and ROMAN[s[i + 1]] > v else v
    return total


# ----------------------------------------------------------------- 1. Douay-Rheims Bible
NEWADVENT_BOOK = {
    "Genesis": "gen", "Exodus": "exo", "Leviticus": "lev", "Numbers": "num", "Deuteronomy": "deu",
    "Josue": "jos", "Judges": "jdg", "Ruth": "rut", "1 Kings": "1sa", "2 Kings": "2sa", "3 Kings": "1ki",
    "4 Kings": "2ki", "1 Paralipomenon": "1ch", "2 Paralipomenon": "2ch", "1 Esdras": "ezr", "2 Esdras": "neh",
    "Tobias": "tob", "Judith": "jth", "Esther": "est", "Job": "job", "Psalms": "psa", "Proverbs": "pro",
    "Ecclesiastes": "ecc", "Canticle of Canticles": "son", "Wisdom": "wis", "Ecclesiasticus": "sir",
    "Isaias": "isa", "Jeremias": "jer", "Lamentations": "lam", "Baruch": "bar", "Ezechiel": "eze",
    "Daniel": "dan", "Osee": "hos", "Joel": "joe", "Amos": "amo", "Abdias": "oba", "Jonas": "jon",
    "Micheas": "mic", "Nahum": "nah", "Habacuc": "hab", "Sophonias": "zep", "Aggeus": "hag",
    "Zacharias": "zec", "Malachias": "mal", "1 Machabees": "1ma", "2 Machabees": "2ma", "Matthew": "mat",
    "Mark": "mar", "Luke": "luk", "John": "joh", "Acts": "act", "Romans": "rom", "1 Corinthians": "1co",
    "2 Corinthians": "2co", "Galatians": "gal", "Ephesians": "eph", "Philippians": "phi", "Colossians": "col",
    "1 Thessalonians": "1th", "2 Thessalonians": "2th", "1 Timothy": "1ti", "2 Timothy": "2ti", "Titus": "tit",
    "Philemon": "phm", "Hebrews": "heb", "James": "jam", "1 Peter": "1pe", "2 Peter": "2pe", "1 John": "1jo",
    "2 John": "2jo", "3 John": "3jo", "Jude": "jud", "Apocalypse": "rev",
}


def build_bible() -> list[dict]:
    text = strip_gutenberg(download("https://www.gutenberg.org/cache/epub/1581/pg1581.txt", "douay-rheims.txt"))
    chunks: list[dict] = []
    book = None
    chapter = 0
    verses: list[tuple[int, str]] = []
    cur_verse: list[str] | None = None

    def flush_chapter():
        nonlocal verses
        if not book or not verses:
            verses = []
            return
        code = NEWADVENT_BOOK.get(book)
        url = f"https://www.newadvent.org/bible/{code}{chapter:03d}.htm" if code else "https://www.gutenberg.org/ebooks/1581"
        group_v: list[tuple[int, str]] = []
        def emit():
            vs, ve = group_v[0][0], group_v[-1][0]
            chunks.append({
                "author": "Holy Bible", "work": "Douay-Rheims Bible", "tradition": "Catholic",
                "section": f"{book} {chapter}:{vs}" + (f"–{ve}" if ve != vs else ""),
                "book": book, "chapter": chapter, "vs": vs, "ve": ve, "url": url,
                "text": " ".join(f"{n} {t}" for n, t in group_v),
            })
        for v in verses:
            group_v.append(v)
            if sum(words(t) for _, t in group_v) >= TARGET_WORDS:
                emit()
                group_v = []
        if group_v:
            if chunks and chunks[-1].get("book") == book and chunks[-1]["chapter"] == chapter and sum(words(t) for _, t in group_v) < 60:
                last = chunks[-1]  # too short on its own: add to the previous passage
                last["text"] += " " + " ".join(f"{n} {t}" for n, t in group_v)
                last["ve"] = group_v[-1][0]
                last["section"] = f"{book} {chapter}:{last['vs']}–{last['ve']}"
            else:
                emit()
        verses = []

    for line in text.split("\n"):
        m = re.match(r"^(.+) Chapter (\d+)\s*$", line)
        if m and m.group(1) in NEWADVENT_BOOK:
            if cur_verse is not None:
                verses.append(cur_verse_num_text(cur_verse))
                cur_verse = None
            flush_chapter()
            book, chapter = m.group(1), int(m.group(2))
            continue
        vm = re.match(r"^(\d+):(\d+)\.\s+(.*)$", line)
        if vm and book:
            if cur_verse is not None:
                verses.append(cur_verse_num_text(cur_verse))
            cur_verse = [vm.group(2), vm.group(3)]
            continue
        if cur_verse is not None:
            if line.strip():
                cur_verse.append(line.strip())
            else:
                verses.append(cur_verse_num_text(cur_verse))
                cur_verse = None
    if cur_verse is not None:
        verses.append(cur_verse_num_text(cur_verse))
    flush_chapter()
    return chunks


def cur_verse_num_text(v: list[str]) -> tuple[int, str]:
    return int(v[0]), clean(" ".join(v[1:]))


# ----------------------------------------------------------------- 2. Summa Theologiae, Prima Pars
ORDINALS = "FIRST|SECOND|THIRD|FOURTH|FIFTH|SIXTH|SEVENTH|EIGHTH|NINTH|TENTH|ELEVENTH|TWELFTH|THIRTEENTH|FOURTEENTH|FIFTEENTH|SIXTEENTH"


def build_summa() -> list[dict]:
    text = strip_gutenberg(download("https://www.gutenberg.org/cache/epub/17611/pg17611.txt", "summa-prima-pars.txt"))
    lines = text.split("\n")
    start = next(i for i, l in enumerate(lines) if l.strip() == "QUESTION 1")
    chunks: list[dict] = []
    q = 0
    q_title = ""
    art = 0
    art_title = ""
    body: list[str] = []

    def flush():
        if not q or not body:
            return
        paras = [p for p in paragraphs_of(body) if not re.fullmatch(r"TREATISE ON .*", p)]
        if not paras:
            return
        if art:
            section = f"ST I, Q.{q}, A.{art}: {art_title}"
            url = f"https://www.newadvent.org/summa/1{q:03d}.htm#article{art}"
        else:
            section = f"ST I, Q.{q}: {q_title} (introduction)"
            url = f"https://www.newadvent.org/summa/1{q:03d}.htm"
        for piece in group(paras):
            chunks.append({
                "author": "Thomas Aquinas", "work": "Summa Theologiae (Prima Pars)", "tradition": "Catholic",
                "section": section, "url": url, "text": piece,
            })

    i = start
    while i < len(lines):
        line = lines[i].strip()
        qm = re.fullmatch(r"QUESTION (\d+)", line)
        am = re.match(rf"^({ORDINALS}) ARTICLE \[I, Q\. ?(\d+), Art\. ?(\d+)\]", line)
        if qm:
            flush()
            body = []
            q, art = int(qm.group(1)), 0
            j = i + 1
            while j < len(lines) and not lines[j].strip():
                j += 1
            q_title = lines[j].strip().title()
            i = j + 1
            continue
        if am:
            flush()
            body = []
            art = int(am.group(3))
            j = i + 1
            while j < len(lines) and not lines[j].strip():
                j += 1
            title = []
            while j < len(lines) and lines[j].strip():
                title.append(lines[j].strip())
                j += 1
            art_title = clean(" ".join(title))
            i = j
            continue
        body.append(lines[i])
        i += 1
    flush()
    return chunks


# ----------------------------------------------------------------- 3. Augustine, Confessions
def build_confessions() -> list[dict]:
    text = strip_gutenberg(download("https://www.gutenberg.org/cache/epub/3296/pg3296.txt", "confessions.txt"))
    chunks: list[dict] = []
    book = None
    body: list[str] = []

    def flush():
        if book and body:
            for piece in group(paragraphs_of(body)):
                chunks.append({
                    "author": "Augustine of Hippo", "work": "Confessions (tr. E. B. Pusey)", "tradition": "Early Church Fathers",
                    "section": f"Book {book}", "url": "https://www.gutenberg.org/ebooks/3296", "text": piece,
                })

    for line in text.split("\n"):
        m = re.fullmatch(r"BOOK ([IVXL]+)\s*", line.strip())
        if m:
            flush()
            book, body = m.group(1), []
            continue
        body.append(line)
    flush()
    return chunks


# ----------------------------------------------------------------- 4. The Apostolic Fathers (ANF vol. 1, 1870)
def af_author(title: str) -> tuple[str, str]:
    t = title.upper()
    if "IGNATIUS" in t and "MARTYRDOM" not in t:
        return "Ignatius of Antioch", title
    if "MARTYRDOM OF IGNATIUS" in t:
        return "Anonymous (early Church)", title
    if "CLEMENT" in t:
        return "Clement of Rome", title
    if "MARTYRDOM OF POLYCARP" in t or "SMYRNA" in t:
        return "Church of Smyrna", "The Martyrdom of Polycarp"
    if "POLYCARP" in t:
        return "Polycarp of Smyrna", title
    if "BARNABAS" in t:
        return "Epistle of Barnabas (anonymous)", title
    if "DIOGNETUS" in t:
        return "Anonymous (early Church)", title
    if "HERMAS" in t:
        return "Hermas", title
    if "PAPIAS" in t:
        return "Papias of Hierapolis", title
    return "Apostolic Fathers", title


def build_apostolic_fathers() -> list[dict]:
    text = strip_gutenberg(download("https://www.gutenberg.org/cache/epub/77576/pg77576.txt", "apostolic-fathers.txt"))
    lines = text.split("\n")
    chunks: list[dict] = []
    work = None
    section = ""
    body: list[str] = []
    started = False

    def flush():
        if work and body:
            author, title = af_author(work)
            paras = [p for p in paragraphs_of(body) if not re.fullmatch(r"[\W\d]*", p)]
            for piece in group(paras):
                chunks.append({
                    "author": author, "work": title.title().replace("Of ", "of ").replace("The ", "The ").replace("To ", "to "),
                    "tradition": "Early Church Fathers",
                    "section": section or "Text", "url": "https://www.gutenberg.org/ebooks/77576", "text": piece,
                })

    for line in lines:
        s = line.strip()
        heading = line.startswith("   ") and re.fullmatch(r"THE [A-ZÆ’'.,\- ]+\.", s)
        if heading and "CONTENTS" not in s and "WRITINGS OF THE APOSTOLIC" not in s and "APOSTOLIC FATHERS" not in s:
            started = True
            flush()
            work, section, body = s.rstrip("."), "", []
            continue
        if not started:
            continue
        if s.startswith("THE SPURIOUS EPISTLES") or s.startswith("MURRAY AND GIBB"):
            break
        cm = re.match(r"^CHAP\. ([IVXLC]+)\.?", s)
        hm = re.fullmatch(r"(VISION|COMMANDMENT|SIMILITUDE) [A-Z]+\.", s)
        if s == "INTRODUCTORY NOTICE.":
            flush()
            section, body = "Introductory notice (1870 editors)", []
            continue
        if cm or hm:
            flush()
            if hm:
                section = s.rstrip(".").title()
            else:
                n = roman(cm.group(1))
                base = section.split(", ch.")[0] if section.startswith(("Vision", "Commandment", "Similitude")) else ""
                section = (base + ", " if base else "") + f"ch. {n}"
            rest = s[cm.end():].strip(" —-") if cm else ""
            body = [rest] if rest else []
            continue
        body.append(line)
    flush()
    return chunks


# ----------------------------------------------------------------- 5. Catena Aurea on St Matthew (1864, OCR)
CATENA_PARTS = [
    ("Matthew", "p1catenaaureaco01thom", 1),
    ("Matthew", "p2catenaaureacomm01thom", 11),
    ("Matthew", "p3catenaaureacomm01thom", 22),
    ("Luke", "p1catenaaureaco03thom", 1),
    ("Luke", "p2catenaaureaco03thom", 11),
    ("John", "p1catenaaureacomme04thom", 1),
    ("John", "p2catenaaureacomme04thom", 11),
]
LAST_CHAPTER = {"Matthew": 28, "Mark": 16, "Luke": 24, "John": 21}
HEADER = re.compile(r"(ST\.?\s+(MATTHEW|MARK|LUKE|JOHN)|GOSPEL|ACCORDING|^[VYT][EF]R\.|^\d+\s*$|CHAP\.)", re.I)


def build_catena() -> list[dict]:
    chunks: list[dict] = []
    for gospel, ident, first_chapter in CATENA_PARTS:
        raw = download(f"https://archive.org/download/{ident}/{ident}_djvu.txt", f"{ident}.txt")
        lines = raw.split("\n")
        chap = 0
        started = False
        vs: list[int] = []
        paras: list[str] = []
        cur: list[str] = []
        chunk_chap = 0
        chunk_vs: list[int] = []
        buf_words: list[str] = []

        def emit():
            nonlocal buf_words, chunk_vs
            text = " ".join(buf_words).strip()
            if words(text) > 40:
                v = sorted(set(chunk_vs))
                verse = f" (vv. {v[0]}–{v[-1]})" if len(v) > 1 and v[-1] != v[0] else (f" (v. {v[0]})" if v else "")
                c = {
                    "author": "Thomas Aquinas (compiler)", "work": f"Catena Aurea on St. {gospel}", "tradition": "Catholic",
                    "section": f"{gospel} {chunk_chap}{verse}", "book": gospel, "chapter": chunk_chap,
                    "url": f"https://archive.org/details/{ident}", "text": text,
                }
                if v:
                    c["vs"], c["ve"] = v[0], v[-1]
                chunks.append(c)
            buf_words = []
            chunk_vs = []

        for line in lines:
            s = line.strip()
            cm = re.search(r"CHAP\.\s+([IVXLTl]+)", s)
            if cm:
                n = roman(cm.group(1).replace("l", "I").replace("T", "I").rstrip("L") or cm.group(1))
                if not started:
                    if n == first_chapter and len(s) < 20:
                        started, chap = True, n
                    continue
                if n and chap <= n <= chap + 2 and n <= LAST_CHAPTER[gospel]:
                    chap = n
                continue
            if not started:
                continue
            if re.match(r"^(INDEX|TABLE OF|LIST OF)", s):
                break
            vm = re.match(r"^[VYT][EF]R\.\s+(\d+)(?:\D+(\d+))?", s)
            if vm:
                chunk_vs.append(int(vm.group(1)))
                if vm.group(2):
                    chunk_vs.append(int(vm.group(2)))
                continue
            if HEADER.search(s) and len(s) < 60:
                continue
            if not s:
                continue
            if not buf_words:
                chunk_chap = chap
            if chap != chunk_chap and words(" ".join(buf_words)) > 120:
                emit()
                chunk_chap = chap
            if s.endswith("-"):
                s = s[:-1]
            buf_words.extend(s.split())
            if len(buf_words) >= TARGET_WORDS and re.search(r"[.?!]$", s):
                emit()
            elif len(buf_words) >= MAX_WORDS:
                emit()
        emit()
    return chunks


# ----------------------------------------------------------------- 6. More books (one flexible reader)
def build_summa_part(gid: int, fname: str, label: str, na: str, work: str) -> list[dict]:
    """Another part of the Summa (same layout as the Prima Pars). na = New Advent's number for the part."""
    text = strip_gutenberg(download(f"https://www.gutenberg.org/cache/epub/{gid}/pg{gid}.txt", fname))
    lines = text.split("\n")
    start = next(i for i, l in enumerate(lines) if l.strip() == "QUESTION 1")
    chunks: list[dict] = []
    q, q_title, art, art_title, body = 0, "", 0, "", []
    esc = re.escape(label)

    def flush():
        if not q or not body:
            return
        paras = [p for p in paragraphs_of(body) if not re.fullmatch(r"TREATISE ON .*", p)]
        if not paras:
            return
        if art:
            section, url = f"ST {label}, Q.{q}, A.{art}: {art_title}", f"https://www.newadvent.org/summa/{na}{q:03d}.htm#article{art}"
        else:
            section, url = f"ST {label}, Q.{q}: {q_title} (introduction)", f"https://www.newadvent.org/summa/{na}{q:03d}.htm"
        for piece in group(paras):
            chunks.append({"author": "Thomas Aquinas", "work": work, "tradition": "Catholic",
                           "section": section, "url": url, "text": piece})

    i = start
    while i < len(lines):
        line = lines[i].strip()
        qm = re.fullmatch(r"QUESTION (\d+)", line)
        am = re.match(rf"^({ORDINALS}) ARTICLE \[{esc}, Q\. ?(\d+), Art\. ?(\d+)\]", line)
        if qm or am:
            flush()
            body = []
            j = i + 1
            while j < len(lines) and not lines[j].strip():
                j += 1
            if qm:
                q, art = int(qm.group(1)), 0
                q_title = lines[j].strip().title()
                i = j + 1
            else:
                art = int(am.group(3))
                title = []
                while j < len(lines) and lines[j].strip():
                    title.append(lines[j].strip())
                    j += 1
                art_title = clean(" ".join(title))
                i = j
            continue
        body.append(lines[i])
        i += 1
    flush()
    return chunks


def nice_title(s: str) -> str:
    """BOOK XIV -> Book XIV, SURA XCVI.-THE SOIL -> Sura XCVI.-The Soil (keeps Roman numerals in capitals)."""
    small = {"of", "the", "and", "on", "in", "to", "a", "or", "for"}
    def fix(m: re.Match) -> str:
        w = m.group(0)
        if re.fullmatch(r"[IVXLC]+", w) and w not in ("CIVIL", "LIVID"):
            return w
        return w.lower() if w.lower() in small and m.start() > 0 else w.capitalize()
    return re.sub(r"[A-Za-z]+", fix, s)


def build_book(gid: int, author: str, work: str, tradition: str, heads: list[str],
               start: str | None = None, end: str | None = None, skip_start: int = 0) -> list[dict]:
    """A plain Gutenberg book. heads: regexes for heading lines (outer level first); start/end: where the text begins/ends."""
    text = strip_gutenberg(download(f"https://www.gutenberg.org/cache/epub/{gid}/pg{gid}.txt", f"pg{gid}.txt"))
    lines = text.replace("\r", "").split("\n")
    if start:
        hits = [i for i, l in enumerate(lines) if re.search(start, l.strip())]
        lines = lines[hits[min(skip_start, len(hits) - 1)]:] if hits else lines
    if end:
        e = next((i for i, l in enumerate(lines) if i > 50 and re.search(end, l.strip())), None)
        if e:
            lines = lines[:e]
    pats = [re.compile(h, re.I) for h in heads]
    level: list[str] = [""] * len(pats)
    chunks: list[dict] = []
    body: list[str] = []
    url = f"https://www.gutenberg.org/ebooks/{gid}"

    def label() -> str:
        return ", ".join(x for x in level if x) or work

    def flush():
        paras = [p for p in paragraphs_of(body) if not re.match(r"^\[?\d+\]", p) and words(p) >= 4]
        for piece in group(paras):
            chunks.append({"author": author, "work": work, "tradition": tradition,
                           "section": label(), "url": url, "text": piece})

    for raw in lines:
        line = raw.strip()
        hit = next((k for k, pat in enumerate(pats) if len(line) <= 90 and pat.search(line)), None)
        if hit is not None:
            flush()
            body = []
            name = re.sub(r"\[\d+\]|(?<=[A-Za-z])\d+|(?<=\.)\d+(?=-)", "", re.sub(r"\s+", " ", line)).strip(" .:-—")
            name = nice_title(name) if name.isupper() else name
            level[hit] = name[:70]
            for k in range(hit + 1, len(level)):
                level[k] = ""
            continue
        if re.fullmatch(r"FOOTNOTES:?|NOTES:?", line):
            flush()
            body = ["[0]"]  # footnote block: dropped until the next heading
            continue
        if body[:1] == ["[0]"]:
            continue
        body.append(raw)
    flush()
    return chunks


def build_ocr(ident: str, fname: str, author_of, work: str, tradition: str, start: str, end: str | None,
              heads: list[str]) -> list[dict]:
    """A scanned book from archive.org (OCR text): joins broken words, drops page headers and footnotes."""
    raw = download(f"https://archive.org/download/{ident}/{ident}_djvu.txt", fname)
    lines = raw.replace("\r", "").split("\n")
    s = next(i for i, l in enumerate(lines) if re.search(start, l))
    e = next((i for i, l in enumerate(lines) if i > s + 100 and end and re.search(end, l)), len(lines))
    lines = lines[s:e]
    pats = [re.compile(h) for h in heads]
    chunks: list[dict] = []
    section = ""
    body: list[str] = []
    url = f"https://archive.org/details/{ident}"

    def flush():
        text = "\n".join(body)
        text = re.sub(r"(\w)-\s*\n\s*(\w)", r"\1\2", text)  # in-\nhabitants -> inhabitants
        paras = []
        for p in re.split(r"\n\s*\n", text):
            p = re.sub(r"\s+", " ", p).strip()
            if words(p) < 25:
                continue  # page headers, page numbers, stray lines
            letters = sum(c.isalpha() for c in p)
            if letters < 0.7 * len(p.replace(" ", "")):
                continue  # garbled OCR
            if re.match(r"^\d+ ?[A-Z]", p) and words(p) < 60:
                continue  # footnote
            paras.append(clean(p))
        for piece in group(paras):
            chunks.append({"author": author_of(section), "work": work, "tradition": tradition,
                           "section": section or work, "url": url, "text": piece})

    for l in lines:
        t = re.sub(r"\s+", " ", l).strip()
        if t and len(t) <= 80 and any(p.search(t) for p in pats):
            flush()
            body = []
            section = nice_title(t.strip(" ."))
            continue
        body.append(l)
    flush()
    return chunks


def build_more() -> list[dict]:
    out: list[dict] = []
    out += build_summa_part(19950, "pg19950.txt", "III", "4", "Summa Theologiae (Tertia Pars)")
    for gid, vol in ((45304, "I"), (45305, "II")):
        out += build_book(gid, "Augustine of Hippo", f"The City of God (Vol. {vol}, tr. M. Dods)", "Early Church Fathers",
                          [r"^BOOK [A-Z]+\.(\[\d+\])?$"], start=r"^BOOK (FIRST|FOURTEENTH)\.")
    out += build_book(1653, "Thomas à Kempis", "The Imitation of Christ", "Catholic",
                      [r"^THE [A-Z]+ BOOK$", r"^CHAPTER [IVXL]+$"], start=r"^THE FIRST BOOK$", skip_start=1)
    out += build_book(14328, "Boethius", "The Consolation of Philosophy", "Catholic",
                      [r"^BOOK [IVX]+\.$", r"^(SONG|PROSE) [IVX]+\.?"], start=r"^BOOK I\.$", skip_start=1, end=r"^NOTES|^INDEX|^APPENDIX")
    out += build_book(18269, "Blaise Pascal", "Pensées (tr. W. F. Trotter)", "Catholic",
                      [r"^SECTION [IVX]+$"], start=r"^SECTION I$", end=r"^NOTES$")
    out += build_book(19690, "John Henry Newman", "Apologia pro Vita Sua", "Catholic",
                      [r"^(History of My Religious Opinions.*|Position of my Mind since 1845|PREFACE|NOTE [A-G]\..*|Mr\. Kingsley's Method of Disputation|True Mode of meeting Mr\. Kingsley)$"],
                      start=r"^History of My Religious Opinions$")
    out += build_book(14554, "Thomas L. Kinkead", "An Explanation of the Baltimore Catechism", "Catholic",
                      [r"^Lesson \d+$"], start=r"^Lesson 1$")
    out += build_book(1497, "Plato", "The Republic (tr. B. Jowett)", "Philosophy",
                      [r"^BOOK [IVX]+\.?$"], start=r"^BOOK I\.?$", skip_start=1)
    out += build_book(8438, "Aristotle", "Nicomachean Ethics (tr. F. H. Peters)", "Philosophy",
                      [r"^BOOK [IVX]+$", r"^Chapter [IVX]+\.?$"], start=r"^BOOK I$", skip_start=0, end=r"^INDEX")
    out += build_book(59, "René Descartes", "Discourse on the Method", "Philosophy",
                      [r"^PART [IVX]+$"], start=r"^PART I$", skip_start=1)
    out += build_book(2388, "Bhagavad Gita", "The Song Celestial (tr. E. Arnold)", "Hinduism",
                      [r"^CHAPTER [IVX]+$"], start=r"^CHAPTER I$")
    out += build_book(3283, "The Upanishads", "The Upanishads (tr. Swami Paramananda)", "Hinduism",
                      [r"^(Introduction|(Isa|Katha|Kena)-Upanishad)$"], start=r"^Introduction$", skip_start=1)
    out += build_book(2017, "The Dhammapada", "Dhammapada (tr. F. Max Müller)", "Buddhism",
                      [r"^Chapter [IVXL]+\. .+"], start=r"^Chapter I\. The Twin-Verses")
    out += build_book(216, "Laozi", "Tao Te Ching (tr. J. Legge)", "Taoism",
                      [r"^PART [I1]+\.?$"], start=r"^PART 1\.$")
    out += build_book(3330, "Confucius", "The Analects (tr. J. Legge)", "Confucianism",
                      [r"^BOOK [IVX]+\. .+"], start=r"^BOOK I\.")
    out += build_book(2800, "The Qur'an", "The Koran (tr. J. M. Rodwell)", "Islam",
                      [r"^SURA ?\d* ?[IVXLC]+\.? ?-?.+"], start=r"^SURA1? XCVI")
    # Eastern (Syriac) Fathers: St. Ephrem and Aphrahat (Nicene and Post-Nicene Fathers, Series II, Vol. 13).
    out += build_ocr("selectlibraryofn13schaff", "npnf2-13.txt",
                     lambda sec: "Aphrahat the Persian Sage" if "Demonstration" in sec else "Ephrem the Syrian",
                     "Hymns, Homilies and Demonstrations (NPNF II/13)", "Eastern (Syriac) Fathers",
                     r"^EPHRAIM\s+THE\s+SYRIAN,\s*$", None,
                     [r"^(THE )?(NISIBENE )?HYMNS? .{0,50}$", r"^HOMILY ON .{0,50}$", r"^(SELECT )?DEMONSTRATIONS? .{0,40}$",
                      r"^Demonstration [IVXL]+\.?.{0,50}$", r"^HYMN [IVXL]+\.?.{0,40}$", r"^HYMNS? ON .{0,50}$"])
    return out


def build_more2() -> list[dict]:
    """Philosophy (ancient, medieval, modern, Indian), Church history, a modern saint, and Aristotle's Metaphysics."""
    out: list[dict] = []
    ch = [r"^CHAPTER [IVXL]+\.?$"]
    out += build_book(61651, "Herbert E. Cushman", "A Beginner's History of Philosophy, Vol. 1: Ancient and Medieval", "Philosophy",
                      ch, start=r"^CHAPTER I$", end=r"^INDEX$")
    out += build_book(62663, "Herbert E. Cushman", "A Beginner's History of Philosophy, Vol. 2: Modern", "Philosophy",
                      ch, start=r"^CHAPTER I$", end=r"^INDEX$")
    out += build_book(1656, "Plato", "Apology (tr. B. Jowett)", "Philosophy", [], start=r"^APOLOGY$", skip_start=1)
    out += build_book(1658, "Plato", "Phaedo (tr. B. Jowett)", "Philosophy", [], start=r"^PHAEDO$", skip_start=1)
    out += build_book(6920, "Marcus Aurelius", "Meditations (tr. G. Long)", "Philosophy", [r"^BOOK [IVX]+\.$"], start=r"^BOOK I\.$")
    out += build_book(11224, "John Stuart Mill", "Utilitarianism", "Philosophy", [r"^CHAPTER [IVX]+\.$"],
                      start=r"^CHAPTER I\.$")
    out += build_book(4363, "Friedrich Nietzsche", "Beyond Good and Evil", "Philosophy", [r"^CHAPTER [IVX]+\. .+"],
                      start=r"^CHAPTER I\. PREJUDICES", skip_start=1)
    out += build_book(12956, "Surendranath Dasgupta", "A History of Indian Philosophy, Vol. 1", "Indian philosophy",
                      [r"^CHAPTER [IVXL]+$"], start=r"^CHAPTER I$", skip_start=1, end=r"^INDEX$")
    out += build_book(2526, "Patanjali", "The Yoga Sutras (tr. C. Johnston)", "Indian philosophy", [r"^BOOK [IV]+$"], start=r"^BOOK I$")
    out += build_book(38326, "Bede the Venerable", "Ecclesiastical History of the English Nation", "Church history",
                      [r"^Book [IVX]+$", r"^CHAP(TER)?\.? [IVXL]+\.?"], start=r"^Book I$", skip_start=1)
    out += build_book(61536, "Charles Oman", "The Dark Ages, 476–918", "Church history", ch, start=r"^CHAPTER I$", end=r"^INDEX$")
    out += build_book(16772, "Thérèse of Lisieux", "The Story of a Soul", "Catholic", [r"^CHAPTER [IVXL]+$"],
                      start=r"^CHAPTER I$")
    # Aristotle's Metaphysics, tr. J. H. McMahon (1857). The OCR'd book numbers are garbled, so label them in order.
    meta = build_ocr("metaphysicsaris00arisgoog", "metaphysicsaris00arisgoog.txt", lambda sec: "Aristotle",
                     "Metaphysics (tr. J. H. McMahon, 1857)", "Philosophy", r"^\s*BOOK\s+L\s*$", r"^QUESTIONS\s*$",
                     [r"^BOOK\s+[^ ]{1,5}( THE LESS\.?\*?)?$"])
    # Modern numbering (McMahon calls Book II "Book I the Less", so his later numbers are one lower).
    names = ["Book I (Alpha)", "Book II (little alpha)", "Book III (Beta)", "Book IV (Gamma)", "Book V (Delta)",
             "Book VI (Epsilon)", "Book VII (Zeta)", "Book VIII (Eta)", "Book IX (Theta)", "Book X (Iota)",
             "Book XI (Kappa)", "Book XII (Lambda)", "Book XIII (Mu)", "Book XIV (Nu)"]
    order: list[str] = []
    for c in meta:
        if c["section"] not in order:
            order.append(c["section"])
    for c in meta:
        c["section"] = names[min(order.index(c["section"]), len(names) - 1)]
    out += meta
    return out


def build_ce() -> list[dict]:
    """Catholic Encyclopedia (1913) articles: liturgy and rites, Church history, theology, philosophy, Scripture.
    Long articles are cut to their first ~2,500 words to keep the library small enough for phones."""
    path = ROOT / "raw" / "catholic-encyclopedia.json"
    if not path.exists():
        print("  (run fetch_ce.py first)")
        return []
    chunks: list[dict] = []
    for art in json.loads(path.read_text(encoding="utf-8")):
        budget = 2500
        for head, text in art["sections"]:
            if budget <= 0:
                break
            paras = [p for p in paragraphs_of(text.split("\n")) if words(p) >= 6]
            for piece in group(paras):
                if budget <= 0:
                    break
                budget -= words(piece)
                chunks.append({"author": "Catholic Encyclopedia (1913)", "work": art["title"],
                               "tradition": "Catholic Encyclopedia (1913)", "section": head or "Overview",
                               "url": art["url"], "text": piece})
    return chunks


def build_dictionary() -> list[dict]:
    """A Catholic Dictionary (W. E. Addis and T. Arnold, 1916 ed., public domain): short definitions, ~350 words each."""
    ident = "catholicdictiona00addi"
    raw = download(f"https://archive.org/download/{ident}/{ident}_djvu.txt", f"{ident}.txt")
    lines = raw.replace(chr(13), "").split(chr(10))
    start = next(i for i, l in enumerate(lines) if l.startswith("ABBOT."))
    head_re = re.compile(r"^([A-Z][A-Z'-]{2,}(?:,? [A-Z][A-Z'-]+)*)[.,]\s+(\S.*)$")
    entries: list[tuple[str, list[str]]] = []
    for l in lines[start:]:
        t = re.sub(r"\s+", " ", l).strip()
        m = head_re.match(t)
        if m and not re.match(r"^(INDEX OF|DICTIONARY|CATHOLIC)", t) or (m and t.startswith("INDEX OF PROHIBITED BOOKS (")):
            entries.append((m.group(1), [m.group(2)]))
        elif entries and t and not re.match(r"^\d+$|^[A-Z ]{3,}\s+\d+$|^\d+\s+[A-Z ]{3,}$", t):
            entries[-1][1].append(t)
    chunks = []
    for head, body in entries:
        text = re.sub(r"(\w)- (\w)", r"", " ".join(body))
        text = re.sub(r"\s+", " ", text).strip()
        if text.startswith("[See") or words(text) < 15:
            continue  # cross-references
        letters = sum(c.isalpha() for c in text)
        if letters < 0.7 * len(text.replace(" ", "")):
            continue
        cut = text.split()
        if len(cut) > 350:
            text = " ".join(cut[:350])
            text = text[: text.rfind(".") + 1] or text
        title = nice_title(head.title() if head.isupper() else head)
        chunks.append({"author": "W. E. Addis and T. Arnold", "work": "A Catholic Dictionary (1916)", "tradition": "Dictionary",
                       "section": title, "url": f"https://archive.org/details/{ident}", "text": f"{title}: {clean(text)}"})
    return chunks


LITURGY_URL = {
    "Syro-Malabar": "https://www.syromalabarchurch.in/",
    "Latin (Roman)": "https://www.vatican.va/archive/hist_councils/ii_vatican_council/documents/vat-ii_const_19631204_sacrosanctum-concilium_en.html",
    "Comparing the rites": "https://www.vatican.va/archive/hist_councils/ii_vatican_council/documents/vat-ii_decree_19641121_orientalium-ecclesiarum_en.html",
}


def build_liturgy() -> list[dict]:
    """Liturgy guide (written for Theo AI): the Syro-Malabar Qurbana and year, and the Latin (Roman) Mass and year."""
    items = json.loads((ROOT / "liturgy.json").read_text(encoding="utf-8"))
    return [{
        "author": "Theo AI study guide", "work": f"Liturgy guide: {it['rite']}", "tradition": "Liturgy guide",
        "section": it["t"], "url": it.get("u", LITURGY_URL.get(it["rite"], LITURGY_URL["Comparing the rites"])),
        "text": f"{it['rite']}: {it['t']}. {it['x']}",
    } for it in items]


# ----------------------------------------------------------------- 7. Church documents (Magisterium guide)
def build_magisterium() -> list[dict]:
    """One passage per Church document: what it is, when, a short summary in our own words, and the vatican.va link.
    (The documents' full texts are copyrighted, so only this guide is included.)"""
    docs = json.loads((ROOT / "magisterium.json").read_text(encoding="utf-8"))
    notes_file = json.loads((ROOT / "magisterium-notes.json").read_text(encoding="utf-8"))
    notes: dict[str, str] = notes_file["notes"]
    docs += notes_file["extra"]
    chunks = []
    seen = set()
    for d in docs:
        title = re.sub(r'^["“”]+|["“”]+(?=:|$)', "", d["title"]).replace('"', "").strip()
        title = re.sub(r"^(Encyclical Letter of His Holiness [\w ]+? (?=[A-Z][a-z]+ [A-Za-z]+$)|Apostolic Exhortation )", "", title)
        title = re.sub(r" of the Holy Father .*$", "", title)
        if d["author"] == "Second Vatican Council":
            title = " ".join(w.capitalize() for w in title.split())
        if d.get("subtitle") and re.search(r"(the|of|in|and|to)$", d["subtitle"]):
            d["subtitle"] = ""
        short = re.split(r"[:(]", title)[0].strip()
        if d["url"] in seen:
            continue
        seen.add(d["url"])
        low = short.lower().replace("’", "'")
        note = notes.get(d.get("key", "")) or next((v for k, v in notes.items() if not k.startswith("_") and low.startswith(k)), "")
        sub = d.get("subtitle") or ""
        if re.match(r"^of (the holy father|his holiness|pope)", sub, re.I) or len(sub) < 6:
            sub = ""
        head = f"{title} — {d['type']} of {d['author']} ({d['date']})."
        body = note or (
            f"{sub[:1].upper() + sub[1:]}. " if sub else ""
        ) + (
            "" if note else f"An official document of the Catholic Church's teaching (Magisterium) issued by {d['author']}. "
            "Read the full text on the Vatican website for its exact words and paragraph numbers."
        )
        text = f"{head} {body}".strip()
        chunks.append({
            "author": d["author"], "work": short, "tradition": "Magisterium",
            "section": f"{d['type']}, {d['date']}", "url": d["url"], "text": text,
        })
    return chunks


def build_doctrines() -> list[dict]:
    """Doctrine guide: each core teaching with where the Church teaches it (Catechism paragraphs, councils, documents)."""
    items = json.loads((ROOT / "doctrines.json").read_text(encoding="utf-8"))
    return [{
        "author": "Theo AI study guide", "work": "Doctrine guide: what the Church teaches and where",
        "tradition": "Magisterium", "section": it["d"], "url": "https://www.vatican.va/archive/ENG0015/_INDEX.HTM",
        "text": f"Doctrine: {it['d']}. What the Church teaches: {it['t']} Where it is taught: {it['s']}",
    } for it in items]


# ----------------------------------------------------------------- main
SOURCES = [
    ("Douay-Rheims Bible", build_bible),
    ("Summa Theologiae, Prima Pars", build_summa),
    ("Catena Aurea on Matthew", build_catena),
    ("Confessions of Augustine", build_confessions),
    ("Apostolic Fathers", build_apostolic_fathers),
    ("Church documents (Vatican II, encyclicals, exhortations)", build_magisterium),
    ("Doctrine guide", build_doctrines),
    ("More books: Summa III, City of God, spiritual classics, philosophy, world religions, Syriac Fathers", build_more),
    ("Philosophy, Indian philosophy, Church history, Metaphysics", build_more2),
    ("Catholic Encyclopedia (1913) articles", build_ce),
    ("Liturgy guide (Syro-Malabar and Latin)", build_liturgy),
    ("A Catholic Dictionary (Addis and Arnold)", build_dictionary),
]


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    all_chunks = []
    for name, fn in SOURCES:
        print(f"* {name}")
        c = fn()
        print(f"  {len(c)} passages, {sum(words(x['text']) for x in c):,} words")
        all_chunks.extend(c)
    with open(OUT / "chunks.jsonl", "w", encoding="utf-8") as f:
        for c in all_chunks:
            f.write(json.dumps(c, ensure_ascii=False) + "\n")
    print(f"Done: {len(all_chunks)} passages -> {OUT / 'chunks.jsonl'}")


if __name__ == "__main__":
    sys.exit(main())
