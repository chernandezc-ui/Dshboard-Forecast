import sqlite3, openpyxl, csv, re, os, collections
import os
B=os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','..')).replace(os.sep,'/')+'/'
SC=os.path.dirname(os.path.abspath(__file__)).replace(os.sep,'/')+'/'  # Historico_resumen.csv (de resumen_historico.py) y v2.db temporal van aquí
def build(ddl, path):
    if os.path.exists(path): os.remove(path)
    db=sqlite3.connect(path); db.executescript(open(B+'docs/'+ddl,encoding='utf-8').read()); return db
db=build('BOSQUEJO_SQLITE_v2_normalizado.sql', SC+'v2.db')
clave=lambda s: re.sub(r'[^a-z0-9]','',str(s).lower())
def mod(m): return str(int(m)) if isinstance(m,float) and m==int(m) else str(m).strip()
cache={}
def one(sql,args,ins):
    k=(sql,args)
    if k in cache: return cache[k]
    r=db.execute(sql,args).fetchone()
    cache[k]=r[0] if r else db.execute(ins[0],ins[1]).lastrowid
    return cache[k]
fundo=lambda n: one('select fundo_id from fundo where nombre=?',(n,),('insert into fundo(nombre) values(?)',(n,)))
lic=lambda n: one('select licenciatario_id from licenciatario where nombre=?',(n,),('insert into licenciatario(nombre) values(?)',(n,)))
def variedad(n):
    c=clave(n); return one('select variedad_id from variedad where clave=?',(c,),('insert into variedad(nombre,clave) values(?,?)',(str(n).strip(),c)))
def modulo(f,m):
    m=mod(m); t='vivero' if m.lower() in('vivero','test block','incubadora') else 'produccion'; fid=fundo(f)
    return one('select modulo_id from modulo where fundo_id=? and nombre=?',(fid,m),('insert into modulo(fundo_id,nombre,tipo) values(?,?,?)',(fid,m,t)))
def bloque(f,m,v):
    mid=modulo(f,m); vid=variedad(v)
    return one('select bloque_id from bloque where modulo_id=? and variedad_id=?',(mid,vid),('insert into bloque(modulo_id,variedad_id) values(?,?)',(mid,vid)))
def campania(c): db.execute('insert or ignore into campania(campania,anio_inicio) values(?,?)',(c,2000+int(c[:2])))
def bc(bid,camp,cond,lid):
    campania(camp)
    return one('select bc_id from bloque_campania where bloque_id=? and campania=? and condicion=?',(bid,camp,cond),('insert into bloque_campania(bloque_id,campania,condicion,licenciatario_id) values(?,?,?,?)',(bid,camp,cond,lid)))
wb=openpyxl.load_workbook(B+'archivos/automatización del forecast.xlsx',read_only=True,data_only=True)
def rows(n):
    it=wb[n].iter_rows(values_only=True); h=next(it); return h,[r for r in it if any(c is not None for c in r)]
h,P=rows('Programacion')
for r in P:
    camp=re.search(r'\d\d/\d\d',str(r[14])).group(0); bid=bloque(r[1],r[2],r[3]); l=lic(r[13]) if r[13] else None
    b=bc(bid,camp,r[4],l)
    db.execute('insert into programacion_tramo(bc_id,ha,plantas,toneladas,poda_semana,licenciatario_origen,instalacion) values(?,?,?,?,?,?,?)',(b,r[5],r[7],r[8],r[11],r[10],None if r[12] is None else str(r[12])))
h,C=rows('Curva_Proyectada'); h,T=rows('Tiempos')
def perfil(f,v,sp):
    fid=fundo(f); vid=variedad(v); return one('select perfil_id from perfil where fundo_id=? and variedad_id=? and sem_poda=?',(fid,vid,sp),('insert into perfil(fundo_id,variedad_id,sem_poda) values(?,?,?)',(fid,vid,sp)))
for r in T:
    p=perfil(r[0],r[1],r[2]); db.execute('update perfil set semanas_formacion=?,semanas_cosecha=? where perfil_id=?',(r[3],r[4],p))
for r in C:
    p=perfil(r[5],r[0],r[4]); db.execute('insert into curva_perfil(perfil_id,sector,item,curva) values(?,?,?,?)',(p,r[3] or '',r[2],r[1]))
for r in list(openpyxl.load_workbook(B+'archivos/Fechas_Siembra.xlsx',read_only=True,data_only=True)['Hoja1'].iter_rows(values_only=True))[1:]:
    if not r[0]: continue
    bid=bloque(r[0],r[1],r[2]); db.execute('update bloque set siembra=? where bloque_id=?',(r[3].date().isoformat() if r[3] else None,bid))
for r in list(openpyxl.load_workbook(B+'../Matriz de poda.xlsx',read_only=True,data_only=True)['Hoja1'].iter_rows(values_only=True))[1:]:
    if r[0] is None: continue
    v=variedad(r[0]); db.execute('insert into matriz_poda values(?,?,?,?,?,?,?,?)',(v,r[1],r[2],r[3],r[4],r[2],r[3],r[4]))
n=0
for r in csv.DictReader(open(SC+'Historico_resumen.csv',encoding='utf-8-sig')):
    bid=bloque(r['Empresa'],r['Modulo'],r['Variedad']); b=bc(bid,r['Campaña'],'',None)
    db.execute('insert or replace into cosecha_semana values(?,?,?,?,?,?)',(b,r['Sector'],int(r['Semana']),float(r['Kg']),float(r['Ha_Productivas']) if r['Ha_Productivas'] else None,int(r['Plantas_Productivas']) if r['Plantas_Productivas'] else None)); n+=1
db.execute("update campania set kg_control=27424008 where campania='26/27'"); db.commit()
q=lambda s: db.execute(s).fetchall()
print('filas cargadas: tramos',len(P),'curva',len(C),'tiempos',len(T),'histórico',n)
print('tablas maestras:',{t:q(f'select count(*) from {t}')[0][0] for t in ['fundo','modulo','variedad','licenciatario','campania','bloque','bloque_campania','perfil']})
print('26/27 total:',q("select round(kg) from v_total_campania where campania='26/27'"),'| 25/26:',q("select round(kg) from v_total_campania where campania='25/26'"),'| 16/17:',q("select round(kg) from v_total_campania where campania='16/17'"))
print('control:',q('select * from v_control'))
print('bloque-campaña-condición con >1 tramo:',q('select count(*) from v_presupuesto_bloque where tramos>1')[0][0],'de',q('select count(*) from v_presupuesto_bloque')[0][0])
print('bloques: en presupuesto',q('select sum(en_presupuesto),count(*) from v_bloque')[0],'| solo histórico producción',q("select count(*) from v_bloque where en_presupuesto=0 and tipo_modulo='produccion'")[0][0],'| vivero',q("select count(*) from v_bloque where tipo_modulo='vivero'")[0][0])
print('perfiles sin curva/sin tiempos/suma≠1/con celdas vacías:',q('select sum(sin_curva),sum(sin_tiempos),sum(abs(coalesce(suma_curva,0)-1)>0.001),sum(curvas_vacias>0) from v_control_perfil')[0],'| fundos:',q('select nombre from fundo'))
print('siembra con fecha:',q('select count(*) from bloque where siembra is not null')[0][0],'| matriz filas',q('select count(*) from matriz_poda')[0][0])
print('tamaño v2.db KB:',os.path.getsize(SC+'v2.db')//1024)
# v1 size
