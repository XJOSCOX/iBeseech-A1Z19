import { readFileSync } from 'node:fs';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';

const manifest = import.meta.resolve('prisma/package.json');
const { bin } = JSON.parse(readFileSync(new URL(manifest), 'utf8'));
const cli = new URL(bin.prisma, manifest);

// Prisma initializes its own color detection before loading the project config.
delete process.env.FORCE_COLOR;
process.env.NO_COLOR = '1';

process.argv.splice(1, 1, fileURLToPath(cli), 'generate');
await import(cli.href);
