/* ============================================================
   ZERVITECNICS BARCELONA — shared.js
   Lógica compartida: header, cookies, WhatsApp, animaciones,
   analytics, seguridad, schema.org
   ============================================================ */

'use strict';

/* ── Seguridad Anti-Clickjacking ──
   Si otra web muestra esta página dentro de la suya (iframe), se esconde entera.
   Antes se intentaba sacar la página del iframe (top.location), pero los navegadores
   actuales lo bloquean sin un clic del usuario y la página seguía viéndose. */
(function() {
  var dentro = true;
  try { dentro = window.self !== window.top; } catch (e) { dentro = true; }
  if (dentro) {
    document.documentElement.style.setProperty('display', 'none', 'important');
  }
})();


/* ── Captura global de errores JS → dataLayer (visible en GA4) ──
   Throttled: máx 5 eventos por sesión para no inflar GA. */
(function initErrorTracking() {
  let count = 0;
  const MAX = 5;
  function push(kind, detail) {
    if (count++ >= MAX) return;
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push({
      event: 'js_error',
      error_kind: kind,
      error_msg: String(detail.msg || '').slice(0, 250),
      error_src: String(detail.src || '').slice(0, 250),
      error_line: detail.line || 0,
      error_url: location.pathname,
    });
  }
  window.addEventListener('error', (e) => {
    push('error', { msg: e.message, src: e.filename, line: e.lineno });
  });
  window.addEventListener('unhandledrejection', (e) => {
    push('promise', { msg: (e.reason && (e.reason.message || e.reason)) || 'unhandled' });
  });
})();

/* ── Constantes globales ── */
const PHONE = '625 215 983';
const PHONE_RAW = '+34625215983';
const WA_NUMBER = '34625215983';
const BUSINESS_NAME = 'Zervitecnics Aire Acondicionado';
const COOKIE_VERSION = '1.3';

/* ── IDs analytics ── */
const GTM_ID = 'GTM-P6C8L3VX';
const GA4_ID = 'G-N4C8H8KMFD';
const CLARITY_ID = 'xbowxa66oa';

/* ── Turnstile (Cloudflare) + envío al receptor del formulario ──
   El formulario ya no habla con EmailJS desde el navegador: manda los datos
   a un Worker de Cloudflare que comprueba Turnstile en el servidor y envía el correo. */
const TURNSTILE_SITE_KEY = '0x4AAAAAAFRa2Z_FDbIioA07';
const FORM_ENDPOINT = 'https://zervitecnics-form.u1699711536.workers.dev';
let turnstileLoading = null;
const tsWidgets = {};

function loadTurnstile() {
  if (window.turnstile) return Promise.resolve();
  if (turnstileLoading) return turnstileLoading;
  turnstileLoading = new Promise(resolve => {
    const s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    s.async = true; s.defer = true;
    s.onload = () => resolve(); s.onerror = () => resolve();
    document.head.appendChild(s);
  });
  return turnstileLoading;
}
document.addEventListener('focusin', function (e) {
  if (e.target && e.target.closest && e.target.closest('form')) loadTurnstile();
}, { once: true });

async function getTurnstileToken(containerId, maxMs) {
  await Promise.race([loadTurnstile(), new Promise(r => setTimeout(r, 8000))]);
  const el = document.getElementById(containerId);
  if (!window.turnstile || !el) return '';
  let w = tsWidgets[containerId];
  if (!w) {
    w = tsWidgets[containerId] = { id: null, token: '' };
    w.id = window.turnstile.render(el, {
      sitekey: TURNSTILE_SITE_KEY,
      appearance: 'interaction-only',
      callback: t => { w.token = t; },
      'expired-callback': () => { w.token = ''; },
      'error-callback': () => { w.token = ''; }
    });
  }
  const limit = Date.now() + (maxMs || 20000);
  while (!w.token && Date.now() < limit) await new Promise(r => setTimeout(r, 150));
  return w.token;
}

function resetTurnstile(containerId) {
  const w = tsWidgets[containerId];
  if (w) { w.token = ''; try { window.turnstile.reset(w.id); } catch (e) {} }
}

/* ── Teléfono ── solo números, espacios y «+» al inicio; máx. 15 caracteres */
function telFiltro(v) {
  v = String(v || '');
  const mas = v.trim().startsWith('+') ? '+' : '';
  return (mas + v.replace(/[^\d ]/g, '')).slice(0, 15);
}
/* Deja solo los 9 números: quita espacios y el prefijo +34 / 0034 */
function telNorm(v) {
  let d = String(v || '').replace(/\D/g, '');
  if (d.length > 9 && d.startsWith('0034')) d = d.slice(4);
  else if (d.length === 11 && d.startsWith('34')) d = d.slice(2);
  return d;
}
window.telFiltro = telFiltro;
window.telNorm = telNorm;

async function sendLead(data, containerId) {
  const token = await getTurnstileToken(containerId);
  if (!token) { const e = new Error('Turnstile no completado'); e.status = 'captcha'; throw e; }
  let r;
  try {
    r = await fetch(FORM_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, data })
    });
  } finally { resetTurnstile(containerId); }
  if (!r.ok) { const e = new Error('Receptor del formulario: ' + r.status); e.status = r.status; throw e; }
}
window.sendLead = sendLead;

/* ── Almacenamiento seguro ──
   localStorage lanza una excepción si el navegador bloquea los datos del sitio
   (modo privado estricto, cookies bloqueadas). Sin esto se cortaba todo el
   arranque (cookies → formulario → EmailJS). */
function storageGet(key) {
  try { return localStorage.getItem(key); } catch (e) { return null; }
}
function storageSet(key, value) {
  try { localStorage.setItem(key, value); } catch (e) {}
}
function storageRemove(key) {
  try { localStorage.removeItem(key); } catch (e) {}
}
window.storageGet = storageGet;
window.storageSet = storageSet;
window.storageRemove = storageRemove;

/* ── Mensaje de error de envío (formulario principal y ventana emergente) ──
   Texto sencillo para el cliente + botón de WhatsApp con su solicitud ya escrita,
   para que no se pierda. El detalle técnico va solo a la consola y a GA. */
const FORM_SEND_ERROR_TEXT = 'No hemos podido enviar tu solicitud en este momento. ' +
  'Por favor, llámanos al ' + PHONE + ' o escríbenos por WhatsApp.';

