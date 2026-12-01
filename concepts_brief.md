# Auditoría y Verificación Técnica Integral de Funcionalidades (EGM)

* **Author:** carlo
* **Date:** 2026-11-09

## Overview

Este documento establece la base conceptual y el alcance técnico para la auditoría y verificación exhaustiva de todas las funcionalidades del **Dashboard Presupuesto Arándano Evergreen V6 (Editable)**.

El objetivo es detectar de forma sistemática inconsistencias lógicas, fallos de borde (*edge-case bugs*), desfases entre el motor de cálculo y las fuentes de datos (Excel/SQLite/IndexedDB), y vacíos funcionales en los flujos de trabajo del usuario.

## Contexto Operativo y Síntomas Confirmados

* **Síntomas críticos detectados:** Existen descuadres de kilos, cálculos que arrojan valores no correspondientes y comportamientos erráticos en el motor de curvas y simulación.
* **Fuente de verdad:** No existe un archivo maestro formal inmutable; la validación y contraste de los números se realiza directamente contra las reglas de negocio verificadas con el ingeniero a cargo.
* **Estrategia de auditoría:** Inicio riguroso desde la **Fase 1: Ingesta, parseo y transformación inicial de datos**, avanzando secuencialmente hacia el motor de cálculo y simulación.

## Reporte Consolidado de Auditoría (Fase 1: Ingesta, Parseo y Modelado)

### 🔴 Hallazgos Críticos (Blockers - Causas Directas del Descuadre de Kilos)

1. **Colapso de Múltiples Renglones con Podas Escalonadas (`app.js:3495, 3646`):**
   * *Mecanismo:* Al agrupar por `[Fundo|Campaña|Módulo|Variedad|Condición]`, suma todos los kilos pero selecciona la semana de poda únicamente del tramo con mayor volumen (`porKg[0][0]`), forzando a todo el bloque a distribuirse con esa única curva.
   * *Impacto Real comprobado:* En `26/27 Qali Q3 Sekoya Pop Convencional`, 126.6 toneladas podadas en semana 2 (enero) se fuerzan a la semana 51 (diciembre), desfasando la cosecha casi un año completo.

2. **Omisión Total de Cosechas Históricas de QALI (`cosecha_bi.py:284`, `cargar_datos.py:284`):**
   * *Mecanismo:* El cargador asume que todo el BI es exclusivamente ACP (`# El BI no trae empresa...`).
   * *Impacto Real comprobado:* **Se pierden 15,440,447 kg** de cosechas reales de QALI entre las campañas 19/20 y 25/26 en gráficos de histórico y curvas de ejecución.

3. **Curvas No Normalizadas y Pérdida del 100% de Kilos en Bloques sin Curva (`app.js:3826-3834`):**
   * *Mecanismo:* Si la suma de porcentajes de una curva (`pctSum`) no suma exactamente 1.0, los kilos semanales no se re-normalizan, descuadrando la suma semanal respecto al total del presupuesto. Si un bloque no encuentra curva o tiempo de formación, se asignan 52 ceros, **perdiendo el 100% de los kilos en Escenarios y Gantt** (ej. 31,688 kg perdidos en el bloque `25/26 ACP I+D`).

4. **Truncamiento de Semanas en `datosBD.js:53-87` (`gridEjecucion` y `gridWish`):**
   * *Mecanismo:* Las columnas de semanas se extraen únicamente del primer objeto (`curvas[0]`).
   * *Impacto:* Si la primera variedad cosecha en semanas 20-40, cualquier otra variedad que coseche en semanas 1-19 o 41-52 es mutilada y sus kilos eliminados de la grilla.

5. **Semanas Negativas en `calcularInicioCosecha` (`calendario.js:73-81`):**
   * *Mecanismo:* Para podas mayores a semana 40 con tiempos de formación cortos, calcula valores negativos (ej. `-2`). Al no validar `<= 0`, se corrompe el cálculo de semanas relativas y se recortan cosechas de otoño.

---

### 🟡 Hallazgos Mayores (Discrepancias Lógicas y de Filtrado)

6. **Divergencia de Criterio de Poda entre SQLite y Frontend (`esquema_datos.sql:281` vs `app.js:3646`):**
   * La vista SQL ordena por toneladas fila por fila, mientras que el frontend suma primero por semana de poda. En bloques multitramo, la base y la interfaz eligen semanas de poda distintas.
7. **Discontinuidad en Factor de Poda (`escenario.js:79-94`):**
   * `podaKgRatioIn` multiplica por el factor absoluto de la matriz en lugar de la variación relativa (`f_nueva / f_base`), produciendo caídas abruptas de kilos al mover una poda 1 semana.
