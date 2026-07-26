"""Extraction pipeline: raw book text -> app/data.js

Reads the four downloaded books, segments them into chapters, and extracts:
  - character mentions per chapter (via an alias lexicon)
  - character co-occurrence within paragraphs (network edges)
  - dialogue lines with speaker attribution (regex over quote + speech verb)
  - a sentiment arc per chapter (lexicon-based)
  - spell usage per book (curated incantation list)
  - word frequencies and per-book distinctive words

Everything is plain Python stdlib. Output is a single JS file the dashboard
loads via <script>, so the app works from file:// without a server.

The four source files use three different chapter conventions (OCR quirks),
handled per book below.
"""

import difflib
import json
import os
import re
from collections import Counter, defaultdict

CORPUS_DIR = os.path.join(os.path.dirname(__file__), "corpus")
OUT_PATH = os.path.join(os.path.dirname(__file__), "app", "data.js")

BOOK_TITLES = [
    "The Sorcerer's Stone",
    "The Chamber of Secrets",
    "The Prisoner of Azkaban",
    "The Goblet of Fire",
]

# Book 2's chapter markers were destroyed by OCR; its titles appear as
# standalone ALL-CAPS lines, sometimes wrapped. We match this canonical list
# in reading order instead.
BOOK2_TITLES = [
    "The Worst Birthday", "Dobby's Warning", "The Burrow",
    "At Flourish and Blotts", "The Whomping Willow", "Gilderoy Lockhart",
    "Mudbloods and Murmurs", "The Deathday Party", "The Writing on the Wall",
    "The Rogue Bludger", "The Dueling Club", "The Polyjuice Potion",
    "The Very Secret Diary", "Cornelius Fudge", "Aragog",
    "The Chamber of Secrets", "The Heir of Slytherin", "Dobby's Reward",
]

CHARACTERS = {
    "harry":      ("Harry Potter", ["Harry"]),
    "ron":        ("Ron Weasley", ["Ron"]),
    "hermione":   ("Hermione Granger", ["Hermione"]),
    "dumbledore": ("Albus Dumbledore", ["Dumbledore"]),
    "snape":      ("Severus Snape", ["Snape"]),
    "hagrid":     ("Rubeus Hagrid", ["Hagrid"]),
    "malfoy":     ("Draco Malfoy", ["Malfoy", "Draco"]),
    "voldemort":  ("Lord Voldemort", ["Voldemort", "You-Know-Who", "Dark Lord"]),
    "mcgonagall": ("Minerva McGonagall", ["McGonagall"]),
    "neville":    ("Neville Longbottom", ["Neville"]),
    "ginny":      ("Ginny Weasley", ["Ginny"]),
    "fred":       ("Fred Weasley", ["Fred"]),
    "george":     ("George Weasley", ["George"]),
    "dobby":      ("Dobby", ["Dobby"]),
    "sirius":     ("Sirius Black", ["Sirius"]),
    "lupin":      ("Remus Lupin", ["Lupin"]),
    "pettigrew":  ("Peter Pettigrew", ["Pettigrew", "Wormtail"]),
    "quirrell":   ("Quirinus Quirrell", ["Quirrell"]),
    "lockhart":   ("Gilderoy Lockhart", ["Lockhart"]),
    "moody":      ("Alastor Moody", ["Moody"]),
    "cedric":     ("Cedric Diggory", ["Cedric"]),
    "krum":       ("Viktor Krum", ["Krum"]),
    "fleur":      ("Fleur Delacour", ["Fleur"]),
    "vernon":     ("Uncle Vernon", ["Vernon"]),
    "dudley":     ("Dudley Dursley", ["Dudley"]),
}

SPELLS = [
    "Alohomora", "Wingardium Leviosa", "Expelliarmus", "Expecto Patronum",
    "Lumos", "Nox", "Accio", "Avada Kedavra", "Crucio", "Imperio",
    "Stupefy", "Riddikulus", "Obliviate", "Petrificus Totalus",
    "Locomotor Mortis", "Serpensortia", "Tarantallegra", "Rictusempra",
    "Finite Incantatem", "Impedimenta", "Reducto", "Sonorus",
    "Priori Incantatem", "Morsmordre", "Reparo", "Diffindo", "Engorgio",
    "Aparecium", "Waddiwasi", "Dissendium", "Mobiliarbus", "Ferula",
    "Densaugeo", "Furnunculus", "Point Me", "Enervate",
]