function renderFormSendError(container, info = {}) {
  if (!container) return;
  const lines = ['Hola, he intentado pedir presupuesto en la web y no se ha enviado.'];
  if (info.nombre) lines.push('Nombre: ' + info.nombre);
  if (info.zona) lines.push('Zona: ' + info.zona);
  if (info.tipo) lines.push('Necesito: ' + info.tipo);
  if (info.observaciones) lines.push('Observaciones: ' + info.observaciones);

  const box = document.createElement('div');
  box.className = 'form-send-error';
  box.setAttribute('role', 'alert');
  box.style.cssText = 'margin-top:12px;font-size:.85rem;line-height:1.5;color:var(--red,#E53E3E)';
  const p = document.createElement('p');
  p.style.margin = '0 0 10px';
  p.textContent = FORM_SEND_ERROR_TEXT;
  const wa = document.createElement('a');
  wa.className = 'btn btn-green';
  wa.style.cssText = 'display:inline-flex;width:100%;justify-content:center';
  wa.target = '_blank';
  wa.rel = 'noopener';
  wa.href = `https://wa.me/${WA_NUMBER}?text=${encodeURIComponent(waWithRef(lines.join('\n')))}`;
  wa.textContent = 'Enviar por WhatsApp';
  wa.addEventListener('click', () => trackEvent('whatsapp_click', { page: window.location.pathname, source: 'form-error' }));
  box.append(p, wa);
  container.replaceChildren(box);
}
window.FORM_SEND_ERROR_TEXT = FORM_SEND_ERROR_TEXT;
window.renderFormSendError = renderFormSendError;

/* ── Utilidades ── */
const $ = (sel, ctx = document) => ctx.querySelector(sel);
const $$ = (sel, ctx = document) => [...ctx.querySelectorAll(sel)];

/* ── Rate limit de formularios (cliente) ──
   3 capas (no a prueba de balas — defensa real va en EmailJS panel):
     1) cooldown 60s en localStorage (persistente)
     2) cooldown 30s en sessionStorage (sobrevive a borrar localStorage en misma pestaña)
     3) tope 3 envíos por sesión */
const SUBMIT_COOLDOWN_MS = 60000;
const SESSION_COOLDOWN_MS = 30000;
const MAX_SESSION_SUBMITS = 3;
function formRateLimited() {
  try {
    const now = Date.now();
    const last = parseInt(localStorage.getItem('sz_last_submit') || '0', 10);
    if (now - last < SUBMIT_COOLDOWN_MS) return true;
    const lastSession = parseInt(sessionStorage.getItem('sz_last_submit') || '0', 10);
    if (now - lastSession < SESSION_COOLDOWN_MS) return true;
    const sessionCount = parseInt(sessionStorage.getItem('sz_submit_count') || '0', 10);
    if (sessionCount >= MAX_SESSION_SUBMITS) return true;
    return false;
  } catch (e) { return false; }
}
function markFormSubmitted() {
  try {
    const now = String(Date.now());
    localStorage.setItem('sz_last_submit', now);
    sessionStorage.setItem('sz_last_submit', now);
    const c = parseInt(sessionStorage.getItem('sz_submit_count') || '0', 10) + 1;
    sessionStorage.setItem('sz_submit_count', String(c));
  } catch (e) {}
}
window.formRateLimited = formRateLimited;
window.markFormSubmitted = markFormSubmitted;

/* ── Skip Link (accesibilidad) ── */
// Páginas en catalán (/ca/): textos que inyecta este script.
const IS_CA = document.documentElement.lang === 'ca';

function injectSkipLink() {
  if (document.querySelector('.skip-link')) return;
  const target = document.querySelector('main, [role="main"], .hero, section');
  if (!target) return;
  if (!target.id) target.id = 'contenido';
  const link = document.createElement('a');
  link.className = 'skip-link';
  link.href = '#' + target.id;
  link.textContent = IS_CA ? 'Salta al contingut' : 'Saltar al contenido';
  document.body.insertBefore(link, document.body.firstChild);
}

/* ── Header Scroll Effect ── */
function initHeader() {
  injectSkipLink();
  const header = $('.site-header');
  if (!header) return;
  const onScroll = () => {
    header.classList.toggle('scrolled', window.scrollY > 40);
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();
}

/* ── Zonas de cobertura en el menú ──
   El enlace «Zonas» del menú (antes bajaba a la sección de zonas de la portada)
   se convierte en un desplegable con las páginas de zona. Así las zonas solo están
   en el menú y no se repiten en la portada (decisión 3-nov-2026). */
const ZONAS_MENU = [
  ['eixample', "L'Eixample"], ['gracia', 'Gràcia'], ['sants', 'Sants-Montjuïc'], ['les-corts', 'Les Corts'],
  ['sarria', 'Sarrià-St. Gervasi'], ['ciutat-vella', 'Ciutat Vella'], ['horta-guinardo', 'Horta-Guinardó'],
  ['nou-barris', 'Nou Barris'], ['sant-andreu', 'Sant Andreu'], ['sant-marti', 'Sant Martí'],
  ['hospitalet', "L'Hospitalet"], ['badalona', 'Badalona'], ['cornella', 'Cornellà'],
  ['castelldefels', 'Castelldefels'], ['sant-cugat', 'Sant Cugat'], ['sabadell', 'Sabadell'], ['terrassa', 'Terrassa']
];
function initZonasMenu() {
  if (IS_CA) return;
  // Si el menú de la página no tiene «Zonas», se añade (así está en todas las páginas)
  document.querySelectorAll('.mobile-nav, .main-nav').forEach(nav => {
    if (nav.querySelector('a[href$="#zonas"]')) return;
    const a = document.createElement('a');
    a.href = '/aires-acondicionados/#zonas';
    a.textContent = 'Zonas';
    const cta = nav.querySelector('.mobile-nav-cta');
    if (cta) nav.insertBefore(a, cta); else nav.appendChild(a);
  });
  document.querySelectorAll('.mobile-nav a[href$="#zonas"], .main-nav a[href$="#zonas"]').forEach(a => {
    const d = document.createElement('details');
    d.className = 'nav-zonas';
    const s = document.createElement('summary');
    s.textContent = a.closest('.mobile-nav') ? 'Zonas de cobertura' : (a.textContent.trim() || 'Zonas');
    d.appendChild(s);
    const list = document.createElement('div');
    list.className = 'nav-zonas-list';
    ZONAS_MENU.forEach(([slug, name]) => {
      const l = document.createElement('a');
      l.href = '/aires-acondicionados/zonas/' + slug + '.html';
      l.textContent = name;
      list.appendChild(l);
    });
    d.appendChild(list);
    a.replaceWith(d);
  });
  // En escritorio, cerrar el desplegable al pulsar fuera
  document.addEventListener('click', e => {
    document.querySelectorAll('.main-nav .nav-zonas[open]').forEach(d => { if (!d.contains(e.target)) d.removeAttribute('open'); });
  });
}

/* ── Barra fija inferior en móvil (Presupuesto gratis / Llamar) en todas las páginas ──
   La portada ya la trae (con su ventana de presupuesto); en el resto se crea aquí y
   «Presupuesto gratis» lleva al formulario de la portada. */
function initStickyCta() {
  if (document.getElementById('sticky-cta-bar')) return;
  if (/\/(legal|interno)\//.test(location.pathname) || /gracias\.html$|404\.html$/.test(location.pathname)) return;
  const bar = document.createElement('div');
  bar.className = 'sticky-cta-bar zrv-auto';
  bar.id = 'sticky-cta-bar';
  const presup = document.createElement('a');
  presup.className = 'btn-sticky-presup';
  presup.href = '/aires-acondicionados/#presupuesto';
  presup.textContent = IS_CA ? 'Pressupost gratuït' : 'Presupuesto gratis';
  presup.addEventListener('click', () => trackEvent('sticky_presupuesto_click', { page: location.pathname }));
  const call = document.createElement('a');
  call.className = 'btn-sticky-call';
  call.href = 'tel:+34625215983';
  call.dataset.location = 'sticky-bar';
  call.textContent = IS_CA ? 'Truca' : 'Llamar';
  call.addEventListener('click', () => trackEvent('phone_click', { location: 'sticky-bar' }));
  bar.appendChild(presup);
  bar.appendChild(call);
  document.body.appendChild(bar);
  document.body.classList.add('zrv-sticky-cta');
}

/* ── Mobile Nav ── */
function initMobileNav() {
  const hamburger = $('.hamburger');
  const mobileNav = $('.mobile-nav');
  if (!hamburger || !mobileNav) return;
  hamburger.addEventListener('click', () => {
    hamburger.classList.toggle('open');
    mobileNav.classList.toggle('open');
    hamburger.setAttribute('aria-expanded', mobileNav.classList.contains('open'));
  });
  // Cerrar al hacer click fuera
  document.addEventListener('click', (e) => {
    if (!hamburger.contains(e.target) && !mobileNav.contains(e.target)) {
      hamburger.classList.remove('open');
      mobileNav.classList.remove('open');
    }
  });
}

/* ── Scroll Animations (Intersection Observer) ── */
function initScrollAnimations() {
  const elements = $$('.fade-up, .fade-in, .slide-left, .slide-right');
  if (!elements.length) return;
  const showAll = () => elements.forEach(el => el.classList.add('visible'));
  if (!('IntersectionObserver' in window)) { showAll(); return; }
  // Seguridad: pase lo que pase, a los 3 s todo queda visible (nunca secciones en blanco)
  setTimeout(showAll, 3000);
  const observer = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
      if (entry.isIntersecting) {
        entry.target.classList.add('visible');
        observer.unobserve(entry.target);
      }
    });
  }, { threshold: 0, rootMargin: '0px 0px -40px 0px' });
  elements.forEach(el => observer.observe(el));
}

