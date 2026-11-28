# Default models

All defaults are official Pollinations models with `paid_only: false` (checked against `polli models --json` on 28 November 2026). The pre-review bot rejects a skill whose defaults are paid-only.

| Role | Model id | Alias | Approximate cost |
| --- | --- | --- | --- |
| Plan | `openai/gpt-5.4-nano` | `gpt-5.4-nano` | A short JSON plan is a fraction of a thousandth of a pollen. `openai/gpt-5-nano` is cheaper still. |
| Plates | `black-forest-labs/flux.1-schnell` | `flux` | About 0.002 pollen per image (`--estimate`). |
| Sharper plates | `tongyi-mai/z-image-turbo` | `zimage` | About 0.004 pollen per image. Use when the user has the balance and wants more detail. |
| Tour | `openai/tts-1` | `tts-1`, `tts` | Priced on audio tokens. Voices: `alloy`, `echo`, `fable`, `onyx`, `nova`, `shimmer`. Do not use `sage` — `tts-1` rejects it. |

A default guide (one cover + four plates + a short tour + the plan) is about 0.011 pollen with `flux`.

Do not default to any music model (`elevenmusic`, `elevenlabs/music-v2`, and the rest). As of the date above, every Pollinations music model is `paid_only: true`.

If you change a model, confirm it still has `paid_only: false`:

```bash
polli models --json --type image
polli models --json --type audio
polli models --type audio --voices
```
