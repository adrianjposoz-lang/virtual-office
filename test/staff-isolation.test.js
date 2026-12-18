import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** @param {string} dir */
const filesIn = (dir) => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((d) => d.isFile() && !d.parentPath.split(/[\\/]/).includes('.wrangler')).map((d) => join(d.parentPath, d.name));
// worker/staff/test is left out: it asks the staff Worker for /status.json to prove it 404s.
const shipped = [...filesIn('staff'), ...filesIn('worker/staff').filter((f) => !f.startsWith(join('worker', 'staff', 'test')))];

describe('staff view isolation', () => {
  it('scans the staff page and the staff Worker', () => {
    expect(shipped).toEqual(expect.arrayContaining([join('staff', 'index.html'), join('staff', 'main.js'), join('worker', 'staff', 'index.js'), join('worker', 'staff', 'access.js')]));
  });

  it.each(shipped)('%s never reads the public bot feeds', (file) => {
    expect(readFileSync(file, 'utf8')).not.toMatch(/raw\.githubusercontent\.com|\/status\/status\.json|github\.io|status\.json/);
  });

  it('the public Worker imports nothing from the staff Worker', () => {
    expect(readFileSync(join('worker', 'index.js'), 'utf8')).not.toMatch(/['"]\.\/staff[/'"]/);
  });

  it.each(filesIn('src'))('the public page source %s never references the staff view', (file) => {
    expect(readFileSync(file, 'utf8')).not.toMatch(/\/api\/staff|\/staff\//);
  });
});