/* ── WhatsApp — mensaje contextual según página ──
   Diccionarios de marcas y localidades (slug → nombre bonito).
   El detector reconstruye el mensaje desde el filename.
   Un <a> puede sobrescribir con data-wa-text="Texto custom".
──────────────────────────────────────────────────── */
const WA_MARCAS = {
  'daikin':       'Daikin',
  'mitsubishi':   'Mitsubishi Electric',
  'fujitsu':      'Fujitsu',
  'samsung':      'Samsung',
  'lg':           'LG',
  'hisense':      'Hisense',
  'panasonic':    'Panasonic',
  'toshiba':      'Toshiba',
  'haier':        'Haier',
  'midea':        'Midea',
  'dicore':       'Dicore',
  'marca-blanca': 'marca blanca',
};

const WA_LOCALIDADES = {
  'arenys-de-mar':            'Arenys de Mar',
  'argentona':                'Argentona',
  'badalona':                 'Badalona',
  'barbera-del-valles':       'Barberà del Vallès',
  'barcelona':                'Barcelona',
  'cabrils':                  'Cabrils',
  'caldes-de-montbui':        'Caldes de Montbui',
  'calella':                  'Calella',
  'canet-de-mar':             'Canet de Mar',
  'cardedeu':                 'Cardedeu',
  'castellar-del-valles':     'Castellar del Vallès',
  'castelldefels':            'Castelldefels',
  'cerdanyola-del-valles':    'Cerdanyola del Vallès',
  'cornella-de-llobregat':    'Cornellà de Llobregat',
  'cornella':                 'Cornellà de Llobregat',
  'eixample':                 "el Eixample de Barcelona",
  'el-masnou':                'El Masnou',
  'el-prat-de-llobregat':     'El Prat de Llobregat',
  'esplugues-de-llobregat':   'Esplugues de Llobregat',
  'gava':                     'Gavà',
  'gracia':                   'el barrio de Gràcia (Barcelona)',
  'granollers':               'Granollers',
  'hospitalet-de-llobregat':  "L'Hospitalet de Llobregat",
  'hospitalet':               "L'Hospitalet de Llobregat",
  'la-garriga':               'La Garriga',
  'les-corts':                'Les Corts (Barcelona)',
  'mataro':                   'Mataró',
  'mollet-del-valles':        'Mollet del Vallès',
  'nou-barris':               'Nou Barris (Barcelona)',
  'parets-del-valles':        'Parets del Vallès',
  'pineda-de-mar':            'Pineda de Mar',
  'premia-de-mar':            'Premià de Mar',
  'rubi':                     'Rubí',
  'sabadell':                 'Sabadell',
  'sant-adria-de-besos':      'Sant Adrià de Besòs',
  'sant-andreu':              'Sant Andreu (Barcelona)',
  'sant-boi-de-llobregat':    'Sant Boi de Llobregat',
  'sant-celoni':              'Sant Celoni',
  'sant-cugat-del-valles':    'Sant Cugat del Vallès',
  'sant-cugat':               'Sant Cugat del Vallès',
  'sant-joan-despi':          'Sant Joan Despí',
  'sant-just-desvern':        'Sant Just Desvern',
  'sant-marti':               'Sant Martí (Barcelona)',
  'sant-quirze-del-valles':   'Sant Quirze del Vallès',
  'santa-coloma-de-gramenet': 'Santa Coloma de Gramenet',
  'sants':                    'Sants (Barcelona)',
  'sarria':                   'Sarrià (Barcelona)',
  'sitges':                   'Sitges',
  'terrassa':                 'Terrassa',
  'viladecans':               'Viladecans',
  'vilassar-de-mar':          'Vilassar de Mar',
};

function _waSlugFromPath(page) {
  // Devuelve el basename sin extensión: '/aires-acondicionados/marcas/daikin-badalona.html' → 'daikin-badalona'
  const m = page.match(/([^\/]+?)(?:\.html)?$/);
  return m ? m[1].toLowerCase() : '';
}

function _waMatchLocalidad(slug) {
  // Ordenados por longitud desc para preferir el match más específico (evita que 'cornella' machaque 'cornella-de-llobregat')
  const keys = Object.keys(WA_LOCALIDADES).sort((a, b) => b.length - a.length);
  for (const k of keys) if (slug.includes(k)) return WA_LOCALIDADES[k];
  return null;
}

function _waMatchMarca(slug) {
  const keys = Object.keys(WA_MARCAS).sort((a, b) => b.length - a.length);
  for (const k of keys) if (slug.includes(k)) return WA_MARCAS[k];
  return null;
}

function _waMatchCapacidad(slug) {
  // Patrones: '3000-frigorias', 'daikin-2500-frigorias', '3000-en-eixample'
  const m = slug.match(/(\d{3,4})(?:-frigorias|-en-)/);
  return m ? `${m[1]} frigorías` : null;
}