8. **Anulación de Cosechas 25/26 en `v_historico_bloque` (`esquema_datos.sql:290-300`):**
   * Filtra por campaña completa en vez de bloque individual, invisibilizando 24.53M kg de cosecha real.
9. **Eliminación de Sectores Secundarios (`app.js:3656`):**
   * Al adoptar un sector por bloque (`winner-take-all`), filtrar por el sector minoritario arroja 0 kg.
10. **Sensibilidad a Mayúsculas en Cruces de Variedad (`app.js:1002, 3248`):**
    * `fundoVariedadKey` no normaliza a mayúsculas la variedad, provocando que variaciones de caja no encuentren la curva proyectada (quedando en 0 kg).
11. **Riesgo de Crash en Años de 4 Dígitos (`cargar_datos.py:69-70`):**
    * `camp_de_anio` genera `2026/27` en vez de `26/27` si el año es de 4 dígitos, violando el CHECK constraint de SQLite.

---

## Estado de la Auditoría Integral EGM (Completada)

Se ha completado la auditoría minuciosa de extremo a extremo de las **4 Fases del Sistema** mediante subagentes especializados independientes (*Goldfish Reviewers*). Cada fase cuenta con su documento de diagnóstico y plan de remediación técnica paso a paso:

1. **[Fase 1: Ingesta, Parseo y Modelado Base](docs/PLAN_REMEDIACION_FASE_1.md)**
   * Colapso de bloques multitramo con podas divididas (`Winner-Take-All`).
   * Omisión de 15.44M kg de QALI en el histórico de cosecha.
   * Curvas no normalizadas y pérdida de kilos en bloques sin curva.
   * Semanas negativas en `calcularInicioCosecha` y truncamiento en `datosBD.js`.

2. **[Fase 2: Motor del Simulador, Tipos de Año y Persistencia](docs/PLAN_REMEDIACION_FASE_2.md)**
   * "Trampa de discontinuidad" en el factor de poda (`podaKgRatioIn`).
   * Fuga de kilos por falta de normalización en `recalculatedCurve`.
   * Colisión de bloques en el editor por omisión de `condition` en `gid`.
   * Inestabilidad de `rowKey` y borrado accidental de escenarios locales en sincronización.

3. **[Fase 3: Gantt de Poda, Poda Real y Planificación Interactiva](docs/PLAN_REMEDIACION_FASE_3.md)**
   * Desfase off-by-one de series en ECharts durante drag & drop (corrupción de barras de poda).
   * Filtro de Sector que anula el 100% de los bloques del presupuesto.
   * Sobreescritura destructiva al ajustar módulos multivariedad.
   * Crash de `/api/podas` por formateo `%g` en nombres alfanuméricos.

4. **[Fase 4: Wish List, Módulo Financiero y Exportación a Excel](docs/PLAN_REMEDIACION_FASE_4.md)**
   * Anulación destructiva de ingresos en semanas con precios parciales (`wishWeekRevenue`).
   * Corrupción de gráficos DrawingML en archivos exportados por contador `ptCount` incorrecto.
   * Omisión del escenario activo en el libro de exportación "⇩ Datos".
   * Ausencia de dimensión de campaña en la tabla global de precios `WISH_PRICES`.

## Goals vs. Non-Goals

* **In-Scope Goals:**
  * Identificar errores de lógica matemática o cálculo en cascada en las curvas de cosecha y simulaciones.
  * Verificar el manejo de datos incompletos o nulos (p. ej., variedades sin curva registrada, módulos sin podas registradas).
  * Validar la consistencia de estado entre los tres niveles de almacenamiento (memoria JS, IndexedDB local y SQLite backend).
  * Evaluar los contratos de las APIs locales (`/api/datos/*`, `/api/trabajo`, `/api/podas`).

* **Out-of-Scope Non-Goals:**
  * Reescribir el diseño visual o la paleta estética de la interfaz salvo cuando afecte la legibilidad o usabilidad funcional directa.
  * Introducir frameworks pesados (React, Angular, bundlers como Webpack/Vite) que alteren la arquitectura sin compilación del proyecto.
  * Modificar esquemas de bases de datos externas de BI fuera del estándar local del dashboard.

## Alternatives Weighed

* **Revisión monolítica en un solo paso:** Descartada por provocar pérdida de profundidad y riesgo de pasar por alto errores lógicos en casos esquina.
* **Auditoría modular secuencial por dominios con subagentes especializados (EGM):** Enfoque seleccionado por permitir análisis profundo y validación aislada contra fuentes de verdad.

