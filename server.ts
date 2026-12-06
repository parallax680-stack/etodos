import express from 'express';
import type { Request, Response } from 'express';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import app from './api/index.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production' || process.argv.includes('--prod');

async function startServer() {
  // Serve PDF.js v6 binary assets (JBIG2 & OpenJPEG WASM decoders, CMaps, Standard Fonts, ICCs)
  const pdfjsRoot = path.resolve(__dirname, 'node_modules/pdfjs-dist');
  for (const sub of ['wasm', 'cmaps', 'standard_fonts', 'iccs']) {
    const dirPath = path.join(pdfjsRoot, sub);
    if (fs.existsSync(dirPath)) {
      app.use(
        `/pdfjs/${sub}`,
        express.static(dirPath, {
          maxAge: '30d',
          immutable: true,
        })
      );
    }
  }

  // Serve local browser WASM OCR assets
  const ocrMounts: Array<[string, string]> = [
    ['/ocr/worker', path.resolve(__dirname, 'node_modules/tesseract.js/dist')],
    ['/ocr/core', path.resolve(__dirname, 'node_modules/tesseract.js-core')],
    ['/ocr/lang', path.resolve(__dirname, 'node_modules/@tesseract.js-data/tur/4.0.0_best_int')],
  ];
  for (const [mountPath, dirPath] of ocrMounts) {
    if (fs.existsSync(dirPath)) {
      app.use(
        mountPath,
        express.static(dirPath, {
          maxAge: '30d',
          immutable: true,
          setHeaders: (res, filePath) => {
            if (filePath.endsWith('.gz')) {
              res.setHeader('Content-Type', 'application/gzip');
              res.removeHeader('Content-Encoding');
            }
          },
        })
      );
    }
  }

  const httpServer = http.createServer(app);

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('/dev-sw.js', (_req: Request, res: Response) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(
        "self.addEventListener('install', () => self.skipWaiting());\n" +
          "self.addEventListener('activate', () => self.registration.unregister());\n"
      );
    });
    app.get('/{*splat}', (_req: Request, res: Response) => {
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Not found');
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`etodos-unified server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
