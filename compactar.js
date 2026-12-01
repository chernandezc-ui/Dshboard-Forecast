// COMPACTAR — interruptor «Comprimir» reutilizable: hace que una vista de filas (Gantt, tablas largas) se encoja hasta caber en pantalla, sin barra de
// desplazamiento de filas. Es independiente: no conoce el Gantt. Cada vista le dice dónde poner el interruptor y cuántas filas tiene; ella decide cuánto
// mide cada fila.
//
// APAGARLO: quitar la línea <script src="compactar.js"> de index.html (el Gantt comprueba que exista y sigue como siempre), o poner ACTIVO = false aquí.
//
// USARLO EN OTRA VISTA:
//   Compactar.interruptor({ id: 'mi-vista', junto: elemento, alCambiar: () => repintar() });   // crea el interruptor (recuerda su estado en este navegador)
//   const h = Compactar.fila({ id: 'mi-vista', el: contenedorDeLasFilas, cont: '#panelConScroll', n: totalDeFilas, fijo: pxQueNoSonFilas, min: 13, max: 24 });
//   → h = alto en px de cada fila con el interruptor encendido, o null si está apagado (usa tu alto de siempre y muestra todas las filas).
const Compactar = (() => {
  const ACTIVO = true;
  const KEY = "acp_dashboard_compactar_v1";
  const leer = () => {
    try {
      return JSON.parse(localStorage.getItem(KEY) || "{}") || {};
    } catch (_) {
      return {};
    }
  };
  const on = (id) => ACTIVO && !!leer()[id];

  function interruptor({
    id,
    junto,
    texto = "Comprimir",
    ayuda = "",
    alCambiar,
  }) {
    if (!ACTIVO || !junto || document.querySelector(`[data-compactar="${id}"]`))
      return;
    const lab = document.createElement("label");
    lab.className = "g-toggle";
    lab.dataset.compactar = id;
    lab.title = ayuda;
    const chk = document.createElement("input");
    chk.type = "checkbox";
    chk.checked = on(id);
    const span = document.createElement("span");
    span.textContent = texto;
    lab.append(chk, span);
    chk.addEventListener("change", () => {
      try {
        localStorage.setItem(
          KEY,
          JSON.stringify({ ...leer(), [id]: chk.checked }),
        );
      } catch (_) {
        /* sin almacenamiento: vale solo hasta recargar */
      }
      if (alCambiar) alCambiar(chk.checked);
    });
    junto.after(lab);
  }

  // Alto de cada fila para que las `n` filas quepan en lo que se ve del contenedor `cont` (un selector; el primero que de verdad desplaza) con la página arriba, o en la
  // ventana si no hay ninguno: nunca menos de `min` (legible) ni más de `max` (el alto normal). `fijo` = lo que mide la vista además de las filas (encabezado, márgenes).
  // Si no cabe sin desplazar, quien llama debe bajar el contenedor hasta la vista al encender.
  function fila({ id, el, cont, n, fijo, min, max }) {
    if (!on(id) || !el || !n) return null;
    let c = el.parentElement;
    while (
      c &&
      !(
        cont &&
        c.matches(cont) &&
        /auto|scroll/.test(getComputedStyle(c).overflowY)
      )
    )
      c = c.parentElement;
    const arriba = c ? c.getBoundingClientRect().top + window.scrollY : 90; // lo que hay sobre el contenedor (o la barra de arriba) con la página sin desplazar
    const caja = Math.min(
      c ? c.clientHeight : Infinity,
      window.innerHeight - arriba - 8,
    );
    const cabe = (alto) => Math.floor((alto - fijo) / n);
    const encima = c
      ? el.getBoundingClientRect().top -
        c.getBoundingClientRect().top +
        c.scrollTop
      : 0; // lo que hay sobre la vista dentro del contenedor
    const sinMover = cabe(caja - encima); // primero sin desplazar el contenedor; si así quedaría menos de `min`, con todo el alto del contenedor
    return Math.max(
      min,
      Math.min(max, sinMover >= min ? sinMover : cabe(caja)),
    );
  }

  return { on, interruptor, fila };
})();