/* Referencia de la página vista (para que el asistente sepa de dónde viene el cliente).
   Solo la ruta pública de la página; sin datos personales. */
function waRef() {
  let r = window.location.pathname.replace(/^\/aires-acondicionados\//, '').replace(/^\//, '')
    .replace(/index\.html$/, '').replace(/\.html$/, '').replace(/\/$/, '');
  return 'Ref: ' + (r || 'inicio');
}
function waWithRef(msg) { return msg + '\n\n(' + waRef() + ')'; }

function getWAMessage() {
  const path = window.location.pathname;
  if (IS_CA) return "Hola, m'interessa instal·lar aire condicionat. Em podeu donar més informació?";
  const slug = _waSlugFromPath(path);
  if (!slug) return 'Hola, estoy interesado en instalar aire acondicionado en Barcelona. ¿Pueden darme más información?';

  // Guías (prioridad máxima — mensajes contextuales por tema)
  if (path.includes('/guias/')) {
    if (slug === 'que-frigorias-necesito')                return 'Hola, tengo una duda sobre qué potencia (frigorías/kW) necesito para mi aire acondicionado.';
    if (slug === 'ubicacion-unidad-exterior')             return 'Hola, tengo una duda sobre dónde ubicar la unidad exterior del aire acondicionado.';
    if (slug === 'split-vs-multisplit-vs-conductos')      return 'Hola, tengo una duda sobre qué sistema me conviene: split, multisplit o conductos.';
    if (slug === 'consumo-real-aire-acondicionado')       return 'Hola, tengo una duda sobre el consumo real de mi aire acondicionado.';
    if (slug === 'normativa-comunidad-vecinos-barcelona') return 'Hola, tengo una duda sobre la normativa de instalación en mi comunidad de vecinos.';
    if (slug === 'gas-r32-vs-r410a')                      return 'Hola, tengo una duda sobre el tipo de gas de mi equipo (R32 / R410A).';
    if (slug === 'mantenimiento-diy-vs-profesional' ||
        slug === 'mantenimiento-yo-mismo-o-profesional')  return 'Hola, tengo una duda sobre el mantenimiento de mi aire acondicionado.';
    if (slug === 'subvenciones-como-solicitarlas')        return 'Hola, quiero información sobre las subvenciones disponibles para instalar aire acondicionado.';
    // Hub /guias/ o cualquier otra guía futura
    return 'Hola, he leído vuestras guías y me gustaría hablar con vosotros sobre mi caso.';
  }

  // Servicios raíz (prioridad alta — mensajes específicos)
  if (slug === 'mantenimiento')            return 'Hola, me gustaría información sobre mantenimiento de aire acondicionado en Barcelona.';
  if (slug === 'instalacion-personalizada') return 'Hola, me gustaría un presupuesto personalizado tras evaluación técnica para instalar aire acondicionado.';
  if (slug === 'ofertas')                  return 'Hola, me interesan las ofertas todo incluido de aire acondicionado.';
  if (slug === 'subvenciones')             return 'Hola, me gustaría información sobre las subvenciones disponibles para instalar aire acondicionado.';
  if (slug === 'precios')                  return 'Hola, he visto vuestros precios y me gustaría solicitar un presupuesto personalizado.';
  if (slug === 'gracias')                  return 'Hola, acabo de enviar el formulario y me gustaría hacer seguimiento.';

  const marca      = _waMatchMarca(slug);
  const localidad  = _waMatchLocalidad(slug);
  const capacidad  = _waMatchCapacidad(slug);

  // Combinaciones más específicas primero
  if (marca && localidad)     return `Hola, me interesa instalar un equipo ${marca} en ${localidad}. ¿Pueden darme un presupuesto?`;
  if (capacidad && localidad) return `Hola, me interesa un aire acondicionado de ${capacidad} en ${localidad}. ¿Pueden darme un presupuesto?`;
  if (marca && capacidad)     return `Hola, me interesa un equipo ${marca} de ${capacidad}. ¿Pueden darme un presupuesto?`;
  if (marca)                  return `Hola, me interesa instalar un equipo ${marca} en Barcelona. ¿Pueden darme un presupuesto?`;
  if (localidad)              return `Hola, me gustaría un presupuesto para instalar aire acondicionado en ${localidad}.`;
  if (capacidad)              return `Hola, me interesa un aire acondicionado de ${capacidad} en Barcelona. ¿Pueden darme un presupuesto?`;

  // Categorías equipo
  if (slug.includes('multisplit'))  return 'Hola, me interesa la instalación de un sistema Multisplit. ¿Pueden darme un presupuesto?';
  if (slug.includes('split'))       return 'Hola, me interesa la instalación de un Split 1×1 en Barcelona. ¿Pueden darme un presupuesto?';
  if (slug.includes('conductos'))   return 'Hola, me interesa el aire acondicionado por conductos. ¿Pueden darme información y presupuesto?';

  return 'Hola, estoy interesado en instalar aire acondicionado en Barcelona. ¿Pueden darme más información?';
}

/* ── Botón "Llamar" en desktop → modal (no marca) ──
   Móvil/tablet: tel: funciona nativo, no interceptamos.
   Detección por capacidades del dispositivo (no user-agent). */
function initCallButtons() {
  const isDesktop = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  if (!isDesktop) return;

  const modalHTML = `
    <div class="call-modal-overlay" id="callModal" role="dialog" aria-labelledby="callModalTitle" aria-modal="true">
      <div class="call-modal-card">
        <button class="call-modal-close" id="callModalClose" aria-label="${IS_CA ? 'Tanca' : 'Cerrar'}">&times;</button>
        <div class="call-modal-icon" aria-hidden="true">📞</div>
        <h3 class="call-modal-title" id="callModalTitle">${IS_CA ? 'Truca per telèfon' : 'Llamar por teléfono'}</h3>
        <div class="call-modal-phone">625 215 983</div>
        <p class="call-modal-text">${IS_CA ? 'Truca des del mòbil o escriu-nos per WhatsApp i et responem de seguida.' : 'Llama desde tu móvil, o escríbenos por WhatsApp y te respondemos al instante.'}</p>
        <div class="call-modal-actions">
          <a href="https://wa.me/${WA_NUMBER}" class="btn btn-green" id="callModalWA" target="_blank" rel="noopener">${IS_CA ? 'Escriu per WhatsApp' : 'Escribir por WhatsApp'}</a>
          <button class="btn btn-secondary" id="callModalCopy" type="button">${IS_CA ? 'Copia el número' : 'Copiar número'}</button>
        </div>
        <div class="call-modal-copy-msg" id="callModalCopyMsg" role="status" aria-live="polite"></div>
      </div>
    </div>
  `;
  document.body.insertAdjacentHTML('beforeend', modalHTML);

  const modal = document.getElementById('callModal');
  const closeBtn = document.getElementById('callModalClose');
  const waBtn = document.getElementById('callModalWA');
  const copyBtn = document.getElementById('callModalCopy');
  const copyMsg = document.getElementById('callModalCopyMsg');

  const openModal = (sourceLocation) => {
    const msg = getWAMessage();
    waBtn.href = `https://wa.me/${WA_NUMBER}?text=${encodeURIComponent(waWithRef(msg))}`;
    waBtn.dataset.location = `call-desktop-modal-${sourceLocation || 'unknown'}`;
    modal.classList.add('open');
    document.body.style.overflow = 'hidden';
    setTimeout(() => closeBtn.focus(), 50);
  };
  const closeModal = () => {
    modal.classList.remove('open');
    document.body.style.overflow = '';
    copyMsg.classList.remove('show');
    copyMsg.textContent = '';
  };

  closeBtn.addEventListener('click', closeModal);
  modal.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && modal.classList.contains('open')) closeModal();
  });

  waBtn.addEventListener('click', () => {
    trackEvent('whatsapp_click', { page: window.location.pathname, source: 'call-modal' });
    setTimeout(closeModal, 100);
  });

  copyBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText('625215983');
      copyMsg.textContent = IS_CA ? 'Número copiat ✓' : 'Número copiado ✓';
      copyMsg.classList.add('show');
      setTimeout(() => copyMsg.classList.remove('show'), 2200);
    } catch (e) {
      copyMsg.textContent = IS_CA ? "No s'ha pogut copiar — marca'l manualment" : 'No se pudo copiar — márcalo manualmente';
      copyMsg.classList.add('show');
    }
  });

  document.querySelectorAll('a[href^="tel:"]').forEach(link => {
    link.addEventListener('click', (e) => {
      e.preventDefault();
      const src = link.dataset.location || 'unknown';
      openModal(src);
    });
  });
}

