"""What the scripts call, and with what.

The scripts share one runtime at fixed addresses: call 0x1afd is the message
display and takes the message id in bx, which is how story.json's lines were
found. This lists the call targets a script uses, most frequent first, with the
immediate values loaded into a register just before the call - the shape of each
runtime entry point as the data actually uses it.

    python3 tools/script/calls.py <file.lzws> [--before 4]
    python3 tools/script/calls.py --dir <RPG_SCRIPT_J> --top 12
"""
import sys, os, re, argparse
from collections import Counter, defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, '..'))
import lz
from lzws import container
import disasm


def load(path):
    return container(lz.decompress(open(path, 'rb').read()))['code']


def tally(code, before=4):
    ins, _, _ = disasm.sweep(code)
    targets = Counter()
    args = defaultdict(Counter)
    for k, (off, raw, text) in enumerate(ins):
        if not text.startswith('call 0x'):
            continue
        t = text.split('0x')[1]
        targets[t] += 1
        prev = [x[2] for x in ins[max(0, k - before):k]]
        movs = tuple(m for m in prev if re.match(r'mov (ax|bx|cx|dx|si|di), \d+', m))
        args[t][movs] += 1
    return targets, args


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('path', nargs='?')
    ap.add_argument('--dir', default='')
    ap.add_argument('--top', type=int, default=12)
    ap.add_argument('--before', type=int, default=4)
    a = ap.parse_args()
    if a.dir:
        targets = Counter()
        args = defaultdict(Counter)
        n = 0
        for f in sorted(os.listdir(a.dir)):
            if not f.endswith('.lzws'):
                continue
            try:
                t, g = tally(load(os.path.join(a.dir, f)), a.before)
            except Exception:
                continue
            n += 1
            targets.update(t)
            for k, v in g.items():
                args[k].update(v)
        print('%d scripts, %d distinct call targets' % (n, len(targets)))
    else:
        targets, args = tally(load(a.path), a.before)
        print('%s: %d distinct call targets' % (os.path.basename(a.path), len(targets)))
    for t, c in targets.most_common(a.top):
        top = args[t].most_common(1)[0][0] if args[t] else ()
        print('0x%-5s x%-6d  %s' % (t, c, ' ; '.join(top) or '(no immediate loads)'))


if __name__ == '__main__':
    main()
