# Potter Corpus Explorer

An interactive tool for exploring the text of Harry Potter books 1–4 (~460,000
words). A zero-dependency Python pipeline downloads the corpus, extracts
structure and signals from it, and feeds a zero-dependency web dashboard with
six linked views: corpus overview, character timelines, a co-occurrence
network, a sentiment arc, dialogue attribution, and a full-text concordance.

![Overview](docs/overview.png)

## Demo video

> 🎬 **[Demo video placeholder — 60-second walkthrough will be embedded here]**

## Quick start

Requires Python 3 only — no pip installs, no build step, no frameworks.

```bash
python3 run.py
```

This downloads the books, runs the extraction, and opens the dashboard at
`http://localhost:8765`. Run steps individually with `python3 download.py`
and `python3 extract.py` (then open `app/index.html` in a browser).

## How it flows

```mermaid
flowchart LR
    A[Public plain-text<br>mirrors of books 1-4] -->|download.py<br>urllib, cached| B[corpus/*.txt<br>gitignored]
    B -->|extract.py| C{Per-book chapter<br>segmentation}
    C -->|"books 1 & 3:<br>CHAPTER markers"| D[Chapters +<br>paragraphs]
    C -->|"book 2: fuzzy-match<br>canonical titles (OCR)"| D
    C -->|"book 4: interpolate from<br>table-of-contents pages"| D
    D --> E[Character mentions<br>alias lexicon]
    D --> F[Co-occurrence edges<br>shared paragraphs]
    D --> G[Dialogue + speaker<br>quote & speech-verb regex]
    D --> H[Sentiment arc<br>pos/neg lexicon]
    D --> I[Spells, word stats<br>curated lists + ratios]
    E & F & G & H & I --> J[app/data.js<br>single JSON payload]
    J --> K[app/index.html<br>vanilla JS dashboard<br>6 interactive views]
```

## The six views

| View | What it shows | Techniques behind it |
|---|---|---|
| **Overview** | Stat tiles, spell-cast rankings, each book's most distinctive words | Curated incantation list; frequency-ratio scoring vs. the rest of the corpus |
| **Characters** | Mentions per chapter across all 87 chapters, up to 8 characters at once | Alias lexicon (`Voldemort` = "You-Know-Who" = "Dark Lord"), toggle chips, crosshair tooltip |
| **Network** | Who shares paragraphs with whom | Co-occurrence counting; custom force-directed canvas layout; hover to isolate, drag to rearrange |
| **Sentiment** | Emotional arc chapter by chapter, extremes annotated | Lexicon-based scoring per 1,000 words; diverging blue/red encoding around zero |
| **Dialogue** | Who speaks most, with readable samples of every speaker's lines | Quote extraction + speech-verb attribution ("…," said Ron) — 4,367 attributed lines |
| **Search** | Every occurrence of any word/phrase in context (KWIC concordance) | Client-side full-text scan with per-book hit counts |

![Characters](docs/characters.png)
![Network](docs/network.png)
![Sentiment](docs/sentiment.png)

## Core questions

**Why isn't the book text in the repository?**
The novels are copyrighted. The repo ships only code and derived aggregates;
`download.py` fetches the text at runtime from public mirrors and caches it in
the gitignored `corpus/` directory. `app/data.js` (which embeds paragraphs for
the concordance) is generated locally and gitignored for the same reason.

**How do you segment chapters when the source files disagree?**
Three strategies, chosen per file. Books 1 and 3 have clean `CHAPTER ONE`
markers. Book 2's markers were destroyed by OCR (`C H4 A P T E RR`,
`AT F L 0 V RR 11 $ H`), so canonical chapter titles are fuzzy-matched
(difflib, in reading order, against standalone all-caps lines); titles the OCR
erased entirely merge into the previous chapter with a build warning. Book 4
has no body markers at all, but its table of contents lists page numbers —
boundaries are interpolated from page fractions onto character offsets.

**How reliable is the dialogue attribution?**
It is deliberately high-precision, lower-recall: a line only counts when a
quotation is directly followed by a speech verb and a known character alias
(60+ verbs: said, bellowed, squeaked…). Unattributed dialogue is simply
excluded, so the "who speaks most" comparison stays trustworthy. Extending
recall (pronoun resolution, alternating-turn inference) is listed under
future work.

**Isn't lexicon sentiment crude?**
Yes, and it's labeled as such in the UI. It still recovers the shape you'd
expect — the arc dives at "The Death Eaters" and peaks at "Owl Post Again" —
which is exactly what a chapter-level overview is for. Swapping in VADER or a
transformer is a drop-in change at one function.

**Why no dependencies at all?**
A reviewer can run one command with a stock Python and a browser — nothing to
install, nothing to break. It also means every technique shown (fuzzy
matching, force layout, KWIC search, chart rendering) is implemented here,
not imported.

**Can the mention counts be trusted?**
Aliases are matched with word boundaries and case sensitivity, and ambiguous
tokens are excluded on purpose (e.g. "Potter" could be James; "Weasley" could
be five people; those aliases aren't used). Counts are therefore conservative
but consistent across characters.

## Repository layout

```
download.py    fetch + cache the corpus (stdlib urllib)
extract.py     all extraction logic -> app/data.js
run.py         one-command: download + extract + serve + open browser
app/           index.html, style.css, app.js — the dashboard, no libraries
docs/          screenshots
```

## With more time I would have…

- **Recovered book 2's lost chapters** by interpolating known chapter word
  counts, as done for book 4 — the fuzzy matcher recovers 11 of 18 titles and
  merges the rest.
- **Raised dialogue-attribution recall** with pronoun resolution and
  alternating-speaker inference within scenes, and measured precision/recall
  against a hand-labeled sample.
- **Added books 5–7** (the mirror used only hosts 1–4) for full series arcs.
- **TF-IDF-weighted character "voices"** — which words each character uses
  disproportionately in their dialogue.
- **Sentence-level sentiment with negation handling** (VADER-style) instead of
  raw lexicon counts.
- **Tests** for the chapter segmenters and the attribution regexes — the two
  most fragile parts.
