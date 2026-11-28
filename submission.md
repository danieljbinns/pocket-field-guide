# Showcase submission (DO NOT FILE YET)

Prepared for the Pollinations app-submission issue form:
https://github.com/pollinations/pollinations/blob/main/.github/ISSUE_TEMPLATE/app-submission.yml

Web form (preferred): https://github.com/pollinations/pollinations/issues/new?template=app-submission.yml

Issue title: `[App Submission] Pocket Field Guide`
Labels applied by the form: `APP-SUBMISSION`

Screenshot to link (hosted in the repo once pushed):
https://raw.githubusercontent.com/danieljbinns/pollinations-field-guide/main/screenshot.png

A 1920×1080 (16:9) PNG of the packed *Harbor's Last Light* booklet: title, epigraph, Plate I (Lumencrab), field notes, and the Made with pollinations.ai badge. Local path: `screenshot.png`.

---

## Field values

Fill these into the form. IDs match the YAML template.

### App Name
- id: `app-name`
- type: input (required)
- value: Pocket Field Guide

### App Description
- id: `app-description`
- type: textarea (required)
- constraint: 200 characters max
- character count: 176 (verified)
- value:

An agent skill that writes a pocket field guide: consistent scientific plates, field notes, and a spoken naturalist tour, packed into an offline HTML booklet via the polli CLI.

### App URL
- id: `app-url`
- type: input (leave empty — quest #20020 says the repository is the app)
- value:

### GitHub Repository URL
- id: `github-repo`
- type: input (required when there is no App URL)
- value: https://github.com/danieljbinns/pollinations-field-guide

### Screenshot
- id: `screenshot`
- type: upload (required; 16:9 recommended)
- value: https://raw.githubusercontent.com/danieljbinns/pollinations-field-guide/main/screenshot.png

### App Category
- id: `app-category`
- type: dropdown (required)
- value: image

### Platform
- id: `app-platform`
- type: dropdown (required)
- value: cli

### App Language
- id: `app-language`
- type: input (required)
- value: en

### Discord Username
- id: `discord-contact`
- type: input (optional)
- value:

### Quest
- id: `quest`
- type: input
- value: #20020

### Agreement
Check the Rules and Code of Conduct box on the form.

---

## Credit already in the repository

The README and the packed booklet both show the official badge, linked to https://pollinations.ai/?ref=badge:

```markdown
[![Made with pollinations.ai](https://raw.githubusercontent.com/pollinations/pollinations/main/packages/ui/src/brand/badge-made-with.svg)](https://pollinations.ai/?ref=badge)
```
