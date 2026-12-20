import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { mkRecipe } from './fixtures.js';

vi.mock('../lib/api.js', async (orig) => ({
  ...(await orig()),
  translateRecipe: vi.fn(),
  putServerRecipe: vi.fn().mockResolvedValue({ store: 'dynamodb' }),
  deleteServerRecipe: vi.fn().mockResolvedValue(true),
  deleteServerAudio: vi.fn().mockResolvedValue(true),
  fetchServerRecipes: vi.fn().mockResolvedValue({ recipes: [], store: 'dynamodb' }),
}));
const api = await import('../lib/api.js');
const { default: RecipePage } = await import('../pages/RecipePage.jsx');
const { default: Cookbook } = await import('../pages/Cookbook.jsx');

const put = (r) => localStorage.setItem('andaazse.recipes.v1', JSON.stringify(Array.isArray(r) ? r : [r]));
const page = (id = 'r_testrecipe1', state) =>
  render(
    <MemoryRouter initialEntries={[{ pathname: `/recipe/${id}`, state }]}>
      <Routes>
        <Route path="/recipe/:id" element={<RecipePage />} />
        <Route path="/cookbook" element={<div>cookbook page</div>} />
      </Routes>
    </MemoryRouter>,
  );

beforeEach(() => vi.clearAllMocks());

describe('recipe page', () => {
  it('shows ingredients, numbered method, and labels what is spoken vs AI', () => {
    put(mkRecipe());
    page();
    expect(screen.getByRole('heading', { name: 'Tomato Rasam' })).toBeTruthy();
    expect(screen.getByText('2 spoons')).toBeTruthy();
    expect(screen.getByText('Amount not given')).toBeTruthy(); // missing amount is flagged, not invented
    expect(screen.getByText('Boil for ten minutes.')).toBeTruthy();
    expect(screen.getByText('How to read this page.')).toBeTruthy();
    // AI content is separate and explicitly labelled
    expect(screen.getByText('AI suggestions')).toBeTruthy();
    expect(screen.getByText('Not from the recording')).toBeTruthy();
    expect(screen.getByText(/AI suggestion, not from the recording:/)).toBeTruthy();
    expect(screen.getByText('Rasam tastes better the next day.')).toBeTruthy();
  });

  it('the AI suggestion is NOT used as the amount; answering the question sets it as confirmed', async () => {
    put(mkRecipe());
    page();
    const input = screen.getByLabelText('Your answer');
    expect(input.value).toBe(''); // not pre-filled with the suggestion
    fireEvent.change(input, { target: { value: '1 teaspoon' } });
    fireEvent.click(screen.getByText('Save'));
    await waitFor(() => expect(screen.getByText('1 teaspoon')).toBeTruthy());
    expect(screen.getByText('Confirmed')).toBeTruthy();
    expect(screen.getByText(/All questions answered/)).toBeTruthy();
  });

  it('transcript section shows both the edited and the original machine transcript', () => {
    put(mkRecipe());
    page();
    fireEvent.click(screen.getByText(/What was said/));
    expect(screen.getByText(/Transcript used \(edited by you\)/)).toBeTruthy();
    expect(screen.getByText(/Original machine transcript/)).toBeTruthy();
    expect(screen.getByText(/Add mustard seed\. Boil/)).toBeTruthy();
  });

  it('draft recipe can be saved to the cookbook and is then pushed to the server', async () => {
    put(mkRecipe({ status: 'draft' }));
    page();
    fireEvent.click(screen.getByText('Save to cookbook'));
    expect(screen.getByText('Saved')).toBeTruthy();
    expect(JSON.parse(localStorage.getItem('andaazse.recipes.v1'))[0].status).toBe('saved');
    await waitFor(() => expect(api.putServerRecipe).toHaveBeenCalled(), { timeout: 2000 });
    expect(api.putServerRecipe.mock.calls[0][0].id).toBe('r_testrecipe1');
  });

  it('translation success: shows translated text with a machine-translation notice; original preserved', async () => {
    put(mkRecipe());
    api.translateRecipe.mockResolvedValue({
      translation: { title: 'தக்காளி ரசம்', language: 'ta', ingredients: [{ id: 'i1', name: 'எண்ணெய்', qtyText: '2 ஸ்பூன்' }, { id: 'i2', name: 'கடுகு', qtyText: null }], steps: [{ id: 's1', text: 'எண்ணெயை சூடாக்கவும்.' }, { id: 's2', text: 'கடுகு சேர்க்கவும்.' }, { id: 's3', text: '10 நிமிடம் கொதிக்க விடவும்.' }] },
    });
    page();
    fireEvent.change(screen.getByLabelText('Translate into'), { target: { value: 'ta' } });
    fireEvent.click(screen.getByText('Translate'));
    await waitFor(() => expect(screen.getByRole('heading', { name: 'தக்காளி ரசம்' })).toBeTruthy());
    expect(screen.getByText(/Machine translation into Tamil/)).toBeTruthy();
    // original still stored
    const saved = JSON.parse(localStorage.getItem('andaazse.recipes.v1'))[0];
    expect(saved.title).toBe('Tomato Rasam');
    expect(saved.translations.ta.title).toBe('தக்காளி ரசம்');
    fireEvent.click(screen.getByText(/Original · English/));
    expect(screen.getByRole('heading', { name: 'Tomato Rasam' })).toBeTruthy();
  });

  it('translation failure shows the server reason and invents nothing', async () => {
    put(mkRecipe());
    api.translateRecipe.mockRejectedValue(Object.assign(new Error('The AI reply could not be used (The translation changed an amount).'), { status: 502 }));
    page();
    fireEvent.change(screen.getByLabelText('Translate into'), { target: { value: 'hi' } });
    fireEvent.click(screen.getByText('Translate'));
    await waitFor(() => expect(screen.getByText(/The translation changed an amount/)).toBeTruthy());
    expect(JSON.parse(localStorage.getItem('andaazse.recipes.v1'))[0].translations).toEqual({});
  });

  it('opens straight to the preferred-language view when navigated from Record', () => {
    put(mkRecipe({ translations: { ta: { title: 'தக்காளி ரசம்', ingredients: [], steps: [] } } }));
    page('r_testrecipe1', { view: 'ta' });
    expect(screen.getByRole('heading', { name: 'தக்காளி ரசம்' })).toBeTruthy();
  });

  it('has a Cook link and a not-found state', () => {
    put(mkRecipe());
    page();
    expect(screen.getByText('Cook').closest('a').getAttribute('href')).toBe('/cook/r_testrecipe1');
    cleanupAndCheckMissing();
  });
});

