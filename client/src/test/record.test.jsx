import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';

const AWS_STATUS = {
  ok: true, mode: 'aws',
  features: { transcribe: true, bedrock: true, translate: true, audioUpload: true, audioStorage: 's3', recipeStore: 'dynamodb', maxUploadMb: 25 },
  aws: { region: 'ap-south-1', transcribe: {}, bedrock: {} },
  languages: {
    en: { transcribeCode: 'en-IN', transcribe: 'verified' }, ta: { transcribeCode: 'ta-IN', transcribe: 'untested' },
    hi: { transcribeCode: 'hi-IN', transcribe: 'untested' }, te: { transcribeCode: 'te-IN', transcribe: 'untested' }, ml: { transcribeCode: 'ml-IN', transcribe: 'untested' },
  },
};

vi.mock('../lib/api.js', async (orig) => ({
  ...(await orig()),
  getStatus: vi.fn(),
  uploadAudio: vi.fn(),
  transcribeAudio: vi.fn(),
  processRecording: vi.fn(),
  translateRecipe: vi.fn(),
  deleteServerAudio: vi.fn().mockResolvedValue(true),
}));
const api = await import('../lib/api.js');
const { default: Record } = await import('../pages/Record.jsx');

function Landed() {
  const loc = useLocation();
  return <div data-testid="landed">{loc.pathname}|{JSON.stringify(loc.state)}</div>;
}
const renderRecord = () =>
  render(
    <MemoryRouter initialEntries={['/record']}>
      <Routes>
        <Route path="/record" element={<Record />} />
        <Route path="/recipe/:id" element={<Landed />} />
      </Routes>
    </MemoryRouter>,
  );

const wav = () => new File([new Uint8Array(2048)], 'paati.wav', { type: 'audio/wav' });
const chooseFile = (f) => fireEvent.change(document.getElementById('audio-upload'), { target: { files: [f] } });

const BEDROCK_RECIPE = {
  title: 'Tomato Rasam', servings: null, prepTime: { minutes: null, estimated: false, basis: null },
  ingredients: [{ id: 'i1', name: 'oil', qtyText: '2 spoons', status: 'stated', spoken: 'two spoons' }],
  steps: [{ id: 's1', text: 'Heat the oil.', timerSeconds: null, timeText: null }],
  clarifications: [], aiSuggestions: [], processor: 'bedrock', needsAi: false, warnings: [],
};

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  api.getStatus.mockResolvedValue(AWS_STATUS);
  api.uploadAudio.mockResolvedValue({ id: `aud_${'a'.repeat(32)}`, originalName: 'paati.wav', mime: 'audio/wav', size: 2048, storage: 's3', sha256: 'x' });
});

