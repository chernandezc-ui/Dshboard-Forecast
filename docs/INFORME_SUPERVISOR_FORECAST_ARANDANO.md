# Informe de Revisión para Supervisor — Forecast Arándano (25/26–39/40)

- **Última actualización:** 25/11/2026
- **Archivo Excel base analizado:** `2026.11.18 Forecast vs Wish List 2025-2033 (Dop. + Dco)_(Base) +(Qali 187)_Opcional.xlsx`
- **Alcance estricto:** **Solo cultivo Arándano** (`BD_ARA`, `Hoja4` columnas `Q:AB`, `MANTENEDOR`). Las hojas de Palta, Espárrago y las hojas resumen pre-armadas del Excel se excluyen (todos los cuadros y gráficos se calculan en vivo desde los datos crudos).
- **Estado en el Dashboard (Fases 1, 2 y 3 implementadas):**
  - Almacenamiento acumulativo en 5 archivos Parquet (`datos/forecast/*.parquet`) + base SQLite aislada (`datos/forecast_arandano.db`), sin tocar `datos/dashboard.db`.
  - **Corte activo actual:** `Puente 26/27 (Ajuste Sept. 26/27) · 23/11 14:26` (`tipo: automatico`, `628` filas, `17,745` registros semanales, `33` parámetros `Hoja4 Q:AB + Mix de Variedades`).
  - **Simulador Estratégico (Modo Global + Drawer en vivo):** apagado por defecto en *Vista Oficial*; recalcula ENOS, recambio *Nueva Variedad* y ediciones en línea de `Hoja4 (Q:AB)`, con bloqueo automático de `26/27` (`Fuerte · Base castigada`).

---

## 1. Resumen Ejecutivo: Pendientes vs. Decisiones Ya Cerradas

### A. Pendientes por definir con el Supervisor (2 puntos)

| # | Tema / Hallazgo | Hoja y Ubicación Exacta en el Excel | Prioridad | Decisión requerida |
|---|---|---|---|---|
| **P7** | **Faltante semanal en `Qali Q1 Imperial` (`25/26`)** | `BD_ARA!N360` (`42.40 t`) vs `BD_ARA!BX360` (`0.00 t`) | **Media** | Confirmar si falta cargar la curva semanal o si se deja así por ser campaña cerrada. |
| **P10** | **Conciliación oficial `26/27` y superficie `32/33–33/34`** | `26/27`: `16,448 t` (Excel 18/11) vs `18,727 t` (Ppto Sep / puente `18,730 t`) vs `17,404 t` (F-PYA Nov) · `32/33–33/34`: `2,313.9 ha` vs `2,741.2 ha` | **Alta** | Confirmar qué cifra manda oficialmente en `26/27` (para promover el corte actual a **Oficial**) y si Módulos `19` y `20` entran en el próximo Forecast. |

### B. Puntos ya resueltos e implementados en el Dashboard (8 puntos)

