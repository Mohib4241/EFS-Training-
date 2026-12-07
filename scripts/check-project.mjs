// Rule scan for the Project frontend (docs/DEVELOPMENT_GUIDELINES.md section 1). ESLint covers the JavaScript rules it can express;
// this adds the ones it cannot: markup, JSON and names. Exit code 1 lists every violation.
import { readdir, readFile } from 'node:fs/promises';
import { extname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const SOURCE_DIRS = ['Custom-Script', 'Custom-style', 'Pages(fix)', 'Data'];
const TEXT = new Set(['.js', '.mjs', '.css', '.html', '.json']);

async function* walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      yield* walk(path);
    } else {
      yield path;
    }
  }
}

// Each rule: which files it looks at, and a pattern that must not match (comments are not stripped, so keep patterns exact).
const RULES = [
  { name: 'no var', files: (f) => f.endsWith('.js'), pattern: /(^|[\s;(])var\s+[A-Za-z_$]/m },
  { name: 'no inline script body or event attribute', files: (f) => f.endsWith('.html'), pattern: /<script(?![^>]*\bsrc=)(?![^>]*type="application\/json")[^>]*>|\son[a-z]+\s*=|javascript:/i },
  { name: 'no fetch or XMLHttpRequest outside AjaxService', files: (f) => f.endsWith('.js') && !f.endsWith('Services/AjaxService.js'), pattern: /\bfetch\s*\(|\bXMLHttpRequest\b/ },
  { name: "no 'jquery' import outside Utils/jq.js", files: (f) => f.endsWith('.js') && !f.endsWith('Utils/jq.js'), pattern: /(from\s+|import\s*\(\s*)['"]jquery['"]/ },
  { name: 'no jQuery or $ global', files: (f) => f.endsWith('.js'), pattern: /\bwindow\.(\$|jQuery)\b/ },
  { name: 'no old company or centre names', files: () => true, pattern: /\bEFS\b|Centre of Excellence|Center of Excellence/i },
  { name: 'no hand tracking', files: (f) => f.endsWith('.js'), pattern: /mediapipe|tasks-vision/i },
];

const problems = [];
const files = [join(root, 'index.html')];
for (const dir of SOURCE_DIRS) {
  for await (const file of walk(join(root, dir))) {
    files.push(file);
  }
}
for (const file of files) {
  if (!TEXT.has(extname(file))) {
    continue;
  }
  const path = relative(root, file).split(sep).join('/');
  const text = await readFile(file, 'utf8');
  for (const rule of RULES) {
    if (rule.files(path) && rule.pattern.test(text)) {
      problems.push(`${path}: ${rule.name}`);
    }
  }
}

if (problems.length > 0) {
  console.error(`Project rule scan failed:\n${problems.map((line) => `  ${line}`).join('\n')}`);
  process.exit(1);
}
console.log(`Project rule scan passed (${files.length} files).`);
