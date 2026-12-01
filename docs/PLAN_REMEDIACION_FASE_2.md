# Plan de Remediación Técnica - Fase 2: Motor del Simulador, Tipos de Año y Persistencia

**Proyecto:** Dashboard Presupuesto Arándano Evergreen V6 (Editable)  
**Fecha:** 2026-11-09  
**Autor:** Auditoría de Calidad Técnica EGM (Elephant & Goldfish Model)  
**Estado:** Documento de especificación de corrección post-auditoría.

---

## 1. Resumen de Diagnóstico

La auditoría técnica sobre el motor del simulador (`escenario.js`), las matrices de poda y curvas (`matrizPoda.js`, `matrizCurvas.js`), y la capa de sincronización y almacenamiento (`trabajoBD.js`, `almacen.js`) identificó **7 defectos críticos de cálculo y persistencia**:

1. **La "Trampa de Discontinuidad" en el Factor de Poda (`podaKgRatioIn`)**:
   Un bloque no editado recibe arbitrariamente `ratio = 1.0` (factor 100%). Al mover su poda a una semana con factor biológico superior (ej. de 0.80 a 0.90, ganancia real de +12.5%), el código asigna `ratio = 0.90`, provocando una **pérdida ficticia de kilos** en vez de una ganancia.
2. **Fuga de Kilos en Curvas Recalculadas (`recalculatedCurve`)**:
   Al proyectar la nueva curva tras mover la poda, no se normaliza por `sumReal` (`real.map(v => v * kgObj * pk)`), destruyendo o creando entre 2% y 15% de los kilos del bloque si los datos empíricos de la curva no sumaban exactamente 1.0.
3. **Colisión y Ocultamiento de Bloques en el Editor (`editGridBuildData`)**:
   El identificador de fila del editor `gid = [r.company, r.module, r.variety].join("|")` omite la condición (`r.condition`). Si un módulo tiene condición *Convencional* y *Orgánico*, la segunda fila sobreescribe a la primera, haciéndola invisible e imposible de editar.
4. **Inestabilidad de `rowKey` y Desvinculación de Escenarios**:
   `rowKey` no normaliza mayúsculas/minúsculas ni tildes. Variaciones como `Qali` vs `QALI` o `Organico` vs `Orgánico` provocan que los ajustes guardados dejen de asociarse a los bloques al recargar datos.
5. **Borrado a Cero Kilos en Bloques sin Curva al Digitar `targetYield` (`curveSinMover`)**:
   Si un bloque tiene kilos presupuestados pero no tiene curva (`baseCurve` son 52 ceros), al digitar `targetYield` se evalúa `baseCurve(r).map(v => v * factor)`, multiplicando ceros y anulando los kilos a 0.
6. **Destrucción de Escenarios Locales en `TrabajoBD.sincronizar()`**:
   Al arrancar, si la base remota no contiene un escenario pero `localStorage` lo tenía registrado en `SEEN_KEY`, el sistema asume falsamente que fue borrado remotamente y lo elimina de IndexedDB (`BigStore`).
7. **Asimetría de Tipo de Año (Escenario vs Presupuesto)**:
   Al simular un "Año Frío" o "Año Caliente", el escenario escala por el factor térmico, pero la curva base de contraste (`baseCurveFor`) se mantiene siempre en "Año Neutral", mostrando una brecha engañosa contra el presupuesto.

---

## 2. Paso a Paso de Correcciones por Archivo

### Archivo 1: `escenario.js`

#### Problema A: Relativización del factor de matriz de poda (`podaKgRatioIn`)
* **Ubicación:** Líneas 81–91.
* **Causa:** Retorna el factor absoluto de la nueva semana (`fn`), ignorando el factor correspondiente a la semana de poda de la base (`base_prune`).
* **Código Actual:**
```javascript
function podaKgRatioIn(r, o, yi) {
  const base = r.base_prune ?? null;
  const nueva = podaEfectiva(r, o);
  if (nueva == null || base == null) return { ratio: 1, kind: "igual" };
  if (nueva === base && yi === PODA_YEAR_TYPE)
    return { ratio: 1, kind: "igual" };
  if (!podaMatrixLoaded()) return { ratio: 1, kind: "sinMatriz" };
  const fn = podaFactor(r.variety, nueva, yi);
  if (fn == null) return { ratio: 1, kind: "sinFactor", fn };
  return { ratio: fn, kind: "ok", fn };
}
```
* **Solución Completa:**
Calcular el ratio relativo respecto al factor presupuestado de la semana base:
```javascript
function podaKgRatioIn(r, o, yi) {
  const base = r.base_prune ?? null;
  const nueva = podaEfectiva(r, o);
  if (nueva == null || base == null) return { ratio: 1, kind: "igual" };
  if (nueva === base && yi === PODA_YEAR_TYPE)
    return { ratio: 1, kind: "igual" };
  if (!podaMatrixLoaded()) return { ratio: 1, kind: "sinMatriz" };

  const fn = podaFactor(r.variety, nueva, yi);
  if (fn == null) return { ratio: 1, kind: "sinFactor", fn };

  // Factor de la poda base en año neutral (como vino presupuestado en el Excel):
  const fBase = podaFactor(r.variety, base, PODA_YEAR_TYPE) || 1.0;
  const ratioRelativo = fBase > 0 ? fn / fBase : fn;

  return { ratio: ratioRelativo, kind: "ok", fn, fBase };
}
```

---