| # | Tema | Estado | Regla implementada en la App |
|---|---|---|---|
| **P1** | **Columna `Opción = A` y separación de `Qali (187 ha)`** | **Resuelto** | Se descartó `Opción` de la lógica (era versionamiento de Excel; la app versiona cortes en Parquets). `Qali` se conmuta por `Fundo` (`ACP + Qali` vs `Solo ACP`). *(Opcional futuro: evaluar su lectura solo si llega un Excel con múltiples opciones simultáneas).* |
| **P2** | **Columna `Terceros` sin registros** | **Resuelto (Opcional)** | Retirado de la UI y del Simulador por el momento; se mantiene documentado en §3.2 como módulo opcional futuro si se incorporan compras a Terceros. |
| **P3** | **Campaña `26/27` con ENOS `"Fuerte"` e `Impacto = 1.00`** | **Resuelto (Bloqueo activo)** | Confirmado que los datos de la campaña vigente ya vienen castigados en base. Normalizada a **`Fuerte (Base castigada)`** y **bloqueada automáticamente** en el motor y el Simulador para evitar doble castigo. |
| **P4 / P6** | **Matriz `Mix de Variedades` (`80/70/60%`) vs `Nueva Variedad` y corrección `31/32`** | **Resuelto y aplicado** | Las variedades sin fila propia presentes en la **campaña actual (`26/27`) o anteriores (`25/26`)** (`Atlas Blue`, `Madeira`, `Malibu`, `Manila`, `Milagro`, `Sekoya Beauty`, `Test Block`) usan **`Mix de Variedades`** (`Neutro 100% · Niño Mod. 80% · Niño Fuerte 70% · Niño Muy F. 60% · Niña 110%`). Las que solo entran en **campañas futuras** (`Apex` ACP) heredan **`Nueva Variedad`**. Se corrigieron las `4` celdas `1.10` de `31/32` a `0.80` (`-378.03 t`). |
| **P5a / P5b** | **Fuente oficial `Hoja4 (Q:AB)` y recálculo automático por fórmula** | **Resuelto y aplicado** | `Hoja4` se extrae exclusivamente desde **`Q2:AB36`** (`10` perfiles + `Mix de Variedades` = `33` filas) y **el cargador recalcula automáticamente** `Impacto`, `kg/planta ajustado`, `toneladas`, `t/ha` y semanas en todas las campañas no bloqueadas. Quedaron alineadas las `15` celdas desfasadas (`6` de *Nueva Variedad* Año 1–2 en `31/32` y `9` de *Apex / Qali* en `31/32`, `35/36` y `39/40`): **0 desfases contra `Hoja4 (Q:AB)`**. |
| **P8 / P9** | **`camp.` en minúscula (`37` filas) y doble conteo en `Total general`** | **Corregido en App** | La app normaliza todas las campañas (`29/30`, `30/31`) y mantiene siempre separada la oferta (`OPERACIONES`) de `Wish List` (`COMERCIAL`). |

---

## 2. Detalle Exacto de los 2 Puntos Pendientes (Para Enviar al Supervisor)

### 2.1 · Punto P7 — Faltante de reparto semanal en `Qali Q1 Imperial` (`25/26`)
- **Dónde verlo en el Excel:** `BD_ARA` fila `360` (`25/26 · Qali · Mód Q1 · Imperial · Convencional`):
  - Celda `N360` (`t` anual): **`42.40 t`**
  - Celda `BX360` (`Acumulado` semanal, `Sem 18` a `Sem 17₂`): **`0.00 t`** (toda la curva semanal está en blanco).
- **Pregunta para el supervisor:**
  > *"En `BD_ARA` fila `360` (`25/26 Qali Q1 Imperial`), el total anual es `42.40 t` pero su curva semanal suma `0`. ¿Se deja así porque `25/26` ya cerró o falta cargarle su reparto semanal?"*

---

### 2.2 · Punto P10 — Cifra oficial de `26/27` y superficie futura (`32/33–33/34`)
1. **Campaña `26/27`:** conviven 3 referencias:
   - **Excel Forecast 18/11 original:** `16,448.32 t` (`ACP 14,194.52 t` + `Qali 2,253.80 t`).
   - **Presupuesto Setiembre (`dashboard.db`) / Puente activo en Dashboard:** **`18,730.31 t`** (`ACP 16,622.61 t` + `Qali 2,107.70 t`; Presupuesto base `18,727.48 t`).
   - **F-PYA Noviembre:** `17,403.69 t` *(con posible duplicación de `~485 t` en Qali Q1 Apex/Rocío y Sekoya Pop/Imperial)*.
2. **Superficie futura ACP (`32/33–33/34`):**
   - En Forecast actual: **`2,313.9 ha`** ACP (+ `187.5 ha` Qali = `2,501.4 ha`).
   - En `dashboard.db` (fechas de siembra): proyecta hasta **`2,741.2 ha`** (incluye Módulos `19` y `20`).
3. **Horizonte extendido (`34/35–39/40`):** existe proyección operativa sin filas de `Wish List` (disponible en el botón *Ver hasta 39/40*).
- **Pregunta para el supervisor:**
  > *"(a) ¿Qué cifra oficial manda para `26/27` para promover el corte actual del Dashboard a **Oficial** (`18,730 t` del puente Sep, `16,448 t` del Forecast 18/11 o el ajuste Noviembre)? (b) ¿Los Módulos 19 y 20 entrarán en el próximo corte de Forecast?"*

