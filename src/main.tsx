import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

const updateSW = registerSW({
  immediate: true,
  onNeedRefresh() {
    window.dispatchEvent(
      new CustomEvent('mdcatalogos:pwaUpdateReady', {
        detail: {
          applyUpdate: () => updateSW(true),
        },
      }),
    );
  },
});

createRoot(document.getElementById('root')!).render(<App />);
