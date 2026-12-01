// NOTIFICACIONES — historial centralizado de avisos: tanto confirmaciones de acciones
// ("Escenario guardado ✓") como alertas de datos ("38 bloques sin curva registrada"), en un
// solo lugar (la campana junto al logo) que no depende de en qué página estés ni de que
// alcances a leer el toast antes de que desaparezca a los 2 segundos.
//
// Depende de globals ya definidos en app.js: $, formatDateTime.
//
// showToast(text, type = 'info') reemplaza a la función que antes vivía en app.js: sigue
// mostrando el toast de siempre, y además la deja guardada acá — así ningún llamado
// existente (escenario.js, app.js) tuvo que cambiar. `type` es 'ok' | 'warn' | 'err' | 'info'.

// Todo texto que viene de un archivo o de lo que escribe la persona (nombres de escenarios, de archivos,
// de variedades...) y se arma dentro de HTML debe pasar por aquí: un nombre como <img onerror=...>
// ejecutaba código al importar un escenario ajeno.
const escapeHtml = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );

// Descarga un Blob como archivo (CSV, JSON y libros de Excel pasan todos por aquí).
function downloadBlob(name, blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

const NOTIFICATIONS = [];
const NOTIFICATIONS_MAX = 60;
let _notifUnread = 0;

const NOTIF_ICON = { ok: "✓", warn: "!", err: "✕", info: "i" };

function showToast(text, type = "info") {
  const el = $("toast");
  if (el) {
    el.textContent = text;
    el.classList.add("show");
    setTimeout(() => el.classList.remove("show"), 1800);
  }

  NOTIFICATIONS.unshift({ type, message: text, time: Date.now() });
  if (NOTIFICATIONS.length > NOTIFICATIONS_MAX)
    NOTIFICATIONS.length = NOTIFICATIONS_MAX;
  _notifUnread++;
  renderNotifications();
}

function renderNotifications() {
  const badge = $("notifBadge");
  if (badge) {
    badge.textContent = _notifUnread > 9 ? "9+" : String(_notifUnread);
    badge.style.display = _notifUnread ? "" : "none";
  }
  const list = $("notifList");
  if (!list) return;
  list.innerHTML = NOTIFICATIONS.length
    ? NOTIFICATIONS.map(
        (n) => `
        <div class="notif-item notif-${n.type}">
          <span class="notif-icon">${NOTIF_ICON[n.type] || "i"}</span>
          <div class="notif-body">
            <div>${escapeHtml(n.message)}</div>
            <small>${formatDateTime(n.time)}</small>
          </div>
        </div>
      `,
      ).join("")
    : '<div class="notif-empty">Sin notificaciones todavía.</div>';
}

function initNotifications() {
  renderNotifications();

  $("notifBell")?.addEventListener("click", (e) => {
    e.stopPropagation();
    const bell = $("notifBell");
    const panel = $("notifPanel");
    if (!panel) return;
    const wasOpen = !panel.hidden;
    if (wasOpen) {
      panel.hidden = true;
      return;
    }
    // position:fixed calculado a mano (no CSS absoluto): cualquier contenedor padre con
    // overflow recortado (el sidebar, el topbar) cortaría un panel posicionado relativo a él.
    const rect = bell.getBoundingClientRect();
    const panelWidth = 290;
    // La campana vive en la esquina superior derecha de la pantalla — anclar el panel por su
    // lado izquierdo (como en un menú desplegable normal) haría que se salga por la derecha,
    // así que se ancla por la derecha en vez de por la izquierda cuando no cabe.
    panel.style.top = rect.bottom + 8 + "px";
    if (rect.right - panelWidth < 8) {
      panel.style.left = Math.max(8, rect.left) + "px";
      panel.style.right = "auto";
    } else {
      panel.style.left = "auto";
      panel.style.right = window.innerWidth - rect.right + "px";
    }
    panel.hidden = false;
    _notifUnread = 0;
    renderNotifications();
  });

  document.addEventListener("click", (e) => {
    if (e.target.closest("#notifPanel") || e.target.closest("#notifBell"))
      return;
    const panel = $("notifPanel");
    if (panel) panel.hidden = true;
  });

  $("notifClear")?.addEventListener("click", (e) => {
    e.stopPropagation();
    NOTIFICATIONS.length = 0;
    _notifUnread = 0;
    renderNotifications();
  });
}
