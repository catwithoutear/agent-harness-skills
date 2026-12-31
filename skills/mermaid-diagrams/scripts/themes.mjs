#!/usr/bin/env node

import { existsSync } from 'fs';
import { createRequire } from 'module';
import { dirname, join } from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const skillRoot = join(__dirname, '..');

async function loadBeautifulMermaid() {
  try {
    return await import('beautiful-mermaid');
  } catch {}

  const localDist = join(skillRoot, 'node_modules', 'beautiful-mermaid', 'dist', 'index.js');
  if (existsSync(localDist)) {
    return await import(pathToFileURL(localDist).href);
  }

  for (const base of [join(process.cwd(), '__placeholder__.js'), import.meta.url]) {
    try {
      const resolved = createRequire(base).resolve('beautiful-mermaid');
      return await import(pathToFileURL(resolved).href);
    } catch {}
  }

  console.error(
    '[beautiful-mermaid] Dependency "beautiful-mermaid" not found. ' +
    'Install "beautiful-mermaid" in your project (`npm install beautiful-mermaid`) or expose it via NODE_PATH ' +
    'without mutating the projected skill directory.'
  );
  process.exit(1);
}

async function main() {
  const { THEMES } = await loadBeautifulMermaid();
  const themes = Object.keys(THEMES);

  console.log('Available Beautiful-Mermaid Themes:\n');
  themes.forEach((theme, i) => {
    console.log(`${String(i + 1).padStart(2)}. ${theme}`);
  });

  console.log(`\nTotal: ${themes.length} themes`);
  console.log('\nUsage:');
  console.log('  node scripts/render.mjs --input diagram.mmd --theme <theme-name> --output output.svg');
}

main().catch(e => {
  console.error('Error:', e.message);
  process.exit(1);
});
