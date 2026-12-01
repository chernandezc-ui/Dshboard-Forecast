"""Convierte los bloques @erd del borrador compacto en archivos .erd.json (rejilla explícita de 3 columnas) y arma el .archify.md final con @diagram."""
import json, re, sys, pathlib
sys.stdout.reconfigure(encoding='utf-8')
SC = pathlib.Path(__file__).parent
SRC = (SC / 'compacto.md').read_text(encoding='utf-8')
for a, b in (('semana_poda_key', 'sem_poda_key'), ('semana_instalacion_key', 'sem_instal_key'), ('semana_inicio_key', 'sem_inicio_key')):
    SRC = SRC.replace(a, b)
DEST = SC.parent   # docs/diagramas/fuentes

# (fila, columna) de cada entidad por diagrama: 3 columnas para que el texto no se encoja
COMPACTOS = {'erd-nucleo'}   # 4 columnas: sin rótulos en las relaciones y columnas juntas para que el texto no baje de 10 px
LAYOUT = {
 'erd-nucleo': {
  'dim_campania': (0, 0), 'dim_semana': (0, 1), 'dim_comercial': (0, 2),
  'fact_presupuesto_tramo': (1, 0), 'fact_cosecha_dia': (1, 1), 'fact_superficie_cosecha': (1, 2),
  'dim_bloque': (2, 0), 'fact_poda_real': (2, 1), 'dim_variedad': (2, 2)},
 'erd-curvas': {
  'dim_variedad': (0, 0), 'dim_semana': (0, 1), 'dim_campania': (0, 2),
  'fact_perfil_tiempos': (1, 0), 'fact_curva_perfil': (1, 1), 'fact_matriz_poda': (1, 2),
  'fact_curva_ejecucion': (2, 1), 'dim_bloque': (2, 2)},
 'erd-wish': {
  'dim_campania': (0, 0), 'dim_comercial': (0, 1), 'dim_semana': (0, 2),
  'fact_wish_semana': (1, 0), 'fact_wish_aporte': (1, 1), 'fact_precio': (1, 2),
  'dim_bloque': (2, 0), 'fact_escenario_ajuste': (2, 1), 'dim_escenario': (2, 2),
  'dim_variedad': (3, 0), 'fact_curva_propia_punto': (3, 1)},
 'erd-login': {
  'dim_usuario': (0, 0), 'dim_escenario': (0, 1), 'dim_campania': (0, 2),
  'fact_evento_uso': (1, 0), 'fact_carga': (1, 1), 'fact_control_calidad': (1, 2)},
}
def parse_block(lines):
    ents, fields, rels = {}, {}, []
    for ln in lines:
        c = [x.strip() for x in ln.strip().strip('|').split('|')]
        if c[0].startswith('entity '):
            ents[c[0].split()[1]] = c[1]; fields.setdefault(c[0].split()[1], [])
        elif '>' in c[0] and '.' not in c[0]:
            a, b = [x.strip() for x in c[0].split('>')]
            rels.append((a, b, c[1], c[2] if len(c) > 2 else ''))
        else:
            e, f = c[0].split('.', 1)
            at = {'name': f, 'type': c[1]}
            keys = [k.strip() for k in c[2].split(',')] if len(c) > 2 and c[2] else []
            if keys: at['key'] = keys if len(keys) > 1 else keys[0]
            if len(c) > 3 and c[3]: at['references'] = c[3]
            fields[e].append(at)
    return ents, fields, rels

def build(did, title, lines):
    ents, fields, rels = parse_block(lines)
    lay = LAYOUT[did]
    assert set(lay) == set(ents), (did, set(lay) ^ set(ents))
    out = {'schema_version': 1, 'diagram_type': 'erd',
           'meta': {'title': title, 'locale': 'es', 'quality_profile': 'standard'},
           'layout': {'mode': 'grid', 'gapX': 28 if did in COMPACTOS else 90, 'gapY': 50},
           'entities': [], 'relationships': []}
    for e, label in ents.items():
        w = max(190, int(max(6.5 * (len(a['name']) + len(a['type']) + 1) + 80 for a in fields[e])) + 1)
        r, c = lay[e]
        out['entities'].append({'id': e, 'label': label, 'sublabel': 'hecho' if e.startswith('fact_') else 'dimensión',
                                'row': r, 'col': c, 'width': w, 'attributes': fields[e]})
    for a, b, card, lab in rels:
        fc, tc = card.split(':')
        rel = {'id': f'{a}-a-{b}', 'from': a, 'to': b, 'fromCardinality': fc, 'toCardinality': tc}
        if lab and did not in COMPACTOS: rel['label'] = lab  # el núcleo es el más denso: sin rótulos para que el texto no se encoja
        out['relationships'].append(rel)
    return out

lines = SRC.split('\n')
final, i = [], 0
while i < len(lines):
    m = re.match(r'@erd id=(\S+) title="([^"]+)"', lines[i])
    if not m:
        final.append(lines[i]); i += 1; continue
    did, title = m.groups(); i += 1; block = []
    while i < len(lines) and lines[i].startswith('|'): block.append(lines[i]); i += 1
    spec = build(did, title, block)
    (DEST / f'{did}.erd.json').write_text(json.dumps(spec, ensure_ascii=False, indent=2), encoding='utf-8')
    final.append(f'@diagram erd id={did} title="{title}" source={did}.erd.json')
    print(did, len(spec['entities']), 'entidades', len(spec['relationships']), 'relaciones', [e['width'] for e in spec['entities']][:6])
(DEST / 'modelo_dimensional.archify.md').write_text('\n'.join(final), encoding='utf-8')
