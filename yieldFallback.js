// Cascada de 3 niveles para kg/planta — compartida entre el Simulador de Escenarios
// (agrupa por Empresa+Módulo+Variedad+Condición) e Histórico de Productividad (agrupa por
// Empresa+Módulo+Variedad, sin Condición). Un solo algoritmo para que ambos se comporten
// siempre igual; depende de campaignOrder() (definida en app.js) para ordenar campañas.
//
// INTERRUPTOR: YIELD_FALLBACK_ENABLED
//   false = PAUSADO (estado actual): no se hereda ni se promedia nada. Cada bloque muestra su kg/planta PROPIO
//           (kg ÷ plantas de ese mismo bloque) o «sin dato» si no trae plantas; nunca hay valores con asterisco/punto.
//           Así kg/planta × plantas = kg del bloque y el digitado del Editor de Escenarios se compara contra un número coherente.
//   true  = vuelve la cascada de 3 niveles de abajo, tal cual estaba.
// Es el ÚNICO lugar que hay que tocar: Histórico de Productividad (app.js) y el Editor de Escenarios (escenario.js) llaman a
// compute3TierYieldFallback, y los datos de productividad ya guardados pasan por yieldStoredRowOwn (ver más abajo).
const YIELD_FALLBACK_ENABLED = false;

// Niveles:
// 1) El dato REAL de la campaña inmediata anterior de ese mismo bloque, si lo trae (ej: 25/26 =
//    3.11 kg/planta en Módulo 3 → eso se muestra para 26/27, aunque 26/27 traiga su propio dato).
//    Un solo paso, nunca encadenado sobre otro valor ya estimado (usa el REAL de la anterior, no
//    el que la anterior ya heredó de una más vieja).
// 2) Si la campaña anterior no trae dato propio, se usa el dato propio real de esta campaña.
// 3) Si ni la anterior ni la propia traen dato, se promedia el kg/planta de esa misma Variedad
//    en otros Módulos de esa campaña anterior — nunca se inventa un número, se deja "sin dato"
//    si ni siquiera eso se puede calcular.
//
// `rows`: arreglo de objetos con al menos `campaign`. `getOwnValue(r)` debe devolver el
// kg/planta PROPIO real (null si no hay Plantas) — nunca un valor ya heredado/estimado.
// `groupKey(r)` agrupa el bloque que se sigue campaña a campaña. `peerKey(r, campaign)` agrupa
// los "pares" de nivel 3 (misma Variedad, en `campaign`) para promediar. `isSamePeer(p, r)`
// excluye de ese promedio los que son el mismo bloque que `r` (normalmente, mismo Módulo).
// `keyFn(r)` construye la clave de identidad de cada fila para el Map devuelto.
//
// Devuelve un Map: keyFn(r) -> { value, estimated, sourceCampaign, averagedOver }.
function compute3TierYieldFallback(
  rows,
  { groupKey, peerKey, keyFn, getOwnValue, isSamePeer },
) {
  if (!YIELD_FALLBACK_ENABLED) {
    // pausado: solo el dato propio de cada bloque, sin heredar de otra campaña ni promediar
    const own = new Map();
    rows.forEach((r) => {
      const v = getOwnValue(r);
      own.set(keyFn(r), {
        value: v == null ? null : v,
        estimated: false,
        sourceCampaign: null,
        averagedOver: null,
      });
    });
    return own;
  }
  const byGroup = new Map();
  const byPeer = new Map();
  rows.forEach((r) => {
    const gk = groupKey(r);
    if (!byGroup.has(gk)) byGroup.set(gk, []);
    byGroup.get(gk).push(r);

    const pk = peerKey(r, r.campaign);
    if (!byPeer.has(pk)) byPeer.set(pk, []);
    byPeer.get(pk).push(r);
  });

  const index = new Map();
  byGroup.forEach((list) => {
    list.sort((a, b) => campaignOrder(a.campaign) - campaignOrder(b.campaign));
    // Valores propios reales, capturados ANTES de escribir ningún resultado heredado en el
    // índice — así nunca se encadena una campaña sobre una estimación de otra.
    const own = list.map(getOwnValue);
    list.forEach((r, i) => {
      const key = keyFn(r);
      if (i > 0 && own[i - 1] != null) {
        index.set(key, {
          value: own[i - 1],
          estimated: true,
          sourceCampaign: list[i - 1].campaign,
          averagedOver: null,
        });
        return;
      }
      if (own[i] != null) {
        index.set(key, {
          value: own[i],
          estimated: false,
          sourceCampaign: null,
          averagedOver: null,
        });
        return;
      }
      if (i > 0) {
        const refCampaign = list[i - 1].campaign;
        const peerVals = (byPeer.get(peerKey(r, refCampaign)) || [])
          .filter((p) => !isSamePeer(p, r))
          .map(getOwnValue)
          .filter((v) => v != null);
        if (peerVals.length) {
          const avg = peerVals.reduce((a, b) => a + b, 0) / peerVals.length;
          index.set(key, {
            value: avg,
            estimated: true,
            sourceCampaign: refCampaign,
            averagedOver: peerVals.length,
          });
          return;
        }
      }
      index.set(key, {
        value: null,
        estimated: false,
        sourceCampaign: null,
        averagedOver: null,
      });
    });
  });
  return index;
}

// Texto del tooltip para un kg/planta heredado (nivel 1 o 3 de compute3TierYieldFallback).
// Se usa dentro de title="..." en HTML armado a mano: la variedad viene del Excel, así que sale ya escapada.
function yieldEstimateTooltip(r, info) {
  if (info.averagedOver) {
    return escapeHtml(
      `Sin dato de Plantas en ${r.campaign} ni en ${info.sourceCampaign} para este módulo: promedio de la variedad ${r.variety} en ${info.sourceCampaign} (${info.averagedOver} módulo${info.averagedOver === 1 ? "" : "s"})`,
    );
  }
  return escapeHtml(
    `Se usa el kg/planta real de la campaña ${info.sourceCampaign} (tiene prioridad sobre el dato propio de ${r.campaign}, si lo trae)`,
  );
}

// Filas de productividad que ya venían guardadas en el presupuesto cargado (DATA.histProductivity) pueden traer un kg/planta heredado
// de una campaña anterior (estimated = true) calculado cuando la cascada estaba activa. Con la cascada pausada se devuelve el dato
// propio del bloque (kg ÷ plantas de esa misma fila) o null si no trae plantas; las demás filas pasan tal cual.
function yieldStoredRowOwn(r) {
  if (YIELD_FALLBACK_ENABLED || !r.kg_plant_estimated) return r;
  return {
    ...r,
    kg_plant: r.plantas ? r.kg / r.plantas : null,
    kg_plant_estimated: false,
    kg_plant_source: null,
    kg_plant_averaged_over: null,
  };
}
