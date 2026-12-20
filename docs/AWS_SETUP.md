# AWS setup (about 30–40 minutes)

You need an AWS account. Do the steps in order; each has a check. Everything runs from your laptop; the app is not deployed to AWS.

> **Cost:** Amazon Transcribe and Bedrock bill per audio-minute and per token. A demo costs cents, but set a budget alert first (step 1).
> **Secrets:** AWS credentials live only on the machine running `server/`. They are never put in the browser code, `.env.example`, or Git.

## 1. Safety first
AWS Console → **Billing → Budgets** → create a small monthly budget (for example USD 10) with an email alert.

## 2. Credentials on your machine
Do **not** use the root account's keys. Create an IAM user (or IAM Identity Center user), attach the policy in `infra/iam-policy.json`
(replace `YOUR_BUCKET_NAME`), then install the [AWS CLI](https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html):

```bash
aws configure              # or: aws configure sso  (then: aws sso login)
aws sts get-caller-identity   # CHECK: prints your account number
```
The server uses the standard AWS credential chain, so nothing else is needed.

## 3. Pick one region
Use one region for everything. The default is `ap-south-1` (Mumbai). In the AWS documentation check that
**Amazon Transcribe** supports the languages you want in that region, and that your Bedrock model is available there.
If Bedrock is only available elsewhere, set `BEDROCK_REGION` separately.

## 4. Create the bucket and table
```bash
chmod +x infra/setup-aws.sh
AWS_REGION=ap-south-1 ./infra/setup-aws.sh andaaz-se-yourname-12345    # bucket names are global: make it unique
```
It creates a **private** S3 bucket (all public access blocked, temporary `tmp/` files expire after 1 day) and the DynamoDB table
`AndaazRecipes` (keys: `familyId` + `recipeId`). Windows without bash: run the same `aws` commands from the script by hand.

## 5. Enable a Bedrock model
1. Console → **Amazon Bedrock → Model catalog** (or *Model access*, depending on console version).
2. Choose a text model that supports the **Converse API** and handles Indian languages well, and enable access to it.
3. Copy its **model ID** (some models need a regional *inference profile* ID that starts with a region prefix: copy exactly what the console shows).
4. Put it in `server/.env` as `BEDROCK_MODEL_ID=`.

I did not test any specific model, so I do not recommend one. `npm run verify:aws` tests the one you choose.

## 6. Configure the server
```bash
cp server/.env.example server/.env
```
Edit `server/.env`:
```
PROVIDER=aws
AWS_REGION=ap-south-1
S3_BUCKET=andaaz-se-yourname-12345
STORAGE=s3
RECIPE_STORE=dynamodb
DDB_TABLE=AndaazRecipes
BEDROCK_MODEL_ID=<the id from step 5>
```

## 7. Verify (this is the important one)
```bash
npm run verify:aws
```
It checks credentials, S3 read/write, the DynamoDB table, and Bedrock (structuring *and* a translation). Then test **speech-to-text in each language you want to claim**,
using a real recording of someone speaking that language (record one on your phone, 15–30 seconds):
```bash
npm run verify:aws -- --audio ./paati-tamil.m4a --lang ta
npm run verify:aws -- --audio ./english.m4a    --lang en
```
Read the transcript it prints. Only if it is accurate, add the language to `server/.env`:
```
VERIFIED_TRANSCRIBE_LANGUAGES=en,ta
```
Until a language is listed there, the app labels it **"not tested yet"** and says accuracy is not guaranteed. This is deliberate.

## 8. Run
```bash
npm run dev          # http://localhost:5173 . The header badge shows "AWS configured", then "AWS connected" after the first successful call.
```

## Troubleshooting
| Message | Meaning / fix |
|---|---|
| `CredentialsProviderError` | No credentials on the server machine. Redo step 2. |
| `AccessDeniedException` | The IAM user lacks a permission from `infra/iam-policy.json`, or the Bedrock model is not enabled (step 5). |
| `ValidationException` from Bedrock | Wrong model ID, or the model is not available in `BEDROCK_REGION`. |
| `BadRequestException` from Transcribe | AWS says the language or format is not supported in this region. The app shows AWS's explanation. |
| `NoSuchBucket` | `S3_BUCKET` is wrong or in another region. |
| "No speech was detected" | Silent/very short audio, or the wrong spoken language was selected. |
| Transcribe works, Bedrock fails | Steps 5 and `BEDROCK_MODEL_ID`. The app falls back to a basic, clearly labelled, non-AI draft. |

## Clean up after the hackathon
Delete the bucket (empty it first), the DynamoDB table, and the IAM user's access keys.
