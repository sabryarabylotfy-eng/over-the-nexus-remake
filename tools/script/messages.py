"""Read a map's own message table, so a message id can be turned back into a line.

RPG_SCRIPT_MES_IDX/<map>_idx_<lang>.bin is a table of 32-bit offsets into
RPG_SCRIPT_MES_TXT/<map>_txt_<lang>.bin; entry n runs from its offset to the next
one and is NUL terminated. The scripts display a message by putting its id in bx
and calling 0x1afd, so this is the other half of that call.

    python3 tools/script/messages.py crs01 --id 186
    python3 tools/script/messages.py crs01 --find "Leave this one to me"
    python3 tools/script/messages.py crs01 --count
"""
import sys, os, struct, argparse

ROM = '/tmp/romex/Data_arc_pac'


def table(map_id, lang='e'):
    idx = os.path.join(ROM, 'RPG_SCRIPT_MES_IDX', '%s_idx_%s.bin' % (map_id, lang))
    txt = os.path.join(ROM, 'RPG_SCRIPT_MES_TXT', '%s_txt_%s.bin' % (map_id, lang))
    if not (os.path.exists(idx) and os.path.exists(txt)):
        raise SystemExit('no message table for %r' % map_id)
    raw_idx = open(idx, 'rb').read()
    raw_txt = open(txt, 'rb').read()
    offs = list(struct.unpack('<%dI' % (len(raw_idx) // 4), raw_idx))
    return offs, raw_txt


def message(offs, raw, i):
    if i < 0 or i + 1 >= len(offs):
        return None
    a, b = offs[i], offs[i + 1]
    if b <= a or b > len(raw):
        return None
    return raw[a:b].split(b'\x00')[0].decode('cp1252', 'replace')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('map_id')
    ap.add_argument('--lang', default='e')
    ap.add_argument('--id', type=int)
    ap.add_argument('--find', default='')
    ap.add_argument('--count', action='store_true')
    a = ap.parse_args()
    offs, raw = table(a.map_id, a.lang)
    if a.count:
        print('%s: %d entries, %d bytes of text' % (a.map_id, len(offs), len(raw)))
        return
    if a.id is not None:
        print(repr(message(offs, raw, a.id)))
        return
    if a.find:
        want = a.find.lower()
        for i in range(1, len(offs) - 1):
            m = message(offs, raw, i)
            if m and want in m.lower():
                print('%4d  %s' % (i, m.replace('\n', '\\n')[:100]))
        return
    for i in range(1, min(len(offs) - 1, 12)):
        print('%4d  %s' % (i, (message(offs, raw, i) or '').replace('\n', '\\n')[:90]))


if __name__ == '__main__':
    main()