---

## 3. Decisiones Ya Cerradas e Implementadas (Registro de Reglas)

1. **Columna `Opción` (Punto P1):** eliminada de la lógica de Forecast (`Qali` se filtra por `Fundo`). El versionamiento oficial se gestiona mediante cortes acumulativos en Parquet (*Cortes y Puente*). *(Nota opcional: si a futuro se necesitara importar un Excel con opciones A/B/C en paralelo, se podría mapear cada opción a un corte separado).*
2. **Columna `Terceros` (Punto P2 — Opcional futuro):** retirada de la interfaz y del Simulador por no existir volúmenes actualmente. Se mantiene documentada aquí como extensión opcional en caso se incorpore compra a terceros más adelante.
3. **Bloqueo automático de campaña vigente `"Fuerte"` (Punto P3):** la etiqueta `"Fuerte"` en `26/27` (`Impacto = 1.00`) indica que los rendimientos de la campaña actual ya incorporan el castigo climático. El Dashboard la normaliza a **`Fuerte (Base castigada)`** y la bloquea en motor y Simulador (`BLOQ · Protegida`) para impedir doble castigo en cualquier preset o simulación.
4. **Tabla oficial `Hoja4 (Q:AB)` + `Mix de Variedades` y corrección `31/32` (Puntos P4, P5a y P6):** el cargador lee exclusivamente **`Hoja4!Q2:AB36`** (`10` perfiles × `3` años) más **`Mix de Variedades`** (`100% / 80% / 70% / 60% / 110%`) y aplica la jerarquía `1) <Variedad> / <Fundo>` → `2) <Variedad>` → `3) Mix de Variedades` (si vigente/anterior) → `4) Nueva Variedad` (si futura). Las `4` celdas de `31/32` (`K291 Sekoya Beauty`, `K293 Madeira`, `K297 Milagro`, `K306 Test Block`) ya quedaron corregidas de `1.10` a `0.80` en el corte activo (`-378.03 t`, recalculando toneladas y curvas semanales).

---

## 4. Tabla Oficial Vigente de `Hoja4 (Q:AB)` Cargada en la App

| Perfil (`Hoja4!Q:AB`) | Año | Plantas/ha | kg/plt Conv | kg/plt Org | Neutro | Niño Mod. | Niño Fuerte | Niño Muy F. | Niña Fuerte / Muy F. |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **Rocio** | 1 / 2 / 3 | 9,210 | — | 1.50 / 2.40 / 3.00 | 100% | 60% | 53% | 34% | 110% |
| **Imperial** | 1 / 2 / 3 | 7,632 | 0.80 / 1.60 / 2.20 | — | 100% | 90% | 85% | 80% | 110% |
| **Biloxi** | 1 / 2 / 3 | 5,083 | — | 1.50 / 2.30 / 3.20 | 100% | 70% | 65% | 53% | 115% |
| **Ventura** | 1 / 2 / 3 | 5,017 | — | 1.80 / 2.50 / 3.50 | 100% | 55% | 40% | 28% | 115% |
| **Andrea** | 1 / 2 / 3 | 5,300 | 3.00 / 4.50 / 6.80 | 3.00 / 4.00 / 6.00 | 100% | 95% | 90% | 80% | 110% |
| **Magica** | 1 / 2 / 3 | 6,100 | 4.00 / 5.00 / 6.50 | 3.50 / 4.50 / 5.50 | 100% | 95% | 90% | 80% | 110% |
| **Nueva Variedad** *(heredada por Apex ACP y variedades nuevas)* | 1 / 2 / 3 | 6,100 | 2.80 / 4.00 / 5.50 | 2.50 / 3.50 / 4.50 | 100% | 85% / 87% / 90% | 80% / 82% / 85% | 75% / 77% / 80% | 110% |
| **Sekoya Pop** | 1 / 2 / 3 | 6,169 | 2.50 / 3.50 / 5.00 | 2.20 / 3.00 / 4.50 | 100% | 72% / 75.2% / 80% | 70% / 73.2% / 75% | 55% / 60% / 65% | 115% |
| **Sekoya Pop / Qali** | 1 / 2 / 3 | 6,169 | 4.00 / 5.00 / 6.00 | 3.00 / 4.00 / 5.00 | 100% | 72% / 75.2% / 80% | 70% / 73.2% / 75% | 55% / 60% / 65% | 115% |
| **Apex / Qali** | 1 / 2 / 3 | 6,169 | 3.50 / 4.50 / 5.50 | 3.00 / 4.00 / 5.00 | 100% | 75.2% / 72% / 75.2% | 73.2% / 70% / 73.2% | 60% / 55% / 60% | 115% |
| **Mix de Variedades** *(variedades vigentes/anteriores sin fila propia)* | 1 / 2 / 3 | — | — | — | 100% | 80% | 70% | 60% | 110% |

