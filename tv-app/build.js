/* ==========================================================
   BUILD DE LA APP DE TV (Android)
   Toma ../index.html, ../store-session.js y ../logoblanco.png y arma
   app/src/main/assets/www/ para que funcione en WebViews viejos
   (Android 4.4 en adelante, Chrome 30+):
     - JS a ES5 con Babel + polyfills (core-js, fetch, closest)
     - Firebase 8.10.1 local (misma API que el compat 9 de la web, en ES5)
     - CSS con prefijos y respaldos para var(), clamp(), inset y grid
   Despues compila el APK firmado con Gradle y lo copia a dist/.

   node build.js          web + APK
   node build.js --web    solo los assets (para probar en un navegador)
   ========================================================== */
'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const babel = require('@babel/core');
const postcss = require('postcss');
const autoprefixer = require('autoprefixer');
const acorn = require('acorn');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(__dirname, 'app', 'src', 'main', 'assets', 'www');
const NM = path.join(__dirname, 'node_modules');
const pkg = require('./package.json');

// Android 4.4 trae Chromium 30 (4.4.3+: 33) y no se actualiza
const BROWSERS = ['Chrome >= 30', 'Android >= 4.4'];

function read(p) { return fs.readFileSync(p, 'utf8'); }

function write(rel, content) {
  const file = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

function toES5(code, name) {
  return babel.transformSync(code, {
    filename: name,
    babelrc: false,
    configFile: false,
    sourceType: 'script',
    comments: false,
    presets: [[require.resolve('@babel/preset-env'), { targets: BROWSERS, modules: false, loose: true }]]
  }).code;
}

// Garantia de que nada se escapa de ES5: un WebView viejo no carga el
// script entero si encuentra una sola sintaxis nueva
function assertES5(code, name) {
  try {
    acorn.parse(code, { ecmaVersion: 5, sourceType: 'script' });
  } catch (e) {
    const line = code.split('\n')[(e.loc && e.loc.line) - 1] || '';
    throw new Error(name + ' no es ES5: ' + e.message + '\n  ' + line.trim().slice(0, 160));
  }
}

/* ---------- CSS ---------- */

// Busca fname( ... ) con parentesis balanceados y lo reemplaza por fn(args)
function replaceFn(value, fname, fn) {
  let out = '';
  let i = 0;
  for (;;) {
    const idx = value.indexOf(fname + '(', i);
    if (idx < 0) return out + value.slice(i);
    out += value.slice(i, idx);
    let depth = 0;
    let j = idx + fname.length;
    for (; j < value.length; j++) {
      if (value[j] === '(') depth++;
      else if (value[j] === ')' && --depth === 0) break;
    }
    const replaced = fn(splitTop(value.slice(idx + fname.length + 1, j)));
    if (replaced === null) return null;
    out += replaced;
    i = j + 1;
  }
}

function splitTop(s) {
  const parts = [];
  let depth = 0;
  let cur = '';
  for (const c of s) {
    if (c === '(') depth++;
    if (c === ')') depth--;
    if (c === ',' && depth === 0) { parts.push(cur.trim()); cur = ''; } else cur += c;
  }
  parts.push(cur.trim());
  return parts;
}

// Antes de cada declaracion con var() o clamp() se agrega otra con el valor
// ya resuelto. El motor viejo descarta la que no entiende y usa la anterior;
// el nuevo se queda con la ultima. Lo que cambia en vivo desde la config
// (color primario, fondo) en un motor sin var() queda con el de fabrica.
const legacyFallbacks = () => ({
  postcssPlugin: 'hp-legacy-fallbacks',
  Once(root) {
    const vars = {};
    root.walkRules((rule) => {
      if (rule.selector.trim() !== ':root') return;
      rule.walkDecls(/^--/, (d) => { vars[d.prop] = d.value; });
    });

    const resolveVars = (value, depth) => {
      if (depth > 8) return null;
      return replaceFn(value, 'var', (args) => {
        if (vars[args[0]] !== undefined) return resolveVars(vars[args[0]], depth + 1);
        return args.length > 1 ? resolveVars(args.slice(1).join(', '), depth + 1) : null;
      });
    };

    root.walkDecls((d) => {
      if (d.prop.startsWith('--')) return;

      if (d.prop === 'inset') {
        const parts = d.value.trim().split(/\s+/);
        if (parts.length === 1) {
          ['top', 'right', 'bottom', 'left'].forEach((side) => d.cloneBefore({ prop: side, value: parts[0] }));
        }
        return;
      }

      if (!/\b(var|clamp)\(/.test(d.value)) return;
      let value = resolveVars(d.value, 0);
      // clamp(min, preferido, max): se queda el preferido (vw), que escala igual
      if (value !== null) value = replaceFn(value, 'clamp', (args) => args[1]);
      if (value === null || /\b(var|clamp)\(/.test(value) || value === d.value) return;
      d.cloneBefore({ value: value });
    });
  }
});
legacyFallbacks.postcss = true;

function processCss(css, name) {
  return postcss([legacyFallbacks(), autoprefixer({ overrideBrowserslist: BROWSERS })])
    .process(css, { from: name })
    .css;
}

/* ---------- WEB ---------- */

function buildWeb() {
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });

  let html = read(path.join(ROOT, 'index.html'));

  // Firebase local: la cartelera arranca sin depender del CDN
  const fbVersions = html.match(/firebasejs\/[\d.]+\/firebase-[\w]+-compat\.js/g) || [];
  if (fbVersions.length !== 3) throw new Error('index.html: se esperaban 3 scripts de Firebase compat y hay ' + fbVersions.length);
  html = html.replace(/https:\/\/www\.gstatic\.com\/firebasejs\/[\d.]+\/firebase-(\w+)-compat\.js/g, 'lib/firebase-$1.js');
  ['app', 'auth', 'database'].forEach((m) => {
    const code = read(path.join(NM, 'firebase', 'firebase-' + m + '.js'));
    assertES5(code, 'firebase-' + m + '.js');
    write('lib/firebase-' + m + '.js', code);
  });

  // El manifest PWA no aplica dentro de la app
  html = html.replace(/\s*<link rel="manifest"[^>]*>/, '');

  // Polyfills antes que cualquier otro script
  const polyfills = [
    read(path.join(NM, 'core-js-bundle', 'minified.js')),
    read(path.join(NM, 'whatwg-fetch', 'dist', 'fetch.umd.js')),
    toES5(read(path.join(__dirname, 'compat', 'compat.js')), 'compat.js')
  ].join('\n;\n');
  assertES5(polyfills, 'polyfills.js');
  write('lib/polyfills.js', polyfills);
  html = html.replace(/<head>/, '<head>\n  <script src="lib/polyfills.js"></script>');

  // CSS propio + respaldos de compat.css (grid, gap)
  const compatCss = read(path.join(__dirname, 'compat', 'compat.css'));
  let styles = 0;
  html = html.replace(/<style>([\s\S]*?)<\/style>/g, (m, css) => {
    styles++;
    return '<style>' + processCss(css + (styles === 1 ? '\n' + compatCss : ''), 'index.css') + '</style>';
  });

  // Scripts en linea a ES5
  html = html.replace(/<script>([\s\S]*?)<\/script>/g, (m, code) => {
    const es5 = toES5(code, 'index.inline.js');
    assertES5(es5, 'index.html (script en linea)');
    return '<script>\n' + es5 + '\n</script>';
  });

  const session = toES5(read(path.join(ROOT, 'store-session.js')), 'store-session.js');
  assertES5(session, 'store-session.js');
  write('store-session.js', session);

  fs.copyFileSync(path.join(ROOT, 'logoblanco.png'), path.join(OUT, 'logoblanco.png'));
  write('index.html', html);
  console.log('Assets listos en ' + path.relative(__dirname, OUT));
}

/* ---------- APK ---------- */

function findJavaHome() {
  if (process.env.JAVA_HOME && fs.existsSync(process.env.JAVA_HOME)) return process.env.JAVA_HOME;
  const programs = path.join(process.env.LOCALAPPDATA || '', 'Programs');
  const jdk = fs.existsSync(programs) && fs.readdirSync(programs).find((d) => /^jdk-17/.test(d));
  if (!jdk) throw new Error('No se encontro un JDK 17: definir JAVA_HOME');
  return path.join(programs, jdk);
}

function findSdk() {
  const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT ||
    path.join(process.env.LOCALAPPDATA || '', 'Android', 'Sdk');
  if (!fs.existsSync(sdk)) throw new Error('No se encontro el Android SDK: definir ANDROID_HOME');
  return sdk;
}

function buildApk() {
  const sdk = findSdk();
  fs.writeFileSync(path.join(__dirname, 'local.properties'), 'sdk.dir=' + sdk.replace(/\\/g, '\\\\') + '\n');

  const env = Object.assign({}, process.env, { JAVA_HOME: findJavaHome(), ANDROID_HOME: sdk });
  const gradlew = path.join(__dirname, process.platform === 'win32' ? 'gradlew.bat' : 'gradlew');
  execFileSync(gradlew, ['assembleRelease', '-PappVersion=' + pkg.version, '--console=plain'],
    { cwd: __dirname, env: env, stdio: 'inherit', shell: process.platform === 'win32' });

  const apk = path.join(__dirname, 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk');
  const dist = path.join(__dirname, 'dist');
  fs.mkdirSync(dist, { recursive: true });
  const target = path.join(dist, 'HomePoint Cartelera ' + pkg.version + '.apk');
  fs.copyFileSync(apk, target);
  console.log('APK: ' + target);
}

buildWeb();
if (!process.argv.includes('--web')) buildApk();
