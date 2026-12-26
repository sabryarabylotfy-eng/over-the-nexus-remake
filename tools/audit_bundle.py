"""Audit one packaged build: every local file the shipped code asks for, and every
URL it can reach.

Run it against the unpacked release folder:

    python3 tools/audit_bundle.py /tmp/otn-build-33

It reads the HTML, CSS and JavaScript the game ships, pulls out every path they
reference and every URL they contain, and checks each path against the folder on
disk. Anything that points off the machine is printed separately, as is anything
whose name is built at runtime rather than written down.
"""
import os
import re
import sys

WEB = ("html", "css", "js")
SKIP_DIRS = {".git", "node_modules", "runtime", "tools"}

# A quoted path that starts at the site root, e.g. "/map/crs01.png".
ROOT_PATH = re.compile(r"""["'`](/[^"'`\s<>()]+)["'`]""")
# url(...) inside CSS.
CSS_URL = re.compile(r"""url\(\s*["']?([^"')]+)["']?\s*\)""")
# Any absolute URL.
URL = re.compile(r"""https?://[^\s"'`<>)]+""")
# A JavaScript string that is a path but not a URL, e.g. 'assets/cardback.png'.
REL_PATH = re.compile(r"""["'`]([A-Za-z0-9_\-./]+\.(?:png|jpg|jpeg|webp|gif|json|js|css|html|ydk|cdb|lua|ogg|mp3|wav|webm|mp4|ico|bin|ttf|woff2?))["'`]""")


def walk(root):
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames if d not in SKIP_DIRS]
        for f in filenames:
            yield os.path.join(dirpath, f)


def read(path):
    try:
        with open(path, "r", encoding="utf-8", errors="replace") as f:
            return f.read()
    except OSError:
        return ""


def main(root):
    public = os.path.join(root, "app", "public")
    if not os.path.isdir(public):
        raise SystemExit("no app/public in %s" % root)

    missing = []
    dynamic = set()
    urls = set()
    checked = 0

    for path in walk(root):
        ext = path.rsplit(".", 1)[-1].lower()
        if ext not in WEB:
            continue
        text = read(path)
        rel = os.path.relpath(path, root)

        for m in URL.finditer(text):
            urls.add((rel, m.group(0)))

        refs = []
        for m in ROOT_PATH.finditer(text):
            refs.append(m.group(1))
        for m in CSS_URL.finditer(text):
            if not m.group(1).startswith(("http", "data:")):
                refs.append(m.group(1))
        for m in REL_PATH.finditer(text):
            p = m.group(1)
            if not p.startswith(("http", "data:")):
                refs.append(p)

        for ref in refs:
            if "${" in ref or "{" in ref:
                dynamic.add((rel, ref))
                continue
            if ref.startswith("/"):
                target = os.path.join(public, ref.lstrip("/"))
            else:
                target = os.path.join(os.path.dirname(path), ref)
            checked += 1
            if not os.path.exists(target):
                missing.append((rel, ref))

    print("=== files the shipped HTML/CSS/JS name, checked against the package ===")
    print("checked %d references, %d missing" % (checked, len(missing)))
    for rel, ref in sorted(set(missing)):
        print("  MISSING  %-34s -> %s" % (rel, ref))

    print("\n=== names built at runtime (cannot be checked without running) ===")
    for rel, ref in sorted(dynamic):
        print("  %-34s -> %s" % (rel, ref))

    print("\n=== every URL in the shipped web code ===")
    if not urls:
        print("  none")
    for rel, u in sorted(urls):
        host = u.split("/")[2] if u.count("/") >= 2 else u
        loop = host.startswith(("127.0.0.1", "localhost"))
        print("  %-34s %-8s %s" % (rel, "loopback" if loop else "EXTERNAL", u))

    # the engine's own data, which the core reads at startup
    engine = os.path.join(root, "app", "engine")
    print("\n=== the engine's own data inside the package ===")
    for name in ("cards.cdb",):
        p = os.path.join(engine, name)
        print("  %-24s %s" % (name, "present (%d bytes)" % os.path.getsize(p) if os.path.exists(p) else "MISSING"))
    scripts = os.path.join(engine, "CardScripts")
    n = sum(1 for _ in os.scandir(scripts)) if os.path.isdir(scripts) else 0
    print("  %-24s %s" % ("CardScripts/", "%d files" % n if n else "MISSING"))

    print("\n=== the window and the launcher ===")
    for rel in ("desktop/main.js", "desktop/package.json", "desktop/icon.ico",
                "OverTheNexus.exe", "runtime/electron.exe", "runtime/resources.pak",
                "OverTheNexus-core.exe", "OverTheNexus-decks.exe"):
        p = os.path.join(root, rel)
        print("  %-24s %s" % (rel, "present" if os.path.exists(p) else "MISSING"))

    return 0 if not missing else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1] if len(sys.argv) > 1 else "."))
