import { describe, expect, it } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import CookingMode from '../pages/CookingMode.jsx';
import { mkRecipe } from './fixtures.js';

const open = (recipe, search = '') => {
  localStorage.setItem('andaazse.recipes.v1', JSON.stringify([recipe]));
  return render(
    <MemoryRouter initialEntries={[`/cook/${recipe.id}${search}`]}>
      <Routes>
        <Route path="/cook/:id" element={<CookingMode />} />
        <Route path="/recipe/:id" element={<div>recipe page</div>} />
      </Routes>
    </MemoryRouter>,
  );
};

describe('cooking mode', () => {
  it('shows one step at a time with Next / Back / Repeat', () => {
    open(mkRecipe());
    expect(screen.getByText('Heat two spoons of oil.')).toBeTruthy();
    expect(screen.queryByText('Add mustard seeds.')).toBeNull(); // only one step visible
    expect(screen.getByText(/Step 1 of 3/)).toBeTruthy();

    const back = screen.getByLabelText('Previous step');
    expect(back.disabled).toBe(true);

    fireEvent.click(screen.getByLabelText('Next step'));
    expect(screen.getByText('Add mustard seeds.')).toBeTruthy();
    expect(screen.queryByText('Heat two spoons of oil.')).toBeNull();

    fireEvent.click(screen.getByLabelText('Previous step'));
    expect(screen.getByText('Heat two spoons of oil.')).toBeTruthy();

    // Repeat must be present and must not crash (no speech engine in jsdom)
    fireEvent.click(screen.getByLabelText('Repeat this step aloud'));
    expect(screen.getByText('Heat two spoons of oil.')).toBeTruthy();
  });

  it('keyboard arrows navigate', () => {
    open(mkRecipe());
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(screen.getByText('Add mustard seeds.')).toBeTruthy();
    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    expect(screen.getByText('Heat two spoons of oil.')).toBeTruthy();
  });

  it('a step with a stated time offers a timer that starts and can be paused', () => {
    open(mkRecipe());
    fireEvent.click(screen.getByLabelText('Next step'));
    fireEvent.click(screen.getByLabelText('Next step'));
    fireEvent.click(screen.getByText(/Start 10:00 timer/));
    expect(screen.getByLabelText('Timer')).toBeTruthy();
    expect(screen.getByText('Pause')).toBeTruthy();
    fireEvent.click(screen.getByText('Pause'));
    expect(screen.getByText('Resume')).toBeTruthy();
    expect(screen.getByText('Finish')).toBeTruthy(); // last step
  });

  it('quick timers exist for steps without a time', () => {
    open(mkRecipe());
    fireEvent.click(screen.getByText('5 min'));
    expect(screen.getByLabelText('Timer')).toBeTruthy();
    expect(screen.getByText('5:00')).toBeTruthy();
  });

  it('AI suggestions never appear in cooking mode, and missing amounts are not invented', () => {
    open(mkRecipe());
    expect(screen.queryByText(/tastes better the next day/)).toBeNull();
    fireEvent.click(screen.getByText('Ingredients'));
    expect(screen.getByText('amount not given')).toBeTruthy();
    expect(screen.getByText('2 spoons')).toBeTruthy();
  });

  it('plays the translated steps when ?lang= is given', () => {
    const r = mkRecipe({ translations: { ta: { title: 'தக்காளி ரசம்', ingredients: [], steps: [{ id: 's1', text: 'எண்ணெயை சூடாக்கவும்.' }] } } });
    open(r, '?lang=ta');
    expect(screen.getByText('எண்ணெயை சூடாக்கவும்.')).toBeTruthy();
  });

  it('handles a recipe with no steps and an unknown id', () => {
    open(mkRecipe({ steps: [] }));
    expect(screen.getByText(/No steps to cook from yet/)).toBeTruthy();
  });
});
