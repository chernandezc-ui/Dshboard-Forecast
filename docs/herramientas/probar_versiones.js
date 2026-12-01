// Prueba de las versiones de la base: el panel «Versiones» de «Carga de Datos», la curva de comparación del gráfico semanal y la ventana de diferencias.
// Se corre en la consola de la página, abierta en un servidor de PRUEBA con una copia de la base (nunca el de la persona):
//   python_portable\python.exe servidor.py --datos <copia>.db --puerto 8799 --sin-navegador --sin-carga
// Crea una versión con nombre, la compara, abre las diferencias y la elimina: deja todo como estaba.
// Uso: probarVersiones()   → un texto con lo comprobado, o lanza «FALLA: …»
async function probarVersiones() {
  const falla = (m) => {
    throw new Error("FALLA: " + m);
  };
  const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
  const hasta = async (cond, que, ms = 10000) => {
    for (let t = 0; t < ms; t += 200) {
      if (cond()) return;
      await esperar(200);
    }
    falla("no pasó a tiempo: " + que);
  };
  if (typeof Versiones === "undefined") falla("no está cargado versionesBD.js");
  if (Versiones.estado().estado !== "ok")
    falla("el panel no está disponible (¿hay servidor? estado: " + Versiones.estado().estado + ")");
  const confirmOriginal = window.confirm;
  window.confirm = () => true; // las confirmaciones de restaurar y eliminar
  const nombre = "Prueba automática " + Date.now();
  const filaDe = () =>
    [...document.querySelectorAll("#versionesLista li")].find((li) => li.textContent.includes(nombre));
  const series = () =>
    echarts.getInstanceByDom(document.getElementById("mainChart")).getOption().series;
  try {
    document.getElementById("openDataDrawer").click();
    const antes = Versiones.estado().lista.length;
    // 1. guardar una versión con nombre desde el panel
    document.getElementById("versionNombre").value = nombre;
    document.getElementById("versionGuardar").click();
    await hasta(() => filaDe(), "la versión guardada no aparece en la lista");
    if (Versiones.estado().lista.length !== antes + 1) falla("la lista no creció en una");
    // 2. comparar: la curva punteada aparece en el gráfico semanal (con una sola campaña a la vista)
    filaDe().querySelector('[data-acc="comparar"]').click();
    await hasta(() => Versiones.estado().comparando, "no se armó la comparación");
    await hasta(
      () => series().some((s) => s.name.startsWith("Versión «" + nombre)),
      "la curva de la versión no está en el gráfico (¿hay una sola campaña a la vista?)",
    );
    const curva = series().find((s) => s.name.startsWith("Versión «"));
    const otra = series().find((s) => !s.name.startsWith("Versión «") && Array.isArray(s.data) && s.data.length);
    if (!otra || curva.data.length !== otra.data.length)
      falla("la curva de la versión no trae las mismas semanas que el resto del gráfico");
    // 3. quitar la curva
    filaDe().querySelector('[data-acc="comparar"]').click();
    await hasta(() => !series().some((s) => s.name.startsWith("Versión «")), "la curva sigue después de «Quitar curva»");
    // 4. ver diferencias: una versión igual a lo actual no trae filas, pero sí el resumen por campaña
    filaDe().querySelector('[data-acc="dif"]').click();
    await hasta(() => !document.getElementById("versionesDifModal").hidden, "no se abrió la ventana de diferencias");
    if (!document.querySelector("#vdResumen tbody tr")) falla("el resumen por campaña está vacío");
    document.getElementById("vdCerrar").click();
    if (!document.getElementById("versionesDifModal").hidden) falla("la ventana de diferencias no se cerró");
    // 5. eliminar
    filaDe().querySelector('[data-acc="eliminar"]').click();
    await hasta(() => !filaDe(), "la versión no se eliminó");
    if (Versiones.estado().lista.length !== antes) falla("la lista no volvió a su tamaño");
  } finally {
    window.confirm = confirmOriginal;
    // si la prueba se cortó a medias, no deja la versión de prueba guardada
    const sobra = (await (await fetch("/api/versiones")).json()).versiones.find((v) => v.nombre === nombre);
    if (sobra)
      await fetch("/api/versiones/" + encodeURIComponent(sobra.id), {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
  }
  return "versiones: guardar, comparar (curva con las mismas semanas del gráfico), quitar la curva, diferencias y eliminar, bien";
}
