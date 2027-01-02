import {Capacitor} from '@capacitor/core';
import {Directory, Filesystem} from '@capacitor/filesystem';
import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import {ErrorBoundary} from './components/ErrorBoundary';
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

// Clean up stale exported PNG/PDF/JSON temp share files on native Android startup
if (Capacitor.isNativePlatform()) {
  void (async () => {
    try {
      const res = await Filesystem.readdir({path: '', directory: Directory.Cache});
      const cutoff = Date.now() - 24 * 60 * 60 * 1000;
      for (const f of res.files || []) {
        if (
          /\.(png|pdf|json)$/i.test(f.name) &&
          typeof f.mtime === 'number' &&
          f.mtime > 0 &&
          f.mtime < cutoff
        ) {
          await Filesystem.deleteFile({path: f.name, directory: Directory.Cache}).catch(() => {});
        }
      }
    } catch {
      // Non-critical cache housekeeping
    }
  })();
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);
