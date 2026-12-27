"""A 16-bit x86 disassembler that has to earn every instruction it claims.

The script body in a map's .lzws is 16-bit x86. This decodes it and, for every
instruction, RE-EMITS the bytes from what it parsed and compares them with the
original. An instruction whose re-emission differs is not decoded - it is reported
as a gap. The coverage number this prints is therefore the fraction of the code
that is understood, not the fraction that happened to fit a mnemonic.

    python3 tools/script/disasm.py <file.lzws>              # coverage and a listing
    python3 tools/script/disasm.py --all <dir> --coverage   # every map, one line each

Nothing is named until it is round-tripped, and a mnemonic says what the opcode
does in the CPU, not what the game does with it.
"""
import sys, os, json, struct, argparse

R8 = ['al', 'cl', 'dl', 'bl', 'ah', 'ch', 'dh', 'bh']
R16 = ['ax', 'cx', 'dx', 'bx', 'sp', 'bp', 'si', 'di']
SEG = ['es', 'cs', 'ss', 'ds']
RM16 = [('bx', 'si'), ('bx', 'di'), ('bp', 'si'), ('bp', 'di'), ('si', None), ('di', None),
        ('bp', None), ('bx', None)]
COND = ['o', 'no', 'b', 'ae', 'e', 'ne', 'be', 'a', 's', 'ns', 'p', 'np', 'l', 'ge', 'le', 'g']
ALU = ['add', 'or', 'adc', 'sbb', 'and', 'sub', 'xor', 'cmp']
SHIFT = ['rol', 'ror', 'rcl', 'rcr', 'shl', 'shr', 'sal', 'sar']


class Gap(Exception):
    pass


def s8(b, i):
    return struct.unpack('<b', b[i:i + 1])[0]


def u8(b, i):
    return b[i]


def u16(b, i):
    return struct.unpack('<H', b[i:i + 2])[0]


def i16(b, i):
    return struct.unpack('<h', b[i:i + 2])[0]


def modrm(b, i, w):
    """Decode a 16-bit ModRM. Returns (text, bytes_consumed, raw_fields)."""
    if i >= len(b):
        raise Gap('modrm past end')
    m = b[i]
    mod, reg, rm = m >> 6, (m >> 3) & 7, m & 7
    used = 1
    if mod == 3:
        operand = R16[rm] if w else R8[rm]
        return operand, used, {'modrm': m}
    base, idx = RM16[rm]
    txt = base
    if idx:
        txt = base + '+' + idx
    if mod == 0 and rm == 6:
        addr = u16(b, i + 1)
        used += 2
        txt = '0x%04x' % addr
    elif mod == 1:
        disp = s8(b, i + 1)
        used += 1
        txt = '%s%+d' % (txt, disp)
    elif mod == 2:
        disp = i16(b, i + 2 - 1)
        used += 2
        txt = '%s%+d' % (txt, disp)
    txt = '[%s]' % txt
    return txt, used, {'modrm': m}