---

## 5. Tabla de Totales de Control Verificados (Corte Activo Actual en Parquet)

*Corte activo: `Puente 26/27 (Ajuste Sept. 26/27) · 23/11 14:26` — nota: `26/27` refleja el puente desde Presupuesto Sep (`18,730.31 t`); en el corte inicial del Excel 18/11 la campaña `26/27` era `16,448.32 t`.*

| Campaña | Fase ENOS | ACP (t) | ACP (ha) | Qali (t) | Qali (ha) | Total Oferta (t) | Wish List (t) |
|---|---|---:|---:|---:|---:|---:|---:|
| `25/26` | Neutro | 24,527.7860 | 1,354.4089 | 950.9285 | 155.7200 | 25,478.7145 | 25,447.0264 |
| `26/27` | Fuerte *(Base castigada · bloq.)* | 16,622.6131 | 1,353.0640 | 2,107.6956 | 175.4600 | 18,730.3087 | 16,448.3238 |
| `27/28` | Neutro | 28,768.4507 | 1,668.8892 | 3,557.7775 | 187.4825 | 32,326.2282 | 32,326.2282 |
| `28/29` | Niña Fuerte | 47,755.0566 | 1,710.3989 | 5,817.4036 | 187.4825 | 53,572.4602 | 53,572.4602 |
| `29/30` | Niña Fuerte | 55,615.7883 | 1,855.3989 | 6,565.6040 | 187.4825 | 62,181.3923 | 62,181.3923 |
| `30/31` | Neutro | 56,446.3433 | 2,106.3989 | 6,142.1620 | 187.4825 | 62,588.5053 | 62,588.5053 |
| `31/32` | Niño Moderado | 53,994.5058 | 2,314.3998 | 4,827.4362 | 187.4825 | 58,821.9420 | 60,109.2428 |
| `32/33` | Neutro | 67,432.0446 | 2,313.9052 | 6,142.1620 | 187.4825 | 73,574.2066 | 73,574.2066 |
| `33/34` | Niña Fuerte | 79,451.7950 | 2,313.9052 | 7,063.4863 | 187.4825 | 86,515.2813 | 86,515.2813 |
| **Total 25/26–33/34** | **Comercial (9 camp.)** | **430,614.3834** | — | **43,174.6557** | — | **473,789.0391** | **472,762.6669** |
| `34/35` | Neutro *(ext.)* | 72,559.3760 | 2,313.9052 | 6,542.4649 | 187.4825 | 79,101.8409 | — |
| `35/36` | Niño Moderado *(ext.)* | 61,115.5256 | 2,313.9052 | 4,873.9493 | 187.4825 | 65,989.4749 | — |
| `36/37` | Niña Fuerte *(ext.)* | 80,461.5637 | 2,313.9052 | 7,523.8346 | 187.4825 | 87,985.3983 | — |
| `37/38` | Niña Fuerte *(ext.)* | 80,461.5637 | 2,313.9052 | 7,523.8346 | 187.4825 | 87,985.3983 | — |
| `38/39` | Neutro *(ext.)* | 72,559.3760 | 2,313.9052 | 6,542.4649 | 187.4825 | 79,101.8409 | — |
| `39/40` | Niño Fuerte *(ext.)* | 55,867.0406 | 2,313.9052 | 4,161.2150 | 187.4825 | 60,028.2556 | — |