function initWhatsApp() {
  const page = window.location.pathname;
  const defaultMsg = waWithRef(getWAMessage());
  const defaultUrl = `https://wa.me/${WA_NUMBER}?text=${encodeURIComponent(defaultMsg)}`;
  document.querySelectorAll('a[href*="wa.me"]').forEach(link => {
    const custom = link.dataset.waText;
    link.href = custom
      ? `https://wa.me/${WA_NUMBER}?text=${encodeURIComponent(waWithRef(custom))}`
      : defaultUrl;
    link.addEventListener('click', () => trackEvent('whatsapp_click', { page }));
  });
}

/* ── FAQ Accordion ── */
function initFAQ() {
  const items = $$('.faq-item');
  items.forEach(item => {
    const question = $('.faq-question', item);
    if (!question) return;
    question.addEventListener('click', () => {
      const isOpen = item.classList.contains('open');
      items.forEach(i => i.classList.remove('open'));
      if (!isOpen) item.classList.add('open');
    });
  });
}

/* ── Reviews Carousel ── */
function initCarousel() {
  const wrapper = $('.carousel-wrapper');
  if (!wrapper) return;
  const track = $('.carousel-track', wrapper);
  const dots = $$('.carousel-dot');
  if (!track) return;

  const cards = $$('.review-card', track);
  let current = 0;
  let autoplay;
  let isPlaying = true;
  let touchStartX = 0;

  function getVisible() {
    if (window.innerWidth >= 1024) return 3;
    if (window.innerWidth >= 640) return 2;
    return 1;
  }

  function getMax() {
    return Math.max(0, cards.length - getVisible());
  }

  function goTo(idx) {
    const max = getMax();
    current = Math.max(0, Math.min(idx, max));
    const cardWidth = cards[0] ? cards[0].offsetWidth + 20 : 0;
    track.style.transform = `translateX(-${current * cardWidth}px)`;
    dots.forEach((d, i) => d.classList.toggle('active', i === current));
  }

  function next() { goTo(current >= getMax() ? 0 : current + 1); }
  function prev() { goTo(current <= 0 ? getMax() : current - 1); }

  function startAutoplay() {
    stopAutoplay();
    autoplay = setInterval(next, 4000);
    isPlaying = true;
  }
  function stopAutoplay() {
    clearInterval(autoplay);
    isPlaying = false;
  }

  dots.forEach((dot, i) => {
    dot.addEventListener('click', () => { goTo(i); stopAutoplay(); });
  });

  wrapper.addEventListener('mouseenter', stopAutoplay);
  wrapper.addEventListener('mouseleave', startAutoplay);
  wrapper.addEventListener('touchstart', (e) => {
    touchStartX = e.touches[0].clientX;
    stopAutoplay();
  }, { passive: true });
  wrapper.addEventListener('touchend', (e) => {
    const diff = touchStartX - e.changedTouches[0].clientX;
    if (Math.abs(diff) > 50) diff > 0 ? next() : prev();
    startAutoplay();
  });

  window.addEventListener('resize', () => goTo(current));
  goTo(0);
  startAutoplay();
}

/* ── Cookie Banner RGPD ── */
function initCookies() {
  const banner = $('.cookie-banner');
  if (!banner) return;

  const saved = storageGet('sz_consent');
  if (saved) {
    try {
      const data = JSON.parse(saved);
      if (data.version === COOKIE_VERSION) {
        applyConsent(data);
        return;
      }
    } catch(e) {}
  }

  setTimeout(() => banner.classList.add('visible'), 1200);

  const btnAccept = $('.btn-cookie-accept', banner);
  const btnNecessary = $('.btn-cookie-necessary', banner);
  const btnConfig = $('.btn-cookie-config', banner);

  btnAccept?.addEventListener('click', () => {
    saveConsent({ analytics: true, marketing: true, version: COOKIE_VERSION, ts: Date.now() });
    hideBanner();
  });
  btnNecessary?.addEventListener('click', () => {
    saveConsent({ analytics: false, marketing: false, version: COOKIE_VERSION, ts: Date.now() });
    hideBanner();
  });
  btnConfig?.addEventListener('click', () => {
    window.location.href = '/aires-acondicionados/legal/cookies.html';
  });

  function hideBanner() { banner.classList.remove('visible'); }
}

function saveConsent(data) {
  storageSet('sz_consent', JSON.stringify(data));
  applyConsent(data);
}

function applyConsent(data) {
  window.szConsent = data;
  window.dataLayer = window.dataLayer || [];
  function gtag(){ window.dataLayer.push(arguments); }
  if (data.analytics) {
    gtag('consent', 'update', {
      'analytics_storage': 'granted',
      'ad_storage': 'granted'
    });
    loadClarity();
  }
}

/* ── Microsoft Clarity (carga tras consent) ── */
function loadClarity() {
  if (window.clarityLoaded || !CLARITY_ID) return;
  window.clarityLoaded = true;
  (function(c,l,a,r,i,t,y){
    c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};
    t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;
    y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y);
  })(window,document,'clarity','script',CLARITY_ID);
}

/* ── Analytics Tracking ── */
function trackEvent(name, params = {}) {
  if (!window.dataLayer) return;
  window.dataLayer.push({ event: name, ...params });
}