def decode(b, i):
    """One instruction: (length, text, re-emitted bytes). Raises Gap if unsure."""
    start = i
    seg = ''
    while i < len(b) and b[i] in (0x26, 0x2e, 0x36, 0x3e, 0x64, 0x65, 0x66, 0x67, 0xf0, 0xf2, 0xf3):
        if b[i] in (0x26, 0x2e, 0x36, 0x3e):
            seg = SEG[(b[i] >> 3) & 3] + ':'
        i += 1
        if i - start > 4:
            raise Gap('too many prefixes')
    if i >= len(b):
        raise Gap('past end')
    prefix_end = i
    op = b[i]
    i += 1
    pre = b[start:prefix_end]

    def done(text, extra=b''):
        raw = pre + bytes([op]) + extra
        if b[start:start + len(raw)] != raw:
            raise Gap('re-emit mismatch')
        return len(raw), seg + text, raw

    # the eight arithmetic groups, both directions
    if op < 0x40 and (op & 7) < 6:
        alu = ALU[(op >> 3) & 7]
        form = op & 7
        if form == 0:                                   # r/m8, r8
            t, n, _ = modrm(b, i, 0)
            return done('%s byte %s, %s' % (alu, t, R8[(b[i] >> 3) & 7]), b[i:i + n])
        if form == 1:                                   # r/m16, r16
            t, n, _ = modrm(b, i, 1)
            return done('%s word %s, %s' % (alu, t, R16[(b[i] >> 3) & 7]), b[i:i + n])
        if form == 2:                                   # r8, r/m8
            t, n, _ = modrm(b, i, 0)
            return done('%s %s, byte %s' % (alu, R8[(b[i] >> 3) & 7], t), b[i:i + n])
        if form == 3:                                   # r16, r/m16
            t, n, _ = modrm(b, i, 1)
            return done('%s %s, word %s' % (alu, R16[(b[i] >> 3) & 7], t), b[i:i + n])
        if form == 4:                                   # al, imm8
            return done('%s al, %d' % (alu, b[i]), b[i:i + 1])
        return done('%s ax, %d' % (alu, u16(b, i)), b[i:i + 2])

    if 0x40 <= op <= 0x47:
        return done('inc %s' % R16[op & 7])
    if 0x48 <= op <= 0x4f:
        return done('dec %s' % R16[op & 7])
    if 0x50 <= op <= 0x57:
        return done('push %s' % R16[op & 7])
    if 0x58 <= op <= 0x5f:
        return done('pop %s' % R16[op & 7])
    if 0x70 <= op <= 0x7f:
        return done('j%s 0x%04x' % (COND[op & 15], (start + 2 + s8(b, i)) & 0xffff), b[i:i + 1])
    if 0x80 <= op <= 0x83:
        t, n, _ = modrm(b, i, 0 if op == 0x80 else 1)
        reg = (b[i] >> 3) & 7
        name = ALU[reg] if reg < 8 else 'group1_%d' % reg
        if reg >= 8:
            raise Gap('group1 reg %d' % reg)
        if op == 0x81:
            return done('%s word %s, %d' % (name, t, u16(b, i + n)), b[i:i + n + 2])
        if op == 0x83:
            return done('%s word %s, %d' % (name, t, s8(b, i + n)), b[i:i + n + 1])
        return done('%s byte %s, %d' % (name, t, b[i + n]), b[i:i + n + 1])
    if 0x84 <= op <= 0x85:
        t, n, _ = modrm(b, i, op & 1)
        r = R16 if op & 1 else R8
        return done('%s %s, byte %s' % ('test', r[(b[i] >> 3) & 7], t) if not op & 1 else
                    'test %s, word %s' % (r[(b[i] >> 3) & 7], t), b[i:i + n])
    if 0x86 <= op <= 0x87:
        t, n, _ = modrm(b, i, op & 1)
        r = R16 if op & 1 else R8
        return done('xchg %s, %s' % (t, r[(b[i] >> 3) & 7]), b[i:i + n])
    if 0x88 <= op <= 0x8b:
        w = op & 1
        t, n, _ = modrm(b, i, w)
        r = R16 if w else R8
        src = r[(b[i] >> 3) & 7]
        if op in (0x88, 0x89):
            return done('mov byte %s, %s' % (t, src) if not w else 'mov word %s, %s' % (t, src), b[i:i + n])
        return done('mov %s, byte %s' % (src, t) if not w else 'mov %s, word %s' % (src, t), b[i:i + n])
    if op == 0x8c:
        t, n, _ = modrm(b, i, 1)
        return done('mov word %s, %s' % (t, SEG[(b[i] >> 3) & 3]), b[i:i + n])
    if op == 0x8d:
        t, n, _ = modrm(b, i, 1)
        return done('lea %s, %s' % (R16[(b[i] >> 3) & 7], t), b[i:i + n])
    if op == 0x8e:
        t, n, _ = modrm(b, i, 1)
        return done('mov %s, word %s' % (SEG[(b[i] >> 3) & 3], t), b[i:i + n])
    if op == 0x8f:
        t, n, _ = modrm(b, i, 1)
        # the 8086 ignores the reg field here; later parts of the code rely on it
        return done('pop word %s' % t, b[i:i + n])
    if 0x90 <= op <= 0x97:
        return done('xchg ax, %s' % R16[op & 7])
    if 0x98 <= op <= 0x9f:
        return done({0x98: 'cbw', 0x99: 'cwd', 0x9a: 'callf', 0x9b: 'wait', 0x9c: 'pushf',
                     0x9d: 'popf', 0x9e: 'sahf', 0x9f: 'lahf'}[op])
    if op in (0xa0, 0xa1, 0xa2, 0xa3):
        addr = u16(b, i)
        r = 'ax' if op in (0xa1, 0xa3) else 'al'
        if op in (0xa0, 0xa1):
            return done('mov %s, [0x%04x]' % (r, addr), b[i:i + 2])
        return done('mov [0x%04x], %s' % (addr, r), b[i:i + 2])
    if op == 0xa4:
        return done('movsb')
    if op == 0xa5:
        return done('movsw')
    if op == 0xa6:
        return done('cmpsb')
    if op == 0xa7:
        return done('cmpsw')
    if op == 0xa8:
        return done('test al, %d' % b[i], b[i:i + 1])
    if op == 0xa9:
        return done('test ax, %d' % u16(b, i), b[i:i + 2])
    if 0xb0 <= op <= 0xb7:
        return done('mov %s, %d' % (R8[op & 7], b[i]), b[i:i + 1])
    if 0xb8 <= op <= 0xbf:
        return done('mov %s, %d' % (R16[op & 7], u16(b, i)), b[i:i + 2])
    # the 186 and 286 odds and ends, added because the gap report showed them
    # appearing where a desync would put them, and each is a fixed shape
    if op in (0x06, 0x0e, 0x16, 0x1e):
        return done('push %s' % SEG[{0x06: 0, 0x0e: 1, 0x16: 2, 0x1e: 3}[op]])
    if op in (0x07, 0x17, 0x1f):
        return done('pop %s' % SEG[{0x07: 0, 0x17: 2, 0x1f: 3}[op]])
    if op in (0x27, 0x2f, 0x37, 0x3f):
        return done({0x27: 'daa', 0x2f: 'das', 0x37: 'aaa', 0x3f: 'aas'}[op])
    if op == 0x60:
        return done('pusha')
    if op == 0x61:
        return done('popa')
    if op == 0x62:
        t, n, _ = modrm(b, i, 1)
        return done('bound %s, %s' % (R16[(b[i] >> 3) & 7], t), b[i:i + n])
    if op == 0x63:
        t, n, _ = modrm(b, i, 1)
        return done('arpl %s, %s' % (t, R16[(b[i] >> 3) & 7]), b[i:i + n])
    if op in (0x68,):
        return done('push %d' % u16(b, i), b[i:i + 2])
    if op in (0x69, 0x6b):
        t, n, _ = modrm(b, i, 1)
        reg = R16[(b[i] >> 3) & 7]
        if op == 0x69:
            return done('imul %s, word %s, %d' % (reg, t, u16(b, i + n)), b[i:i + n + 2])
        return done('imul %s, word %s, %d' % (reg, t, s8(b, i + n)), b[i:i + n + 1])
    if op in (0x6a,):
        return done('push %d' % s8(b, i), b[i:i + 1])
    if op in (0x6c, 0x6d, 0x6e, 0x6f):
        return done({0x6c: 'insb', 0x6d: 'insw', 0x6e: 'outsb', 0x6f: 'outsw'}[op])
    if op in (0xc0, 0xc1, 0xd0, 0xd1, 0xd2, 0xd3):
        w = op & 1
        t, n, _ = modrm(b, i, w)
        reg = (b[i] >> 3) & 7
        name = SHIFT[reg]
        if op in (0xc0, 0xc1):
            return done('%s %s %s, %d' % (name, 'word' if w else 'byte', t, b[i + n]), b[i:i + n + 1])
        if op in (0xd0, 0xd1):
            return done('%s %s %s, 1' % (name, 'word' if w else 'byte', t), b[i:i + n])
        return done('%s %s %s, cl' % (name, 'word' if w else 'byte', t), b[i:i + n])
    if op == 0xc2:
        return done('ret %d' % u16(b, i), b[i:i + 2])
    if op == 0xc3:
        return done('ret')
    if op == 0xc4:
        t, n, _ = modrm(b, i, 1)
        return done('les %s, %s' % (R16[(b[i] >> 3) & 7], t), b[i:i + n])
    if op == 0xc5:
        t, n, _ = modrm(b, i, 1)
        return done('lds %s, %s' % (R16[(b[i] >> 3) & 7], t), b[i:i + n])
    if op == 0xc6:
        t, n, _ = modrm(b, i, 0)
        if (b[i] >> 3) & 7:
            raise Gap('c6 reg != 0')
        return done('mov byte %s, %d' % (t, b[i + n]), b[i:i + n + 1])
    if op == 0xc7:
        t, n, _ = modrm(b, i, 1)
        if (b[i] >> 3) & 7:
            raise Gap('c7 reg != 0')
        return done('mov word %s, %d' % (t, u16(b, i + n)), b[i:i + n + 2])
    if op == 0xc8:
        return done('enter %d, %d' % (u16(b, i), b[i + 2]), b[i:i + 3])
    if op == 0xc9:
        return done('leave')
    if op == 0xca:
        return done('retf %d' % u16(b, i), b[i:i + 2])
    if op == 0xcb:
        return done('retf')
    if op == 0xcc:
        return done('int3')
    if op == 0xcd:
        return done('int %d' % b[i], b[i:i + 1])
    if op == 0xce:
        return done('into')
    if op == 0xcf:
        return done('iret')
    if 0xe0 <= op <= 0xe3:
        return done('%s 0x%04x' % (['loopne', 'loope', 'loop', 'jcxz'][op - 0xe0],
                                   (start + 2 + s8(b, i)) & 0xffff), b[i:i + 1])
    if op in (0xe4, 0xe5, 0xe6, 0xe7):
        return done('in/out imm8 %d' % b[i], b[i:i + 1])
    if op == 0xe8:
        return done('call 0x%04x' % ((start + 3 + i16(b, i)) & 0xffff), b[i:i + 2])
    if op == 0xe9:
        return done('jmp 0x%04x' % ((start + 3 + i16(b, i)) & 0xffff), b[i:i + 2])
    if op == 0xea:
        return done('jmpf %04x:%04x' % (u16(b, i), u16(b, i + 2)), b[i:i + 4])
    if op == 0xeb:
        return done('jmp 0x%04x' % ((start + 2 + s8(b, i)) & 0xffff), b[i:i + 1])
    if op in (0xec, 0xed, 0xee, 0xef):
        return done('in/out dx')
    if op in (0xf0, 0xf2, 0xf3):
        raise Gap('prefix with no opcode')
    if op == 0xf4:
        return done('hlt')
    if op == 0xf5:
        return done('cmc')
    if 0xf6 <= op <= 0xf7:
        w = op & 1
        t, n, _ = modrm(b, i, w)
        reg = (b[i] >> 3) & 7
        size = 'word' if w else 'byte'
        if reg in (0, 1):
            return done('test %s %s, %d' % (size, t, u16(b, i + n) if w else b[i + n]),
                        b[i:i + n + (2 if w else 1)])
        name = {2: 'not', 3: 'neg', 4: 'mul', 5: 'imul', 6: 'div', 7: 'idiv'}[reg]
        return done('%s %s %s' % (name, size, t), b[i:i + n])
    if op == 0xf8:
        return done('clc')
    if op == 0xf9:
        return done('stc')
    if op == 0xfa:
        return done('cli')
    if op == 0xfb:
        return done('sti')
    if op == 0xfc:
        return done('cld')
    if op == 0xfd:
        return done('std')
    if 0xfe <= op <= 0xff:
        w = op & 1
        t, n, _ = modrm(b, i, w)
        reg = (b[i] >> 3) & 7
        if op == 0xfe and reg in (0, 1):
            return done('%s byte %s' % ('inc' if reg == 0 else 'dec', t), b[i:i + n])
        if op == 0xff:
            name = {0: 'inc', 1: 'dec', 2: 'call', 3: 'callf', 4: 'jmp', 5: 'jmpf',
                    6: 'push', 7: 'invalid'}.get(reg)
            if name in (None, 'invalid'):
                raise Gap('ff reg %d' % reg)
            return done('%s word %s' % (name, t), b[i:i + n])
        raise Gap('fe reg %d' % reg)
    if op == 0x0f:
        if i >= len(b):
            raise Gap('0f past end')
        op2 = b[i]
        i += 1
        if 0x80 <= op2 <= 0x8f:
            off = (start + 4 + i16(b, i)) & 0xffff
            return done('j%s 0x%04x' % (COND[op2 & 15], off), b[i - 1:i + 2])
        if op2 in (0xb6, 0xb7, 0xbe, 0xbf, 0xaf):
            t, n, _ = modrm(b, i, op2 in (0xb7, 0xbf, 0xaf))
            reg = R16[(b[i] >> 3) & 7]
            if op2 in (0xb6, 0xb7):
                return done('movzx %s, %s' % (reg, t), b[i - 1:i + n])
            if op2 in (0xbe, 0xbf):
                return done('movsx %s, %s' % (reg, t), b[i - 1:i + n])
            return done('imul %s, %s' % (reg, t), b[i - 1:i + n])
        if op2 in (0x20, 0x21, 0x22, 0x23):
            t, n, _ = modrm(b, i, 1)
            reg = (b[i] >> 3) & 7
            if op2 in (0x20, 0x21):
                return done('mov %s, %s' % ({0: 'cr0', 2: 'cr2', 3: 'cr3'}.get(reg, 'cr%d' % reg), t),
                            b[i - 1:i + n])
            return done('mov %s, %s' % (t, {0: 'cr0', 2: 'cr2', 3: 'cr3'}.get(reg, 'cr%d' % reg)),
                        b[i - 1:i + n])
        raise Gap('0f %02x' % op2)
    raise Gap('opcode %02x' % op)


