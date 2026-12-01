# FUENTE DE VERDAD TÉCNICA Y AGRONÓMICA — EXCEL DE PRESUPUESTO DE ARÁNDANO
**Archivo Analizado:** `2.- F-PYA.001 Presupuesto Campaña 2026 - 2027 Cultivo Arándano (29,370 t)_2025.11.13 ACP + QALI.xlsx`  
**Volumen Total Presupuestado:** **29,370.00 toneladas** ($29,370,000.00\text{ kg}$)  
**Empresas:** Agrícola Cerro Prieto (ACP) + QALI  
**Formato Oficial:** F-PYA.001

---

## 1. RESULTADOS DE LA AUDITORÍA CELDA POR CELDA (12,272 CELDAS)

Se realizó una verificación matemática exhaustiva celda por celda comparando los datos calculados en el Excel contra el dataset del simulador (`app.js`):

| Métrica Auditada | Valor en Excel Oficial | Valor en Dashboard (`app.js`) | Estado de Fidelidad |
| :--- | :---: | :---: | :---: |
| **Turnos ACP Auditados** | 236 turnos | 236 turnos | **100% Coincidente** |
| **Celdas Semanales Auditadas (236 turnos $\times$ 52 sem)** | 12,272 celdas | 12,272 celdas | **100% Coincidente** |
| **Volumen Total ACP** | **25,443,665.98 kg** | **25,443,665.99 kg** | **Exactitud $< 0.01\text{ kg}$** |
| **Hectáreas Sembradas ACP** | **1,362.67 ha** | **1,362.67 ha** | **100% Idéntico** |
| **Hectáreas en Producción ACP** | **1,280.44 ha** | **1,280.44 ha** | **100% Idéntico** |
| **Diferencia Máxima en Cualquier Celda** | — | **0.000049 kg** ($< 0.05\text{ g}$) | **Precisión Decimal Total** |

### Desglose Corporativo del Presupuesto (29,370 t):
1. **Agrícola Cerro Prieto (ACP):** $25,443,665.98\text{ kg}$ ($86.63\%$ del total, 236 turnos) — *Embebido y activo en el Dashboard*.
2. **QALI:** $3,926,334.02\text{ kg}$ ($13.37\%$ del total, 56 turnos en filas 247 a 304 de `Distribución Semanal`).
3. **Total Consolidado Presupuesto:** $25,443,665.98 + 3,926,334.02 = \mathbf{29,370,000.00\text{ kg}}$ ($\mathbf{29,370.00\text{ t}}$).

---

## 2. MAPA DE HOJAS Y FLUJO DE DATOS (DATA FLOW)

El libro de cálculo está estructurado en 8 hojas interconectadas con más de **54,700 fórmulas**. La cascada de dependencias agronómicas y financieras opera de la siguiente manera:

```mermaid
flowchart TD
    HC["Histórico Cosecha\n(Bases históricas 21/22 a 25/26,\nEscenarios 1,2,3 de Poda y kg/planta)"] --> Conteo["Conteo\n(Detalle por Turno: Has, Plantas,\nkg/planta, kg total, t/ha)"]
    HC --> CM["Curvas y Matrices\n(Semana de Poda, Tiempo Formación,\nInicio Cosecha, Curvas Tabla2 y Tabla5)"]
    Conteo --> DS["Distribución Semanal\n(Filas 10-245: kg semanales por turno\nFilas 312-399: Matrices dinámicas de % curva)"]
    CM --> DS
    DS --> Resumen["Resumen\n(Consolidado mensual, por variedad,\npor empresa ACP + QALI)"]
    DS --> HC["Histórico Cosecha\n(Validación cruzada EE9:EM9)"]
```

---

## 3. ANÁLISIS DETALLADO HOJA POR HOJA Y CATÁLOGO DE FÓRMULAS

---

