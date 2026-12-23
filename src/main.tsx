import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {LanguageProvider} from './lib/i18n.tsx';
import {AdaptiveLayoutProvider} from './lib/useAdaptiveLayout.tsx';
import {preloadTranslationCaches} from './utils/historyTranslation.ts';
import './index.css';

preloadTranslationCaches();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <LanguageProvider>
      <AdaptiveLayoutProvider>
        <App />
      </AdaptiveLayoutProvider>
    </LanguageProvider>
  </StrictMode>,
);