describe('record -> transcribe -> recipe', () => {
  it('uploads, auto-transcribes with Amazon Transcribe, shows the transcript, then creates the recipe', async () => {
    api.transcribeAudio.mockResolvedValue({ transcript: 'Heat two spoons of oil.', transcriptSource: 'aws-transcribe', languageCode: 'en-IN' });
    api.processRecording.mockResolvedValue({ recipe: BEDROCK_RECIPE, transcript: 'Heat two spoons of oil.', transcriptSource: 'aws-transcribe', processor: 'bedrock', notice: null });
    renderRecord();
    await waitFor(() => expect(api.getStatus).toHaveBeenCalled());

    chooseFile(wav());
    await waitFor(() => expect(api.uploadAudio).toHaveBeenCalled());
    await waitFor(() => expect(api.transcribeAudio).toHaveBeenCalled());
    expect(api.transcribeAudio.mock.calls[0][0]).toMatchObject({ audioId: `aud_${'a'.repeat(32)}`, language: 'en' });

    await waitFor(() => expect(screen.getByLabelText(/What was said/).value).toBe('Heat two spoons of oil.'));
    expect(screen.getByText(/Transcribed by Amazon Transcribe/)).toBeTruthy();

    fireEvent.click(screen.getByText('Create recipe'));
    await waitFor(() => expect(screen.getByTestId('landed')).toBeTruthy());

    // the processor got the transcript and its true source
    expect(api.processRecording.mock.calls[0][0]).toMatchObject({ transcript: 'Heat two spoons of oil.', transcriptSource: 'aws-transcribe', language: 'en' });
    // the saved recipe keeps the original machine transcript separately
    const saved = JSON.parse(localStorage.getItem('andaazse.recipes.v1'))[0];
    expect(saved.originalTranscript).toBe('Heat two spoons of oil.');
    expect(saved.processor).toBe('bedrock');
    expect(saved.serverAudio.id).toBe(`aud_${'a'.repeat(32)}`);
  });

  it('editing the transcript keeps the untouched machine transcript', async () => {
    api.transcribeAudio.mockResolvedValue({ transcript: 'Heat to spoons of oil.', transcriptSource: 'aws-transcribe', languageCode: 'en-IN' });
    api.processRecording.mockImplementation(async ({ transcript }) => ({ recipe: BEDROCK_RECIPE, transcript, transcriptSource: 'typed', processor: 'bedrock', notice: null }));
    renderRecord();
    await waitFor(() => expect(api.getStatus).toHaveBeenCalled());
    chooseFile(wav());
    const box = await screen.findByDisplayValue('Heat to spoons of oil.');
    fireEvent.change(box, { target: { value: 'Heat two spoons of oil.' } });
    fireEvent.click(screen.getByText('Create recipe'));
    await waitFor(() => expect(screen.getByTestId('landed')).toBeTruthy());
    const saved = JSON.parse(localStorage.getItem('andaazse.recipes.v1'))[0];
    expect(saved.transcript).toBe('Heat two spoons of oil.');
    expect(saved.originalTranscript).toBe('Heat to spoons of oil.');
    expect(saved.transcriptSource).toBe('typed');
  });

  it('transcription failure is shown with the reason, the recording is kept, and typing still works', async () => {
    api.transcribeAudio.mockRejectedValue(Object.assign(new Error('Amazon Transcribe could not transcribe this audio: too short'), { status: 422 }));
    renderRecord();
    await waitFor(() => expect(api.getStatus).toHaveBeenCalled());
    chooseFile(wav());
    await waitFor(() => expect(screen.getByText('The recording could not be transcribed.')).toBeTruthy());
    expect(screen.getByText(/too short/)).toBeTruthy();
    expect(screen.getByText(/Your recording is safe/)).toBeTruthy();
    // Creating without words is blocked with a clear message, not a crash or a made-up transcript
    fireEvent.click(screen.getByText('Create recipe'));
    await waitFor(() => expect(screen.getByText(/transcription did not work/)).toBeTruthy());
    expect(api.processRecording.mock.calls[0]?.[0]?.transcript || '').toBe('');
    // retry works
    api.transcribeAudio.mockResolvedValue({ transcript: 'Boil water.', transcriptSource: 'aws-transcribe', languageCode: 'en-IN' });
    fireEvent.click(screen.getByText('Try again'));
    await screen.findByDisplayValue('Boil water.');
  });

  it('shows per-language test status; an untested language gets an explicit caveat', async () => {
    renderRecord();
    await waitFor(() => expect(api.getStatus).toHaveBeenCalled());
    await screen.findByText(/tested ✓/);
    expect(screen.getAllByText(/not tested yet/).length).toBe(4);
    fireEvent.click(screen.getByRole('radio', { name: /தமிழ்/ }));
    expect(screen.getByText(/has not been tested with/)).toBeTruthy();
    expect(screen.getByText(/ta-IN/)).toBeTruthy();
  });

  it('preferred recipe language: translates after creating and opens in that language', async () => {
    api.transcribeAudio.mockResolvedValue({ transcript: 'Heat two spoons of oil.', transcriptSource: 'aws-transcribe', languageCode: 'en-IN' });
    api.processRecording.mockResolvedValue({ recipe: BEDROCK_RECIPE, transcript: 'Heat two spoons of oil.', transcriptSource: 'aws-transcribe', processor: 'bedrock', notice: null });
    api.translateRecipe.mockResolvedValue({ translation: { title: 'ரசம்', language: 'ta', ingredients: [{ id: 'i1', name: 'எண்ணெய்', qtyText: '2 ஸ்பூன்' }], steps: [{ id: 's1', text: 'எண்ணெயை சூடாக்கவும்.' }] } });
    renderRecord();
    await waitFor(() => expect(api.getStatus).toHaveBeenCalled());
    fireEvent.change(screen.getByLabelText('Show the finished recipe in'), { target: { value: 'ta' } });
    chooseFile(wav());
    await screen.findByDisplayValue('Heat two spoons of oil.');
    fireEvent.click(screen.getByText('Create recipe'));
    await waitFor(() => expect(screen.getByTestId('landed')).toBeTruthy());
    expect(api.translateRecipe.mock.calls[0][1]).toBe('ta');
    expect(screen.getByTestId('landed').textContent).toContain('"view":"ta"');
    const saved = JSON.parse(localStorage.getItem('andaazse.recipes.v1'))[0];
    expect(saved.language).toBe('en');
    expect(saved.translations.ta.title).toBe('ரசம்');
  });

  it('translation failure does not block the recipe; the user is told why', async () => {
    api.transcribeAudio.mockResolvedValue({ transcript: 'Boil water.', transcriptSource: 'aws-transcribe' });
    api.processRecording.mockResolvedValue({ recipe: BEDROCK_RECIPE, transcript: 'Boil water.', transcriptSource: 'aws-transcribe', processor: 'bedrock', notice: null });
    api.translateRecipe.mockRejectedValue(new Error('Amazon Bedrock failed (AccessDeniedException).'));
    renderRecord();
    await waitFor(() => expect(api.getStatus).toHaveBeenCalled());
    fireEvent.change(screen.getByLabelText('Show the finished recipe in'), { target: { value: 'hi' } });
    chooseFile(wav());
    await screen.findByDisplayValue('Boil water.');
    fireEvent.click(screen.getByText('Create recipe'));
    await waitFor(() => expect(screen.getByTestId('landed')).toBeTruthy());
    expect(screen.getByTestId('landed').textContent).toMatch(/translating it to Hindi failed/);
    expect(JSON.parse(localStorage.getItem('andaazse.recipes.v1')).length).toBe(1);
  });

  it('demo mode (no AWS): says transcription is unavailable, never fakes it, typing still creates a recipe', async () => {
    api.getStatus.mockResolvedValue({ ok: true, mode: 'mock', features: { transcribe: false, bedrock: false, translate: false, audioUpload: true, audioStorage: 'local', maxUploadMb: 25 }, aws: null, languages: AWS_STATUS.languages });
    renderRecord();
    await waitFor(() => expect(api.getStatus).toHaveBeenCalled());
    chooseFile(wav());
    await waitFor(() => expect(api.uploadAudio).toHaveBeenCalled());
    await screen.findByText(/Automatic transcription is not available/);
    expect(api.transcribeAudio).not.toHaveBeenCalled();
    expect(screen.queryByText(/tested ✓/)).toBeNull(); // no language is described as tested
    fireEvent.change(screen.getByLabelText(/What was said/), { target: { value: 'Make tea. Add milk.' } });
    api.processRecording.mockResolvedValue({ recipe: { ...BEDROCK_RECIPE, processor: 'local-heuristic' }, transcript: 'Make tea. Add milk.', transcriptSource: 'typed', processor: 'local-heuristic', notice: null });
    fireEvent.click(screen.getByText('Create recipe'));
    await waitFor(() => expect(screen.getByTestId('landed')).toBeTruthy());
  });
});
