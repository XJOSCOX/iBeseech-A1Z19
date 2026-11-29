import console from 'node:console';
import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const readManifest = (path) =>
  JSON.parse(readFileSync(join(root, path), 'utf8'));

const { workspaces } = readManifest('package.json');
const workspaceManifests = globSync(
  workspaces.map((path) => `${path}/package.json`),
  { cwd: root },
);

for (const path of ['package.json', ...workspaceManifests]) {
  if (readManifest(path).private !== true) {
    console.error(`${path}: internal npm manifests must set "private": true.`);
    process.exitCode = 1;
  }
}
