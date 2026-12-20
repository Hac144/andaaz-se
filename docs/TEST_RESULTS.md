# Test results — what was and was NOT verified

Run date: 19 Dec 2026, in a sandbox with **no AWS credentials and no network route to AWS**, and **no web browser**.

## Automated tests: 98 passing
`npm test` runs all of these.

| Suite | Tests | What it proves |
|---|---|---|
| Client parser (`recipeParser.test.js`) | 12 | The local English fallback never invents amounts or times. |
| Server: audio validation, API basics | 18 | Real-content file checks, size limits, honest demo-mode replies. |
| Server: `recipeAi.test.js` | 18 | **The anti-hallucination verifier.** A model that invents an amount, a time, a servings count or a dish name is overruled; Tamil/Indic quotes and digits are handled; translations that change or lose a number are refused. |
| Server: `aws-provider.test.js` | 16 | Our Transcribe/Bedrock code sends the right requests (language code, media format, S3 URI, model ID, prompt), polls, cleans up temporary files, retries bad JSON once, times out, and turns AWS errors into actionable messages without leaking account details. |
| Server: `workflow.test.js` | 9 | Whole API flow: upload → transcribe job → poll → structure → missing-info questions → translate → save → list → open → delete; S3 audio store; DynamoDB recipe store; input validation. |
| UI: `cooking.test.jsx` | 7 | Cooking mode: one step at a time, Next/Back/Repeat, arrow keys, step timer start/pause, quick timers, translated steps, AI notes never shown, no-steps state. |
| UI: `recipe.test.jsx` | 11 | Recipe page: spoken vs AI content labelled, AI suggestion never becomes the amount, answering questions, original + edited transcript, save → pushed to server, translate success/failure, dashboard listing and server sync. |
| UI: `record.test.jsx` | 7 | Upload → auto-transcribe → transcript shown → create; edits keep the original machine transcript; transcription failure and retry; per-language "tested" labels; preferred recipe language; demo mode never fakes transcription. |

Also run by hand against the real server process, with real audio made by ffmpeg: upload of WebM, M4A, WAV and AAC; demo-mode transcribe refusal;
recipe save/list/delete on disk; deleting a recipe removes its audio. Production build succeeds.

## NOT verified (you must do these; see docs/AWS_SETUP.md step 7)
| Not verified | Why | How you verify it |
|---|---|---|
| Real Amazon Transcribe in any language | No AWS access here | `npm run verify:aws -- --audio file --lang ta` |
| Real Amazon Bedrock output quality | No AWS access here; no model chosen | `npm run verify:aws` |
| Real S3 / DynamoDB calls | No AWS access here | `npm run verify:aws` (writes/reads a test object; describes the table) |
| IAM policy completeness | Cannot be tested without an account | If `AccessDenied` appears, the message names the service |
| Behaviour in a real browser (microphone recording, audio playback, read-aloud voices, wake lock, layout on a phone) | No browser here; jsdom tests cover logic, not rendering or hardware | The manual checklist in README ("Before you submit") |
| Any language's accuracy | Nothing is claimed. Languages are labelled "not tested yet" until you list them in `VERIFIED_*` | Step 7 |

The tests that use fake AWS clients (`aws-provider`, `workflow`) prove **our code** handles AWS-shaped replies correctly. They are **not** evidence that your AWS account is configured correctly.