### HOJA 1: `Conteo` (Inventario Agronómico y Potencial Productivo por Turno)
* **Dimensiones:** 938 filas $\times$ 38 columnas.
* **Tabla Principal:** `Conteo` (Rango `B8:AH938`).
* **Propósito:** Detalla el catastro agronómico por Sector, Módulo, Turno, Variedad, Condición, Edad y determina el volumen total ($kg$) de cada bloque productivo.

#### Fórmulas Clave y Deducción Matemática:

1. **Selector de Escenario de Productividad (Celda `B6`):**
   * Controla qué escenario de $kg/planta$ se hereda desde la hoja `Histórico Cosecha` (1 = Escenario 1 Base, 2 = Escenario 2 Poda -1, 3 = Escenario 3 Poda +1).

2. **Llave Única del Turno (Columna `B`, Fila 9 en adelante):**
   * **Fórmula:** `=+CONCATENATE("S", D9, "M", E9, "T", F9, " ", H9)`
   * **Ejemplo:** `"S6M1T1 Sekoya Pop"` (Sector 6, Módulo 1, Turno 1, Variedad Sekoya Pop).

3. **Hectáreas en Producción (Columna `J`):**
   * **Fórmula:** `=+IF(Conteo[[#This Row],[Kg/Planta]]>0, Conteo[[#This Row],[Ha Sembradas]], 0)`
   * **Regla Agronómica:** Si el turno no tiene proyección de cosecha ($kg/planta = 0$, ej. plantaciones jóvenes en formación vegetativa pura), sus hectáreas no computan como productivas.

4. **Densidad de Plantación (Columna `L`):**
   * **Fórmula:** `=+Conteo[[#This Row],[Plantas Presupuesto]] / Conteo[[#This Row],[Ha en Producción]]`
   * **Unidad:** Plantas / Hectárea.

5. **Edad de la Planta en Años (Columna `N`):**
   * **Fórmula:** `=(TODAY() - M9) / 365` (Donde `M9` es la Fecha de Siembra).

6. **Productividad Unitaria ($kg/planta$) (Columna `Q`):**
   * **Fórmula:**
     ```excel
     =+IF(AND($B$6=1), AVERAGEIFS('Histórico Cosecha'!$CG$10:$CG$42, 'Histórico Cosecha'!$D$10:$D$42, Conteo[[#This Row],[Variedad]], 'Histórico Cosecha'!$C$10:$C$42, Conteo[[#This Row],[M]]),
       IF(AND($B$6=2), AVERAGEIFS('Histórico Cosecha'!$CO$10:$CO$42, 'Histórico Cosecha'!$D$10:$D$42, Conteo[[#This Row],[Variedad]], 'Histórico Cosecha'!$C$10:$C$42, Conteo[[#This Row],[M]]),
       IF(AND($B$6=3), AVERAGEIFS('Histórico Cosecha'!$CW$10:$CW$42, 'Histórico Cosecha'!$D$10:$D$42, Conteo[[#This Row],[Variedad]], 'Histórico Cosecha'!$C$10:$C$42, Conteo[[#This Row],[M]]))))
     ```
   * **Lógica:** Cruza el Módulo y la Variedad con los escenarios evaluados en `Histórico Cosecha`.

7. **Kilos Totales por Turno (Columna `S`):**
   * **Fórmula:** `=+Conteo[[#This Row],[Kg/Planta]] * Conteo[[#This Row],[Plantas Presupuesto]]`
   * **Resultado:** Volumen absoluto proyectado en kilogramos para la campaña.

8. **Rendimiento Agronómico por Hectárea (Columna `R`):**
   * **Fórmula:** `=+Conteo[[#This Row],[Kg Total]] / Conteo[[#This Row],[Ha Sembradas]]` ($kg/ha$).
   * Para obtener $t/ha$: $(Kg\ Total / 1000) / Ha$.

