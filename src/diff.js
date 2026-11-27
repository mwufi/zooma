import { PNG } from "pngjs";
import pixelmatch from "pixelmatch";

// Compares two PNG buffers. Returns the share of pixels that differ (0..1)
// and a PNG that highlights the differences. Images of different sizes are
// compared on their overlap, and the size difference counts as changed pixels.
export function diffPng(beforeBuf, afterBuf) {
  const a = PNG.sync.read(beforeBuf);
  const b = PNG.sync.read(afterBuf);
  const width = Math.max(a.width, b.width);
  const height = Math.max(a.height, b.height);
  const pa = pad(a, width, height);
  const pb = pad(b, width, height);
  const out = new PNG({ width, height });
  const changed = pixelmatch(pa.data, pb.data, out.data, width, height, {
    threshold: 0.1,
    alpha: 0.25,
    diffColor: [255, 106, 61],
    diffColorAlt: [255, 106, 61],
  });
  return { ratio: changed / (width * height), png: PNG.sync.write(out) };
}

function pad(img, width, height) {
  if (img.width === width && img.height === height) return img;
  const out = new PNG({ width, height, fill: true });
  out.data.fill(255);
  PNG.bitblt(img, out, 0, 0, img.width, img.height, 0, 0);
  return out;
}
