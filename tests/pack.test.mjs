import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import {
  escapeHtml,
  normalizeGuide,
  parseGuideJson,
  packGuide,
  roman,
  sniffImage,
  sniffMp3,
} from "../skills/pocket-field-guide/scripts/pack.mjs";
import { parseArgs } from "../skills/pocket-field-guide/scripts/generate.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const packBin = path.join(root, "skills/pocket-field-guide/scripts/pack.mjs");

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "field-guide-"));
}

function writePng(dest, color = "#c9b48a") {
  execFileSync("python3", ["-c", `
from PIL import Image
im = Image.new("RGB", (256, 256), "${color}")
im.save(${JSON.stringify(dest)}, "PNG")
# pad so the packer size check passes
with open(${JSON.stringify(dest)}, "ab") as f:
    f.write(b"\\x00" * 9000)
`]);
}

function writeJpegAsPngName(dest) {
  const tmp = dest + ".jpg.tmp";
  execFileSync("python3", ["-c", `
from PIL import Image
im = Image.new("RGB", (256, 256), "#8899aa")
im.save(${JSON.stringify(tmp)}, "JPEG", quality=90)
with open(${JSON.stringify(tmp)}, "ab") as f:
    f.write(b"\\x00" * 9000)
`]);
  fs.renameSync(tmp, dest);
}

function writeMp3(dest) {
  execFileSync("ffmpeg", [
    "-hide_banner", "-loglevel", "error",
    "-f", "lavfi", "-i", "anullsrc=r=44100:cl=mono",
    "-t", "1", "-codec:a", "libmp3lame", "-q:a", "7",
    dest,
  ]);
}

const plan = {
  title: "A Pocket Field Guide to the Test Marsh",
  subtitle: "An invented ecology",
  region: "A tidal cut",
  season: "October",
  style_bible: "Cream paper lithograph, no letters.",
  seed: 7,
  voice: "onyx",
  narrator_script: "After the last ferry, the lights draw a moth that has no name yet.",
  image_model: "black-forest-labs/flux.1-schnell",
  text_model: "openai/gpt-5-nano",
  audio_model: "openai/tts-1",
  audio: "tour.mp3",
  species: [
    {
      slug: "landing-light-moth",
      common_name: "Landing-light Moth",
      latin_name: "Hemeroblemma traiectus",
      visual_description: "A pale moth with lamp-yellow eyespots.",
      field_notes: "It gathers on the wet paint of the landing light after the last crossing.",
      signs: "Scales stuck to the lamp glass.",
      habitat: "Ferry slips, late October.",
      plate: "plates/01-landing-light-moth.png",
    },
  ],
};

test("parseGuideJson unwraps markdown fences", () => {
  const data = parseGuideJson("```json\n" + JSON.stringify({ title: "X", species: [{ common_name: "A", latin_name: "B a", field_notes: "n" }] }) + "\n```");
  assert.equal(data.title, "X");
});

test("normalizeGuide refuses a path that walks out of the folder", () => {
  assert.throws(() => normalizeGuide({
    ...plan,
    species: [{ ...plan.species[0], plate: "../secret.png" }],
  }), /relative path/);
});

test("escapeHtml encodes quotes and tags", () => {
  assert.equal(escapeHtml(`<img src="x" alt='y'>`), "&lt;img src=&quot;x&quot; alt=&#39;y&#39;&gt;");
});

test("roman numerals", () => {
  assert.equal(roman(1), "I");
  assert.equal(roman(4), "IV");
  assert.equal(roman(12), "XII");
});

test("sniff png and jpeg", () => {
  const dir = tmpDir();
  const png = path.join(dir, "a.png");
  const jpg = path.join(dir, "b.png");
  writePng(png);
  writeJpegAsPngName(jpg);
  assert.equal(sniffImage(fs.readFileSync(png)), "png");
  assert.equal(sniffImage(fs.readFileSync(jpg)), "jpeg");
});

test("sniff mp3 with an ID3 tag or frame sync", () => {
  const dir = tmpDir();
  const mp3 = path.join(dir, "t.mp3");
  writeMp3(mp3);
  assert.equal(sniffMp3(fs.readFileSync(mp3)), true);
});

test("pack writes a booklet and escapes untrusted plan text", () => {
  const dir = tmpDir();
  fs.mkdirSync(path.join(dir, "plates"));
  writePng(path.join(dir, "plates/01-landing-light-moth.png"));
  writeMp3(path.join(dir, "tour.mp3"));
  const sneaky = {
    ...plan,
    title: 'Lights & "Landings"',
    species: [{ ...plan.species[0], field_notes: "Seen <script>alert(1)</script> at dusk." }],
  };
  fs.writeFileSync(path.join(dir, "guide.json"), JSON.stringify(sneaky));
  const result = packGuide(dir);
  const html = fs.readFileSync(result.htmlPath, "utf8");
  assert.match(html, /Lights &amp; &quot;Landings&quot;/);
  assert.match(html, /Seen &lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(html, /Plate I/);
  assert.match(html, /tour\.mp3/);
  assert.match(html, /pollinations\.ai\/\?ref=badge/);
  assert.equal(result.guide.species[0].common_name, "Landing-light Moth");
});

test("a missing plate writes no booklet", () => {
  const dir = tmpDir();
  fs.writeFileSync(path.join(dir, "guide.json"), JSON.stringify(plan));
  writeMp3(path.join(dir, "tour.mp3"));
  assert.throws(() => packGuide(dir), /Missing image/);
  assert.equal(fs.existsSync(path.join(dir, "index.html")), false);
});

test("a jpeg saved as .png is renamed before the booklet is written", () => {
  const dir = tmpDir();
  fs.mkdirSync(path.join(dir, "plates"));
  writeJpegAsPngName(path.join(dir, "plates/01-landing-light-moth.png"));
  writeMp3(path.join(dir, "tour.mp3"));
  fs.writeFileSync(path.join(dir, "guide.json"), JSON.stringify(plan));
  const result = packGuide(dir);
  assert.equal(result.guide.species[0].plate, "plates/01-landing-light-moth.jpg");
  assert.equal(fs.existsSync(path.join(dir, "plates/01-landing-light-moth.jpg")), true);
  const html = fs.readFileSync(result.htmlPath, "utf8");
  assert.match(html, /plates\/01-landing-light-moth\.jpg/);
});

test("CLI pack of a bad folder exits 1 and writes no page", () => {
  const dir = tmpDir();
  fs.writeFileSync(path.join(dir, "guide.json"), JSON.stringify(plan));
  let code = 0;
  try {
    execFileSync("node", [packBin, dir], { encoding: "utf8", stdio: "pipe" });
  } catch (err) {
    code = err.status;
  }
  assert.equal(code, 1);
  assert.equal(fs.existsSync(path.join(dir, "index.html")), false);
});

test("parseArgs rejects a key flag", () => {
  assert.throws(() => parseArgs(["--out", "x", "--subject", "y", "--key", "sk_test"]), /never accepts a key flag/);
});

test("parseArgs requires a subject unless packing", () => {
  assert.throws(() => parseArgs(["--out", "x"]), /--subject is required/);
  const packed = parseArgs(["--out", "x", "--pack-only"]);
  assert.equal(packed.packOnly, true);
});
