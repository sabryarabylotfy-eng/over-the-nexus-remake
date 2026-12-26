def decompress(data):
    if data[0] == 0x10:   # LZ10
        size = data[1] | data[2]<<8 | data[3]<<16
        i, out = 4, bytearray()
        while len(out) < size:
            flags = data[i]; i += 1
            for bit in range(8):
                if len(out) >= size: break
                if flags & (0x80 >> bit):
                    b0, b1 = data[i], data[i+1]; i += 2
                    n = (b0 >> 4) + 3
                    disp = ((b0 & 0xF) << 8 | b1) + 1
                    for _ in range(n):
                        out.append(out[-disp])
                else:
                    out.append(data[i]); i += 1
        return bytes(out)
    if data[0] == 0x11:   # LZ11
        size = data[1] | data[2]<<8 | data[3]<<16
        i, out = 4, bytearray()
        while len(out) < size:
            flags = data[i]; i += 1
            for bit in range(8):
                if len(out) >= size: break
                if flags & (0x80 >> bit):
                    b0 = data[i]
                    ind = b0 >> 4
                    if ind == 0:
                        b1, b2 = data[i+1], data[i+2]; i += 3
                        n = (((b0 & 0xF) << 4) | (b1 >> 4)) + 0x11
                        disp = (((b1 & 0xF) << 8) | b2) + 1
                    elif ind == 1:
                        b1, b2, b3 = data[i+1], data[i+2], data[i+3]; i += 4
                        n = (((b0 & 0xF) << 12) | (b1 << 4) | (b2 >> 4)) + 0x111
                        disp = (((b2 & 0xF) << 8) | b3) + 1
                    else:
                        b1 = data[i+1]; i += 2
                        n = ind + 2
                        disp = (((b0 & 0xF) << 8) | b1) + 1
                    for _ in range(n):
                        out.append(out[-disp])
                else:
                    out.append(data[i]); i += 1
        return bytes(out)
    return data
