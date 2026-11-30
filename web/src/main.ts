import './styles/tokens.css';
import './styles/base.css';
import './styles/components.css';
import './styles/extras.css';
import './styles/terrain-extra.css';
import './styles/powder-map.css';
import { createApp } from './app';
import { loadStore } from './state';
import { NoDataPublishedError } from './data/load';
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
    app = createApp(root, null, message, { noData: e instanceof NoDataPublishedError });
  }
  window.addEventListener('hashchange', () => app.render());
  app.render();
}

void start();
