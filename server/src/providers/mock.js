// Demo-mode provider: NO AWS. It only does what can honestly be done without it.
// The UI labels this "demo mode". It never pretends to transcribe or to use AI.
//
// Provider interface (the AWS provider implements the same shape):
//   features                                   -> what this provider can really do
//   transcribeAudio({record, storage, language}) -> { text, source, languageCode }
//   structure({text, language})                -> recipe object | null (null = the browser's local parser does it)
//   translate({recipe, targetLanguage})        -> translation object

import { HttpError } from '../httpError.js';

export class NotConnectedError extends HttpError {
  constructor(message) {
    super(501, message);
    this.name = 'NotConnectedError';
  }
}

export const mockProvider = {
  name: 'mock',
  features: { transcribe: false, bedrock: false, translate: false },
  status: { transcribe: { configured: false }, bedrock: { configured: false } },

  async transcribeAudio() {
    throw new NotConnectedError(
      'Automatic transcription needs Amazon Transcribe, and the server is running in demo mode (no AWS). Type or paste what was said, or use live captions.',
    );
  },

  async structure() {
    return null; // the browser's local rule-based parser structures English text
  },

  async translate() {
    throw new NotConnectedError(
      'Translation needs Amazon Bedrock, which is not connected (demo mode). Nothing was translated and no text was made up.',
    );
  },
};