function initTracking() {
  // Clics teléfono
  $$('a[href^="tel:"]').forEach(el => {
    el.addEventListener('click', () => trackEvent('phone_click', { location: el.dataset.location || 'unknown' }));
  });
  // Scroll depth
  const depths = [25, 50, 75, 90];
  const tracked = new Set();
  window.addEventListener('scroll', () => {
    const pct = Math.round((window.scrollY / (document.body.scrollHeight - window.innerHeight)) * 100);
    depths.forEach(d => {
      if (pct >= d && !tracked.has(d)) {
        tracked.add(d);
        trackEvent('scroll_depth', { depth: d });
      }
    });
  }, { passive: true });
}

/* ── Price Tabs ── */
function initPriceTabs() {
  const tabs = $$('.price-tab');
  const panels = $$('.price-panel');
  if (!tabs.length) return;
  // Accesibilidad: une cada pestaña con su panel y mantiene «seleccionada» al día para lectores de pantalla
  if (tabs[0].parentElement && !tabs[0].parentElement.getAttribute('role')) tabs[0].parentElement.setAttribute('role', 'tablist');
  tabs.forEach((tab, i) => {
    if (!tab.getAttribute('role')) tab.setAttribute('role', 'tab');
    if (!tab.id) tab.id = 'tab-' + (tab.dataset.panel || i);
    const panel = document.getElementById(tab.dataset.panel);
    if (panel) {
      if (!panel.getAttribute('role')) panel.setAttribute('role', 'tabpanel');
      tab.setAttribute('aria-controls', panel.id);
      panel.setAttribute('aria-labelledby', tab.id);
      panel.setAttribute('tabindex', '0');
    }
    const on = tab.classList.contains('active');
    tab.setAttribute('aria-selected', on ? 'true' : 'false');
    tab.setAttribute('tabindex', on ? '0' : '-1');
  });
  function activate(tab, focus) {
    tabs.forEach(t => {
      t.classList.remove('active');
      t.setAttribute('aria-selected', 'false');
      t.setAttribute('tabindex', '-1');
    });
    panels.forEach(p => p.classList.remove('active'));
    tab.classList.add('active');
    tab.setAttribute('aria-selected', 'true');
    tab.setAttribute('tabindex', '0');
    if (focus) tab.focus();
    const target = document.getElementById(tab.dataset.panel);
    if (target) {
      target.classList.add('active');
      trackEvent('price_view', { tab: tab.dataset.panel });
    }
  }
  tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => activate(tab, false));
    tab.addEventListener('keydown', e => {
      let j = null;
      if (e.key === 'ArrowRight') j = (i + 1) % tabs.length;
      else if (e.key === 'ArrowLeft') j = (i - 1 + tabs.length) % tabs.length;
      else if (e.key === 'Home') j = 0;
      else if (e.key === 'End') j = tabs.length - 1;
      if (j !== null) { e.preventDefault(); activate(tabs[j], true); }
    });
  });
}

/* ── Formulario 2 pasos ── */
function initForm() {
  const form = $('#budget-form');
  if (!form) return;
  const step1 = $('#form-step-1', form);
  const step2 = $('#form-step-2', form);
  const btnNext = $('#btn-next', form);
  const btnBack = $('#btn-back', form);
  const dot1 = $('#dot-1');
  const dot2 = $('#dot-2');

  let formStarted = false;
  const formLoadedAt = Date.now();

  // Teléfono: solo números, espacios y «+» al inicio, máximo 15 caracteres (se borran letras al escribir o pegar).
  // Al enviar se limpia con telNorm(): quita +34/0034 y espacios y quedan los 9 números.
  const telInput = document.getElementById('f-telefono');
  if (telInput) telInput.addEventListener('input', () => {
    const limpio = telFiltro(telInput.value);
    if (telInput.value !== limpio) telInput.value = limpio;
  });

  // Código postal: solo números, máximo 5
  const cpInput = document.getElementById('f-postal');
  if (cpInput) cpInput.addEventListener('input', () => {
    const limpio = cpInput.value.replace(/\D/g, '').slice(0, 5);
    if (cpInput.value !== limpio) cpInput.value = limpio;
  });

  function validateStep1() {
    let ok = true;
    ['f-nombre', 'f-telefono', 'f-zona'].forEach(id => {
      const el = document.getElementById(id);
      const err = document.getElementById(id + '-err');
      if (!el) return;
      const val = el.value.trim();
      let msg = '';
      if (!val) msg = 'Este campo es obligatorio.';
      else if (id === 'f-telefono' && !/^[6-9]\d{8}$/.test(telNorm(val))) msg = 'Introduce un teléfono válido.';
      if (msg) { el.classList.add('error'); if(err){ err.textContent = msg; err.classList.add('visible'); } ok = false; }
      else { el.classList.remove('error'); if(err) err.classList.remove('visible'); }
    });
    return ok;
  }

  form.querySelectorAll('input, select, textarea').forEach(el => {
    el.addEventListener('focus', () => {
      if (!formStarted) { formStarted = true; trackEvent('form_start'); }
    });
    el.addEventListener('input', () => {
      el.classList.remove('error');
      const err = document.getElementById(el.id + '-err');
      if (err) err.classList.remove('visible');
    });
  });

  btnNext?.addEventListener('click', () => {
    if (!validateStep1()) return;
    step1.style.display = 'none';
    step2.style.display = 'block';
    dot1.classList.remove('active'); dot1.classList.add('done');
    dot2.classList.add('active');
  });

  btnBack?.addEventListener('click', () => {
    step2.style.display = 'none';
    step1.style.display = 'block';
    dot2.classList.remove('active');
    dot1.classList.remove('done'); dot1.classList.add('active');
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();

    // Anti-spam: honeypot relleno o envío en menos de 3s = bot
    // Silencioso a propósito (no restaurar botón ni mostrar mensaje: los bots
    // no deben recibir feedback). Un humano legítimo tardará >3s en rellenar.
    if (document.getElementById('f-website')?.value) return;
    if (Date.now() - formLoadedAt < 3000) return;

    const rgpd = document.getElementById('f-rgpd');
    const rgpdErr = document.getElementById('f-rgpd-err');
    if (rgpd && !rgpd.checked) {
      if (rgpdErr) {
        rgpdErr.textContent = 'Debes aceptar la política de privacidad.';
        rgpdErr.classList.add('visible');
      }
      return;
    }
    if (rgpdErr) rgpdErr.classList.remove('visible');

    // Rate limit: 1 envío por minuto (protege la cuota de EmailJS)
    if (formRateLimited()) {
      alert('Ya hemos recibido tu solicitud hace un momento. Te contactaremos pronto. Si es urgente, llámanos al ' + PHONE);
      return;
    }

    const btn = form.querySelector('[type="submit"]');
    btn.disabled = true;
    btn.textContent = 'Enviando...';

    const data = {
      nombre: (document.getElementById('f-nombre')?.value || '').slice(0, 30),
      telefono: telNorm(document.getElementById('f-telefono')?.value || '').slice(0, 9),
      zona: document.getElementById('f-zona')?.value || '',
      codigo_postal: (document.getElementById('f-postal')?.value || '').replace(/\D/g, '').slice(0, 5),
      tipo_equipo: document.getElementById('f-tipo')?.value || '',
      marca: document.getElementById('f-marca')?.value || '',
      problema: document.getElementById('f-problema')?.value || '',
      distancia_exterior: document.getElementById('f-dist-ext')?.value || '',
      planta: document.getElementById('f-planta')?.value || '',
      superficie_m2: (document.getElementById('f-m2')?.value || '').slice(0, 4),
      estancias: document.getElementById('f-estancias')?.value || '',
      observaciones: (document.getElementById('f-obs')?.value || '').slice(0, 1000),
    };

    try {
      await sendLead(data, 'ts-hero');
      markFormSubmitted();
      trackEvent('form_submit', { zona: data.zona, tipo: data.tipo_equipo });
      window.location.href = 'gracias.html';
    } catch(err) {
      const status = err && (err.status || err.code) || '?';
      const text = (err && (err.text || err.message)) || String(err);
      console.error('[Zervitecnics] ENVÍO ERROR:', { status, text, full: err });
      trackEvent('form_error', { source: 'hero-form', status, message: text });
      btn.disabled = false;
      btn.textContent = 'Solicitar presupuesto';
      // Mensaje corto y humano + WhatsApp — el detalle técnico va a la consola/GA
      let result = document.getElementById('form-result');
      if (!result) {
        result = document.createElement('div');
        result.id = 'form-result';
        form.appendChild(result);
      }
      const zonaSel = document.getElementById('f-zona');
      const tipoSel = document.getElementById('f-tipo');
      renderFormSendError(result, {
        nombre: data.nombre,
        zona: [zonaSel?.selectedOptions[0]?.text, data.codigo_postal && 'CP ' + data.codigo_postal].filter(Boolean).join(' · '),
        tipo: data.tipo_equipo ? tipoSel?.selectedOptions[0]?.text : '',
        observaciones: data.observaciones,
      });
    }
  });
}

