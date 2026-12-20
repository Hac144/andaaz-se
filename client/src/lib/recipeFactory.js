import { newId } from './storage.js';

/** Combine a processing result with its context into the object we store. */
export function buildRecipe({ result, language, contributor, audio, audioSeconds, serverAudio, originalTranscript }) {
  const r = result.recipe;
  return {
    id: newId(),
    status: 'draft', // becomes 'saved' when the user adds it to the cookbook
    title: r.title || '',
    language,
    contributor: contributor?.trim() || '',
    transcript: result.transcript || '',
    // The machine transcript exactly as Amazon Transcribe returned it. Never edited, even if the user fixes `transcript`.
    originalTranscript: originalTranscript || null,
    transcriptSource: result.transcriptSource || 'typed',
    processor: result.processor || r.processor || 'local-heuristic',
    needsAi: !!r.needsAi,
    servings: r.servings || null,
    prepTime: r.prepTime || { minutes: null, estimated: false, basis: null },
    ingredients: r.ingredients || [],
    steps: r.steps || [],
    clarifications: r.clarifications || [],
    // Optional notes from the AI that were NOT in the recording. Shown separately, never mixed into ingredients or steps.
    aiSuggestions: r.aiSuggestions || [],
    model: r.model || null,
    warnings: r.warnings || [],
    hasAudio: !!audio,
    audioMime: audio?.type || null,
    audioSeconds: audioSeconds ?? null,
    // The server's copy (development storage). The browser keeps its own original too.
    serverAudio: serverAudio
      ? {
          id: serverAudio.id,
          size: serverAudio.size,
          mime: serverAudio.mime,
          sha256: serverAudio.sha256,
          uploadedAt: serverAudio.uploadedAt,
          storage: serverAudio.storage,
          transcriptionStatus: serverAudio.transcription?.status || 'pending',
        }
      : null,
    translations: {},
  };
}

export const SOURCE_LABELS = {
  'browser-captions': 'Live captions from your browser',
  typed: 'Typed or edited by you',
  sample: 'Built-in sample (not a real recording)',
  'aws-transcribe': 'Amazon Transcribe (machine transcript)',
  none: 'No transcript',
};