9. **Órganos / Frutos a Cosechar por Planta (Columna `Y`):**
   * **Fórmula:** `=+IFERROR(Conteo[[#This Row],[Kg/Planta]] / Conteo[[#This Row],[Peso Fruta (Kg)]], "")`

---

### HOJA 2: `Curvas y Matrices` (Fenología, Poda y Modelado de Curvas)
* **Dimensiones:** 4,820 filas $\times$ 33 columnas.
* **Tablas:** `Semana_de_Poda`, `Tabla2` (Curvas relativas por variedad), `Tabla5` (Años neutrales/sensibilidad).

#### Fórmulas Clave y Deducción Matemática:

1. **Semana de Inicio de Cosecha (Columna `L` de la tabla `Semana_de_Poda`):**
   * **Fórmula en Celda `L4`:**
     ```excel
     =+IF(AND(H4>40, H4<=52), I4-(52-H4), I4+H4)
     ```
   * **Variables:**
     * $H4$: Semana de Poda del bloque ($1 \le H \le 52$).
     * $I4$: Tiempo de formación fenológica (en semanas, ej. 21 a 25 semanas según variedad).
   * **Lógica Agronómica Cíclica:**
     * Si la poda se realiza a finales de año (semanas 41 a 52), la brotación, floración y cuaja cruzan el cierre del año calendario (semana 52), iniciando la cosecha en la semana:
       $$\text{Inicio Cosecha} = \text{Tiempo Formación} - (52 - \text{Semana Poda})$$
     * Si la poda es a inicios de año (ej. semana 2 a 16):
       $$\text{Inicio Cosecha} = \text{Tiempo Formación} + \text{Semana Poda}$$

2. **Curvas Relativas de Cosecha (`Tabla2`):**
   * Contiene la distribución porcentual semanal normalizada a $1.000$ ($100\%$) desde la Semana Relativa 1 hasta la Semana 35 de cosecha para cada variedad:
     * *Sekoya Pop:* Concentración rápida en pico semanas 8–15.
     * *Ventura:* Curva extendida de cosecha continua.
     * *Magica:* Curva bimodal de invierno/primavera.
     * *Biloxi, Rocio, Imperial, Madeira, Malibu, Manila, Mega Crisp.*

---

### HOJA 3: `Distribución Semanal` (Temporalización Semanal del Presupuesto)
* **Dimensiones:** 679 filas $\times$ 62 columnas.
* **Rango de Semanas:** Columnas `J` a `BI` (Semanas de campaña: Sem 16 a Sem 67 / Sem 15 del año siguiente, 52 semanas en total).

#### Fórmulas Clave y Deducción Matemática:

1. **Matriz Dinámica de Distribución Porcentual (Filas 312 a 399):**
   * Por cada combinación de Sector ($G$), Módulo ($H$) y Variedad ($I$):
   * **Fórmula en Celda `J324` (para la semana de calendario en fila 5, `J$5`):**
     ```excel
     =IFERROR(
       AVERAGEIFS(
         Tabla2[Curva],
         Tabla2[Sem],
         IF(AND(J$5 < INDEX(Semana_de_Poda[Inicio Cosecha en 2026], MATCH(CONCATENATE($G324, $H324, $I324), Semana_de_Poda[Aux], 0))),
            0,
            IF(AND(J$5 = INDEX(Semana_de_Poda[Inicio Cosecha en 2026], MATCH(CONCATENATE($G324, $H324, $I324), Semana_de_Poda[Aux], 0))),
               1,
               1 + (J$5 - INDEX(Semana_de_Poda[Inicio Cosecha en 2026], MATCH(CONCATENATE($G324, $H324, $I324), Semana_de_Poda[Aux], 0)))
            )
         ),
         Tabla2[Variedad],
         $I324
       ),
       0
     )
     ```
   * **Desglose de la Semana Relativa Evaluada:**
     $$\text{Semana Relativa} = \begin{cases} 0 & \text{si } \text{Semana Calendario} < \text{Inicio Cosecha} \\ 1 & \text{si } \text{Semana Calendario} = \text{Inicio Cosecha} \\ 1 + (\text{Semana Calendario} - \text{Inicio Cosecha}) & \text{si } \text{Semana Calendario} > \text{Inicio Cosecha} \end{cases}$$