/* ── Emails ofuscados (anti-scraping) ── */
function deobfuscateEmails() {
  document.querySelectorAll('a[data-eu][data-ed]').forEach(a => {
    const addr = a.dataset.eu + '@' + a.dataset.ed;
    a.href = 'mailto:' + addr;
    a.textContent = addr;
  });
}

/* ── Protección de imágenes ── */
function protectImages() {
  document.addEventListener('contextmenu', (e) => {
    if (e.target.tagName === 'IMG') e.preventDefault();
  });
  document.addEventListener('dragstart', (e) => {
    if (e.target.tagName === 'IMG') e.preventDefault();
  });
}

/* ── Schema.org LocalBusiness ── */
function hasSchemaType(targetType) {
  const scripts = document.querySelectorAll('script[type="application/ld+json"]');
  for (const s of scripts) {
    try {
      const data = JSON.parse(s.textContent);
      const t = data['@type'];
      const types = Array.isArray(t) ? t : [t];
      if (types.includes(targetType)) return true;
    } catch (e) {}
  }
  return false;
}

function injectLocalBusinessSchema() {
  if (hasSchemaType('LocalBusiness') || hasSchemaType('HVACBusiness')) return;
  const schema = {
    "@context": "https://schema.org",
    "@type": "HVACBusiness",
    "name": "Zervitecnics Aire Acondicionado",
    "description": "Empresa especializada en instalación y mantenimiento de aire acondicionado en Barcelona. Técnico especializado.",
    "url": "https://zervitecnics.es/aires-acondicionados/",
    "telephone": PHONE_RAW,
    "email": "info@zervitecnics.es",
    "areaServed": [
      "Barcelona", "L'Eixample", "Gràcia", "L'Hospitalet de Llobregat",
      "Badalona", "Sant Cugat del Vallès", "Cornellà de Llobregat",
      "Terrassa", "Sabadell", "Castelldefels"
    ],
    "openingHoursSpecification": [
      { "@type": "OpeningHoursSpecification", "dayOfWeek": ["Monday","Tuesday","Wednesday","Thursday","Friday"], "opens": "08:00", "closes": "20:00" },
      { "@type": "OpeningHoursSpecification", "dayOfWeek": "Saturday", "opens": "09:00", "closes": "14:00" }
    ],
    "priceRange": "€€",
    "currenciesAccepted": "EUR",
    "paymentAccepted": "Cash, Credit Card, Bank Transfer",
    "image": "https://zervitecnics.es/aires-acondicionados/img/logo_zervitecnics.png",
    "logo": "https://zervitecnics.es/aires-acondicionados/img/logo_zervitecnics.png",
    "sameAs": [
      "https://www.tiktok.com/@zervitecnics.clima"
    ]
  };
  const script = document.createElement('script');
  script.type = 'application/ld+json';
  script.textContent = JSON.stringify(schema);
  document.head.appendChild(script);
}

/* ── Schema BreadcrumbList ── */
function injectBreadcrumbSchema(items) {
  if (!items || !items.length) return;
  const schema = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    "itemListElement": items.map((item, i) => ({
      "@type": "ListItem",
      "position": i + 1,
      "name": item.name,
      "item": item.url
    }))
  };
  const script = document.createElement('script');
  script.type = 'application/ld+json';
  script.textContent = JSON.stringify(schema);
  document.head.appendChild(script);
}

/* ── Schema FAQPage ── */
function injectFAQSchema() {
  if (hasSchemaType('FAQPage')) return;
  const items = $$('.faq-item');
  if (!items.length) return;
  const faqs = items.map(item => ({
    "@type": "Question",
    "name": $('.faq-question', item)?.textContent?.trim() || '',
    "acceptedAnswer": {
      "@type": "Answer",
      "text": $('.faq-answer-inner', item)?.textContent?.trim() || ''
    }
  })).filter(f => f.name);
  if (!faqs.length) return;
  const schema = { "@context": "https://schema.org", "@type": "FAQPage", "mainEntity": faqs };
  const script = document.createElement('script');
  script.type = 'application/ld+json';
  script.textContent = JSON.stringify(schema);
  document.head.appendChild(script);
}

