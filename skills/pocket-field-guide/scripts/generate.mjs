#!/usr/bin/env node
/**
 * Run the pocket field guide pipeline with the polli CLI.
 * Usage: node generate.mjs --out <dir> --subject "<brief>" [--plates 4]
 * Never accepts a key flag; uses polli auth or POLLINATIONS_API_KEY already in the environment.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { packGuide, parseGuideJson, normalizeGuide, fatal } from "./pack.mjs";

const DEFAULT_IMAGE = "black-forest-labs/flux.1-schnell";
const DEFAULT_TEXT = "openai/gpt-5.4-nano";
const DEFAULT_AUDIO = "openai/tts-1";
const DEFAULT_VOICE = "onyx";
const ALLOWED_VOICES = new Set(["alloy", "echo", "fable", "onyx", "nova", "shimmer"]);

function usage() {
  return `Usage: node generate.mjs --out <dir> --subject "<brief>" [options]

Options:
  --plates <n>           Species plates (default 4)
  --tone naturalist|uncanny
  --no-cover             Skip the habitat cover image
  --image-model <id>     Default ${DEFAULT_IMAGE}
  --text-model <id>      Default ${DEFAULT_TEXT}
  --audio-model <id>     Default ${DEFAULT_AUDIO}
  --voice <name>         tts-1 voice (default onyx)
  --seed <n>             Override the plan seed
  --plan-only            Write guide.json and stop
  --pack-only            Pack an existing folder
  --plan-file <path>     Use an existing plan instead of calling a text model
`;
}

export function parseArgs(argv) {
  const out = {
    out: null,
    subject: null,
    plates: 4,
    tone: "naturalist",
    cover: true,
    imageModel: DEFAULT_IMAGE,
    textModel: DEFAULT_TEXT,
    audioModel: DEFAULT_AUDIO,
    voice: DEFAULT_VOICE,
    seed: null,
    planOnly: false,
    packOnly: false,
    planFile: null,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`Missing value for ${a}`);
      return v;
    };
    switch (a) {
      case "--out": out.out = next(); break;
      case "--subject": out.subject = next(); break;
      case "--plates": out.plates = Number(next()); break;
      case "--tone": out.tone = next(); break;
      case "--no-cover": out.cover = false; break;
      case "--image-model": out.imageModel = next(); break;
      case "--text-model": out.textModel = next(); break;
      case "--audio-model": out.audioModel = next(); break;
      case "--voice": out.voice = next(); break;
      case "--seed": out.seed = Number(next()); break;
      case "--plan-only": out.planOnly = true; break;
      case "--pack-only": out.packOnly = true; break;
      case "--plan-file": out.planFile = next(); break;
      case "--help":
      case "-h":
        out.help = true;
        break;
      default:
        if (a.startsWith("--key") || a === "-k") {
          throw new Error("This script never accepts a key flag. Sign in with `polli auth login` or set POLLINATIONS_API_KEY in the environment.");
        }
        throw new Error(`Unknown argument: ${a}`);
    }
  }
  if (!out.help) {
    if (!out.out) throw new Error("--out is required");
    if (!Number.isInteger(out.plates) || out.plates < 1 || out.plates > 8) {
      throw new Error("--plates must be an integer from 1 to 8");
    }
    if (!out.packOnly && !out.planFile && !out.subject) {
      throw new Error("--subject is required unless --pack-only or --plan-file is set");
    }
    if (!ALLOWED_VOICES.has(out.voice)) {
      throw new Error(`--voice must be one of ${[...ALLOWED_VOICES].join(", ")}`);
    }
  }
  return out;
}

function runPolli(args, { stdinText } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn("polli", args, {
      stdio: [stdinText != null ? "pipe" : "ignore", "pipe", "pipe"],
      env: process.env,
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => { stdout += d; });
    child.stderr.on("data", (d) => { stderr += d; });
    if (stdinText != null) {
      child.stdin.write(stdinText);
      child.stdin.end();
    }
    child.on("error", (err) => {
      if (err.code === "ENOENT") {
        reject(new Error("polli is not installed. Run `npm i -g @pollinations/cli@latest`."));
      } else reject(err);
    });
    child.on("close", (code) => {
      resolve({ code: code ?? 1, stdout, stderr });
    });
  });
}

function mentionBalance(status) {
  const pollen = status && typeof status.pollen === "number" ? status.pollen : null;
  if (pollen != null) {
    console.error(`Signed in. Balance: ${pollen} pollen.`);
    if (pollen < 0.02) {
      console.error("Balance is low. A full guide needs about 0.011 pollen with flux; consider --plates 2 --no-cover or --text-model openai/gpt-5-nano.");
    }
  }
}

async function requireAuth() {
  const result = await runPolli(["--json", "auth", "status"]);
  if (result.code !== 0) {
    fatal("Not signed in. Run `polli auth login`, or `polli --json auth login --no-browser` and approve the device code. Never paste a key into chat.");
  }
  let status;
  try {
    status = JSON.parse(result.stdout);
  } catch {
    fatal("Could not parse `polli auth status --json`.");
  }
  if (!status.authenticated) {
    fatal("Not signed in. Run `polli auth login`, or `polli --json auth login --no-browser` and approve the device code. Never paste a key into chat.");
  }
  mentionBalance(status);
  return status;
}

const PLAN_SYSTEM = "You write pocket field guides. Reply with a single JSON object that matches the schema the user gives. No markdown, no commentary.";

function planPrompt(opts) {
  return `Write a pocket field guide for: ${opts.subject}

Tone: ${opts.tone}
Plate count: ${opts.plates} species. Invent names if the ecology is invented; keep biology plausible. If the ecology is invented, make that clear in the subtitle or region.
Schema:
{
  "title": string,
  "subtitle": string,
  "region": string,
  "season": string,
  "style_bible": string,
  "seed": integer,
  "voice": "onyx" | "nova" | "alloy" | "echo" | "fable" | "shimmer",
  "narrator_script": string,
  "species": [
    {
      "slug": "kebab-case",
      "common_name": string,
      "latin_name": "binomial",
      "visual_description": string,
      "field_notes": "2-4 sentences",
      "signs": "one sentence",
      "habitat": "one sentence"
    }
  ]
}

style_bible must be a single reusable illustration sentence, for example:
"Hand-colored 1890s naturalist's lithograph on cream laid paper, fine steel-point ink line, thin indigo and ochre watercolor washes, specimen centered with a faint habitat vignette, museum lighting from the upper left, no letters, no labels, no caption, no watermark, no frame, no modern photo realism."

narrator_script is the spoken tour: 80-180 words, present tense, no stage directions, no SSML. It should open the place, then name each species once, then close.
seed is an integer you choose and we will reuse.`;
}

async function writePlan(outDir, opts) {
  if (opts.planFile) {
    const text = fs.readFileSync(opts.planFile, "utf8");
    const guide = normalizeGuide(parseGuideJson(text));
    return finalizePlan(outDir, guide, opts);
  }
  const rawPath = path.join(outDir, "guide.raw.json");
  const result = await runPolli([
    "gen", "text",
    "--model", opts.textModel,
    "--json-response",
    "--no-stream",
    "--max-tokens", "1600",
    "--reasoning", "minimal",
    "--system", PLAN_SYSTEM,
    "--output", rawPath,
    planPrompt(opts),
  ]);
  if (result.code !== 0) {
    const text = `${result.stderr}\n${result.stdout}`;
    if (/\b402\b/.test(text)) {
      fatal("Pollinations returned 402 (out of balance). Top up at https://enter.pollinations.ai and retry.");
    }
    fatal(`Planning failed (${result.code}): ${result.stderr || result.stdout || "no output"}`);
  }
  if (!fs.existsSync(rawPath)) {
    fatal("The text model did not write an output file.");
  }
  const guide = normalizeGuide(parseGuideJson(fs.readFileSync(rawPath, "utf8")));
  if (guide.species.length !== opts.plates) {
    console.error(`Plan has ${guide.species.length} species; expected ${opts.plates}. Using the plan as written.`);
  }
  return finalizePlan(outDir, guide, opts);
}

function finalizePlan(outDir, guide, opts) {
  guide.image_model = opts.imageModel;
  guide.text_model = opts.planFile ? (guide.text_model || opts.textModel) : opts.textModel;
  guide.audio_model = opts.audioModel;
  if (!ALLOWED_VOICES.has(guide.voice)) guide.voice = opts.voice;
  if (opts.voice && opts.voice !== DEFAULT_VOICE) guide.voice = opts.voice;
  if (opts.seed != null) guide.seed = opts.seed;
  if (guide.seed == null) guide.seed = 20020;
  if (!opts.cover) guide.cover = null;
  else if (!guide.cover) guide.cover = "cover.png";
  guide.audio = "tour.mp3";
  for (let i = 0; i < guide.species.length; i++) {
    const sp = guide.species[i];
    const n = String(i + 1).padStart(2, "0");
    sp.plate = `plates/${n}-${sp.slug}.png`;
  }
  const planPath = path.join(outDir, "guide.json");
  fs.writeFileSync(planPath, JSON.stringify(guide, null, 2) + "\n");
  if (fs.existsSync(path.join(outDir, "guide.raw.json"))) {
    fs.unlinkSync(path.join(outDir, "guide.raw.json"));
  }
  return guide;
}

async function genImage(prompt, output, model, seed) {
  const result = await runPolli([
    "gen", "image", prompt,
    "--model", model,
    "--width", "1024",
    "--height", "1024",
    "--seed", String(seed),
    "--output", output,
  ]);
  if (result.code !== 0) {
    const text = `${result.stderr}\n${result.stdout}`;
    if (/\b402\b/.test(text)) {
      fatal("Pollinations returned 402 (out of balance). Top up at https://enter.pollinations.ai and retry.");
    }
    fatal(`Image generation failed for ${output}: ${result.stderr || result.stdout || "no output"}`);
  }
  if (!fs.existsSync(output) || fs.statSync(output).size < 8 * 1024) {
    fatal(`Image was not written or is too small: ${output}`);
  }
}

async function genAudio(script, output, model, voice) {
  const result = await runPolli([
    "gen", "audio",
    "--model", model,
    "--voice", voice,
    "--output", output,
  ], { stdinText: script });
  if (result.code !== 0) {
    const text = `${result.stderr}\n${result.stdout}`;
    if (/\b402\b/.test(text)) {
      fatal("Pollinations returned 402 (out of balance). Top up at https://enter.pollinations.ai and retry.");
    }
    fatal(`Audio generation failed: ${result.stderr || result.stdout || "no output"}`);
  }
  if (!fs.existsSync(output) || fs.statSync(output).size < 1024) {
    fatal(`Audio was not written or is too small: ${output}`);
  }
}

function platePrompt(guide, sp) {
  const bible = guide.style_bible || "Hand-colored 1890s naturalist's lithograph on cream laid paper, fine steel-point ink line, thin indigo and ochre watercolor washes, specimen centered with a faint habitat vignette, museum lighting from the upper left, no letters, no labels, no caption, no watermark, no frame, no modern photo realism.";
  const visual = sp.visual_description || "a carefully observed specimen";
  return `${bible} A naturalist's plate of the ${sp.common_name} (${sp.latin_name}): ${visual}. Full specimen, scientifically careful pose, cream paper, no text.`;
}

function coverPrompt(guide) {
  const bible = guide.style_bible || "Hand-colored 1890s naturalist's lithograph on cream laid paper, fine steel-point ink line, thin indigo and ochre watercolor washes, museum lighting from the upper left, no letters, no labels, no caption, no watermark, no frame, no modern photo realism.";
  const where = [guide.region, guide.season].filter(Boolean).join(", ") || guide.title;
  return `${bible} A habitat plate of ${where}, no people, no letters, wide view, cream paper.`;
}

async function generateMedia(outDir, guide, opts) {
  fs.mkdirSync(path.join(outDir, "plates"), { recursive: true });
  if (opts.cover && guide.cover) {
    const coverPath = path.join(outDir, guide.cover);
    console.error(`Generating cover (${guide.cover})…`);
    try {
      await genImage(coverPrompt(guide), coverPath, guide.image_model, guide.seed);
    } catch (err) {
      if (/402|out of balance|Insufficient/i.test(err.message)) throw err;
      console.error(`Cover failed, retrying once: ${err.message}`);
      await genImage(coverPrompt(guide), coverPath, guide.image_model, guide.seed + 50);
    }
  }
  for (let i = 0; i < guide.species.length; i++) {
    const sp = guide.species[i];
    const dest = path.join(outDir, sp.plate);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    const seed = guide.seed + i + 1;
    console.error(`Generating plate ${i + 1}/${guide.species.length} (${sp.common_name})…`);
    try {
      await genImage(platePrompt(guide, sp), dest, guide.image_model, seed);
    } catch (err) {
      if (/402|out of balance|Insufficient/i.test(err.message)) throw err;
      console.error(`Plate failed, retrying once: ${err.message}`);
      await genImage(platePrompt(guide, sp) + " Clear silhouette, uncluttered cream background.", dest, guide.image_model, seed + 50);
    }
  }
  if (guide.narrator_script) {
    const dest = path.join(outDir, guide.audio || "tour.mp3");
    console.error("Generating spoken tour…");
    try {
      await genAudio(guide.narrator_script, dest, guide.audio_model, guide.voice);
    } catch (err) {
      if (/402|out of balance|Insufficient/i.test(err.message)) throw err;
      console.error(`Tour failed, retrying once: ${err.message}`);
      await genAudio(guide.narrator_script, dest, guide.audio_model, guide.voice);
    }
  }
}

async function main(argv) {
  const opts = parseArgs(argv);
  if (opts.help) {
    console.log(usage());
    return 0;
  }
  const outDir = path.resolve(opts.out);
  fs.mkdirSync(outDir, { recursive: true });
  if (opts.packOnly) {
    const packed = packGuide(outDir);
    console.error(`Packed ${packed.guide.species.length} plate(s) → ${packed.htmlPath}`);
    return 0;
  }
  await requireAuth();
  const guide = await writePlan(outDir, opts);
  console.error(`Wrote plan: ${guide.title} (${guide.species.length} species).`);
  if (opts.planOnly) return 0;
  await generateMedia(outDir, guide, opts);
  const packed = packGuide(outDir);
  console.error(`Packed ${packed.guide.species.length} plate(s) → ${packed.htmlPath}`);
  return 0;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (err) => {
      console.error(err.message);
      process.exit(1);
    },
  );
}

export { main, PLAN_SYSTEM };