SPEECH_VERBS = (
    "said|says|asked|shouted|whispered|yelled|muttered|replied|snapped|"
    "growled|roared|cried|murmured|bellowed|hissed|sighed|gasped|groaned|"
    "moaned|sobbed|screamed|answered|added|began|called|croaked|demanded|"
    "exclaimed|grunted|insisted|laughed|mumbled|ordered|panted|pleaded|"
    "repeated|retorted|sneered|snarled|squeaked|stammered|suggested|urged|"
    "warned|wailed|whimpered|breathed|shrieked|spat|told|wondered|piped|"
    "squealed|barked|chuckled|grumbled|interrupted|corrected|finished"
)

POSITIVE = set("""
good great happy happily glad love loved wonderful delighted delight cheerful
laugh laughed laughing laughter smile smiled smiling grin grinned brilliant
excellent best friend friends friendly warm safe safely won win winning
victory celebrate celebration hug hugged proud pride pleased pleasure joy
excited excitement amazing beautiful bright cheered cheering thanked thanks
comfort comfortable kind kindly gently magnificent marvelous perfect
splendid success successful triumph favorite lucky luckily relief relieved
""".split())

NEGATIVE = set("""
bad terrible horrible horribly awful fear feared afraid scared frightened
terrified terror dread dark darkness dead death die died dying kill killed
killing murder murdered pain painful hurt hurting cry crying tears scream
screamed screaming angry angrily anger furious fury rage hate hated hatred
evil cruel cruelly danger dangerous worried worry worrying panic nervous
nervously miserable misery sad sadly unhappy alone lonely lost losing
enemy enemies attack attacked cursed curse wound wounded blood bleeding
broken threat threatened trouble weak sick cold shiver shivering trembling
trembled sobbed nightmare grim doom despair
""".split())

STOPWORDS = set("""
the a an and or but if then than so as of to in on at by for with from into
out up down over under again once here there all any both each few more most
other some such no nor not only own same too very can will just don should
now i me my we our you your he him his she her it its they them their what
which who whom this that these those am is are was were be been being have
has had having do does did doing would could ought im youre hes shes its
werent isnt arent wasnt dont didnt couldnt wouldnt shouldnt cant wont aint
said got get go going went came come back one two didn wasn couldn wouldn
know knew like looked look see saw well still around about because before
after through where when how off him himself herself them themselves
something anything nothing everything someone anyone everyone way thing
things right left never ever even much many made make let want wanted
told say says asked yeah oh right little told though thought yes
""".split())


def load_book(n):
    path = os.path.join(CORPUS_DIR, f"book{n}.txt")
    with open(path, encoding="latin-1") as f:
        return f.read()


def paragraphs_from(text):
    """Split raw text into paragraphs, joining OCR line-wrapping."""
    paras = []
    for block in re.split(r"\n\s*\n", text):
        p = " ".join(line.strip() for line in block.split("\n")).strip()
        if p:
            paras.append(p)
    return paras


def split_chapters_marked(text):
    """Books 1 & 3: 'CHAPTER ONE' lines followed by an all-caps title."""
    parts = re.split(r"^CHAPTER\s+[A-Z\-]+\s*$", text, flags=re.M)
    chapters = []
    for part in parts[1:]:
        lines = part.strip().split("\n")
        title = lines[0].strip().title()
        chapters.append({"title": title, "paragraphs": paragraphs_from("\n".join(lines[1:]))})
    return chapters


def split_chapters_book2(text):
    """Book 2: the OCR destroyed most chapter markers ('C H4 A P T E R'...),
    so recovery happens in two passes:

    1. Anchor pass — fuzzy-match the canonical chapter titles, in reading
       order, against standalone ALL-CAPS lines (titles are sometimes wrapped
       across lines and contain OCR noise like 'AT F L 0 V RR 11 $ H').
    2. Interpolation pass — titles the OCR erased entirely still get a
       chapter: the text between two located anchors is split at paragraph
       boundaries into equal word-count parts, one per missing title. Those
       boundaries are estimates, so their titles are prefixed with '≈'.
    """
    lines = text.split("\n")
    norm = lambda s: re.sub(r"[^A-Z]", "", s.upper())

    def is_caps(s):
        letters = re.sub(r"[^A-Za-z]", "", s)
        return bool(letters) and letters == letters.upper()

    # -- pass 1: locate title anchors
    anchors = []  # (title_index, line_idx, lines_consumed)
    pos = 3  # skip the book-title header
    for t_idx, title in enumerate(BOOK2_TITLES):
        target = norm(title)
        for i in range(pos, len(lines)):
            s = lines[i].strip()
            if not s or '"' in s or len(s) > 45 or not is_caps(s):
                continue
            joined, consumed = norm(s), 1
            while (len(joined) < len(target) and consumed < 3
                   and i + consumed < len(lines) and is_caps(lines[i + consumed].strip() or "a")):
                joined += norm(lines[i + consumed])
                consumed += 1
            if difflib.SequenceMatcher(None, joined, target).ratio() >= 0.72:
                anchors.append((t_idx, i, consumed))
                pos = i + consumed
                break

    # -- pass 2: fill the gaps between anchors with equal word-count splits
    if not anchors:  # should never happen for this corpus, but fail soft
        return [{"title": "Full text", "paragraphs": paragraphs_from(text)}]
    chapters = []
    for k, (t_idx, i, consumed) in enumerate(anchors):
        next_t, next_line = (anchors[k + 1][0], anchors[k + 1][1]) \
            if k + 1 < len(anchors) else (len(BOOK2_TITLES), len(lines))
        span = paragraphs_from("\n".join(lines[i + consumed:next_line]))
        titles = BOOK2_TITLES[t_idx:next_t]  # first is anchored, rest missing
        if len(titles) > 1:
            print(f"  book 2: interpolating {len(titles) - 1} chapter(s) after '{titles[0]}'")
        chapters.extend(split_evenly(span, titles))
    return chapters