/* ── Geolocalización por URL ── */
function detectZoneFromURL() {
  const zones = {
    'eixample': { name: "L'Eixample", transport: 0, time: '30 min' },
    'gracia': { name: 'Gràcia', transport: 0, time: '35 min' },
    'hospitalet': { name: "L'Hospitalet de Llobregat", transport: 15, time: '40 min' },
    'badalona': { name: 'Badalona', transport: 20, time: '45 min' },
    'sant-cugat': { name: 'Sant Cugat del Vallès', transport: 25, time: '50 min' },
    'cornella': { name: 'Cornellà de Llobregat', transport: 20, time: '40 min' },
    'terrassa': { name: 'Terrassa', transport: 35, time: '55 min' },
    'sabadell': { name: 'Sabadell', transport: 30, time: '50 min' },
    'sarria': { name: 'Sarrià-Sant Gervasi', transport: 0, time: '35 min' },
    'sants': { name: 'Sants-Montjuïc', transport: 0, time: '30 min' },
    'les-corts': { name: 'Les Corts', transport: 0, time: '30 min' },
    'castelldefels': { name: 'Castelldefels', transport: 30, time: '45 min' },
    'nou-barris': { name: 'Nou Barris', transport: 0, time: '35 min' },
    'sant-andreu': { name: 'Sant Andreu', transport: 0, time: '35 min' },
    'sant-marti': { name: 'Sant Martí', transport: 0, time: '30 min' }
  };
  const path = window.location.pathname;
  for (const [key, data] of Object.entries(zones)) {
    if (path.includes(key)) {
      $$('.zone-name-dynamic').forEach(el => el.textContent = data.name);
      $$('.zone-transport-cost').forEach(el => el.textContent = data.transport > 0 ? `${data.transport}€` : 'Sin coste adicional');
      $$('.zone-travel-time').forEach(el => el.textContent = data.time);
      return data;
    }
  }
  return null;
}

/* ── Números animados ── */
function animateCounters() {
  const counters = $$('[data-count]');
  if (!counters.length) return;
  const observer = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
      if (!entry.isIntersecting) return;
      const el = entry.target;
      const target = parseInt(el.dataset.count);
      const suffix = el.dataset.suffix || '';
      const prefix = el.dataset.prefix || '';
      const duration = 1800;
      const start = performance.now();
      function update(now) {
        const elapsed = now - start;
        const progress = Math.min(elapsed / duration, 1);
        const eased = 1 - Math.pow(1 - progress, 3);
        el.textContent = prefix + Math.round(eased * target) + suffix;
        if (progress < 1) requestAnimationFrame(update);
      }
      requestAnimationFrame(update);
      observer.unobserve(el);
    });
  }, { threshold: 0.5 });
  counters.forEach(c => observer.observe(c));
}

/* ── Init ──
   Cada parte arranca por separado: si una falla en algún móvil, las demás siguen
   (antes un fallo cortaba el aviso de cookies y las animaciones de las secciones). */
document.addEventListener('DOMContentLoaded', () => {
  [initHeader, initZonasMenu, initStickyCta, initMobileNav, initScrollAnimations, initWhatsApp, initCallButtons,
   initFAQ, initCarousel, initCookies, initTracking, initPriceTabs, initForm, deobfuscateEmails,
   protectImages, injectLocalBusinessSchema, injectFAQSchema, animateCounters, detectZoneFromURL,
   renderDynPrices].forEach(fn => {
    try { fn(); } catch (e) { console.error('[Zervitecnics]', fn.name, e); }
  });
});
// Aparte: si otra función de arriba falla, el carrusel sigue funcionando.
document.addEventListener('DOMContentLoaded', () => { try { initReviewMarquee(); } catch (e) { console.error(e); } });

/* ════════════════════════════════════════════════
   PRECIOS DINÁMICOS — Anti-scraping
   Modificar aquí para cambiar precios en toda la web
   NUNCA poner precios en el HTML
════════════════════════════════════════════════ */
const PRECIOS_WEB = {
  'pack-eco':     { label: 'Desde 660 €',   suffix: '+IVA', valor: 660  },
  'pack-medio':   { label: 'Desde 1.074 €', suffix: '+IVA', valor: 1074 },
  'pack-premium': { label: 'Desde 1.404 €', suffix: '+IVA', valor: 1404 },
  'multi-2x1':    { label: 'Desde 1.487 €', suffix: '+IVA', valor: 1487 },
  'multi-3x1':    { label: 'Consultar disponibilidad', valor: null },
  /* Instalación personalizada — 3 tramos por capacidad */
  'inst-hasta-4000':      { label: 'Desde 350 €', valor: 350 },
  'inst-4000-5000':       { label: 'Desde 450 €', valor: 450 },
  'inst-5000-6500':       { label: 'Desde 580 €', valor: 580 },
  'metro-hasta-4000':     { label: '55 €/m',      valor: 55  },
  'metro-4000-5000':      { label: '65 €/m',      valor: 65  },
  'metro-5000-6500':      { label: '80 €/m',      valor: 80  },
  'pared-dura-30cm':      { label: '+80 €',       valor: 80  },
  'pared-dura-extra-5cm': { label: '+20 €',       valor: 20  },
  /* Mantenimiento */
  'mant-preventivo':     { label: '70 €',  suffix: '+IVA', valor: 70  },
  'mant-correctivo':     { label: '130 €', suffix: '+IVA', valor: 130 },
  'mant-diagnostico':    { label: '70 €',  suffix: '+IVA', valor: 70  },
  'mant-limpieza-diag':  { label: '70 €',  suffix: '+IVA', valor: 70  },
};

function renderDynPrices() {
  document.querySelectorAll('[data-price]').forEach(el => {
    const key = el.dataset.price;
    const p = PRECIOS_WEB[key];
    if (!p) return;
    el.innerHTML = p.suffix
      ? `${p.label} <span class="iva-suffix">${p.suffix}</span>`
      : p.label;
    el.style.fontWeight = '700';
    el.style.color = 'var(--green, #00C896)';
  });
}


/* ════════════════════════════════════════════════
   CARRUSEL DE RESEÑAS — bucle infinito y lento
   Repite las tarjetas hasta cubrir dos anchos de pantalla y añade una copia
   completa, para que el desplazamiento de -50% (CSS) enlace sin saltos.
════════════════════════════════════════════════ */
// Se mueve siempre (también con «Reducir movimiento» del iPhone): es lento y sin interacción.
function initReviewMarquee() {
  document.querySelectorAll('.rev-marquee .rev-track').forEach(track => {
    const items = Array.from(track.children);
    if (!items.length) return;
    const clone = li => { const c = li.cloneNode(true); c.setAttribute('aria-hidden', 'true'); track.appendChild(c); };
    const minWidth = track.parentElement.clientWidth * 2;
    for (let i = 0; i < 20 && track.scrollWidth < minWidth; i++) items.forEach(clone);
    Array.from(track.children).forEach(clone);
    track.classList.add('is-ready');
    // Movimiento continuo con requestAnimationFrame: al llegar a la 2.ª mitad se resta un ciclo
    // exacto en el mismo fotograma, sin reiniciar ninguna animación CSS (lo que parpadeaba en iPhone).
    const half = track.children.length / 2;
    const pxPerSecond = 30;
    let shift = 0, x = 0, last = null;
    const measure = () => { shift = track.children[half].offsetLeft - track.children[0].offsetLeft; };
    measure();
    let t; window.addEventListener('resize', () => { clearTimeout(t); t = setTimeout(measure, 200); });
    const frame = ts => {
      if (shift <= 0) measure();
      if (last !== null && shift > 0) {
        x -= pxPerSecond * Math.min(ts - last, 100) / 1000;
        if (x <= -shift) x += shift;
        track.style.transform = `translate3d(${x.toFixed(2)}px, 0, 0)`;
      }
      last = ts;
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
}
