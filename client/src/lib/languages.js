// Languages the spoken recording can be in. `transcribe` is the Amazon Transcribe
// language code to use later; `speech` is the BCP-47 tag for browser speech APIs.
//
// IMPORTANT honesty notes (shown in the UI where relevant):
//  - Browser live captions / read-aloud voices depend on the browser and device.
//  - The local fallback parser structures English text only.
//  - Translation needs Amazon Bedrock (server). It is NOT done locally.

export const LANGUAGES = [
  { code: 'en', name: 'English', native: 'English', speech: 'en-IN', transcribe: 'en-IN' },
  { code: 'ta', name: 'Tamil', native: 'தமிழ்', speech: 'ta-IN', transcribe: 'ta-IN' },
  { code: 'hi', name: 'Hindi', native: 'हिन्दी', speech: 'hi-IN', transcribe: 'hi-IN' },
  { code: 'te', name: 'Telugu', native: 'తెలుగు', speech: 'te-IN', transcribe: 'te-IN' },
  { code: 'ml', name: 'Malayalam', native: 'മലയാളം', speech: 'ml-IN', transcribe: 'ml-IN' },
];

export const langByCode = (code) => LANGUAGES.find((l) => l.code === code) || LANGUAGES[0];
