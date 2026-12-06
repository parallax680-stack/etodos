import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// Ensure installed PWA windows immediately pick up fresh app updates instead of staying stuck on old SW caches
if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  let reloadingForSw = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloadingForSw) return;
    reloadingForSw = true;
    window.location.reload();
  });

  const checkSwUpdate = () => {
    void navigator.serviceWorker
      .getRegistrations()
      .then((regs) =>
        Promise.allSettled(
          regs.map((reg) => {
            const scriptUrl =
              reg.active?.scriptURL ||
              reg.waiting?.scriptURL ||
              reg.installing?.scriptURL ||
              '';
            if (!import.meta.env.DEV && scriptUrl.includes('dev-sw.js')) {
              return reg.unregister();
            }
            if (import.meta.env.DEV && scriptUrl.includes('dev-sw.js')) {
              return Promise.resolve();
            }
            return reg.update();
          })
        )
      )
      .catch(() => {
        // ignore SW update check errors offline or during proxy restarts
      });
  };

  window.addEventListener('load', checkSwUpdate);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      checkSwUpdate();
    }
  });
}

createRoot(document.getElementById('root')!).render(<App />);
