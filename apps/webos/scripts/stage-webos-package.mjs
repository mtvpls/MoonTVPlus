import { copyFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');

if (!existsSync(dist)) throw new Error('dist does not exist; run the webOS build first');
copyFileSync(path.join(root, 'appinfo.json'), path.join(dist, 'appinfo.json'));
console.log('Staged appinfo.json and public assets for a webOS package.');
