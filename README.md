# Pocket Field Guide

[![Made with pollinations.ai](https://raw.githubusercontent.com/pollinations/pollinations/main/packages/ui/src/brand/badge-made-with.svg)](https://pollinations.ai/?ref=badge)

An [Agent Skill](https://agentskills.io) that has your coding agent write a **pocket field guide** — a small, consistent set of scientific plates, field notes, and a spoken naturalist tour — using Pollinations text, image and audio models through the [polli CLI](https://www.npmjs.com/package/@pollinations/cli). Built for Pollinations quest [#20020](https://github.com/pollinations/pollinations/issues/20020).

Most creative skills make a comic, a storybook, a poster or a song. This one makes a *book you can hold*: one style bible, shared seeds, lettered plates, and a tour you can play offline.

![A 16:9 showcase of the Harbor's Last Light booklet, with a Lumencrab scientific plate](screenshot.png)

The plate and booklet above are a real run, saved in [`examples/landing-lights`](examples/landing-lights). **Read the sample booklet now, no sign-in:** [Harbor’s Last Light](https://danieljbinns.github.io/pocket-field-guide/harbor/). The skill landing page is [danieljbinns.github.io/pocket-field-guide](https://danieljbinns.github.io/pocket-field-guide/).

## What it makes

Give the agent a place, a season, or an invented ecology. It will:

1. Sign in through `polli auth login` (your balance, no pasted keys).
2. Write a `guide.json` plan: title, region, a style bible, species entries and a narrator script.
3. Generate a habitat cover and species plates with the same style line and related seeds, using a free (`paid_only: false`) image model.
4. Read the tour with `openai/tts-1`.
5. Run `scripts/pack.mjs`, which checks that every plate is a real image, the tour is a real mp3, and then writes a self-contained `index.html` booklet.

The packer fails the run if a file is missing or the wrong type, so a broken generation cannot be presented as a finished guide.

## Install

Copy `skills/pocket-field-guide` into your agent's skills folder, for example `~/.claude/skills/pocket-field-guide` for Claude Code, then sign in once:

```bash
npm i -g @pollinations/cli
polli auth login
```

Agents can also start the device flow without opening a browser:

```bash
polli --json auth login --no-browser
```

The CLI prints a verification URL and user code. After you approve access, tokens stay on your machine. This repository does not contain an API key. You can also set `POLLINATIONS_API_KEY` in your environment for a single session; do not commit it.

Then ask:

> Write a pocket field guide to the salt marsh after the last ferry.

or

> Invent the fauna of a municipal aquarium after closing and make me a field guide.

## Default models (all `paid_only: false`)

| Step | Default | Budget alternative |
| --- | --- | --- |
| Plan | `openai/gpt-5.4-nano` | `openai/gpt-5-nano` |
| Plates and cover | `black-forest-labs/flux.1-schnell` (`flux`) | `tongyi-mai/z-image-turbo` (`zimage`) is sharper and costs more |
| Tour | `openai/tts-1` with voice `onyx` | `nova`, `alloy`, `echo`, `fable`, or `shimmer` (not `sage`) |

A typical full guide (one cover + four plates + a short tour) is about **0.011 pollen** with the defaults, plus a short plan. Cap the plan with `--max-tokens 1600` (the helper already does) so a verbose completion cannot spend most of a small balance.

The example in this repository is a one-plate pocket edition of *Harbor's Last Light* (no separate cover image; the booklet sets the title in type). A run on 28 November 2026, America/Toronto, spent **0.00419 pollen** in all: 0.00219 on the plan (`openai/gpt-5-nano`, before the max-tokens cap was added — the model emitted 7,236 output tokens) and 0.002 on the plate (`flux`). The spoken tour was skipped: `openai/tts-1` needed about 0.0012 pollen and 0.00099 remained. The booklet still prints the epigraph. Users with a normal balance get the spoken tour.

If `polli` returns 402, the skill stops and tells you to top up at [enter.pollinations.ai](https://enter.pollinations.ai). It never falls back to a paid-only model.

## Commands

```bash
# After the agent has written guide.json and generated media:
node skills/pocket-field-guide/scripts/pack.mjs examples/landing-lights

# Or let the helper run the whole pipeline (requires polli auth):
node skills/pocket-field-guide/scripts/generate.mjs \
  --out examples/landing-lights \
  --subject "a North Atlantic ferry slip after the last crossing" \
  --plates 4

npm test
```

## What's in the example

[`examples/landing-lights`](examples/landing-lights) is a real pocket edition: one scientific plate, a typeset booklet, and an epigraph. It is not a claim that every run will look identical — image models vary — only that this pipeline was planned, illustrated and packed by the same scripts you will use. A later run with enough balance should also write `tour.mp3` and show a player.

## License

MIT
