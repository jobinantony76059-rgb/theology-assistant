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
    ("p1catenaaureaco01thom", 1),
    ("p2catenaaureacomm01thom", 11),
    ("p3catenaaureacomm01thom", 22),
]
HEADER = re.compile(r"(ST\.?\s+MATTHEW|GOSPEL|ACCORDING|^[VYT][EF]R\.|^\d+\s*$|CHAP\.)", re.I)


def build_catena() -> list[dict]:
    chunks: list[dict] = []
    for ident, first_chapter in CATENA_PARTS:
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
                    "author": "Thomas Aquinas (compiler)", "work": "Catena Aurea on St. Matthew", "tradition": "Catholic",
                    "section": f"Matthew {chunk_chap}{verse}", "book": "Matthew", "chapter": chunk_chap,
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
                if n and chap <= n <= chap + 2 and n <= 28:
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


# ----------------------------------------------------------------- main
SOURCES = [
    ("Douay-Rheims Bible", build_bible),
    ("Summa Theologiae, Prima Pars", build_summa),
    ("Catena Aurea on Matthew", build_catena),
    ("Confessions of Augustine", build_confessions),
    ("Apostolic Fathers", build_apostolic_fathers),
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
