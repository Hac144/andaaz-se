# Hackathon submission material

## Project description (≈150 words — paste into the form)

**Andaaz Se** preserves family recipes the way they are actually passed down: spoken, in a mother tongue, with no measurements. A family member talks through a dish in
Tamil, Hindi, Telugu, Malayalam or English. We keep the original voice, transcribe it with **Amazon Transcribe**, and use **Amazon Bedrock** to organise it into a
recipe: title, ingredients, amounts, numbered steps. Its defining rule is that it never invents. Every amount or time must be backed by a quote from what was said, and the server
verifies the quote, so a missing "how much?" becomes a question for the family instead of a guess. AI suggestions are kept separate and labelled. Recipes can be translated to
another family language (numbers are checked, translations labelled as machine-made), saved to a cookbook backed by **Amazon S3** and **DynamoDB**, and cooked from hands-free:
one step at a time, with Next/Back/Repeat and timers. The app shows honestly which AWS services and which languages are actually working and tested.

**Built with:** Amazon Transcribe, Amazon Bedrock (Converse API), Amazon S3, Amazon DynamoDB, React, Vite, Tailwind, Node.js, Express.

## Demo script (≈2 min 40 s)

*Prepare: a 20–30 s recording in your best-tested language already made as a backup; `npm run dev` running; one saved recipe in the cookbook.*

| Time | Show | Say |
|---|---|---|
| 0:00–0:15 | Landing page, live status panel | "Family recipes live in people's heads and mother tongues — 'a little of this, until it smells right.' Andaaz Se captures them in their own voice. This panel is live: it shows which AWS services are really connected." |
| 0:15–0:40 | Record page: pick Tamil (or your language), point at the "tested" label | "I choose the spoken language. The app labels languages we've actually tested — it never claims more than that." Record ~15 s of cooking instructions, *deliberately skipping one amount*. |
| 0:40–1:05 | Upload status → "Amazon Transcribe is listening…" → transcript appears | "The original is stored untouched in S3. Amazon Transcribe turns it into text. I can correct mistakes, and the machine transcript is kept separately." |
| 1:05–1:40 | Create recipe → recipe page | "Amazon Bedrock builds the recipe. Look at what it did *not* do: I never said how much of this spice, so it didn't guess — it asks me." Answer the question. "Anything the AI adds on its own is marked 'AI suggestion — not from the recording', and the server rejects any amount that isn't backed by a quote." |
| 1:40–2:00 | Translate / switch language tab | "One tap translates it for the grandchildren. Numbers are verified, and it's labelled machine translation. The family's original words always stay." |
| 2:00–2:15 | Save → Cookbook → open → play original voice | "Saved to the family cookbook — DynamoDB for recipes, S3 for the voice. Here's grandma's actual voice." |
| 2:15–2:40 | Cooking mode on phone/narrow window | "And in the kitchen: one step at a time, big buttons, Repeat, a timer — hands full, flour everywhere." Press Next, Repeat, start timer. Close: "Andaaz Se: so no one's andaaz is lost." |

*Tip: if live Transcribe is slow, upload the pre-recorded file earlier and cut the waiting in editing. Don't show or claim any language you didn't test.*
