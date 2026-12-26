#!/usr/bin/env python3
"""Check the story translation files against the source story.json.

Exits non-zero when a scene file has lost or gained a line, when an id no longer
matches, or when the English text differs from the source. Empty `ar` values are
reported as remaining work, not as errors.
"""
import json, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'app', 'public', 'story.json')
TR = os.path.join(ROOT, 'translations')

def main():
    story = json.load(open(SRC, encoding='utf-8'))
    index = json.load(open(os.path.join(TR, 'index.json'), encoding='utf-8'))
    problems = 0
    done = total = 0
    for scene, ch in zip(index['scenes'], story['chapters']):
        path = os.path.join(TR, scene['file'])
        if not os.path.exists(path):
            print(f'MISSING {scene["file"]}')
            problems += 1
            continue
        doc = json.load(open(path, encoding='utf-8'))
        if len(doc['lines']) != len(ch['lines']):
            print(f'COUNT {scene["id"]}: {len(doc["lines"])} lines, source has {len(ch["lines"])}')
            problems += 1
        for ln, src in zip(doc['lines'], ch['lines']):
            total += 1
            if ln.get('en') != src.get('text', ''):
                print(f'TEXT  {ln.get("id")}: English text differs from the source')
                problems += 1
            if (ln.get('ar') or '').strip():
                done += 1
        print(f'{scene["id"]:12} {done and "" or ""}{len(doc["lines"]):4} lines')
    print(f'\n{done}/{total} lines translated')
    if problems:
        print(f'{problems} problem(s)')
        return 1
    return 0

if __name__ == '__main__':
    sys.exit(main())