def split_evenly(paragraphs, titles):
    """Split a paragraph list into len(titles) chapters of ~equal word count.
    The first title's boundary is exact (it was anchored); the rest are
    estimates and get an '≈' prefix so the UI stays honest about it."""
    words = [len(p.split()) for p in paragraphs]
    target = sum(words) / len(titles)
    out, start, acc = [], 0, 0
    for n, title in enumerate(titles):
        if n == len(titles) - 1:
            end = len(paragraphs)
        else:
            end = start
            while end < len(paragraphs) and acc < target * (n + 1):
                acc += words[end]
                end += 1
        out.append({"title": ("≈ " + title if n else title),
                    "paragraphs": paragraphs[start:end]})
        start = end
    return out


def split_chapters_book4(text):
    """Book 4 has no chapter markers in the body, but its table of contents
    lists page numbers. We map page fractions onto character offsets to get
    approximate chapter boundaries (good enough for chapter-level charts)."""
    lines = text.split("\n")
    toc = []  # (title, page)
    for line in lines[:134]:
        m = re.match(r"^(.+?)\s*-\s*(\d+)\s*$", line.strip())
        if m and not m.group(1).isupper():
            toc.append((m.group(1).strip(), int(m.group(2))))
    body_start = text.index("The villagers of Little Hangler")  # first paragraph
    body = text[body_start:]
    last_page = toc[-1][1] + (toc[-1][1] - toc[-2][1])  # extrapolate final page
    chapters = []
    for k, (title, page) in enumerate(toc):
        a = int(len(body) * (page - 1) / last_page)
        b = int(len(body) * ((toc[k + 1][1] - 1) if k + 1 < len(toc) else last_page) / last_page)
        chapters.append({"title": title, "paragraphs": paragraphs_from(body[a:b])})
    return chapters


def distinctive_words(freq, total_freq, min_count):
    """Words this sub-corpus over-uses vs. the rest: relative-frequency ratio
    with add-one smoothing. Returns [{'w': word, 'n': count, 'r': ratio}]."""
    n_here = sum(freq.values()) or 1
    n_rest = (sum(total_freq.values()) - n_here) or 1
    scored = []
    for w, c in freq.items():
        if c < min_count:
            continue
        rest = total_freq[w] - c
        ratio = (c / n_here) / ((rest + 1) / n_rest)
        scored.append((round(ratio, 1), c, w))
    scored.sort(reverse=True)
    return [{"w": w, "n": c, "r": r} for r, c, w in scored]


def build_alias_regexes():
    regexes = {}
    for cid, (_, aliases) in CHARACTERS.items():
        pattern = r"\b(" + "|".join(re.escape(a) for a in aliases) + r")\b"
        regexes[cid] = re.compile(pattern)
    return regexes


