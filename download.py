"""Download the Harry Potter corpus (books 1-4) as plain text.

The raw texts are intentionally NOT committed to the repository (they are
copyrighted works). This script fetches them at runtime and caches them in
the corpus/ directory, which is gitignored.
"""

import os
import urllib.request

BASE = "https://raw.githubusercontent.com/amephraim/nlp/master/texts/"

BOOKS = [
    ("book1.txt", "J.%20K.%20Rowling%20-%20Harry%20Potter%201%20-%20Sorcerer's%20Stone.txt"),
    ("book2.txt", "J.%20K.%20Rowling%20-%20Harry%20Potter%202%20-%20The%20Chamber%20Of%20Secrets.txt"),
    ("book3.txt", "J.%20K.%20Rowling%20-%20Harry%20Potter%203%20-%20Prisoner%20of%20Azkaban.txt"),
    ("book4.txt", "J.%20K.%20Rowling%20-%20Harry%20Potter%204%20-%20The%20Goblet%20of%20Fire.txt"),
]

CORPUS_DIR = os.path.join(os.path.dirname(__file__), "corpus")


def download_all():
    os.makedirs(CORPUS_DIR, exist_ok=True)
    for filename, remote in BOOKS:
        path = os.path.join(CORPUS_DIR, filename)
        if os.path.exists(path) and os.path.getsize(path) > 100_000:
            print(f"  {filename}: cached ({os.path.getsize(path):,} bytes)")
            continue
        print(f"  {filename}: downloading...")
        urllib.request.urlretrieve(BASE + remote, path)
        print(f"  {filename}: done ({os.path.getsize(path):,} bytes)")


if __name__ == "__main__":
    print("Downloading corpus (books 1-4):")
    download_all()
