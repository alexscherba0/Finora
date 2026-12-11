// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it } from 'vitest';
import App from './App';

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  window.history.replaceState(null, '', '/');
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  act(() => root.render(<App />));
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function navigate(hash: string) {
  act(() => {
    window.history.replaceState(null, '', hash);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
}

it('shows the dashboard and highlights the current section', () => {
  expect(container.querySelector('h1')?.textContent).toBe('Главная');
  expect(container.querySelector('a[aria-current="page"]')?.getAttribute('href')).toBe('#home');

  navigate('#transactions');

  expect(container.querySelector('h1')?.textContent).toBe('Операции');
  expect(container.querySelector('a[aria-current="page"]')?.getAttribute('href')).toBe('#transactions');
});

it('falls back to the dashboard for an unknown section', () => {
  navigate('#unknown');

  expect(container.querySelector('h1')?.textContent).toBe('Главная');
});