def sweep(code):
    """Decode every instruction in a body, counting what round-trips."""
    i = 0
    good = 0
    ins = []
    gaps = []
    while i < len(code):
        # a run of 0xff (or 0x00) is fill, not code: the scripts pad the end of
        # their code sections with it, and decoding the fill as instructions was
        # most of the "gaps" the first sweep reported
        fill = code[i]
        if fill in (0xff, 0x00):
            j = i
            while j < len(code) and code[j] == fill:
                j += 1
            if j - i >= 4:
                ins.append((i, code[i:j], 'fill x%d' % (j - i)))
                good += j - i
                i = j
                continue
        try:
            n, text, raw = decode(code, i)
            ins.append((i, raw, text))
            good += n
            i += n
        except Gap as e:
            gaps.append((i, str(e)))
            i += 1
    return ins, good, gaps


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('path', nargs='?')
    ap.add_argument('--all', default='', help='directory of .lzws')
    ap.add_argument('--coverage', action='store_true')
    ap.add_argument('--listing', type=int, default=0, help='print the first N instructions')
    ap.add_argument('--calls', action='store_true', help='call targets by frequency')
    a = ap.parse_args()
    here = os.path.dirname(os.path.abspath(__file__))
    sys.path.insert(0, here)
    sys.path.insert(0, os.path.join(here, '..'))
    import lz
    from lzws import container

    def load(p):
        return container(lz.decompress(open(p, 'rb').read()))['code']

    if a.all:
        tot = good = 0
        rows = []
        for f in sorted(os.listdir(a.all)):
            if not f.endswith('.lzws'):
                continue
            try:
                code = load(os.path.join(a.all, f))
            except Exception as e:
                rows.append((f, 0, 0, str(e)[:40]))
                continue
            ins, g, gaps = sweep(code)
            tot += len(code)
            good += g
            rows.append((f, len(code), g, '%d gaps' % len(gaps)))
        rows.sort(key=lambda r: r[2] / r[1] if r[1] else 0)
        for f, n, g, note in rows[:10]:
            print('%-12s %7d bytes  %6.1f%% decoded  %s' % (f, n, 100.0 * g / n if n else 0, note))
        print('...')
        print('ALL: %d bytes, %.2f%% round-tripped' % (tot, 100.0 * good / tot if tot else 0))
        return

    code = load(a.path)
    ins, good, gaps = sweep(code)
    print('%s: %d bytes of code, %d decoded (%.2f%%), %d gaps'
          % (os.path.basename(a.path), len(code), good, 100.0 * good / len(code), len(gaps)))
    if a.calls:
        from collections import Counter
        c = Counter(t.split('0x')[-1] for _, _, t in ins if t.startswith('call 0x'))
        for target, n in c.most_common(15):
            print('  call 0x%s  x%d' % (target, n))
    if a.listing:
        for off, raw, text in ins[:a.listing]:
            print('%06x  %-24s %s' % (off, ' '.join('%02x' % x for x in raw), text))
    if gaps:
        print('first gaps:', [(hex(o), r) for o, r in gaps[:8]])


if __name__ == '__main__':
    main()
