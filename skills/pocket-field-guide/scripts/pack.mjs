#!/usr/bin/env node
/**
 * Validate a pocket field guide folder and write index.html.
 * Usage: node pack.mjs <guide-dir>
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const MIN_IMAGE_BYTES = 8 * 1024;
export const MIN_AUDIO_BYTES = 1024;

export function fatal(message) {
  const err = new Error(message);
  err.packError = true;
  throw err;
}

export function decodeUtf8(buf) {
  return Buffer.from(buf).toString("utf8");
}

export function parseGuideJson(text) {
  let raw = String(text).trim();
  if (raw.startsWith("```")) {
    raw = raw.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
  }
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) {
    fatal("guide.json does not contain a JSON object.");
  }
  let data;
  try {
    data = JSON.parse(raw.slice(start, end + 1));
  } catch (err) {
    fatal(`guide.json is not valid JSON: ${err.message}`);
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    fatal("guide.json must be a JSON object.");
  }
  return data;
}

export function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function sniffImage(buf) {
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return "png";
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return "jpeg";
  }
  if (buf.length >= 12 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") {
    return "webp";
  }
  return null;
}

export function sniffMp3(buf) {
  if (buf.length < 4) return false;
  if (buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33) return true; // ID3
  // MPEG-1/2 Layer III frame sync
  if (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0) return true;
  return false;
}

function requiredString(obj, key) {
  const value = obj[key];
  if (typeof value !== "string" || !value.trim()) {
    fatal(`guide.json is missing a non-empty string field: ${key}`);
  }
  return value.trim();
}

export function normalizeGuide(data) {
  const title = requiredString(data, "title");
  const species = data.species;
  if (!Array.isArray(species) || species.length < 1) {
    fatal("guide.json must have a species array with at least one entry.");
  }
  const entries = species.map((item, i) => {
    if (!item || typeof item !== "object") {
      fatal(`species[${i}] must be an object.`);
    }
    const common = requiredString(item, "common_name");
    const latin = requiredString(item, "latin_name");
    const slug = typeof item.slug === "string" && item.slug.trim()
      ? item.slug.trim()
      : common.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    const plate = typeof item.plate === "string" && item.plate.trim()
      ? item.plate.trim()
      : `plates/${String(i + 1).padStart(2, "0")}-${slug}.png`;
    if (path.isAbsolute(plate) || plate.split(/[/\\]/).includes("..")) {
      fatal(`species[${i}].plate must be a relative path inside the guide folder.`);
    }
    return {
      slug,
      common_name: common,
      latin_name: latin,
      visual_description: typeof item.visual_description === "string" ? item.visual_description.trim() : "",
      field_notes: requiredString(item, "field_notes"),
      signs: typeof item.signs === "string" ? item.signs.trim() : "",
      habitat: typeof item.habitat === "string" ? item.habitat.trim() : "",
      plate,
    };
  });
  let cover = null;
  if (typeof data.cover === "string" && data.cover.trim()) {
    cover = data.cover.trim();
    if (path.isAbsolute(cover) || cover.split(/[/\\]/).includes("..")) {
      fatal("cover must be a relative path inside the guide folder.");
    }
  }
  let audio = null;
  if (typeof data.audio === "string" && data.audio.trim()) {
    audio = data.audio.trim();
    if (path.isAbsolute(audio) || audio.split(/[/\\]/).includes("..")) {
      fatal("audio must be a relative path inside the guide folder.");
    }
  } else if (data.audio === undefined) {
    audio = "tour.mp3";
  }
  return {
    title,
    subtitle: typeof data.subtitle === "string" ? data.subtitle.trim() : "",
    region: typeof data.region === "string" ? data.region.trim() : "",
    season: typeof data.season === "string" ? data.season.trim() : "",
    style_bible: typeof data.style_bible === "string" ? data.style_bible.trim() : "",
    seed: Number.isFinite(Number(data.seed)) ? Number(data.seed) : null,
    voice: typeof data.voice === "string" ? data.voice.trim() : "onyx",
    narrator_script: typeof data.narrator_script === "string" ? data.narrator_script.trim() : "",
    image_model: typeof data.image_model === "string" ? data.image_model.trim() : "",
    text_model: typeof data.text_model === "string" ? data.text_model.trim() : "",
    audio_model: typeof data.audio_model === "string" ? data.audio_model.trim() : "",
    cover,
    audio,
    species: entries,
  };
}

export function roman(n) {
  const map = [
    [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"],
  ];
  let left = n;
  let out = "";
  for (const [value, glyph] of map) {
    while (left >= value) {
      out += glyph;
      left -= value;
    }
  }
  return out;
}

function resolveMedia(dir, relative, kind) {
  const target = path.join(dir, relative);
  if (!fs.existsSync(target)) {
    fatal(`Missing ${kind}: ${relative}`);
  }
  const buf = fs.readFileSync(target);
  if (kind === "audio") {
    if (buf.length < MIN_AUDIO_BYTES) {
      fatal(`Audio file is too small to be a real tour: ${relative}`);
    }
    if (!sniffMp3(buf)) {
      fatal(`Audio file is not a valid mp3: ${relative}`);
    }
    return relative;
  }
  if (buf.length < MIN_IMAGE_BYTES) {
    fatal(`Image file is too small to be a real plate: ${relative}`);
  }
  const type = sniffImage(buf);
  if (!type) {
    fatal(`File is not a PNG, JPEG or WEBP image: ${relative}`);
  }
  const ext = type === "jpeg" ? ".jpg" : type === "webp" ? ".webp" : ".png";
  const currentExt = path.extname(target).toLowerCase();
  if ((type === "jpeg" && currentExt !== ".jpg" && currentExt !== ".jpeg") ||
      (type === "png" && currentExt !== ".png") ||
      (type === "webp" && currentExt !== ".webp")) {
    const renamed = relative.replace(/\.[^.]+$/, ext);
    const dest = path.join(dir, renamed);
    if (dest !== target) {
      if (fs.existsSync(dest)) fs.unlinkSync(dest);
      fs.renameSync(target, dest);
    }
    return renamed;
  }
  return relative;
}

export function renderBooklet(guide) {
  const speciesHtml = guide.species.map((sp, i) => {
    const n = roman(i + 1);
    const signs = sp.signs
      ? `<p class="signs"><span>Signs.</span> ${escapeHtml(sp.signs)}</p>`
      : "";
    const habitat = sp.habitat
      ? `<p class="habitat"><span>Habitat.</span> ${escapeHtml(sp.habitat)}</p>`
      : "";
    return `
<article class="plate" id="${escapeHtml(sp.slug)}">
  <figure>
    <img src="${escapeHtml(sp.plate)}" alt="${escapeHtml(sp.common_name)}, a scientific plate of ${escapeHtml(sp.latin_name)}">
  </figure>
  <div class="side">
    <header class="plate-head">
      <p class="kicker">Plate ${n}</p>
      <h2>${escapeHtml(sp.common_name)}</h2>
      <p class="latin">${escapeHtml(sp.latin_name)}</p>
    </header>
    <div class="notes">
      <p>${escapeHtml(sp.field_notes)}</p>
      ${signs}
      ${habitat}
    </div>
  </div>
</article>`;
  }).join("\n");

  const cover = guide.cover
    ? `<figure class="cover"><img src="${escapeHtml(guide.cover)}" alt="Habitat plate for ${escapeHtml(guide.title)}"></figure>`
    : "";

  const player = guide.audio
    ? `<section class="tour">
  <p class="kicker">Field recording</p>
  <audio controls preload="metadata" src="${escapeHtml(guide.audio)}">
    Your browser cannot play this tour. The file is ${escapeHtml(guide.audio)}.
  </audio>
  ${guide.narrator_script ? `<blockquote>${escapeHtml(guide.narrator_script)}</blockquote>` : ""}
</section>`
    : (guide.narrator_script ? `<section class="tour"><blockquote>${escapeHtml(guide.narrator_script)}</blockquote></section>` : "");

  const metaBits = [guide.region, guide.season].filter(Boolean).map(escapeHtml);
  const models = [guide.image_model, guide.audio_model, guide.text_model].filter(Boolean);

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(guide.title)}</title>
  <style>
    :root {
      --paper: #f3ead6;
      --paper-dark: #e8dcc0;
      --ink: #1c2430;
      --muted: #5c5346;
      --rule: #8b6f4e;
      --indigo: #2c3a5a;
    }
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; background: #2a261f; color: var(--ink); }
    body {
      font-family: "Iowan Old Style", Palatino, "Palatino Linotype", "Times New Roman", serif;
      line-height: 1.55;
    }
    .book {
      max-width: 920px;
      margin: 0 auto;
      background: var(--paper);
      min-height: 100vh;
      padding: 48px 56px 72px;
      box-shadow: 0 0 0 8px #3a342b;
    }
    .masthead { text-align: center; border-bottom: 1px solid var(--rule); padding-bottom: 32px; margin-bottom: 36px; }
    .running {
      letter-spacing: 0.22em;
      text-transform: uppercase;
      font-size: 0.7rem;
      color: var(--muted);
      margin: 0 0 20px;
    }
    h1 {
      font-weight: 600;
      font-size: clamp(2rem, 4vw, 3rem);
      letter-spacing: 0.01em;
      line-height: 1.15;
      margin: 0 0 12px;
      color: var(--indigo);
    }
    .subtitle { font-style: italic; margin: 0 0 10px; font-size: 1.15rem; }
    .meta { margin: 0; color: var(--muted); font-size: 0.95rem; }
    .cover { margin: 28px 0 0; }
    .cover img, .plate figure img {
      width: 100%;
      height: auto;
      display: block;
      background: var(--paper-dark);
      border: 1px solid rgba(139, 111, 78, 0.35);
    }
    .tour {
      margin: 0 0 48px;
      padding: 20px 22px 8px;
      border: 1px solid rgba(139, 111, 78, 0.4);
      background: rgba(255,255,255,0.28);
    }
    .kicker {
      letter-spacing: 0.18em;
      text-transform: uppercase;
      font-size: 0.68rem;
      color: var(--rule);
      margin: 0 0 8px;
    }
    audio { width: 100%; margin: 8px 0 12px; }
    blockquote {
      margin: 0 0 16px;
      padding: 0;
      font-style: italic;
      color: var(--muted);
    }
    .plate {
      display: grid;
      grid-template-columns: 1.05fr 0.95fr;
      gap: 32px;
      align-items: start;
      padding: 32px 0;
      border-top: 1px solid var(--rule);
    }
    .plate-head h2 { margin: 0 0 4px; font-size: 1.7rem; color: var(--indigo); }
    .latin { font-style: italic; margin: 0 0 16px; color: var(--muted); }
    .notes p { margin: 0 0 12px; }
    .notes span { letter-spacing: 0.08em; text-transform: uppercase; font-size: 0.75rem; font-style: normal; color: var(--rule); }
    footer.colophon {
      border-top: 1px solid var(--rule);
      margin-top: 24px;
      padding-top: 24px;
      text-align: center;
      color: var(--muted);
      font-size: 0.85rem;
    }
    footer.colophon a { color: var(--indigo); }
    footer.colophon img { height: 28px; margin-top: 10px; }
    @media (max-width: 720px) {
      .book { padding: 28px 20px 48px; }
      .plate { grid-template-columns: 1fr; }
    }
  </style>
</head>
<body>
  <main class="book">
    <header class="masthead">
      <p class="running">A pocket field guide</p>
      <h1>${escapeHtml(guide.title)}</h1>
      ${guide.subtitle ? `<p class="subtitle">${escapeHtml(guide.subtitle)}</p>` : ""}
      ${metaBits.length ? `<p class="meta">${metaBits.join(" · ")}</p>` : ""}
      ${cover}
    </header>
    ${player}
    ${speciesHtml}
    <footer class="colophon">
      <p>Generated with Pollinations${models.length ? ` · ${escapeHtml(models.join(" · "))}` : ""}.</p>
      <p><a href="https://pollinations.ai/?ref=badge"><img src="https://raw.githubusercontent.com/pollinations/pollinations/main/packages/ui/src/brand/badge-made-with.svg" alt="Made with pollinations.ai"></a></p>
    </footer>
  </main>
</body>
</html>
`;
}

export function packGuide(dir) {
  const abs = path.resolve(dir);
  const planPath = path.join(abs, "guide.json");
  if (!fs.existsSync(planPath)) {
    fatal(`No guide.json in ${abs}`);
  }
  const guide = normalizeGuide(parseGuideJson(fs.readFileSync(planPath, "utf8")));
  if (guide.cover) {
    guide.cover = resolveMedia(abs, guide.cover, "image");
  }
  for (const sp of guide.species) {
    sp.plate = resolveMedia(abs, sp.plate, "image");
  }
  if (guide.audio) {
    const audioPath = path.join(abs, guide.audio);
    if (!fs.existsSync(audioPath) && guide.audio === "tour.mp3") {
      guide.audio = null;
    } else {
      guide.audio = resolveMedia(abs, guide.audio, "audio");
    }
  }
  fs.writeFileSync(planPath, JSON.stringify(guide, null, 2) + "\n");
  const htmlPath = path.join(abs, "index.html");
  fs.writeFileSync(htmlPath, renderBooklet(guide));
  return { dir: abs, htmlPath, guide };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const dir = process.argv[2];
  if (!dir) {
    console.error("Usage: node pack.mjs <guide-dir>");
    process.exit(2);
  }
  try {
    const result = packGuide(dir);
    console.error(`Packed ${result.guide.species.length} plate(s) → ${result.htmlPath}`);
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}
