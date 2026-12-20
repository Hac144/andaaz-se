import { createApp } from './app.js';
import { config } from './config.js';

const app = createApp();
app.listen(config.port, () => {
  const a = config.aws;
  console.log(`Andaaz Se server on http://localhost:${config.port}`);
  console.log(`  provider: ${config.provider}   audio storage: ${config.storage}   recipe store: ${config.recipeStore}`);
  if (config.provider === 'aws') {
    console.log(`  AWS region: ${a.region}   S3 bucket: ${a.bucket || '(NOT SET)'}   Bedrock model: ${a.bedrockModelId || '(NOT SET)'}`);
    if (!a.bucket) console.warn('  ! S3_BUCKET is not set: Amazon Transcribe will not work.');
    if (!a.bedrockModelId) console.warn('  ! BEDROCK_MODEL_ID is not set: AI recipe generation and translation will not work.');
    console.log('  Credentials come from the AWS credential chain. Run `npm run verify:aws` to test them.');
  } else {
    console.log('  DEMO MODE: no AWS calls. Transcription and AI are NOT available. Set PROVIDER=aws (see docs/AWS_SETUP.md).');
  }
});
