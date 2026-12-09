"""Download chosen articles of the Catholic Encyclopedia (1913, public domain) from Wikisource.

Writes raw/catholic-encyclopedia.json: [{title, url, sections: [[heading, text], ...]}].
Run: python fetch_ce.py
"""
import json
import re
import time
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).parent
OUT = ROOT / "raw" / "catholic-encyclopedia.json"
API = "https://en.wikisource.org/w/api.php"
UA = {"User-Agent": "TheoAIStudyApp/1.0 (offline study library builder)"}

# Topics a theology / philosophy student often asks about. Several spellings are tried; missing ones are skipped.
TOPICS = [
    # Liturgy, rites, Eastern Churches, India
    "Liturgy", "Liturgy of the Mass", "Mass", "Roman Rite", "Rites", "Eastern Churches", "Chaldean Christians",
    "East Syrian Rite", "Syrian Rites", "Malabar", "Malabar Christians", "St. Thomas Christians", "Diamper",
    "Ecclesiastical Year", "Breviary", "Divine Office", "Canonical Hours", "Liturgical Colours", "Vestments",
    "Epiklesis", "Anaphora", "Sacrifice of the Mass", "Eucharist", "Real Presence of Christ in the Eucharist",
    "Liturgical Books", "Gregorian Chant", "Altar (in Liturgy)", "Missal", "Sacramentary", "Feasts",
    # Sacraments and doctrine
    "Sacraments", "Baptism", "Sacrament of Confirmation", "Sacrament of Penance", "Extreme Unction", "Holy Orders",
    "Sacrament of Marriage", "Grace", "Holy Ghost", "The Blessed Trinity", "Incarnation", "Redemption",
    "Original Sin", "Church", "Infallibility", "Tradition and Living Magisterium", "Revelation", "Faith",
    # Scripture
    "Exegesis", "Hermeneutics", "Canon of the Holy Scriptures", "Inspiration of the Bible", "Septuagint Version",
    "Vulgate", "Biblical Criticism (Higher)", "Gospel and Gospels", "Epistles of St. Paul", "Pentateuch",
    # Church history, Dark Ages, Middle Ages
    "Ecclesiastical History", "Middle Ages", "Dark Ages", "Crusades", "Conflict of Investitures", "Western Schism",
    "Greek Church", "Reformation", "Inquisition", "Arianism", "Nestorius and Nestorianism",
    "Monophysites and Monophysitism", "Gnosticism", "Pelagius and Pelagianism", "Council of Trent", "General Councils",
    "Iconoclasm", "Charlemagne", "Monasticism", "Benedictine Order", "Franciscan Order", "Order of Preachers",
    "Society of Jesus", "Carmelites", "Fathers of the Church", "Patrology", "Papal Elections", "Avignon",
    # Theology and philosophy
    "Theology", "Dogmatic Theology", "Moral Theology", "Mystical Theology", "Ascetical Theology", "Apologetics",
    "Philosophy", "Scholasticism", "Metaphysics", "Ontology", "Epistemology", "Ethics", "Thomism", "Neo-Scholasticism",
    "Neo-Platonism", "Stoics", "Aristotle", "Plato and Platonism", "Kant, Philosophy of", "Hegelianism", "Pantheism",
    "Agnosticism", "Modernism", "Rationalism", "Existence of God", "Soul", "Natural Law", "Causality", "Free Will",
    # People
    "St. Augustine of Hippo", "St. Thomas Aquinas", "St. Anselm", "Blessed John Duns Scotus", "Peter Abelard",
    "St. Bonaventure", "Averroes", "Avicenna", "St. Albertus Magnus", "Boethius", "St. John Damascene", "St. Ephraem",
    "St. Thomas the Apostle", "Origen and Origenism", "Tertullian", "St. Irenaeus", "St. Athanasius",
    # Other religions (as seen in 1913)
    # Other spellings used on Wikisource
    "The Roman Rite", "Blessed Trinity", "The Incarnation", "Biblical Exegesis", "The Reformation", "Confirmation",
    "Penance", "Saint Augustine of Hippo", "Saint Anselm", "John Duns Scotus", "Pierre Abélard", "Saint Albertus Magnus",
    "Anicius Manlius Severinus Boethius", "Carmelite Order", "Stoicism", "Kant (Philosophy of)", "Philosophy of Kant",
    "Immanuel Kant", "Real Presence", "Existence of God (Proofs)", "The Existence of God", "Liturgical Year",
    "Church Year", "Syriac Rites", "Syro-Chaldean Rite",
    "Brahminism", "Buddhism", "Mohammed and Mohammedanism", "Judaism", "Confucianism", "Taoism",
]