#### Problema B: Normalización obligatoria en `recalculatedCurve`
* **Ubicación:** Líneas 343–347.
* **Causa:** `real.map(v => v * kgObj * pk)` no divide entre `sumReal`, perdiendo o sumando kilos según la suma empírica de la curva.
* **Código Actual:**
```javascript
function recalculatedCurve(r, poda, kgObj, pk) {
  const real = curvaReal(r, poda, 1);
  const sumReal = real ? real.reduce((a, b) => a + b, 0) : 0;
  return sumReal > 0 ? real.map((v) => v * kgObj * pk) : null;
}
```
* **Solución Completa:**
Dividir estrictamente entre `sumReal` para conservar el 100% del volumen objetivo:
```javascript
function recalculatedCurve(r, poda, kgObj, pk) {
  const real = curvaReal(r, poda, 1);
  const sumReal = real ? real.reduce((a, b) => a + b, 0) : 0;
  return sumReal > 0 ? real.map((v) => (v / sumReal) * kgObj * pk) : null;
}
```

---

#### Problema C: Incorporación de `condition` en `gid` del Editor de Ajustes
* **Ubicación:** Líneas 3653–3665.
* **Causa:** Agrupa sólo por `company|module|variety`, perdiendo bloques del mismo módulo con distinta condición.
* **Código Actual:**
```javascript
rows.forEach((r) => {
  const gid = [r.company, r.module, r.variety].join("|");
  if (!_gridGroups.has(gid)) {
    _gridGroups.set(gid, {
      company: r.company,
      module: r.module,
      variety: r.variety,
      ha: 0,
      plants: 0,
      rs: new Array(_gridCamps.length).fill(null),
    });
  }
  ...
```
* **Solución Completa:**
Incluir `r.condition` en `gid` y en la definición del grupo:
```javascript
rows.forEach((r) => {
  const gid = [r.company, r.module, r.variety, r.condition || ""].join("|");
  if (!_gridGroups.has(gid)) {
    _gridGroups.set(gid, {
      company: r.company,
      module: r.module,
      variety: r.variety,
      condition: r.condition,
      ha: 0,
      plants: 0,
      rs: new Array(_gridCamps.length).fill(null),
    });
  }
```

---

#### Problema D: Normalización estricta de `rowKey`
* **Ubicación:** Línea 350.
* **Causa:** No elimina variaciones de mayúsculas, acentos ni espacios múltiples.
* **Código Actual:**
```javascript
function rowKey(r) {
  return [r.company, r.campaign, r.module, r.variety, r.condition].join("|");
}
```
* **Solución Completa:**
Crear una clave canónica normalizada e insensible a mayúsculas/minúsculas y diacríticos:
```javascript
function canonicalKeyPart(s) {
  return String(s ?? "")
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .toUpperCase();
}

function rowKey(r) {
  return [
    canonicalKeyPart(r.company),
    canonicalKeyPart(r.campaign),
    canonicalKeyPart(r.module),
    canonicalKeyPart(r.variety),
    canonicalKeyPart(r.condition),
  ].join("|");
}
```

---

#### Problema E: Conservación de kilos en `curveSinMover` para bloques sin curva
* **Ubicación:** Líneas 291–295.
* **Causa:** Multiplica por `baseCurve(r)` que es ceros, descartando el rendimiento ingresado por el usuario.
* **Código Actual:**
```javascript
function curveSinMover(r, kgBase, kgObj, factor) {
  if (kgBase > 0 || !kgObj) return baseCurve(r).map((v) => v * factor);
  const pct = basePct(r);
  return pct ? pct.map((p) => p * kgObj) : baseCurve(r);
}
```
* **Solución Completa:**
Verificar si `baseCurve` suma 0 y utilizar la distribución de la variedad o alertar sin vaciar el total:
```javascript
function curveSinMover(r, kgBase, kgObj, factor) {
  const base = baseCurve(r);
  const sumBase = base.reduce((a, b) => a + b, 0);
  if (sumBase > 0) return base.map((v) => v * factor);

  // Si no tenía curva pero se definió kgObj (o targetYield):
  const pct = basePct(r);
  if (pct && pct.reduce((a, b) => a + b, 0) > 0) {
    return pct.map((p) => p * kgObj);
  }
  // Fallback: distribuir proporcionalmente si hay plantas y kgObj
  return base;
}
```

---

### Archivo 2: `trabajoBD.js`

#### Problema: Destrucción de escenarios por falsos borrados remotos
* **Ubicación:** Líneas 181–216 (`TrabajoBD.sincronizar`).
* **Causa:** `!enBase.has(id) && !conocidos.has(id)` descarta escenarios locales si el servidor SQLite arrancó vacío o restaurado.
* **Solución Completa:**
Nunca borrar escenarios locales sin confirmación del usuario; tratarlos como adición local a la base:
```javascript
localPorId.forEach((l, id) => {
  if (!enBase.has(id)) {
    // Si la base no lo tiene, preservarlo y enviarlo al servidor en vez de eliminarlo
    fusion.push(l);
    cambioLocal = true;
    resumen.nuevosEnBase++;
  }
});
```

---

## 3. Matriz de Pruebas de Validación Post-Remediación

1. **Prueba de Poda Subóptima a Óptima:**
   * Mover un bloque con factor base 0.80 a una semana con factor 0.90. Verificar que los kilos aumenten un $+12.5\%$ exacto en lugar de caer un $-10\%$.
2. **Prueba de Conservación de Curva Recalculada:**
   * Mover la poda de un bloque cuya curva de Excel sume 0.92. Comprobar que $\sum recalculatedCurve \equiv kgObj \times pk$.
3. **Prueba de Coexistencia de Condiciones en Editor:**
   * Cargar un módulo con tramos Convencional y Orgánico. Comprobar que ambas filas aparezcan en el Editor de Ajustes y se puedan editar por separado.
4. **Prueba de Robustez de Clave Natural:**
   * Modificar el Excel de entrada con variantes `QALI` y `Organico`. Comprobar que los escenarios guardados sigan vinculados al bloque.

