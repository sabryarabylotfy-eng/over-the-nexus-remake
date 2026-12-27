"""Open a map's WILL script container and hand back its code.

The file is WILL's own script container, not plain code:

    0x00  32 bytes  "(C)2005 WILL CO.LTD. SCRIPT DATA" and padding
    0x20  u32 x 8   header words; the last of the first five is the file size
    ...   text      a resource table, one asset name per entry
          bytes     the script body: 16-bit x86

Nothing here interprets the body; that is tools/script/disasm.py. This only
separates the three parts and says where each one starts, so the disassembler
works on code and not on strings.

    python3 tools/script/lzws.py /tmp/romex/.../crs01.lzws
    python3 tools/script/lzws.py --all /tmp/romex/.../RPG_SCRIPT_J
"""
import sys, os, json, struct, argparse

TAG = b'(C)2005 WILL CO.LTD. SCRIPT DATA'


def container(raw):
    """Split a script file into its header words, its resource names and its code."""
    if not raw.startswith(TAG):
        raise ValueError('not a WILL script: %r' % raw[:32])
    words = struct.unpack('<8I', raw[32:64])
    # 0x20 header words, then the source path of the script that was compiled,
    # then zero padding out to where the code starts - 0x200 in every file looked
    # at so far, but the rule used is "the first non-zero byte after the name".
    i = 0x37
    name = b''
    while i < len(raw) and raw[i] != 0:
        name += bytes([raw[i]])
        i += 1
    while i < len(raw) and raw[i] == 0:
        i += 1
    return {'tag': TAG.decode(), 'words': words, 'size': len(raw),
            'source_name': name.decode('ascii', 'replace'),
            'code_at': i, 'code': raw[i:]}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('path')
    ap.add_argument('--all', action='store_true', help='a directory of .lzws files')
    ap.add_argument('--json', action='store_true')
    a = ap.parse_args()
    sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
    import lz

    def one(p):
        raw = lz.decompress(open(p, 'rb').read())
        c = container(raw)
        return {'file': os.path.basename(p), **{k: c[k] for k in ('words', 'size', 'code_at')},
                'source_name': c['source_name'], 'code_len': len(c['code'])}

    if not a.all:
        print(json.dumps(one(a.path), indent=1))
        return
    rows = []
    for f in sorted(os.listdir(a.path)):
        if f.endswith('.lzws'):
            try:
                rows.append(one(os.path.join(a.path, f)))
            except Exception as e:
                rows.append({'file': f, 'error': str(e)[:80]})
    if a.json:
        print(json.dumps(rows, indent=1))
        return
    print('%-10s %8s %8s %6s  %s' % ('file', 'size', 'code_at', 'code', 'compiled from'))
    for r in rows:
        if 'error' in r:
            print('%-10s %s' % (r['file'], r['error']))
            continue
        print('%-10s %8d %8d %6d  %s' % (r['file'], r['size'], r['code_at'], r['code_len'], r['source_name']))


if __name__ == '__main__':
    main()
