# Andaaz Se — your family's recipes, in their own voice

*Andaaz* is the Hindi/Urdu word for the cook's instinct: "a little of this, until it smells right." Andaaz Se lets someone **speak** a family
recipe in their own language, keeps the **original voice**, turns it into a **structured recipe**, and **asks** about anything missing instead of inventing it.

**Built on AWS:** Amazon Transcribe (speech-to-text), Amazon Bedrock (structuring and translation), Amazon S3 (original audio), Amazon DynamoDB (cookbook).
React + Node/Express. AWS credentials stay on the server.

> **Honesty rule of this project.** No AWS service is described as working unless it really ran, and no language is described as supported unless
> the owner tested it. The app reads its capabilities from the server and shows them (header badge, landing page, per-language labels).
> Read **docs/TEST_RESULTS.md** for exactly what was and was not verified.

## Quick start

Requirements: **Node.js 18+** (tested on 22). For AWS mode also the AWS CLI.

```bash
cd andaaz-se
npm run install:all          # installs root, client and server dependencies
npm run dev                  # API on :8787, web app on :5173
```
Open **http://localhost:5173** (microphone works on `localhost`; other hosts need HTTPS).

That starts **demo mode** (no AWS): recording, upload, original-voice storage, cooking mode, cookbook and a basic English rule-based draft all work.
**Transcription and AI do not**, and the app says so. To switch them on, follow **docs/AWS_SETUP.md** (about 30 minutes), then:

```bash
npm run verify:aws                                        # checks your real AWS setup
npm run verify:aws -- --audio ./recording.m4a --lang ta   # real Transcribe job; read the transcript it prints
```

Other commands: `npm test` (98 tests) · `npm run build` (production client in `client/dist`).

## What it does

| Step | What happens | Service |
|---|---|---|
| 1. Record / upload | Microphone or file (MP3, M4A, WAV, WebM, OGG, FLAC; ≤ 25 MB). Contents are validated, not just the name. | browser, Express |
| 2. Keep the original | Stored byte-for-byte, never re-encoded, SHA-256 fingerprint. | **S3** (or local disk in dev) |
| 3. Transcribe | Starts an async job, shows progress, returns the transcript. Same audio+language is never transcribed twice. | **Transcribe** |
| 4. You check the words | Transcript is editable. The untouched machine transcript is kept separately. | — |
| 5. Structure | Title, ingredients, amounts, time, numbered steps. | **Bedrock** |
| 6. Ask, don't invent | Missing/vague amounts and untimed steps become questions. | verifier + Bedrock |
| 7. Translate | Into your preferred language; numbers verified; labelled "machine translation". | **Bedrock** |
| 8. Save | Browser + server cookbook; dashboard lists them; open any recipe; original voice replays. | **DynamoDB** (or local files in dev) |
| 9. Cook | Hands-free: one step at a time, Next / Back / Repeat, step timers, quick timers, read-aloud, spoken commands. | browser |

### How "never invent" is enforced (not just requested)
The prompt forbids guessing, **and the server does not trust the model**. For every amount, time, serving count and dish name the model must supply a
**verbatim quote** from the transcript. `server/src/ai/recipeAi.js` checks the quote really occurs in the transcript (works for Tamil, Hindi, Telugu, Malayalam).
A claim without a real quote is **downgraded to "missing"** and becomes a question. Numbers in a quote that don't match the stated amount are downgraded too.
Translations are refused if any number changes. Extras from the AI live in separate, labelled fields (**"AI suggestion — not from the recording"**) and never in the ingredients,
steps or cooking mode. This is covered by tests that use a deliberately lying model.

## Architecture

```
 Browser (React + Vite)                         Server (Node + Express)                       AWS
┌──────────────────────────┐   /api/*    ┌────────────────────────────────────┐
│ Record / Recipe / Cookbook│───────────▶│ routes: audio, transcribe, process,│
│ Cooking mode              │            │         translate, recipes, health │
│ localStorage + IndexedDB  │◀───────────│                                    │
│ (works offline)           │   JSON     │ providers/aws.js ──────────────────┼─▶ Amazon Transcribe  (via S3 tmp/)
└──────────────────────────┘            │   ai/recipeAi.js  (prompts +       ┼─▶ Amazon Bedrock (Converse API)
                                         │   quote verifier + number checks) │
                                         │ storage/s3.js ─────────────────────┼─▶ Amazon S3  (private bucket)
                                         │ recipes/dynamo.js ─────────────────┼─▶ Amazon DynamoDB
                                         │ providers/mock.js, storage/local.js│   (demo mode / development)
                                         └────────────────────────────────────┘
```
Key ideas: the browser never sees AWS credentials (it only calls `/api/*`); every AWS dependency sits behind a small interface
(`provider`, `storage`, `recipes`) with a local/demo implementation, so the app degrades honestly instead of breaking; the browser keeps a local copy of recipes and
syncs best-effort to the server (newest edit wins).

