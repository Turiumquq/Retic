import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App.js';
import '@fontsource-variable/inter/index.css';
import './styles/theme.css';

// Picking an input's autofill suggestion makes Chromium send keydown/keyup as a
// plain Event with no `key`. Our shortcuts and klinecharts both read `key` as a
// string, so drop such events here, before any other listener sees them.
for (const type of ['keydown', 'keyup'] as const) {
  window.addEventListener(
    type,
    (e) => {
      if (typeof (e as Partial<KeyboardEvent>).key !== 'string') e.stopImmediatePropagation();
    },
    true,
  );
}

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
