import { inflateSync } from "node:zlib";

// Reads a PNG of the kind the icon route draws (8-bit RGBA, not interlaced)
// into its pixels, so a test can look at the picture itself rather than only
// its size. Throws for any other kind, so a change there can't pass unseen.
export function decodePng(buf) {
  if (!buf.subarray(0, 8).equals(Buffer.from("\x89PNG\r\n\x1a\n", "latin1"))) throw new Error("not a PNG");
  let pos = 8, header = null;
  const data = [];
  while (pos < buf.length) {
    const length = buf.readUInt32BE(pos), type = buf.toString("latin1", pos + 4, pos + 8);
    const body = buf.subarray(pos + 8, pos + 8 + length);
    if (type === "IHDR") header = { width: body.readUInt32BE(0), height: body.readUInt32BE(4), depth: body[8], colour: body[9], interlace: body[12] };
    if (type === "IDAT") data.push(body);
    if (type === "IEND") break;
    pos += 12 + length;
  }
  if (!header || header.depth !== 8 || header.colour !== 6 || header.interlace !== 0) throw new Error("not an 8-bit RGBA PNG");
  const { width, height } = header, stride = width * 4;
  const raw = inflateSync(Buffer.concat(data)), px = Buffer.alloc(height * stride);
  // Each row starts with how it was filtered against the pixel to its left (a),
  // the one above (b) and the one above that (c); undo it.
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)], row = y * (stride + 1) + 1;
    for (let x = 0; x < stride; x++) {
      const a = x >= 4 ? px[y * stride + x - 4] : 0;
      const b = y > 0 ? px[(y - 1) * stride + x] : 0;
      const c = x >= 4 && y > 0 ? px[(y - 1) * stride + x - 4] : 0;
      let v = raw[row + x];
      if (filter === 1) v += a;
      else if (filter === 2) v += b;
      else if (filter === 3) v += (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      } else if (filter !== 0) throw new Error("unknown PNG filter " + filter);
      px[y * stride + x] = v & 255;
    }
  }
  const hex = (x, y) => "#" + [0, 1, 2].map((k) => px[(y * width + x) * 4 + k].toString(16).padStart(2, "0")).join("").toUpperCase();
  return { width, height, hex, alpha: (x, y) => px[(y * width + x) * 4 + 3] };
}
