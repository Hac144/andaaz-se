import { useEffect, useState } from 'react';
import { getStatus } from '../lib/api.js';
import { LANGUAGES } from '../lib/languages.js';

const names = (codes) => codes.map((c) => LANGUAGES.find((l) => l.code === c)?.name || c).join(', ');

/** What THIS running copy of the app can really do, read from the server. Never a hard-coded promise. */
export default function LiveStatus() {
  const [s, setS] = useState(undefined);
  useEffect(() => {
    let alive = true;
    getStatus().then((v) => alive && setS(v));
    return () => {
      alive = false;
    };
  }, []);

  const aws = s?.mode === 'aws';
  const f = s?.features || {};
  const langs = s?.languages || {};
  const tested = (kind) => Object.entries(langs).filter(([, v]) => v[kind] === 'verified').map(([k]) => k);

  const working = [
    'Microphone recording and audio upload; the original voice is always kept',
    'Questions for anything missing or unclear: amounts are never guessed',
    'Family cookbook with search, saved in your browser',
    'Hands-free cooking mode: one step at a time, next / back / repeat, timers, read-aloud',
    s && f.audioStorage === 's3' ? 'Original recordings stored in a private Amazon S3 bucket' : s ? 'Original recordings stored on the server (development storage)' : null,
    s && f.recipeStore === 'dynamodb' ? 'Saved recipes stored in Amazon DynamoDB' : s ? 'Saved recipes also stored on the server (development storage)' : null,
    aws && f.transcribe ? 'Speech-to-text with Amazon Transcribe' : null,
    aws && f.bedrock ? 'Structured recipe, clarification questions and translation with Amazon Bedrock' : null,
  ].filter(Boolean);

  const missing = [
    !aws && 'Speech-to-text (needs Amazon Transcribe). You can use live captions or type the words.',
    !aws && 'AI recipe structuring and translation (needs Amazon Bedrock). English text gets a basic rule-based draft.',
    aws && !f.transcribe && 'Amazon Transcribe is not configured on this server (no S3 bucket set).',
    aws && !f.bedrock && 'Amazon Bedrock is not configured on this server (no model set).',
  ].filter(Boolean);

  return (
    <div className="rounded-[2rem] border border-leaf-200 bg-leaf-50 p-6 sm:p-10">
      <p className="eyebrow">Live status of this copy of the app</p>
      <h2 className="mt-2 text-2xl sm:text-3xl">
        {s === undefined
          ? 'Checking…'
          : s === null
            ? 'Running in your browser only'
            : aws
              ? 'Connected to AWS'
              : 'Running in demo mode (no AWS)'}
      </h2>
      <div className="mt-6 grid gap-6 text-[15px] leading-relaxed text-ink-soft md:grid-cols-2">
        <div>
          <h3 className="font-sans text-sm font-bold uppercase tracking-wider text-leaf-700">Working here</h3>
          <ul className="mt-2 list-disc space-y-1.5 pl-5">
            {working.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </div>
        <div>
          <h3 className="font-sans text-sm font-bold uppercase tracking-wider text-saffron-700">Not available here</h3>
          {missing.length ? (
            <ul className="mt-2 list-disc space-y-1.5 pl-5">
              {missing.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          ) : (
            <p className="mt-2">Nothing is switched off on this server.</p>
          )}
          {aws && (
            <p className="mt-4 text-sm">
              <strong>Languages tested by the app’s owner:</strong>{' '}
              speech-to-text: {tested('transcribe').length ? names(tested('transcribe')) : 'none yet'}; translation:{' '}
              {tested('translate').length ? names(tested('translate')) : 'none yet'}. Other languages are attempted but not guaranteed.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
