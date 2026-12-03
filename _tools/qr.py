#!/usr/bin/env python3
"""Minimal QR code generator (byte mode, versions 1-6), standard library only.

Usage: python3 _tools/qr.py URL OUT.svg [--png OUT.png] [--ecc L|M|Q|H]

Writes an SVG with a 4-module quiet zone. Based on the QR spec (ISO/IEC 18004);
structure follows Project Nayuki's reference implementation.
"""
import sys, zlib, struct

# (ec codewords per block, [(blocks, data codewords per block), ...]) per version and level
TABLE = {
    1: {'L': (7, [(1, 19)]), 'M': (10, [(1, 16)]), 'Q': (13, [(1, 13)]), 'H': (17, [(1, 9)])},
    2: {'L': (10, [(1, 34)]), 'M': (16, [(1, 28)]), 'Q': (22, [(1, 22)]), 'H': (28, [(1, 16)])},
    3: {'L': (15, [(1, 55)]), 'M': (26, [(1, 44)]), 'Q': (18, [(2, 17)]), 'H': (22, [(2, 13)])},
    4: {'L': (20, [(1, 80)]), 'M': (18, [(2, 32)]), 'Q': (26, [(2, 24)]), 'H': (16, [(4, 9)])},
    5: {'L': (26, [(1, 108)]), 'M': (24, [(2, 43)]), 'Q': (18, [(2, 15), (2, 16)]), 'H': (22, [(2, 11), (2, 12)])},
    6: {'L': (18, [(2, 68)]), 'M': (16, [(4, 27)]), 'Q': (24, [(4, 19)]), 'H': (28, [(4, 15)])},
}
ALIGN = {1: [], 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30], 6: [6, 34]}
FORMAT_BITS = {'L': 1, 'M': 0, 'Q': 3, 'H': 2}


def gf_mul(x, y):
    z = 0
    for i in range(7, -1, -1):
        z = (z << 1) ^ ((z >> 7) * 0x11D)
        z ^= ((y >> i) & 1) * x
    return z


def rs_divisor(degree):
    result = [0] * (degree - 1) + [1]
    root = 1
    for _ in range(degree):
        for j in range(degree):
            result[j] = gf_mul(result[j], root)
            if j + 1 < degree:
                result[j] ^= result[j + 1]
        root = gf_mul(root, 0x02)
    return result


def rs_remainder(data, divisor):
    result = [0] * len(divisor)
    for b in data:
        factor = b ^ result.pop(0)
        result.append(0)
        for i, coef in enumerate(divisor):
            result[i] ^= gf_mul(coef, factor)
    return result