def api(params: dict) -> dict:
    url = API + "?" + urllib.parse.urlencode({**params, "format": "json", "formatversion": 2})
    for attempt in range(4):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
                return json.load(r)
        except Exception:
            time.sleep(3 * (attempt + 1))
    raise RuntimeError("Wikisource not reachable")


def strip_templates(s: str) -> str:
    out, depth, i = [], 0, 0
    while i < len(s):
        if s.startswith("{{", i):
            depth += 1
            i += 2
        elif s.startswith("}}", i) and depth:
            depth -= 1
            i += 2
        else:
            if not depth:
                out.append(s[i])
            i += 1
    return "".join(out)


def to_text(wt: str) -> list[list[str]]:
    wt = re.sub(r"<ref[^>]*/>|<ref[^>]*>.*?</ref>", "", wt, flags=re.S)
    wt = re.sub(r"<!--.*?-->", "", wt, flags=re.S)
    wt = strip_templates(wt)
    wt = re.sub(r"\{\|.*?\|\}", "", wt, flags=re.S)  # tables
    wt = re.sub(r"\[\[(?:File|Image|Category):[^\]]*\]\]", "", wt)
    wt = re.sub(r"\[\[(?:[^\]|]*\|)?([^\]]*)\]\]", r"\1", wt)
    wt = re.sub(r"\[https?://\S+ ([^\]]*)\]", r"\1", wt)
    wt = re.sub(r"'{2,}", "", wt)
    wt = re.sub(r"<[^>]+>", "", wt)
    wt = wt.replace("&nbsp;", " ")
    sections, head, buf = [], "", []
    for line in wt.split("\n"):
        m = re.match(r"^=+\s*(.*?)\s*=+$", line.strip())
        if m:
            if buf:
                sections.append([head, "\n".join(buf).strip()])
            head, buf = m.group(1), []
        else:
            buf.append(line)
    if buf:
        sections.append([head, "\n".join(buf).strip()])
    # Drop the bibliography / author lines at the end.
    clean = []
    for h, t in sections:
        t = re.split(r"\n\s*(?:Sources|Bibliography)\b", t)[0]
        t = re.sub(r"\n{3,}", "\n\n", t).strip()
        if len(t.split()) > 30 and not re.match(r"(Sources|Bibliography|About this page)", h, re.I):
            clean.append([h, t])
    return clean


def main():
    titles = [f"Catholic Encyclopedia (1913)/{t}" for t in TOPICS]
    found = {}
    for i in range(0, len(titles), 40):
        batch = titles[i : i + 40]
        data = api({"action": "query", "titles": "|".join(batch), "redirects": 1, "prop": "revisions",
                    "rvprop": "content", "rvslots": "main"})
        for p in data["query"]["pages"]:
            if p.get("missing") or not p.get("revisions"):
                continue
            wt = p["revisions"][0]["slots"]["main"]["content"]
            secs = to_text(wt)
            if secs:
                found[p["title"]] = secs
        time.sleep(4)
    out = [{
        "title": t.split("/", 1)[1],
        "url": "https://en.wikisource.org/wiki/" + urllib.parse.quote(t.replace(" ", "_")),
        "sections": s,
    } for t, s in found.items()]
    OUT.write_text(json.dumps(out, ensure_ascii=False, indent=0), encoding="utf-8")
    missing = [t for t in TOPICS if f"Catholic Encyclopedia (1913)/{t}" not in found]
    print(f"{len(out)} articles, {sum(len(' '.join(x[1] for x in a['sections']).split()) for a in out):,} words")
    print("missing:", ", ".join(missing))


if __name__ == "__main__":
    main()