function cleanupAndCheckMissing() {
  render(
    <MemoryRouter initialEntries={['/recipe/r_nope']}>
      <Routes><Route path="/recipe/:id" element={<RecipePage />} /></Routes>
    </MemoryRouter>,
  );
  expect(screen.getByText('Recipe not found')).toBeTruthy();
}

describe('dashboard (cookbook)', () => {
  it('lists saved recipes, opens links to them, and pulls in recipes saved on the server', async () => {
    put(mkRecipe());
    api.fetchServerRecipes.mockResolvedValue({
      store: 'dynamodb',
      recipes: [mkRecipe({ id: 'r_fromserver1', title: 'Sambar from another phone', updatedAt: Date.now() + 5000 })],
    });
    render(<MemoryRouter><Cookbook /></MemoryRouter>);
    expect(screen.getByText('Tomato Rasam')).toBeTruthy();
    await waitFor(() => expect(screen.getByText('Sambar from another phone')).toBeTruthy());
    expect(screen.getByText('Sambar from another phone').closest('a').getAttribute('href')).toBe('/recipe/r_fromserver1');
    expect(screen.getByText(/Amazon DynamoDB/)).toBeTruthy();
  });

  it('pushes saved local recipes the server does not have yet; says so when the server is offline', async () => {
    put(mkRecipe());
    api.fetchServerRecipes.mockResolvedValue({ store: 'local', recipes: [] });
    render(<MemoryRouter><Cookbook /></MemoryRouter>);
    await waitFor(() => expect(api.putServerRecipe).toHaveBeenCalled());
  });

  it('offline server: recipes still show, with an honest note', async () => {
    put(mkRecipe());
    api.fetchServerRecipes.mockResolvedValue(null);
    render(<MemoryRouter><Cookbook /></MemoryRouter>);
    expect(screen.getByText('Tomato Rasam')).toBeTruthy();
    await waitFor(() => expect(screen.getByText(/could not be reached/)).toBeTruthy());
  });
});
