"""Lyrics fetch helper (uses syncedlyrics, which is installed alongside spotdl).

Usage: python fetch_lyrics.py "<artist title>"
Prints one JSON object: {"synced": bool, "text": str | null}. `text` is LRC
when synced, plain lyrics otherwise, and null when nothing was found.
"""

import json
import sys

import syncedlyrics


def main(query):
    # Prefer time-synced lyrics; fall back to plain text.
    text = syncedlyrics.search(query, synced_only=True)
    if text:
        print(json.dumps({"synced": True, "text": text}))
        return
    text = syncedlyrics.search(query, plain_only=True)
    print(json.dumps({"synced": False, "text": text or None}))


if __name__ == "__main__":
    main(sys.argv[1])
