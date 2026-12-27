import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256];
const defaultSvg = fileURLToPath(new URL("../public/asksolver.svg", import.meta.url));
const [output, chromiumExe, svgPath = defaultSvg] = process.argv.slice(2);
if (!output || !chromiumExe) throw Error("usage: build-brand-icon.mjs OUTPUT CHROMIUM|--playwright [SVG]");
const svg = "data:image/svg+xml;base64," + readFileSync(svgPath).toString("base64");
const browser = await chromium.launch({ executablePath: chromiumExe === "--playwright" ? undefined : resolve(chromiumExe), headless: true, args: ["--disable-gpu"] });
let frames;
try {
  const page = await browser.newPage();
  frames = await page.evaluate(async ({ svg, sizes }) => {
    const image = new Image();
    image.src = svg;
    await image.decode();
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw Error("could not create a 2D icon canvas");
    return sizes.map(size => {
      canvas.width = canvas.height = size;
      context.drawImage(image, 0, 0, size, size);
      return Array.from(context.getImageData(0, 0, size, size).data);
    });
  }, { svg, sizes });
} finally {
  await browser.close();
}

// Windows ICO uses bottom-up 32-bit BGRA DIBs, followed by a DWORD-aligned
// monochrome AND mask. Keep alpha for antialiasing and mark transparent pixels.
function dib(width, rgba) {
  const strideAnd = Math.ceil(width / 32) * 4;
  const offsetAnd = 40 + width * width * 4;
  const b = Buffer.alloc(offsetAnd + strideAnd * width);
  b.writeUInt32LE(40, 0);
  b.writeInt32LE(width, 4);
  b.writeInt32LE(width * 2, 8);
  b.writeUInt16LE(1, 12);
  b.writeUInt16LE(32, 14);
  let visible = 0, transparent = 0;
  for (let y = 0; y < width; y++) {
    const dy = width - y - 1;
    for (let x = 0; x < width; x++) {
      const source = (y * width + x) * 4;
      const target = 40 + (dy * width + x) * 4;
      b[target] = rgba[source + 2];
      b[target + 1] = rgba[source + 1];
      b[target + 2] = rgba[source];
      b[target + 3] = rgba[source + 3];
      if (rgba[source + 3] === 0) {
        b[offsetAnd + dy * strideAnd + (x >> 3)] |= 128 >> (x % 8);
        transparent++;
      } else visible++;
    }
  }
  if (!visible || !transparent) throw Error("icon frames must retain a visible mark and a transparent background");
  return b;
}
const bitmaps = frames.map((pixels, i) => dib(sizes[i], pixels));
const index = Buffer.alloc(6 + 16 * sizes.length);
index.writeUInt16LE(1, 2);
index.writeUInt16LE(sizes.length, 4);
let offset = index.length;
for (const [i, size] of sizes.entries()) {
  const k = 6 + i * 16;
  index[k] = index[k + 1] = size === 256 ? 0 : size;
  index.writeUInt16LE(1, k + 4);
  index.writeUInt16LE(32, k + 6);
  index.writeUInt32LE(bitmaps[i].length, k + 8);
  index.writeUInt32LE(offset, k + 12);
  offset += bitmaps[i].length;
}
writeFileSync(resolve(output), Buffer.concat([index, ...bitmaps]), { flag: "wx" });
console.log("Generated AskSolver ICO frames: " + sizes.join(", "));