def extract():
    alias_re = build_alias_regexes()
    dialogue_re = re.compile(r'"([^"]{2,400})"')
    verb_after = re.compile(r'^[\s,.!?-]{0,3}(?:' + SPEECH_VERBS + r')\s+(?:[A-Z][a-z]+\.\s+)?([A-Z][a-zA-Z\-]+)')
    name_first = re.compile(r'^[\s,.!?-]{0,3}([A-Z][a-zA-Z\-]+)\s+(?:' + SPEECH_VERBS + r')\b')

    books = []
    mentions = []      # [book][chapter][charId] = count
    sentiment = []     # [book][chapter] = score per 1000 words
    cooc = defaultdict(int)
    dialogue = []
    spell_counts = defaultdict(lambda: [0, 0, 0, 0])
    word_freq_per_book = []
    stats = []

    for b in range(4):
        text = load_book(b + 1)
        if b + 1 in (1, 3):
            chapters = split_chapters_marked(text)
        elif b + 1 == 2:
            chapters = split_chapters_book2(text)
        else:
            chapters = split_chapters_book4(text)

        for spell in SPELLS:
            spell_counts[spell][b] = len(re.findall(re.escape(spell), text, re.I))

        book_mentions, book_sent = [], []
        wordcount = 0
        freq = Counter()
        for ch in chapters:
            ch_mentions = Counter()
            ch_words = 0
            pos = neg = 0
            for para in ch["paragraphs"]:
                present = set()
                for cid, rx in alias_re.items():
                    n = len(rx.findall(para))
                    if n:
                        ch_mentions[cid] += n
                        present.add(cid)
                for x in present:
                    for y in present:
                        if x < y:
                            cooc[(x, y)] += 1
                words = re.findall(r"[a-zA-Z']+", para.lower())
                ch_words += len(words)
                for w in words:
                    if w in POSITIVE:
                        pos += 1
                    elif w in NEGATIVE:
                        neg += 1
                    if len(w) > 2 and w not in STOPWORDS:
                        freq[w] += 1
                # dialogue with speaker attribution
                for m in dialogue_re.finditer(para):
                    tail = para[m.end():m.end() + 60]
                    vm = verb_after.match(tail) or name_first.match(tail)
                    if vm:
                        speaker = next(
                            (cid for cid, rx in alias_re.items() if rx.search(vm.group(1))), None)
                        if speaker:
                            dialogue.append({"b": b, "c": len(book_mentions),
                                             "s": speaker, "t": m.group(1)})
            wordcount += ch_words
            book_mentions.append(dict(ch_mentions))
            book_sent.append(round(1000 * (pos - neg) / max(ch_words, 1), 2))

        books.append({"title": BOOK_TITLES[b],
                      "chapters": [{"title": c["title"], "paragraphs": c["paragraphs"]}
                                   for c in chapters]})
        mentions.append(book_mentions)
        sentiment.append(book_sent)
        word_freq_per_book.append(freq)
        stats.append({"words": wordcount, "chapters": len(chapters),
                      "paragraphs": sum(len(c["paragraphs"]) for c in chapters)})
        print(f"book {b+1}: {len(chapters)} chapters, {wordcount:,} words")

    # per-book distinctive words: frequency ratio vs the rest of the corpus
    total_freq = Counter()
    for f in word_freq_per_book:
        total_freq.update(f)
    distinctive = []
    for b, f in enumerate(word_freq_per_book):
        distinctive.append(distinctive_words(f, total_freq, min_count=12)[:15])

    # character "voices": the words each speaker uses far more than everyone
    # else does *in dialogue* — same ratio scoring, but the reference corpus
    # is all attributed speech rather than all narration
    speech_freq = defaultdict(Counter)
    all_speech = Counter()
    for d in dialogue:
        for w in re.findall(r"[a-zA-Z']+", d["t"].lower()):
            if w not in STOPWORDS:
                speech_freq[d["s"]][w] += 1
                all_speech[w] += 1
    voices = {cid: distinctive_words(f, all_speech, min_count=6)[:12]
              for cid, f in speech_freq.items()}

    top_words = [{"w": w, "n": n} for w, n in total_freq.most_common(40)]
    spells_out = [{"name": s, "counts": spell_counts[s], "total": sum(spell_counts[s])}
                  for s in SPELLS if sum(spell_counts[s]) > 0]
    spells_out.sort(key=lambda s: -s["total"])
    edges = [{"a": a, "b": b2, "w": w} for (a, b2), w in cooc.items() if w >= 8]

    data = {
        "bookTitles": BOOK_TITLES,
        "books": books,
        "characters": {cid: {"name": name, "aliases": aliases}
                       for cid, (name, aliases) in CHARACTERS.items()},
        "mentions": mentions,
        "sentiment": sentiment,
        "edges": edges,
        "dialogue": dialogue,
        "spells": spells_out,
        "topWords": top_words,
        "distinctive": distinctive,
        "voices": voices,
        "stats": stats,
    }

    os.makedirs(os.path.dirname(OUT_PATH), exist_ok=True)
    with open(OUT_PATH, "w") as f:
        f.write("window.CORPUS = ")
        json.dump(data, f)
        f.write(";\n")
    print(f"\nwrote {OUT_PATH} ({os.path.getsize(OUT_PATH):,} bytes)")
    print(f"dialogue lines attributed: {len(dialogue):,}")
    print(f"network edges: {len(edges)}")


if __name__ == "__main__":
    extract()
