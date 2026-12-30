import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

/** Changes only when an asset does, so a new release never mixes with stale cached models. */
const assetVersion = (): string => {
  const dir = new URL('./public/assets/', import.meta.url);
  const hash = createHash('sha256');
  for (const file of readdirSync(dir).sort()) hash.update(file).update(readFileSync(new URL(file, dir)));
  return hash.digest('hex').slice(0, 10);
};

export default defineConfig({
  base: './',
  define: { __ASSET_VERSION__: JSON.stringify(assetVersion()) },
  build: {
    target: 'es2022',
    rollupOptions: { input: ['index.html', 'characters.html'] },
    chunkSizeWarningLimit: 900,
    assetsInlineLimit: 0,
  },
  worker: { format: 'es' },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
});
