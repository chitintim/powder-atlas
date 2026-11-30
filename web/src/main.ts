import './styles/tokens.css';
import './styles/base.css';
import './styles/components.css';
import { createApp } from './app';
import { loadStore } from './state';
import { DataValidationError } from './data/validate';

async function start(): Promise<void> {
  const root = document.getElementById('app');
  if (!root) return;
  let app;
  try {
    const store = await loadStore();
    app = createApp(root, store);
  } catch (e) {
    const message =
      e instanceof DataValidationError ? `The data file is malformed. ${e.message}` : e instanceof Error ? e.message : 'Unknown error.';
    app = createApp(root, null, message);
  }
  window.addEventListener('hashchange', () => app.render());
  app.render();
}

void start();
