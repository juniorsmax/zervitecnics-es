#!/usr/bin/env node
/**
 * Inserta (o actualiza) el bloque plegable «Zona de cobertura» justo antes del
 * <footer> de todas las páginas, con los códigos postales y barrios de
 * data/cobertura.json. Es idempotente: sustituye lo que haya entre los
 * marcadores COBERTURA:INICIO y COBERTURA:FIN.
 *
 * Ejecutar después de cualquier generador de páginas:
 *   node tools/add-cobertura.js
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/cobertura.json'), 'utf8'));
const START = '<!-- COBERTURA:INICIO -->';
const END = '<!-- COBERTURA:FIN -->';
const SKIP = ['interno', '.git', 'node_modules', 'tools'];

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const bcn = data.barcelona.map((x) => `${x.cp} ${x.barrios.join(', ')}`).join(' · ');
const munis = data.municipios.map((m) => `${m.nombre} (${m.cps.join(', ')})`).join(' · ');
const total = data.barcelona.length + data.municipios.reduce((n, m) => n + m.cps.length, 0);
const nombres = data.municipios.map((m) => m.nombre);
const lista = (arr, y) => arr.slice(0, -1).join(', ') + ` ${y} ` + arr[arr.length - 1];

const TXT = {
  es: {
    resumen: `Zona de cobertura: Barcelona ciudad, ${lista(nombres, 'y')} (${total} códigos postales)`,
    bcn: 'Barcelona',
    otros: 'Área metropolitana',
  },
  ca: {
    resumen: `Zona de cobertura: Barcelona ciutat, ${lista(nombres, 'i')} (${total} codis postals)`,
    bcn: 'Barcelona',
    otros: 'Àrea metropolitana',
  },
};

function bloque(lang) {
  const t = TXT[lang];
  return `${START}
<section class="cobertura-cp" aria-label="${esc(t.resumen.split(':')[0])}" style="max-width:1100px;margin:0 auto;padding:12px 20px 18px;font-size:13px;line-height:1.55;color:#5a6878">
<details>
<summary style="cursor:pointer;font-weight:600;color:#334155">${esc(t.resumen)}</summary>
<p style="margin:8px 0 4px"><strong>${t.bcn}:</strong> ${esc(bcn)}.</p>
<p style="margin:4px 0 0"><strong>${t.otros}:</strong> ${esc(munis)}.</p>
</details>
</section>
${END}`;
}

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.includes(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name.endsWith('.html')) out.push(p);
  }
  return out;
}

let changed = 0;
for (const file of walk(ROOT)) {
  let html = fs.readFileSync(file, 'utf8');
  const lang = path.relative(ROOT, file).startsWith('ca' + path.sep) ? 'ca' : 'es';
  const b = bloque(lang);
  const re = new RegExp(`${START}[\\s\\S]*?${END}`);
  let next;
  if (re.test(html)) next = html.replace(re, b);
  else if (/<footer[\s>]/.test(html)) next = html.replace(/<footer[\s>]/, (m) => `${b}\n${m}`);
  else continue;
  if (next !== html) { fs.writeFileSync(file, next); changed++; }
}
console.log(`Bloque de cobertura actualizado en ${changed} páginas (${total} códigos postales).`);
