/* Monta tu baño: abre el visor al pulsar (así la página carga rápido y se puede bajar con el dedo) y avisa a la medición. */
(function () {
  'use strict';
  var caja = document.getElementById('visor'), boton = document.getElementById('empezar'), marco = null;
  if (!caja || !boton) return;
  function medir(nombre) { (window.dataLayer = window.dataLayer || []).push({ event: nombre, page: location.pathname, source: 'monta-tu-bano' }); }
  function abrir() {
    if (marco) return;
    var q = new URLSearchParams({ tel: '34625215983', marca: 'Zervitecnics', color: '00C896', web: 'https://zervitecnics.es/monta-tu-bano/', ref: 'monta-tu-bano' });
    marco = document.createElement('iframe');
    marco.title = 'Monta tu baño en 3D';
    marco.allow = 'fullscreen; clipboard-write; web-share';
    marco.src = 'visor/demo/index.html?' + q + location.hash;
    marco.addEventListener('load', function () { boton.remove(); marco.focus(); });
    boton.textContent = 'Abriendo…'; boton.disabled = true;
    caja.appendChild(marco); caja.appendChild(boton);
    caja.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    medir('bano_abrir');
  }
  boton.addEventListener('click', abrir);
  if (/^#(.*&)?[dpsmgl]=/.test(location.hash)) abrir(); // enlace con un baño ya montado
  window.addEventListener('message', function (e) {
    if (e.origin !== location.origin || !marco || e.source !== marco.contentWindow) return;
    if (e.data && e.data.mirender === 'demo' && e.data.pedir) medir('whatsapp_click');
  });
})();