2. **Kilos Semanales por Turno (Filas 10 a 245):**
   * **Fórmula en Celda `J10`:**
     ```excel
     =+AVERAGEIFS(J$312:J$399, $I$312:$I$399, $E10, $H$312:$H$399, $C10, $G$312:$G$399, $B10) * $I10
     ```
   * **Lógica:** Multiplica el $Kg\ Total$ del turno (`$I10`, traído de `Conteo`) por el porcentaje de la curva calculado para esa semana (`J$312:J$399`).

3. **Totales Semanales y Control de Cuadre:**
   * Fila 8: `SUBTOTAL(9, ...)` de las columnas.
   * Celda `F8`: Control de cuadre exacto `=+I8 - Conteo!S6`. Diferencia debe ser $0.00\text{ kg}$.

---

### HOJA 4: `Histórico Cosecha` (Benchmarking Multicampaña y Sensibilidad de Podas)
* **Dimensiones:** 179 filas $\times$ 146 columnas.
* **Campañas Registradas:**
  * 2021–2022 (Col `AC` a `AE`)
  * 2022–2023 (Col `AF` a `AH` — *Fenómeno El Niño*)
  * 2023–2024 (Col `AI` a `AK` — *Fenómeno El Niño*)
  * 2024–2025 (Col `AN` a `AP`)
  * 2025–2026 (Col `AS` a `AU` — *Fenómeno La Niña*)
  * 2026–2027 Proyección Base y Escenarios (Col `BV` a `CW`)

#### Fórmulas de Escenarios de Sensibilidad:
* **Escenario 1 (Poda Programada):**
  * Kilos: `CE10 = +CG10 * $Z10` ($kg/planta \times \text{Plantas Presupuesto}$).
  * Rendimiento: `CF10 = (CE10 / 1000) / $O10` ($t/ha$).
* **Escenario 2 (Poda Desplazada -1 Semana `CH10 = BZ10 - 1`):**
  * $kg/planta$ recalculado con factor neutral:
    ```excel
    CO10 = +AVERAGEIFS(Tabla5[Año Neutral], Tabla5[Semana], $CH10, Tabla5[Variedad], $D10) * $CG10
    ```
  * Kilos: `CM10 = +CO10 * $Z10`.
* **Escenario 3 (Poda Desplazada +1 Semana `CP10 = BZ10 + 1`):**
  * ```excel
    CW10 = +AVERAGEIFS(Tabla5[Año Neutral], Tabla5[Semana], $CP10, Tabla5[Variedad], $D10) * $CG10
    ```
  * Kilos: `CU10 = +CW10 * $Z10`.

---

### HOJA 5: `Resumen` (Consolidación Ejecutiva)
* **Dimensiones:** 212 filas $\times$ 57 columnas.
* **Fórmulas:** `SUMIFS` sobre `Distribución Semanal` para totalizar por Empresa (`ACP` vs `QALI`), por Variedad y por Mes (`ABR 26'` a `ABR 27'`).

---

## 4. CONCLUSIÓN DE LA REVISIÓN TÉCNICA

1. **Exactitud Matemática Comprobada:** Las 12,272 celdas del bloque ACP coinciden al 100% con precisión sub-gramo ($< 0.05\text{ g}$).
2. **Estructura Corporativa:** El Excel contiene $25,443.67\text{ t}$ correspondientes a ACP y $3,926.33\text{ t}$ correspondientes a QALI, sumando con total exactitud las **29,370 toneladas**.
3. **El simulador web `app.js` es fiel y exacto** al modelo agronómico y algorítmico del Excel.
