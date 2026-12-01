# Guía del Proyecto y Flujo Frontend (Dashboard Presupuesto Arándano)

## Stack Real del Proyecto
- **Frontend:** Vanilla JS (ES clásico/modular sin bundler), HTML5 (`index.html`, `mapa.html`), CSS (`styles.css`), **ECharts** (`echarts.min.js`), **Tabulator** (`tabulator.min.js`), **Leaflet** (`leaflet.js`).
- **Backend local:** Python (`servidor.py`, SQLite/datos en `datos/`).
- **Servidor de desarrollo / verificación visual:**
  ```powershell
  python servidor.py --sin-navegador --puerto 8791
  ```
  URL local: `http://localhost:8791` (ver `.claude/launch.json`).
- **Restricción de stack:** Este proyecto **NO** usa React, Next.js, Tailwind ni `package.json`. No introducir `react`, `shadcn/ui` ni `@react-three/fiber` aquí; reservar esas librerías para proyectos React/Tailwind.

## Flujo Obligatorio de 7 Etapas para Cambios de UI / Frontend
Activar la skill global **`frontend-excellence-workflow`** (ubicada en `~/.agents/skills/frontend-excellence-workflow/SKILL.md`):

1. **01 · Diseño inteligente:** Usar `impeccable` + `ui-ux-pro-max` (`scripts/search.py --domain ux|chart|color|typography`). Respetar el sistema visual del dashboard y evitar cambios genéricos.
2. **02 · Generación de interfaces:** Aplicar `frontend-ui-engineering`, reutilizando clases/variables de `styles.css` y patrones de ECharts/Tabulator/Leaflet. Microinteracciones con `emil-design-eng` y `animate` (`prefers-reduced-motion`).
3. **03 · Arquitectura frontend:** Mantener separadas la capa de datos (`*BD.js`, `*.py`) y la capa de vista (`app.js`, `escenario.js`, `gantt*.js`, `historico*.js`, `wishlist.js`). Evitar duplicación con `code-simplification`.
4. **04 · Optimización:** Aplicar `performance-optimization`, `animation-performance` y, con Chrome DevTools MCP, `debug-optimize-lcp` / `memory-leak-debugging` (evitar layout thrashing, redibujados innecesarios de ECharts/Tabulator y fugas de memoria).
5. **05 · Control de calidad:** Revisar con `web-design-guidelines`, `accessibility-engineering`, `a11y-debugging` y `code-review-and-quality` (contraste >= 4.5:1, foco visible, `tabular-nums` en tablas y KPIs).
6. **06 · Pruebas visuales:** Levantar `http://localhost:8791`, abrir en navegador real (`chrome-devtools` + `browser-testing-with-devtools`, `browser` subagent, `playwright-cli` o `browser-use`), comparar antes/después en `375px`, `768px`, `1024px` y `1440px`, y verificar **0 errores de consola y red**.
7. **07 · Autocorrección:** Si aparece cualquier fallo visual o de consola, aplicar `sp-systematic-debugging` → corregir causa raíz → re-capturar y confirmar con `sp-verification-before-completion`.

## Reglas de Comunicación
- Responder en español e indicar qué skills se usaron en la tarea.
- No dar ningún cambio visual por bueno sin haberlo verificado en el navegador real.