```
client/src/pages          Landing, Record, RecipePage, Cookbook, CookingMode
client/src/lib/api.js     the only file that talks to the backend
client/src/lib/storage.js localStorage/IndexedDB + server sync
server/src/providers      aws.js (Transcribe + Bedrock) · mock.js (demo mode)
server/src/ai             prompts + verifier (pure functions, unit-tested)
server/src/storage        s3.js · local.js        server/src/recipes   dynamo.js · local.js
server/scripts            verify-aws.js           infra/               IAM policy + setup script
```

### API
`GET /api/health` (capabilities, per-language status) · `POST /api/audio` · `GET|DELETE /api/audio/:id[/file]` ·
`POST /api/transcribe {audioId, language}` → `202 {jobId}` · `GET /api/transcribe/:jobId` · `POST /api/process` (transcript → recipe) ·
`POST /api/translate` · `GET /api/recipes` · `GET|PUT|DELETE /api/recipes/:id`. Errors are `{ "error": "plain-language message" }`.

## Languages
The app offers English, Tamil, Hindi, Telugu and Malayalam and asks Amazon Transcribe for `en-IN`, `ta-IN`, `hi-IN`, `te-IN`, `ml-IN`.
**That is a request, not a claim.** I could not test against AWS, so every language starts as **"not tested yet"** and the UI says so. Confirm current language
support for your region in the AWS Transcribe documentation, test with `npm run verify:aws`, then list what works in `VERIFIED_*` in `server/.env`.
If AWS rejects a language, its explanation is shown to the user. Bedrock quality varies by model and language; translations are always labelled as machine-made.

## Configuration
All in `server/.env` (copy `server/.env.example`; it contains no secrets). Key variables: `PROVIDER` (`mock`|`aws`), `STORAGE` (`local`|`s3`),
`RECIPE_STORE` (`local`|`dynamodb`), `AWS_REGION`, `S3_BUCKET`, `DDB_TABLE`, `BEDROCK_MODEL_ID`, `VERIFIED_TRANSCRIBE_LANGUAGES`.
AWS credentials are **never** in this file: they come from `aws configure` / SSO / an IAM role.

## Limitations (please read)
- **Not tested against real AWS by me** (see docs/TEST_RESULTS.md). The first real run is yours; `verify:aws` exists for that.
- **No sign-in.** Everyone using one server shares one cookbook (`FAMILY_ID`). Don't expose the server to the public internet.
- Transcription jobs are tracked in server memory: a server restart loses in-flight jobs (the user can retry; the recording is safe).
- Batch transcription takes seconds to a minute; it is not live. Long recordings (>25 MB) are rejected.
- Number checking of translations is exact only when the source uses digits or English number words; other number words can't be machine-checked.
- Amount verification for non-Latin speech checks that the quoted words were really said; it can't cross-check number words across languages, so the UI shows the spoken phrase beside the amount.
- Deleting a recipe elsewhere can be undone by another browser's older copy syncing back (newest-edit-wins, no tombstones).
- Browser live captions and read-aloud depend on browser/device language support. Spoken cooking commands are English only.
- Recipes up to ~380 KB (DynamoDB item limit). Recordings are family voices (personal data): keep the bucket private.
- Sharing is text/clipboard only; no share links.

## Before you submit — 10-minute manual check (a real browser, a real phone if you can)
1. `npm run dev`, open the app, header badge reads **AWS configured**.
2. Record 20 s of cooking instructions (allow the microphone). Play it back. Watch it upload, then "Amazon Transcribe is listening…".
3. Read the transcript; fix a word. Choose a preferred recipe language. **Create recipe.**
4. Check: missing amounts are questions, nothing invented; AI suggestions (if any) are marked. Answer one question.
5. Translate (or confirm it auto-translated); switch Original ↔ translation.
6. Save to cookbook → Cookbook page lists it → reload → open it → original voice plays.
7. **Cook**: Next, Back, Repeat, start a timer. Try on your phone.
8. The header badge now reads **AWS connected**.

## Security
No AWS keys in the repo, the client bundle, or `.env.example` (`.env` is git-ignored). Uploaded audio is validated by contents; stored names are server-generated; ids are strictly formatted;
AWS error messages shown to users never include account details; the transcript is passed to the model as delimited data with an instruction to ignore commands inside it.