def encode(text, ecc='H'):
    data = text.encode('utf-8')
    for version in range(1, 7):
        ec_len, groups = TABLE[version][ecc]
        capacity = sum(n * k for n, k in groups)
        if 4 + 8 + 8 * len(data) <= capacity * 8:
            break
    else:
        raise ValueError('text too long for versions 1-6')

    # bit stream: byte mode, 8-bit count, data, terminator, padding
    bits = [0, 1, 0, 0] + [(len(data) >> i) & 1 for i in range(7, -1, -1)]
    for b in data:
        bits += [(b >> i) & 1 for i in range(7, -1, -1)]
    bits += [0] * min(4, capacity * 8 - len(bits))
    bits += [0] * (-len(bits) % 8)
    codewords = [int(''.join(map(str, bits[i:i + 8])), 2) for i in range(0, len(bits), 8)]
    pad = [0xEC, 0x11]
    while len(codewords) < capacity:
        codewords.append(pad[(len(codewords) - len(bits) // 8) % 2])

    # split into blocks, add error correction, interleave
    divisor = rs_divisor(ec_len)
    blocks, pos = [], 0
    for n, k in groups:
        for _ in range(n):
            d = codewords[pos:pos + k]
            pos += k
            blocks.append((d, rs_remainder(d, divisor)))
    final = []
    for i in range(max(len(d) for d, _ in blocks)):
        final += [d[i] for d, _ in blocks if i < len(d)]
    for i in range(ec_len):
        final += [e[i] for _, e in blocks]
    return version, final


class Grid:
    def __init__(self, version):
        self.size = version * 4 + 17
        self.m = [[False] * self.size for _ in range(self.size)]
        self.fn = [[False] * self.size for _ in range(self.size)]

    def set_fn(self, x, y, dark):
        self.m[y][x] = dark
        self.fn[y][x] = True


def draw_function_patterns(g, version):
    s = g.size
    for i in range(s):
        g.set_fn(6, i, i % 2 == 0)
        g.set_fn(i, 6, i % 2 == 0)
    for cx, cy in ((3, 3), (s - 4, 3), (3, s - 4)):
        for dy in range(-4, 5):
            for dx in range(-4, 5):
                x, y = cx + dx, cy + dy
                if 0 <= x < s and 0 <= y < s:
                    d = max(abs(dx), abs(dy))
                    g.set_fn(x, y, d not in (2, 4))
    pos = ALIGN[version]
    n = len(pos)
    for i in range(n):
        for j in range(n):
            if (i == 0 and j == 0) or (i == 0 and j == n - 1) or (i == n - 1 and j == 0):
                continue
            for dy in range(-2, 3):
                for dx in range(-2, 3):
                    g.set_fn(pos[i] + dx, pos[j] + dy, max(abs(dx), abs(dy)) != 1)
    draw_format_bits(g, 'L', 0)  # reserve the format areas


def draw_format_bits(g, ecc, mask):
    s = g.size
    data = FORMAT_BITS[ecc] << 3 | mask
    rem = data
    for _ in range(10):
        rem = (rem << 1) ^ ((rem >> 9) * 0x537)
    bits = (data << 10 | rem) ^ 0x5412
    bit = lambda i: (bits >> i) & 1 == 1
    for i in range(6):
        g.set_fn(8, i, bit(i))
    g.set_fn(8, 7, bit(6))
    g.set_fn(8, 8, bit(7))
    g.set_fn(7, 8, bit(8))
    for i in range(9, 15):
        g.set_fn(14 - i, 8, bit(i))
    for i in range(8):
        g.set_fn(s - 1 - i, 8, bit(i))
    for i in range(8, 15):
        g.set_fn(8, s - 15 + i, bit(i))
    g.set_fn(8, s - 8, True)  # dark module


def draw_codewords(g, data):
    s, i = g.size, 0
    right = s - 1
    while right >= 1:
        if right == 6:
            right = 5
        for vert in range(s):
            for j in range(2):
                x = right - j
                upward = ((right + 1) & 2) == 0
                y = s - 1 - vert if upward else vert
                if not g.fn[y][x] and i < len(data) * 8:
                    g.m[y][x] = (data[i >> 3] >> (7 - (i & 7))) & 1 == 1
                    i += 1
        right -= 2


MASKS = [
    lambda x, y: (x + y) % 2 == 0,
    lambda x, y: y % 2 == 0,
    lambda x, y: x % 3 == 0,
    lambda x, y: (x + y) % 3 == 0,
    lambda x, y: (x // 3 + y // 2) % 2 == 0,
    lambda x, y: x * y % 2 + x * y % 3 == 0,
    lambda x, y: (x * y % 2 + x * y % 3) % 2 == 0,
    lambda x, y: ((x + y) % 2 + x * y % 3) % 2 == 0,
]


def apply_mask(g, mask):
    for y in range(g.size):
        for x in range(g.size):
            if not g.fn[y][x] and MASKS[mask](x, y):
                g.m[y][x] = not g.m[y][x]


def penalty(g):
    s, m, score = g.size, g.m, 0
    lines = [row for row in m] + [[m[y][x] for y in range(s)] for x in range(s)]
    for line in lines:  # runs of 5+ and finder-like patterns
        run = 1
        for i in range(1, s + 1):
            if i < s and line[i] == line[i - 1]:
                run += 1
            else:
                if run >= 5:
                    score += run - 2
                run = 1
        pat = ''.join('1' if v else '0' for v in line)
        score += 40 * (pat.count('10111010000') + pat.count('00001011101'))
    for y in range(s - 1):  # 2x2 blocks
        for x in range(s - 1):
            if m[y][x] == m[y][x + 1] == m[y + 1][x] == m[y + 1][x + 1]:
                score += 3
    dark = sum(sum(row) for row in m)
    score += abs(dark * 20 - s * s * 10) // (s * s) * 10
    return score


def make(text, ecc='H'):
    version, data = encode(text, ecc)
    best = None
    for mask in range(8):
        g = Grid(version)
        draw_function_patterns(g, version)
        draw_codewords(g, data)
        apply_mask(g, mask)
        draw_format_bits(g, ecc, mask)
        p = penalty(g)
        if best is None or p < best[0]:
            best = (p, g)
    return best[1]


def to_svg(g, border=4):
    n = g.size + 2 * border
    path = ''.join(f'M{x + border} {y + border}h1v1h-1z'
                   for y in range(g.size) for x in range(g.size) if g.m[y][x])
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {n} {n}" shape-rendering="crispEdges">'
            f'<rect width="{n}" height="{n}" fill="#fff"/><path d="{path}" fill="#000"/></svg>\n')


def to_png(g, scale=10, border=4):
    n = (g.size + 2 * border) * scale
    rows = b''
    for py in range(n):
        y = py // scale - border
        row = bytearray([0])
        for px in range(n):
            x = px // scale - border
            dark = 0 <= x < g.size and 0 <= y < g.size and g.m[y][x]
            row.append(0 if dark else 255)
        rows += bytes(row)
    chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
    return (b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', n, n, 8, 0, 0, 0, 0))
            + chunk(b'IDAT', zlib.compress(rows)) + chunk(b'IEND', b''))


if __name__ == '__main__':
    args = sys.argv[1:]
    ecc = 'H'
    if '--ecc' in args:
        i = args.index('--ecc'); ecc = args[i + 1]; del args[i:i + 2]
    png = None
    if '--png' in args:
        i = args.index('--png'); png = args[i + 1]; del args[i:i + 2]
    text, out = args
    g = make(text, ecc)
    open(out, 'w').write(to_svg(g))
    if png:
        open(png, 'wb').write(to_png(g))
    print(f'{out}: {g.size}x{g.size} modules, ecc {ecc}')
