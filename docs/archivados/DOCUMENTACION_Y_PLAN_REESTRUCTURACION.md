# PLAN DE REESTRUCTURACIÓN Y DOCUMENTACIÓN TÉCNICA LÍNEA A LÍNEA

> **Documento histórico (23/09/2026):** los números de línea y el reparto de archivos ya no coinciden con el código actual (hay archivos nuevos). Mapa actual: `INDICE_DOCUMENTACION.md`.
## Dashboard de Presupuesto de Arándano — Evergreen V6 (`app.js`)

**Versión del Documento:** 1.0  
**Fecha de Análisis:** Septiembre 2026  
**Archivo Base:** `app.js` (2,925 líneas, 113 funciones, ~120 KB)  
**Objetivo:** Guía integral de arquitectura, plan de separación modular sin regresiones, política de depuración de comentarios y mapeo exhaustivo línea a línea de todo el código existente.<>

---

## ÍNDICE GENERAL

1. [Diagnóstico de la Arquitectura Actual](#1-diagnóstico-de-la-arquitectura-actual)
2. [Plan de Reestructuración Modular (Qué separar y cómo hacerlo sin romper nada)](#2-plan-de-reestructuración-modular)
   - [2.1 Estrategias de Ejecución: `file:///` vs Servidor Local](#21-estrategias-de-ejecución-file-vs-servidor-local)
   - [2.2 Estructura de Directorios Recomendada](#22-estructura-de-directorios-recomendada)
   - [2.3 Grafo de Dependencias entre Módulos](#23-grafo-de-dependencias-entre-módulos)
   - [2.4 Hoja de Ruta de Migración por Fases (Cero Regresiones)](#24-hoja-de-ruta-de-migración-por-fases-cero-regresiones)
3. [Política de Limpieza y Depuración de Comentarios](#3-política-de-limpieza-y-depuración-de-comentarios)
   - [3.1 Comentarios a Eliminar](#31-comentarios-a-eliminar)
   - [3.2 Comentarios a Preservar y Convertir a JSDoc](#32-comentarios-a-preservar-y-convertir-a-jsdoc)
4. [Documentación Exhaustiva y Mapeo Línea a Línea (L1 a L2925)](#4-documentación-exhaustiva-y-mapeo-línea-a-línea-l1-a-l2925)
   - [Sección 1: Calendario Base y Estado de Datos (L1 – L39)](#sección-1-calendario-base-y-estado-de-datos-l1--l39)
   - [Sección 2: Estado Global de la Aplicación (L40 – L53)](#sección-2-estado-global-de-la-aplicación-l40--l53)
   - [Sección 3: Utilidades y Helpers de Formato (L54 – L154)](#sección-3-utilidades-y-helpers-de-formato-l54--l154)
   - [Sección 3B: Motor de Gráficos ECharts Factory (L155 – L363)](#sección-3b-motor-de-gráficos-echarts-factory-l155--l363)
   - [Sección 4: Motor de Cálculo Agronómico y Curvas Reales (L364 – L524)](#sección-4-motor-de-cálculo-agronómico-y-curvas-reales-l364--l524)
   - [Sección 5: Módulo de Simulador de Escenarios (L525 – L774)](#sección-5-módulo-de-simulador-de-escenarios-l525--l774)
   - [Sección 5B: Drawer "Ajustar por Módulo y Variedad" (L775 – L966)](#sección-5b-drawer-ajustar-por-módulo-y-variedad-l775--l966)
   - [Sección 5C: Editor de Ajustes — Tabla Completa Tabulator (L967 – L1129)](#sección-5c-editor-de-ajustes--tabla-completa-tabulator-l967--l1129)
   - [Sección 6: Módulo de Curvas de Producción (L1130 – L1302)](#sección-6-módulo-de-curvas-de-producción-l1130--l1302)
   - [Sección 7: Módulo de Histórico y Productividad (L1303 – L1827)](#sección-7-módulo-de-histórico-y-productividad-l1303--l1827)
   - [Sección 8: Descompresor y Parser OpenXML/Excel sin Librerías (L1828 – L2423)](#sección-8-descompresor-y-parser-openxmlexcel-sin-librerías-l1828--l2423)
   - [Sección 9: Persistencia en LocalStorage (L2424 – L2488)](#sección-9-persistencia-en-localstorage-l2424--l2488)
   - [Sección 10: Manejadores de Eventos del DOM (L2489 – L2884)](#sección-10-manejadores-de-eventos-del-dom-l2489--l2884)
   - [Sección 11: Inicialización y Bootstrap (L2885 – L2925)](#sección-11-inicialización-y-bootstrap-l2885--l2925)
5. [Resumen y Recomendaciones Finales](#5-resumen-y-recomendaciones-finales)

---

## 1. DIAGNÓSTICO DE LA ARQUITECTURA ACTUAL

Actualmente, `app.js` es un único archivo monolítico de **2,925 líneas** que agrupa:
1. **Modelos de datos y estado reactivo** (`state`, `DATA`, `CURVE_TABLE`, `PODA_META`).
2. **Parsers binarios y XML** (unzip de ZIP/OpenXML en streaming con `DecompressionStream`, parsing de `sharedStrings.xml` y hojas de Excel sin librerías de terceros).
3. **Motores matemáticos y agronómicos** (cálculo de inicio de cosecha, curva circular de 52 semanas, heurística de 3 niveles para estimación de $kg/planta$, normalización de curvas).
4. **Capa de visualización** (fábrica reutilizable de Apache ECharts, integración profunda con Tabulator, generación dinámica de SVGs sparklines y tablas con gradientes de calor).
5. **Persistencia** (`localStorage`) y manejadores de eventos del DOM (filtros, sliders con limitación de frecuencia, modales tipo drawer, switches y tabs).

### Desafíos del Código Monolítico
* **Alta fricción de mantenimiento:** Localizar una función requiere recorrer cientos de líneas. Un cambio en una función utilitaria puede afectar accidentalmente el comportamiento de otra sección no relacionada.
* **Comentarios con caracteres corruptos:** Debido a transferencias previas de codificación (ANSI/CP1252 a UTF-8), palabras con tildes quedaron grabadas con signos extraños (ej. `arǭndano`, `fǭbrica`, `campaa`, `ao`, `nǧmero`).
* **Acoplamiento de dependencias:** El motor de cálculo agronómico (`curveForRow`) y el parser de Excel están mezclados con llamadas directas al DOM (`$('id')`).

---

## 2. PLAN DE REESTRUCTURACIÓN MODULAR

### 2.1 Estrategias de Ejecución: `file:///` vs Servidor Local

Antes de separar el archivo, debemos considerar **cómo abren los usuarios el dashboard**:

| Estrategia | Cómo se ejecuta | Ventajas | Desventajas | Recomendación |
| :--- | :--- | :--- | :--- | :--- |
| **Opción A: Namespace Global Modular (`window.ACP`)** | Doble clic directo sobre `index.html` (`file:///`) o cualquier servidor web. | **100% compatible sin necesidad de servidores.** Nunca arroja errores de CORS ni políticas de origen `null`. No requiere Node.js ni bundler. | Las funciones comparten el objeto global `window.ACP`. | **Recomendada si el usuario abre el HTML directamente en carpetas compartidas o sin servidor local.** |
| **Opción B: ES6 Modules (`import` / `export`)** | Requiere un servidor local (VS Code Live Server, `python -m http.server`, `npx serve`). | Estándar de la industria, imports explícitos, árboles de dependencia limpios sin variables globales. | **No funciona con doble clic directo (`file:///`)** debido a bloqueos de seguridad de módulos en navegadores modernos (CORS). | **Recomendada si el proyecto se sirve mediante un entorno web o intranet.** |
| **Opción C: Bundler Moderno (Vite)** | Comando `npm run dev` / `npm run build`. Genera un bundle optimizado `dist/`. | Hot Module Replacement (HMR), minificación, validación TypeScript opcional, compatibilidad con cualquier despliegue. | Requiere instalación de Node.js. | Excelente para mediano/largo plazo si el equipo desea pipeline formal. |

> [!TIP]
> **Estrategia Híbrida Recomendada:** Organizar el código en módulos ES6 limpios o en submódulos encapsulados bajo el namespace `window.ACP = window.ACP || {}`. De esta forma, si el dashboard se migra a Vite en el futuro, los archivos ya tienen fronteras de responsabilidad 1:1.

---

### 2.2 Estructura de Directorios Recomendada

Proponemos dividir las 2,925 líneas en **13 archivos especializados** dentro de una carpeta `js/`:

```
Dashboard_Presupuesto_Arandano_Evergreen_V6_EDITABLE/
│
├── index.html                           # Estructura principal
├── styles.css                           # Estilos CSS
├── tabulator.min.css / tabulator.min.js # Dependencia de grilla
├── echarts.min.js                       # Dependencia de gráficos
│
├── js/
│   ├── config/
│   │   ├── constants.js                 # Paletas, meses, presets de escenarios (L11-25, L162-167)
│   │   └── state.js                     # Estado global reactivo 'state' y datasets (L26-53)
│   │
│   ├── utils/
│   │   ├── dom.js                       # Selector $, toast, cajones/drawers (L57, L112-118, L2800-2810)
│   │   ├── formatters.js                # fmt, f1, num, norm, clean, dates (L59-96, L120-124)
│   │   └── export.js                    # Descargas CSV y generación de blobs (L142-149, L2619-2640)
│   │
│   ├── parsers/
│   │   ├── zipDeflate.js                # Descompresión ZIP nativa sin librerías (L1831-1875)
│   │   ├── excelXmlParser.js            # Parser XML OpenXML, celdas, sharedStrings (L1876-2025)
│   │   └── budgetExcelReader.js         # Lectura de hojas Programación, Tiempos, Curvas (L2026-2423)
│   │
│   ├── storage/
│   │   └── localStorageManager.js       # Persistencia en navegador, stats y cache (L2424-2488)
│   │
│   ├── charts/
│   │   └── chartEngine.js               # Fábrica ECharts, resize, tooltips delta, zoom (L155-363)
│   │
│   ├── agronomic/
│   │   ├── agronomicFormulas.js         # Semanas relativas, inicio de cosecha, podas (L364-443)
│   │   └── simulationEngine.js          # curveForRow, agregación 52 semanas, sliders (L444-524, L573-594)
│   │
│   ├── modules/
│   │   ├── scenariosModule.js           # Simulador de escenarios, KPIs, series comparativas (L525-774)
│   │   ├── modVarDrawer.js              # Heurística 3 niveles, drawer de ajustes por módulo (L775-966)
│   │   ├── editGridTabulator.js         # Grilla Tabulator, editores numéricos, overrides (L967-1129)
│   │   ├── curvesModule.js              # Catálogo de curvas, previsualización, explorer (L1130-1302)
│   │   └── historyProductivityModule.js # Matriz productividad, heatmap, sparklines, donut (L1303-1827)
│   │
│   ├── events/
│   │   └── eventListeners.js            # Registro de clicks, inputs, switches, tabs (L2489-2884)
│   │
│   └── main.js                          # Bootstrap, restauración de caché y primer render (L2885-2925)
```

---

### 2.3 Grafo de Dependencias entre Módulos

El siguiente diagrama detalla qué módulo consume a quién, garantizando que **no existan dependencias circulares**:

```mermaid
graph TD
    Constants[constants.js] --> State[state.js]
    Formatters[formatters.js & dom.js] --> State
    
    Parsers[parsers/zip & excel] --> Storage[localStorageManager.js]
    Storage --> State
    
    Formatters --> Agronomic[agronomicFormulas.js]
    Constants --> Agronomic
    Agronomic --> SimEngine[simulationEngine.js]
    
    ChartEngine[chartEngine.js] --> Scenarios[scenariosModule.js]
    SimEngine --> Scenarios
    State --> Scenarios
    
    State --> ModVar[modVarDrawer.js]
    State --> EditGrid[editGridTabulator.js]
    ChartEngine --> CurvesMod[curvesModule.js]
    
    ChartEngine --> HistoryMod[historyProductivityModule.js]
    Formatters --> HistoryMod
    State --> HistoryMod
    
    Scenarios --> Events[eventListeners.js]
    ModVar --> Events
    EditGrid --> Events
    CurvesMod --> Events
    HistoryMod --> Events
    Parsers --> Events
    
    Events --> Main[main.js]
```

---

### 2.4 Hoja de Ruta de Migración por Fases (Cero Regresiones)

Para reestructurar el sistema sin introducir errores en producción, se ejecuta en 5 fases controladas:

```mermaid
flowchart LR
    Fase1["Fase 1\nLógica Pura\n(Parsers y Helpers)"] --> Fase2["Fase 2\nMotor Agronómico\ny ECharts"]
    Fase2 --> Fase3["Fase 3\nComponentes de UI\ny Grillas"]
    Fase3 --> Fase4["Fase 4\nEventos y Rutas\nde Pestañas"]
    Fase4 --> Fase5["Fase 5\nValidación Matemática\nvs Fuente de Verdad"]
```

1. **Fase 1 — Extracción de Lógica Pura (Sin impacto en DOM):**
   - Extraer `zipDeflate.js`, `excelXmlParser.js` y `formatters.js`.
   - Estas funciones no tocan el DOM ni dependen de variables globales mutables. Son funciones matemáticas y de strings 100% testeables en aislamiento.
2. **Fase 2 — Extracción del Motor Agronómico y Fábrica de Gráficos:**
   - Extraer `agronomicFormulas.js`, `simulationEngine.js` y `chartEngine.js`.
   - Verificar que `calcularInicioCosecha`, `curvaReal` y `curveForRow` generen exactamente los mismos 52 valores semanales.
3. **Fase 3 — Extracción de Módulos Visuales:**
   - Separar los módulos por pestañas: `historyProductivityModule.js`, `curvesModule.js`, `modVarDrawer.js`, `editGridTabulator.js`.
4. **Fase 4 — Orquestación de Eventos y Pestañas:**
   - Consolidar los listeners en `eventListeners.js` y la secuencia de arranque en `main.js`.
5. **Fase 5 — Verificación Cruzada:**
   - Comparar el resultado de la importación del Excel de Presupuesto contra los **25,443,665.98 kg** estipulados en `FUENTE_DE_VERDAD_EXCEL_PRESUPUESTO.md`.

---

## 3. POLÍTICA DE LIMPIEZA Y DEPURACIÓN DE COMENTARIOS

En el código original existen más de 250 líneas de comentarios. Para mantener una base de código limpia y legible, aplicamos la siguiente política:

### 3.1 Comentarios a Eliminar

1. **Comentarios con codificación corrupta (Mojibake):**
   - *Ejemplo en L4-7:* `// Sin datos de fǭbrica: el dashboard arranca vaco y solo muestra lo que el usuario sube... a quǸ mes calendario cae cada semana...`
   - *Acción:* Corregir la ortografía y redacción o remover si es redundante.
2. **Comentarios de historial/changelog obsoletos en medio del código:**
   - *Ejemplo en L126-128:* `// Refleja el estado real de la sesión en el sidebar (antes eran textos fijos en el HTML que nunca cambiaban aunque compararas otro escenario...)`
   - *Ejemplo en L2842:* `// (antes iban apiladas una debajo de la otra, obligando a mucho scroll).`
   - *Acción:* Eliminar la mención a versiones antiguas. El código actual debe documentar lo que **hace hoy**, no lo que fallaba hace 5 versiones.
3. **Comentarios redundantes / obvios:**
   - Comentarios que explican sintaxis estándar de JavaScript como `// variable para guardar datos`.

### 3.2 Comentarios a Preservar y Convertir a JSDoc

Existen comentarios críticos que documentan **reglas de negocio agronómico** o **soluciones a comportamientos complejos del navegador**:

1. **Convención del Calendario Boreal (L12-14):**
   ```javascript
   /**
    * Convención de campaña de arándano en ACP:
    * La semana 1 de la campaña corresponde al mes de Abril (mes índice 3).
    * La poda ocurre a inicios del año calendario y el pico de cosecha a mitad de año.
    */
   const CAMPAIGN_START_MONTH = 3;
   ```
2. **Heurística de Rendimiento de 3 Niveles (L802-813):**
   * Documenta cómo se infiere el $kg/planta$ cuando un bloque no trae dato propio en una campaña futura (Nivel 1: Dato propio -> Nivel 2: Campaña previa mismo bloque -> Nivel 3: Promedio de variedad en otros módulos). **Debe preservarse estrictamente**.
3. **Peculiaridades de Renderizado DOM (`display:none` vs Canvas) (L2854-2858, L2875-2882):**
   * Documenta por qué un panel oculto inicializa ECharts y Tabulator con ancho 0 y por qué se utiliza `setTimeout(..., 0)` en lugar de `requestAnimationFrame` (ya que `rAF` se congela en pestañas en segundo plano). **Debe preservarse estrictamente**.

---

## 4. DOCUMENTACIÓN EXHAUSTIVA Y MAPEO LÍNEA A LÍNEA (L1 A L2925)

A continuación se detalla la totalidad de `app.js` bloque por bloque, explicando su función, sus responsabilidades y su nuevo destino modular.

---

### SECCIÓN 1: CALENDARIO BASE Y ESTADO DE DATOS (L1 – L39)
**Destino Modular:** `js/config/constants.js` y `js/config/state.js`

| Rango de Líneas | Identificador / Función | Tipo | Descripción y Responsabilidad Técnica |
| :--- | :--- | :--- | :--- |
| **L1 – L8** | Encabezado General | Comentario | Banner de la versión V6. Declara que el dashboard arranca vacío y no contiene datos duros de fábrica. |
| **L9 – L15** | `MONTH_NAMES_ES`, `CAMPAIGN_START_MONTH` | Constantes | Array de 12 meses (`['Ene', 'Feb', ...]`) y constante `3` que fija a Abril como el mes de inicio de la Campaña Agrícola (Semana 1). |
| **L16 – L25** | `buildCampaignCalendar()` | Función | Genera dos arrays de longitud 52: `weeks` (1 a 52) y `months` (el nombre abreviado del mes al que pertenece cada semana según la distribución anual). |
| **L26 – L30** | `emptyDataset()` | Función | Fábrica que crea un objeto dataset limpio `{ weeks, months, rows: [] }` para inicializar el estado antes de cargar archivos. |
| **L31 – L39** | `DATA`, `CURVE_TABLE`, `PODA_META`, `weeks`, `months`, `rows`, `lastDataSavedAt` | Variables raíz | Variables de estado globales que retienen el dataset activo, las curvas de referencia, los metadatos de poda y el timestamp de guardado. |

---

### SECCIÓN 2: ESTADO GLOBAL DE LA APLICACIÓN (L40 – L53)
**Destino Modular:** `js/config/state.js`

| Rango de Líneas | Identificador / Función | Tipo | Descripción y Responsabilidad Técnica |
| :--- | :--- | :--- | :--- |
| **L40 – L42** | Título de Sección 2 | Comentario | Separador del estado global de la aplicación. |
| **L43 – L53** | `const state = { ... }` | Objeto de Estado | Estado reactivo de la sesión de usuario: <br>• `activeScenario`: Escenario seleccionado (`'base'`).<br>• `activeCampaign`, `activeCompany`, `activeVariety`, `activeSector`: Filtros activos en los dropdowns.<br>• `compare`: Instancia de `Set()` que almacena los escenarios marcados para visualización comparativa simultánea.<br>• `overrides`: Diccionario clave-valor `rowKey(r) -> { targetPrune?, targetYield? }` con los ajustes manuales aplicados celda a celda.<br>• `customScenarios`: Array de escenarios guardados por el usuario. |

---

### SECCIÓN 3: UTILIDADES Y HELPERS DE FORMATO (L54 – L154)
**Destino Modular:** `js/utils/dom.js`, `js/utils/formatters.js`, `js/utils/export.js`

| Rango de Líneas | Identificador / Función | Tipo | Descripción y Responsabilidad Técnica |
| :--- | :--- | :--- | :--- |
| **L54 – L56** | Título de Sección 3 | Comentario | Separador de funciones auxiliares. |
| **L57 – L58** | `const $ = id => ...` | Helper DOM | Shorthand para `document.getElementById(id)`. Permite acceso conciso a elementos de la interfaz. |
| **L59 – L62** | `const fmt = n => ...` | Formateador | Formatea enteros con separador de miles bajo estándar de Perú (`es-PE`, sin decimales). Retorna `'-'` si es nulo. |
| **L63 – L66** | `const f1 = n => ...` | Formateador | Formatea números con exactamente 1 decimal (`es-PE`). Ideal para hectáreas, rendimientos ($t/ha$) y $kg/planta$. |
| **L68 – L75** | `norm(s)`, `clean(s)` | Sanitizadores | `norm`: Limpia espacios y nulos. `clean`: Remueve diacríticos, convierte a minúsculas y normaliza caracteres para comparaciones insensibles a tildes/espacios. |
| **L76 – L78** | `const uniq = a => ...` | Utilidad | Filtra duplicados, valores nulos y cadenas vacías de un array utilizando `Set`. |
| **L79 – L89** | `pick(obj, names)` | Helper Objeto | Busca una propiedad dentro de un objeto cotejándola contra una lista de nombres candidatos normalizados con `clean()`. Esencial para mapear columnas de Excel con variaciones ortográficas. |
| **L91 – L96** | `num(v)` | Parser Numérico | Extrae un valor numérico flotante limpio desde cualquier entrada (maneja porcentajes, comas decimales, cadenas con espacios). Retorna `0` ante valores no válidos. |
| **L98 – L100** | `rowKey(r)` | Generador Clave | Construye la clave primaria única de un bloque productivo combinando: `${r.empresa}\|${r.campaign}\|${r.module}\|${r.variety}\|${r.condicion}`. |
| **L102 – L110** | `fillSelect(id, vals, all)`| UI Helper | Puebla dinámicamente un elemento `<select>` con un listado de opciones, agregando una opción por defecto (ej. `'Todos'`) y preservando la selección previa si aún existe. |
| **L112 – L118** | `showToast(text)` | Notificación UI | Hace visible el contenedor flotante `#toast` con el mensaje indicado y lo oculta automáticamente tras 2,400 ms. |
| **L120 – L124** | `formatDateTime(ts)` | Formateador Fecha | Transforma una marca de tiempo en milisegundos al formato legible `DD/MM/YYYY HH:mm`. |
| **L125 – L141** | `refreshSidebarStatus()` | UI Sync | Actualiza los textos del panel lateral (Sidebar): nombre del escenario activo, conteo de escenarios comparados, campaña objetivo y timestamp de guardado. |
| **L142 – L150** | `downloadCSV(name, text)`| Exportador | Construye un archivo Blob de tipo `text/csv;charset=utf-8` y fuerza la descarga en el navegador mediante un elemento `<a>` temporal. |
| **L151 – L154** | `baseCurve(r)` | Accesor | Retorna el array de 52 valores correspondiente a la curva original de la fila `r` o un array vacío si no existe. |

---

### SECCIÓN 3B: MOTOR DE GRÁFICOS ECHARTS FACTORY (L155 – L363)
**Destino Modular:** `js/charts/chartEngine.js`

| Rango de Líneas | Identificador / Función | Tipo | Descripción y Responsabilidad Técnica |
| :--- | :--- | :--- | :--- |
| **L155 – L161** | Encabezado Motor ECharts | Comentario | Explica la arquitectura de persistencia de instancias de ECharts para evitar fugas de memoria y recreaciones innecesarias. |
| **L162 – L167** | `EVERGREEN_PALETTE`, `CAMPAIGN_PALETTE` | Constantes Color | Códigos hexadecimales curados para el tema visual Evergreen y paleta cromática armónica para las campañas. |
| **L168 – L174** | `campaignColorMap(campaigns)` | Función | Asigna un color fijo y determinista a cada campaña para que mantenga el mismo color tanto en el gráfico de Donut como en el de líneas temporales. |
| **L175 – L183** | `hexToRgba(hex, alpha)` | Conversor Color | Transforma cadenas `#RRGGBB` o `#RGB` a sintaxis `rgba(r, g, b, alpha)` para fondos translúcidos en gráficos de área. |
| **L184 – L186** | `CHART_INSTANCES`, `LINE_DASH` | Registro y Mapeo | Diccionario de instancias activas de ECharts indexadas por el ID del contenedor del DOM y diccionario de estilos de trazo (`dotted`, `dashed`, `solid`). |
| **L187 – L195** | `getChartInstance(id)` | Fábrica / Singleton | Obtiene la instancia existente de ECharts o la inicializa mediante `echarts.init()` con renderer SVG/Canvas. |
| **L196 – L202** | `resizeAllCharts()` | Handler Responsive | Recorre todas las instancias registradas y ejecuta `.resize()`. Crucial al alternar pestañas o redimensionar la ventana del navegador. |
| **L203 – L209** | `legendOptionFor(pos, small)` | Config Leyenda | Retorna el bloque de configuración para la leyenda de ECharts ajustando fuentes, iconos y alineación. |
| **L210 – L363** | `renderDynamicChart(id, config)` | **Motor Central ECharts** | **Fábrica general de gráficos**. Soporta líneas, barras y pie/donut. <br>• Gestiona el mensaje de estado vacío si no hay datos.<br>• Mantiene el zoom del usuario (`dataZoom`) entre re-renders sucesivos.<br>• Construye tooltips enriquecidos calculando deltas en tiempo real ($\Delta kg$ y $\Delta\%$) frente a la serie base (`deltaBase`).<br>• Coloca markPoint en el punto máximo de cosecha.<br>• Desactiva animaciones secundarias para evitar parpadeos al interactuar con sliders. |

---

### SECCIÓN 4: MOTOR DE CÁLCULO AGRONÓMICO Y CURVAS REALES (L364 – L524)
**Destino Modular:** `js/agronomic/agronomicFormulas.js` y `js/agronomic/simulationEngine.js`

| Rango de Líneas | Identificador / Función | Tipo | Descripción y Responsabilidad Técnica |
| :--- | :--- | :--- | :--- |
| **L364 – L366** | Título de Sección 4 | Comentario | Separador del motor agronómico. |
| **L367 – L373** | `calcularInicioCosecha(...)` | Fórmula Agronómica | Determina la semana calendario de inicio de cosecha sumando la semana de poda y el tiempo de formación del fruto dentro de un ciclo circular anual de 52 semanas: `((poda + formacion - 1) % 52) + 1`. |
| **L374 – L379** | `calcularSemanaRelativa(...)` | Fórmula Agronómica | Determina la semana relativa de cosecha (semana 1 a 52 de la curva) en base a la semana calendario actual y el inicio de cosecha. |
| **L380 – L383** | `fundoVariedadKey(fundo, var)` | Clave Compuesta | Concatena `${fundo}_${variedad}` para indizado rápido de curvas en el catálogo de referencia. |
| **L384 – L392** | `obtenerPorcentajeCurva(...)` | Consulta Matriz | Consulta en la tabla de curvas el porcentaje que se cosecha en una semana relativa específica dada una semana de poda y combinación fundo/variedad. |
| **L393 – L397** | `podaEfectiva(r, o)` | Accesor Jerárquico | Retorna la semana de poda priorizando el override manual del usuario (`o.targetPrune`) sobre la poda original del bloque (`r.pruneWeek`). |
| **L398 – L408** | `curvaReal(r, podaEditada)` | Reconstructor Curva | Genera una curva real de 52 semanas recalculada desde cero cuando el usuario modifica la semana de poda de un bloque, consultando la tabla de curvas y tiempos de formación. |
| **L409 – L417** | `normalizeCurve(points)` | Algoritmo Normalizador | Recalibra los porcentajes de una lista de puntos para que la suma total sea exactamente $1.0$ ($100\%$), evitando distorsiones de volumen acumulado. |
| **L418 – L422** | `curveCoverageWeeks(f, v)` | Métrica de Curva | Calcula cuántas semanas dura la cosecha para un fundo y variedad determinados. |
| **L423 – L430** | `matchingCurve(r)` | Algoritmo Matching | Encuentra la curva oficial de referencia dentro de `CURVE_TABLE` que mejor se ajusta a las características del bloque `r`. |
| **L431 – L435** | `campaignWeekToIndex(w)` | Conversor Índice | Mapea la semana de campaña (1-52) a la posición del array base 0 (0-51). |
| **L436 – L444** | `circularDiff(target, base)` | Algoritmo Cíclico | Calcula la distancia más corta (en semanas positivas o negativas) entre dos puntos en un anillo circular de 52 semanas. |
| **L445 – L460** | `globalControls()` | Lector UI Sliders | Lee el estado instantáneo de los 5 sliders globales: desplazamiento de poda (`#prune`), variación de rendimiento (`#yield`), merma (`#waste`), hectáreas (`#area`) y factor de calibre (`#weight`). |
| **L461 – L524** | `curveForRow(r, o)` | **Motor de Simulación** | **Cálculo de volumen y distribución semanal por bloque**. Aplica overrides manuales ($kg/planta$, poda), factores globales (merma, factor comercial), calcula los kg totales y distribuye el volumen a lo largo de las 52 semanas aplicando desfases circulares. |

---

### SECCIÓN 5: MÓDULO DE SIMULADOR DE ESCENARIOS (L525 – L774)
**Destino Modular:** `js/modules/scenariosModule.js`

| Rango de Líneas | Identificador / Función | Tipo | Descripción y Responsabilidad Técnica |
| :--- | :--- | :--- | :--- |
| **L525 – L527** | Título de Sección 5 | Comentario | Separador del módulo de simulación de escenarios. |
| **L528 – L551** | `refreshFilters(forceDefault)` | Sincronizador UI | Rellena los selectores desplegables de Empresa, Campaña, Módulo y Variedad en base a las filas cargadas en `DATA.rows`. |
| **L552 – L567** | `filteredRows()` | Filtrado de Datos | Aplica los filtros seleccionados (`state.activeCampaign`, `state.activeCompany`, etc.) sobre `DATA.rows` y descarta filas de vivero o sin área. |
| **L568 – L572** | `pruneSummary(rs)` | Agregador Poda | Retorna un resumen de podas (semana mínima, máxima y promedio ponderado) para el conjunto de filas evaluado. |
| **L573 – L595** | `aggregate(rs, scenario)` | Agregador Semanal | Suma los kg de cada una de las 52 semanas para todas las filas seleccionadas bajo el escenario dado y extrae el pico semanal y semana del pico. |
| **L596 – L731** | `renderSim()` | **Orquestador Visual Simulador** | **Renderiza la pantalla principal de Escenarios**:<br>• Calcula curva base y curva simulada.<br>• Agrega curvas de escenarios en comparación (`state.compare`).<br>• Dibuja el gráfico principal `#chartSim` con bandas de tolerancia y deltas.<br>• Actualiza las tarjetas de KPIs (Total Kg, $\Delta Kg$, $\Delta\%$, Pico Semanal, Has activas). |
| **L732 – L743** | `renderSimContextStrip()` | Barra Informativa | Dibuja la barra de contexto superior detallando supuestos activos (desplazamientos de poda, merma porcentual y conteo de bloques modificados). |
| **L744 – L774** | `renderScenarios()` | Gestor de Presets | Construye el listado de escenarios disponibles (Base, Optimista, Conservador y personalizados), gestiona checkboxes de comparación y activa el escenario vigente. |

---

### SECCIÓN 5B: DRAWER "AJUSTAR POR MÓDULO Y VARIEDAD" (L775 – L966)
**Destino Modular:** `js/modules/modVarDrawer.js`

| Rango de Líneas | Identificador / Función | Tipo | Descripción y Responsabilidad Técnica |
| :--- | :--- | :--- | :--- |
| **L775 – L782** | Documentación de Drawer | Comentario | Explica el alcance del drawer lateral de ajustes individuales por módulo/variedad. |
| **L783 – L786** | `modVarBaseRows()` | Selector Filas | Extrae las filas correspondientes a la campaña y empresa activas para ser presentadas en el drawer. |
| **L787 – L793** | `modVarUpdateBadge(base)` | Badge Contador | Actualiza el indicador numérico que muestra cuántos bloques tienen ajustes manuales activos respecto al total. |
| **L794 – L797** | `pruneDeltaValue(...)` | Cálculo Delta | Calcula la diferencia aritmética en semanas entre la poda meta y la poda base. |
| **L798 – L801** | `yieldDeltaPct(...)` | Cálculo Delta | Calcula la variación porcentual entre el $kg/planta$ meta y el $kg/planta$ base. |
| **L802 – L862** | `buildYieldFallbackIndex(allRows)` | **Heurística de 3 Niveles** | **Motor de resolución de rendimientos faltantes**:<br>1. *Nivel 1:* Rendimiento propio real si la campaña trae plantas y kg.<br>2. *Nivel 2:* Rendimiento del mismo bloque en la campaña inmediata anterior.<br>3. *Nivel 3:* Promedio ponderado de la misma variedad en otros módulos de la campaña anterior. |
| **L863 – L869** | `yieldEstimateTooltip(r, info)` | Generador Tooltip | Genera el texto explicativo que se muestra al usuario indicando el nivel de procedencia del dato estimado. |
| **L870 – L966** | `renderModVarDrawer()` | Renderizador Drawer | Construye la tabla HTML interactiva dentro del drawer con inputs de edición rápida para poda y $kg/planta$, botones de reset por fila y binding directo al estado reactivo. |

---

### SECCIÓN 5C: EDITOR DE AJUSTES — TABLA COMPLETA TABULATOR (L967 – L1129)
**Destino Modular:** `js/modules/editGridTabulator.js`

| Rango de Líneas | Identificador / Función | Tipo | Descripción y Responsabilidad Técnica |
| :--- | :--- | :--- | :--- |
| **L967 – L979** | Definición `editGridTable` | Variable / Config | Instancia de la grilla avanzada Tabulator para visualización masiva de filas y ajustes. |
| **L980 – L1008** | `numericTextEditor(...)` | Componente Editor | Editor de celda personalizado para Tabulator. Controla eventos de teclado, restringe la entrada a dígitos válidos y dispara confirmación en `blur` o `Enter`. |
| **L1009 – L1035** | `editGridBuildData()` | Transformador Datos | Mapea las filas de `rows` al esquema plano que requiere Tabulator, calculando valores base, valores con override y diferencias ($\Delta$). |
| **L1036 – L1043** | `editGridUpdateCount()` | Indicador UI | Refresca el texto inferior que resume cuántas filas tienen modificaciones y cuántas están visibles según los filtros de búsqueda. |
| **L1044 – L1060** | `editGridApplyRow(data)` | Sincronizador Estado | Registra en `state.overrides` el nuevo valor ingresado en una celda de Tabulator y dispara la re-ejecución inmediata del simulador. |
| **L1061 – L1111** | `initEditGrid()` | Inicializador Grilla | Configura la estructura de columnas de Tabulator (Fundo, Módulo, Variedad, Has, Poda Base, Poda Ajustada, Rendimiento Base, Rendimiento Ajustado) con filtros de cabecera y ordenamiento. |
| **L1112 – L1122** | `renderEditGrid()` | Actualizador Grilla | Carga el dataset procesado en la grilla y solicita redibujado (`redraw(true)`). |
| **L1123 – L1129** | `syncEditGridFiltersFromTop()` | Sincronizador Filtros | Aplica sobre la grilla Tabulator los mismos filtros de Empresa, Variedad y Campaña seleccionados en los dropdowns superiores. |

---

### SECCIÓN 6: MÓDULO DE CURVAS DE PRODUCCIÓN (L1130 – L1302)
**Destino Modular:** `js/modules/curvesModule.js`

| Rango de Líneas | Identificador / Función | Tipo | Descripción y Responsabilidad Técnica |
| :--- | :--- | :--- | :--- |
| **L1130 – L1132** | Título de Sección 6 | Comentario | Separador del módulo de curvas de producción. |
| **L1133 – L1142** | `fillPlainSelect(id, vals)` | Helper UI | Llena un dropdown simple sin insertar la opción global "Todos". |
| **L1143 – L1157** | `buildCurveCatalog()` | Extractor Catálogo | Analiza `CURVE_TABLE` y genera la lista consolidada de combinaciones de Fundos, Variedades y Semanas de Poda existentes. |
| **L1158 – L1232** | `renderCurveExplorer()` | **Explorador Curvas** | Dibuja el gráfico interactivo `#chartCurveExp` mostrando la forma matemática de la curva seleccionada semana a semana y sus métricas asociadas (semana de inicio, semana pico, duración). |
| **L1233 – L1265** | `renderCurveLibrary()` | Biblioteca Curvas | Renderiza el listado de curvas de referencia disponibles en tarjetas interactivas con badges de duración y dispersión. |
| **L1266 – L1269** | `curveKey(c)` | Identificador Curva | Genera la clave alfanumérica de una curva específica. |
| **L1270 – L1285** | `renderCurvePreview()` | Previsualizador | Actualiza el gráfico `#chartCurvePreview` al seleccionar una curva de la biblioteca. |
| **L1286 – L1302** | `parseCurveRows(data, mode)` | Parser Curvas Externas | Procesa datos de curvas cargados desde CSV externo en formato largo o ancho. |

---

### SECCIÓN 7: MÓDULO DE HISTÓRICO Y PRODUCTIVIDAD (L1303 – L1827)
**Destino Modular:** `js/modules/historyProductivityModule.js`

| Rango de Líneas | Identificador / Función | Tipo | Descripción y Responsabilidad Técnica |
| :--- | :--- | :--- | :--- |
| **L1303 – L1305** | Título de Sección 7 | Comentario | Separador del módulo histórico. |
| **L1306 – L1317** | `historySectorMap()` | Mapeo Geográfico | Construye un diccionario que asocia cada Módulo productivo a su Sector geográfico correspondiente. |
| **L1318 – L1343** | `refreshHistorySector()` | UI Sync | Puebla el selector de Sectores en la pestaña de Histórico con las opciones válidas. |
| **L1344 – L1350** | `historySectorAccept(...)` | Validador | Comprueba si un módulo y empresa específicos pertenecen al sector seleccionado. |
| **L1351 – L1357** | `historyFilters()` | Poblador Filtros | Llena los selectores de Empresa, Módulo y Variedad exclusivos de la pestaña de Histórico. |
| **L1358 – L1369** | `filteredHistory()` | Filtrado Histórico | Filtra las filas históricas en base a los criterios activos en la vista de Histórico. |
| **L1370 – L1383** | `campaignOrder(c)` | Ordenador Cronológico | Transforma formatos como `'23/24'` o `'2024'` en un entero comparable para ordenar campañas de más antigua a más reciente. |
| **L1384 – L1393** | `currentCampaignLabel()` | Selector Campaña | Identifica cuál es la campaña principal o más reciente para enfocar los KPIs. |
| **L1394 – L1401** | `closestAvailableCampaign(...)` | Heurística Búsqueda | Busca la campaña cronológicamente más próxima en caso de que la deseada no tenga datos. |
| **L1402 – L1415** | `productivityRows()` | Agregador Productividad | Agrupa la producción histórica consolidando kg, hectáreas y plantas por Fundo, Módulo, Variedad y Campaña. |
| **L1416 – L1428** | `visibleProductivityCampaigns()` | Filtro Temporal | Determina qué campañas deben mostrarse en las columnas de la matriz según la ventana de tiempo elegida (últimas 3, 5 o todas). |
| **L1429 – L1467** | `renderProductivitySummary()` | Tarjetas Resumen | Dibuja las tarjetas superiores de Histórico: Total Kg Cosechados, Rendimiento Promedio ($t/ha$) y Eficiencia ($kg/planta$). |
| **L1468 – L1486** | `renderCampaignDonut()` | Gráfico Donut | Dibuja el gráfico circular `#chartCampaignDonut` con el porcentaje de contribución al volumen total por campaña. |
| **L1487 – L1539** | `renderHistoryChart()` | Gráfico Evolución | Dibuja el gráfico temporal `#chartHistory` con las curvas de cosecha superpuestas por campaña (soporta modo semanal y modo acumulado). |
| **L1540 – L1692** | `renderProductivity()` | **Matriz Productividad** | **Construye la gran tabla HTML matricial con Heatmap**:<br>• Cruza Módulos vs Campañas.<br>• Permite alternar métricas ($Kg$, $t/ha$, $kg/planta$).<br>• Colorea las celdas dinámicamente con gradientes de calor (`heatBg`).<br>• Integra mini-gráficos sparkline SVG en cada fila para ver la tendencia multianual. |
| **L1622 – L1635** | `heatBg(val, min, max)` | Colorimetría Heatmap | Calcula el color de fondo HSL/RGBA de cada celda de la matriz según su posición relativa entre el mínimo y máximo de la columna. |
| **L1693 – L1718** | `renderSparkline(...)` | Generador Sparkline | Genera una cadena SVG embebida con una línea de tendencia histórica en miniatura para cada módulo productivo. |
| **L1719 – L1736** | `historyMetricByCampaign(...)` | Extractor Métricas | Extrae el vector de valores históricos de una métrica para un bloque en particular a lo largo del tiempo. |
| **L1737 – L1797** | `renderHistoryKpis()` | KPIs Detallados | Calcula y dibuja los KPIs cuantitativos de la campaña seleccionada (pico de cosecha, semana pico, duración, merma). |
| **L1798 – L1827** | `renderHistory()` | **Orquestador Histórico** | Función maestra que invoca en secuencia a todos los componentes de la pestaña de Histórico para refrescar la vista al cambiar cualquier filtro. |

---

### SECCIÓN 8: DESCOMPRESOR Y PARSER OPENXML/EXCEL SIN LIBRERÍAS (L1828 – L2423)
**Destino Modular:** `js/parsers/zipDeflate.js`, `js/parsers/excelXmlParser.js`, `js/parsers/budgetExcelReader.js`

| Rango de Líneas | Identificador / Función | Tipo | Descripción y Responsabilidad Técnica |
| :--- | :--- | :--- | :--- |
| **L1828 – L1830** | Título de Sección 8 | Comentario | Separador del motor de lectura de Excel OpenXML. |
| **L1831 – L1875** | `unzipEntries(buffer)` | **Descompresor ZIP Nativo** | **Lector ZIP binario puro en JavaScript**:<br>• Lee el End of Central Directory (EOCD) del `.xlsx`.<br>• Recorre los encabezados centrales de compresión.<br>• Extrae cada archivo comprimido utilizando la API nativa de streaming `DecompressionStream('deflate-raw')`.<br>• No requiere librerías pesadas como JSZip. |
| **L1876 – L1879** | `xmlText(bytes)` | Decodificador | Convierte un array de bytes en una cadena de texto UTF-8 utilizando `TextDecoder('utf-8')`. |
| **L1880 – L1885** | `colLettersToIndex(letters)` | Conversor Coordenadas | Convierte letras de columna de Excel (`A`, `Z`, `AA`, `BC`) al índice entero base 0 (`0`, `25`, `26`, `54`). |
| **L1886 – L1895** | `colIndexToLetters(idx)` | Conversor Coordenadas | Convierte un índice entero base 0 a su representación alfanumérica de columna de Excel. |
| **L1896 – L1901** | `parseCellRef(ref)` | Parser Referencia | Descompone una referencia de celda (ej. `'B12'`) en coordenadas `{ col: 1, row: 11 }`. |
| **L1902 – L1912** | `parseRangeRef(ref)` | Parser Rango | Descompone un rango (ej. `'A1:Z50'`) en coordenadas rectangulares `{ startCol, startRow, endCol, endRow }`. |
| **L1913 – L1918** | `joinZipPath(base, target)` | Normalizador Rutas | Resuelve rutas relativas internas dentro del paquete OpenXML (ej. `xl/worksheets/sheet1.xml`). |
| **L1919 – L1940** | `parseSheetGridXml(...)` | Parser Hoja XML | Parsea el archivo XML de una hoja de cálculo, decodifica celdas numéricas, fórmulas y cadenas compartidas (`sharedStrings`), generando una matriz bidimensional (grid). |
| **L1941 – L1965** | `parseWorkbookMeta(entries)` | Parser Metadatos | Lee `xl/workbook.xml` y sus relaciones (`.rels`) para correlacionar los nombres comerciales de las hojas (ej. `"Programacion"`) con sus rutas físicas XML. |
| **L1966 – L1970** | `sheetRelsPath(sheetTarget)` | Helper OpenXML | Determina la ruta del archivo de relaciones de una hoja específica. |
| **L1971 – L1989** | `findTablesForSheet(...)` | Parser Tablas | Descubre tablas estructuradas de Excel definidas formalmente dentro de la hoja. |
| **L1990 – L2008** | `tableToObjects(grid, ref)` | Mapeador Tabular | Convierte un rango de matriz de celdas en un array de objetos JavaScript usando la fila 0 como nombres de propiedad. |
| **L2009 – L2017** | `excelSerialToDate(n)` | Conversor Fecha | Convierte el número serial entero de Excel a un objeto `Date` nativo de JavaScript. |
| **L2018 – L2025** | `normalizeCampaignLabel(raw)`| Normalizador Etiqueta | Estandariza variantes como `"2025-2026"` o `"2025/2026"` al formato institucional `'25/26'`. |
| **L2026 – L2046** | `buildTiemposLookup(...)` | Parser Hoja Tiempos | Extrae de la hoja `"Tiempos"` las semanas que demora el fruto en formarse según la variedad y fundo. |
| **L2047 – L2070** | `buildCurveTableFromForecastRows(...)` | Parser Hoja Curvas | Transforma las filas de la hoja `"Curva_Proyectada"` en la estructura indexada de curvas por Fundo, Variedad y Semana de Poda. |
| **L2071 – L2138** | `buildFromProgramacion(...)` | **Constructor Presupuesto** | **Núcleo de ingesta de datos del presupuesto**:<br>• Procesa la hoja `"Programacion"`.<br>• Valida hectáreas, plantas, semanas de poda y $kg/planta$.<br>• Calcula inicio de cosecha y curva semanal para cada bloque.<br>• Garantiza la cuadratura matemática del volumen presupuestado. |
| **L2139 – L2195** | `buildHistProductivityFromProgramacion(...)` | Extractor Histórico | Extrae las campañas cerradas previas presentes en la hoja de programación para poblar la matriz de histórico. |
| **L2196 – L2249** | `buildProductivityBaseFromProgramacion(...)` | Extractor Rendimientos | Compila la base comparativa de rendimientos históricos para la heurística de 3 niveles. |
| **L2250 – L2309** | `readBudgetWorkbook(file)` | **Lector Maestro Excel** | **Función principal de carga de archivo Excel**:<br>• Descomprime el libro en memoria.<br>• Extrae y valida las hojas `"Programacion"`, `"Curva_Proyectada"` y `"Tiempos"`.<br>• Retorna el payload listo para integrarse al estado de la aplicación. |
| **L2310 – L2376** | `readCurvasOrganizadasWorkbook(file)` | Lector Especializado | Parser alternativo para libros dedicados exclusivamente a bibliotecas de curvas organizadas. |
| **L2377 – L2409** | `parseBudgetCsvRows(data)` | Parser CSV | Parser para presupuestos simplificados subidos en formato plano CSV. |
| **L2410 – L2423** | `readTabular(file)` | Router Ingesta | Detecta la extensión del archivo (`.csv` o `.xlsx`) y lo delega al parser adecuado. |

---

### SECCIÓN 9: PERSISTENCIA EN LOCALSTORAGE (L2424 – L2488)
**Destino Modular:** `js/storage/localStorageManager.js`

| Rango de Líneas | Identificador / Función | Tipo | Descripción y Responsabilidad Técnica |
| :--- | :--- | :--- | :--- |
| **L2424 – L2426** | Título de Sección 9 | Comentario | Separador de persistencia. |
| **L2427 – L2428** | `BUDGET_STORAGE_KEY` | Constante | Clave de almacenamiento en el navegador: `'acp_dashboard_budget_v1'`. |
| **L2429 – L2438** | `persistBudget(payload, stats, ts)` | Guardado Caché | Serializa y guarda en `localStorage` el presupuesto procesado, las curvas y las estadísticas junto con un timestamp. |
| **L2439 – L2447** | `loadPersistedBudget()` | Recuperación Caché | Intenta leer y deserializar el presupuesto guardado en la sesión anterior del navegador. |
| **L2448 – L2451** | `clearPersistedBudget()` | Limpieza Caché | Remueve la clave de `localStorage`, permitiendo resetear la aplicación a su estado virgen. |
| **L2452 – L2463** | `renderBudgetSummary(stats)` | UI Feedback | Muestra en el drawer de datos el resumen del presupuesto persistido (bloques, kg totales, archivo origen). |
| **L2464 – L2488** | `applyDataset(payload, savedAt)` | **Inyector de Datos** | **Aplica un dataset completo a las variables activas** (`DATA`, `CURVE_TABLE`, `PODA_META`), actualiza los filtros y desencadena el renderizado en todas las pestañas. |

---

### SECCIÓN 10: MANEJADORES DE EVENTOS DEL DOM (L2489 – L2884)
**Destino Modular:** `js/events/eventListeners.js`

Esta sección contiene toda la interactividad del usuario con la interfaz de usuario:

| Rango de Líneas | Identificador / Selector | Evento | Descripción y Responsabilidad Técnica |
| :--- | :--- | :--- | :--- |
| **L2489 – L2511** | `setHeader(page)` | Función UI | Actualiza dinámicamente el título principal (`#dynamicTitle`), subtítulo (`#dynamicSubtitle`) e icono superior según la pestaña activa (`sim`, `history`, `curves`). |
| **L2512 – L2567** | `$('budgetFile')` | `change` | **Subida del Excel de Presupuesto**: Lee el archivo seleccionado, ejecuta `readBudgetWorkbook` o `parseBudgetCsvRows`, persiste los datos en `localStorage` y llama a `applyDataset`. |
| **L2568 – L2579** | `$('restoreBudget')` | `click` | **Borrar Datos**: Limpia `localStorage`, resetea `DATA` a un dataset vacío y refresca los componentes visuales. |
| **L2580 – L2605** | `$('curveFile')` | `change` | **Carga de Curvas Externas**: Permite incorporar archivos adicionales de curvas en CSV o Excel. |
| **L2606 – L2618** | `readCurveExcel(file)` | Helper Async | Función auxiliar que descomprime y extrae la primera hoja de un archivo Excel de curvas. |
| **L2619 – L2622** | `$('tplCurve')` | `click` | **Descarga de Plantilla CSV Curvas**: Genera y descarga el archivo `Plantilla_Curvas_Produccion.csv`. |
| **L2623 – L2626** | `$('tplHist')` | `click` | **Descarga de Plantilla CSV Histórico**: Genera y descarga el archivo `Plantilla_Historico_Cosecha.csv`. |
| **L2627 – L2630** | `$('tplBudgetCsv')` | `click` | **Descarga de Plantilla CSV Presupuesto**: Genera y descarga el archivo `Plantilla_Presupuesto.csv`. |
| **L2631 – L2641** | `$('exportHistory')` | `click` | **Exportar Histórico Filtrado**: Filtra los registros de productividad según los dropdowns activos y los descarga en `Historico_Productividad_Filtrado.csv`. *(Nota: este bloque abarca las líneas citadas en la consulta del usuario).* |
| **L2642 – L2645** | `$('moreFilters')` | `click` | Muestra un toast informativo sobre los filtros disponibles en la cabecera. |
| **L2646 – L2677** | `$('histFile')` | `change` | **Subida de Histórico Adicional**: Carga un archivo CSV/Excel con campañas históricas adicionales y las integra a `DATA.history`. |
| **L2678 – L2689** | `#company`, `#campaign`, `#variety`, `#sector` | `change` | **Filtros del Simulador**: Actualizan las propiedades correspondientes en `state` y ejecutan `renderSim()` y `syncEditGridFiltersFromTop()`. |
| **L2690 – L2705** | `scheduleRenderSim()` y sliders `#prune`, `#yield`, `#waste`, `#area`, `#weight` | `input` | **Control de Frecuencia (Throttle/Debounce)**: Limita la frecuencia de re-cálculo durante el arrastre de los sliders a 1 ejecución por frame (`setTimeout`), evitando parpadeos visuales en los gráficos. |
| **L2706 – L2720** | `saveCurrentAsScenario(name)` | Función | Toma la configuración actual de sliders y overrides manuales y la guarda como un nuevo escenario personalizado en `state.customScenarios`. |
| **L2721 – L2730** | `$('saveScenario')`, `$('editGridSaveScenario')` | `click` | Pide al usuario el nombre del escenario mediante `prompt()` y llama a `saveCurrentAsScenario`. |
| **L2731 – L2743** | Selectores de Curvas (`#curvePreviewSelect`, `#curveExpFundo`, etc.) | `change` | Actualizan el explorador y previsualizador de curvas al cambiar el fundo, variedad o poda. |
| **L2744 – L2767** | `$('curveExpTestFile')` | `change` | Carga de archivo de prueba para el explorador de curvas organizadas. |
| **L2768 – L2777** | Filtros de Histórico (`#hCompany`, `#hModule`, `#hVariety`, `#hCampaignWindow`, etc.) | `change` | Desencadenan el refresco de los componentes de la pestaña Histórico (`renderHistory`, `renderProductivity`, `renderHistoryKpis`). |
| **L2778 – L2783** | `$('showAccum')` | `change` | Alterna el gráfico de cosecha histórica entre visualización semanal puntual y curva acumulada. |
| **L2784 – L2796** | `$('columnCustomize')`, `$('matrixExpand')` | `click` | Alternan clases CSS en la tabla de productividad para colapsar u ocultar columnas secundarias. |
| **L2797 – L2811** | `closeAllDrawers()`, `openDrawer(id)` | Funciones UI | Gestionan la apertura y cierre mutuamente excluyente de los paneles laterales tipo cajón (`#dataDrawer` y `#filterScenarioDrawer`). |
| **L2812 – L2822** | Botones de Drawers (`#openDataDrawer`, `#closeDrawer`, `#openFilterScenarioDrawer`, etc.) | `click` | Abren o cierran los paneles laterales de datos y de ajustes. |
| **L2823 – L2830** | `#modVarSearch`, `#modVarFilterVar`, `#modVarResetAll` | `input` / `change` / `click` | Controles internos del Drawer de Ajustes: búsqueda en tiempo real por texto, filtro por variedad y botón para resetear todos los ajustes del drawer. |
| **L2831 – L2840** | `$('editGridResetAll')` | `click` | Botón para restablecer todas las filas modificadas en la grilla completa Tabulator. |
| **L2841 – L2860** | Sub-pestañas `.sim-tab` (Editor de Ajustes vs Detalle Semanal) | `click` | Alterna la visualización entre la tabla Tabulator (`simTabEdit`) y el desglose de gráficos semanales (`simTabDetail`), forzando `editGridTable.redraw(true)` y `resizeAllCharts()`. |
| **L2861 – L2865** | Botones `[data-toast]` | `click` | Muestra un toast indicando "Próximamente" para botones de navegación decorativos o módulos futuros. |
| **L2866 – L2884** | **Navegación entre Pestañas Principales** (`.tab.nav-item`) | `click` | **Conmutador Maestro de Pestañas**:<br>• Alterna la clase `.active` en el menú lateral y en las secciones `.page` (`page-sim`, `page-history`, `page-curves`).<br>• Invoca `setHeader(page)` para sincronizar la cabecera.<br>• Ejecuta los renders específicos según la pestaña (`renderHistory`, `renderCurveExplorer`).<br>• Ejecuta `setTimeout(resizeAllCharts, 0)` y `editGridTable.redraw(true)` para corregir las dimensiones de los elementos que estaban ocultos con `display:none`. *(Nota: este es el bloque de navegación entre pestañas del dashboard).* |

---

### SECCIÓN 11: INICIALIZACIÓN Y BOOTSTRAP (L2885 – L2925)
**Destino Modular:** `js/main.js`

| Rango de Líneas | Identificador / Función | Tipo | Descripción y Responsabilidad Técnica |
| :--- | :--- | :--- | :--- |
| **L2885 – L2887** | Título de Sección 11 | Comentario | Separador del código de arranque. |
| **L2888 – L2910** | Restauración desde LocalStorage | Lógica de Inicio | Inspecciona si existe un presupuesto persistido (`_persistedBudget`). Si existe, restaura `DATA`, `CURVE_TABLE`, `PODA_META` y muestra el estado en verde con el total de bloques y kg guardados. Si ocurre un error, limpia la memoria con `clearPersistedBudget()`. |
| **L2911 – L2922** | Secuencia de Renderizado Inicial | Llamadas Maestras | Ejecuta en orden secuencial:<br>1. `refreshFilters(true)`: Inicializa los dropdowns.<br>2. `renderScenarios()`: Dibuja presets de escenarios.<br>3. `renderCurveLibrary()`, `renderCurvePreview()`, `renderCurveExplorer()`: Inicializa módulo de curvas.<br>4. `historyFilters()`, `renderHistory()`: Inicializa histórico.<br>5. `renderSim()`: Inicializa simulador y KPIs.<br>6. `modVarUpdateBadge(...)`: Inicializa badge del drawer.<br>7. `initEditGrid()`: Inicializa grilla Tabulator. |
| **L2923 – L2925** | Pestaña por Defecto | Navegación | Localiza el botón de la pestaña `'history'`, simula un evento `.click()` y llama a `setHeader('history')` para que el dashboard abra por defecto en la vista de Histórico de Productividad. |

---

## 5. RESUMEN Y RECOMENDACIONES FINALES

### Puntos Clave Identificados en la Consulta:
1. **Líneas #2616 a #2641:** Corresponden a los generadores de **descargas de plantillas CSV** (`tplCurve`, `tplHist`, `tplBudgetCsv`) y a la **exportación de histórico filtrado** (`exportHistory`).
2. **Líneas #2866 a #2884:** Corresponden al **controlador central de navegación entre pestañas** (`.tab.nav-item`), donde se intercambian las páginas activas (`page-sim`, `page-history`, `page-curves`), se redimensionan los canvas de ECharts y se fuerza el redibujado de Tabulator.

### Beneficios Inmediatos de la Reestructuración:
* **Mantenibilidad:** Un error en la lectura del Excel se aislará en `js/parsers/budgetExcelReader.js` sin riesgo de romper los gráficos de ECharts o la grilla de Tabulator.
* **Rendimiento:** Separar la lógica pesada de cálculo agronómico (`simulationEngine.js`) facilita la incorporación futura de Web Workers para datasets con más de 50,000 bloques sin congelar la interfaz.
* **Cero Riesgo de Regresión:** Al mantener las firmas de las funciones y el contrato de datos del objeto `state`, el archivo HTML y las hojas de estilo no requieren cambios estructurales.
