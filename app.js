/* ============================================================
   CONTROL DE TAREAS PRO v2.0
   ============================================================ */
'use strict';

const DB_NAME = 'ControlTareasProV2';
const DB_VERSION = 1;
let db;

// ---------- UTILIDADES ----------
const $ = (s) => document.querySelector(s);
const $$ = (s) => document.querySelectorAll(s);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2,7);
const hoy = () => new Date().toISOString().split('T')[0];
const CODIGO_LEN = 6;

function generarCodigo(){
  return String(Math.floor(100000 + Math.random()*900000));
}

function vibrar(ms=30){
  const cfg = getConfig();
  if(cfg.vibra && navigator.vibrate) navigator.vibrate(ms);
}
function sonido(tipo='ok'){
  const cfg = getConfig();
  if(!cfg.sonido) return;
  try{
    const ctx = new (window.AudioContext||window.webkitAudioContext)();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.connect(g); g.connect(ctx.destination);
    o.frequency.value = tipo==='ok'?880:400;
    g.gain.setValueAtTime(.15,ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(.001,ctx.currentTime+.2);
    o.start(); o.stop(ctx.currentTime+.2);
  }catch(e){}
}
function toast(msg){
  const t = document.createElement('div');
  t.textContent = msg;
  t.style.cssText = `position:fixed;bottom:24px;left:50%;transform:translateX(-50%);
    background:rgba(212,175,55,.95);color:#1a1200;padding:12px 22px;border-radius:30px;
    font-weight:700;font-size:.9rem;z-index:9999;box-shadow:0 10px 30px rgba(0,0,0,.5);
    animation:pop .3s ease;max-width:90%;text-align:center`;
  document.body.appendChild(t);
  setTimeout(()=>t.remove(),2200);
}
function escapeHTML(s){
  return String(s).replace(/[&<>"']/g, m=>({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[m]));
}

// ---------- INDEXEDDB ----------
function abrirDB(){
  return new Promise((resolve,reject)=>{
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e)=>{
      const d = e.target.result;
      if(!d.objectStoreNames.contains('alumnos')){
        const s = d.createObjectStore('alumnos',{keyPath:'id'});
        s.createIndex('grupo','grupo',{unique:false});
        s.createIndex('codigo','codigo',{unique:false});
      }
      if(!d.objectStoreNames.contains('tareas')){
        const s = d.createObjectStore('tareas',{keyPath:'id'});
        s.createIndex('grupo','grupo',{unique:false});
      }
      if(!d.objectStoreNames.contains('entregas')){
        const s = d.createObjectStore('entregas',{keyPath:'id'});
        s.createIndex('alumnoId','alumnoId',{unique:false});
        s.createIndex('tareaId','tareaId',{unique:false});
        s.createIndex('grupo','grupo',{unique:false});
      }
      if(!d.objectStoreNames.contains('config')){
        d.createObjectStore('config',{keyPath:'key'});
      }
    };
    req.onsuccess = e => { db = e.target.result; resolve(db); };
    req.onerror = e => reject(e.target.error);
  });
}
function tx(store, mode='readonly'){ return db.transaction(store, mode).objectStore(store); }
function put(store, obj){
  return new Promise((res,rej)=>{
    const r = tx(store,'readwrite').put(obj);
    r.onsuccess = ()=>res(obj); r.onerror = ()=>rej(r.error);
  });
}
function getAll(store){
  return new Promise((res,rej)=>{
    const r = tx(store).getAll();
    r.onsuccess = ()=>res(r.result); r.onerror = ()=>rej(r.error);
  });
}
function del(store, id){
  return new Promise((res,rej)=>{
    const r = tx(store,'readwrite').delete(id);
    r.onsuccess = ()=>res(); r.onerror = ()=>rej(r.error);
  });
}
function getById(store, id){
  return new Promise((res,rej)=>{
    const r = tx(store).get(id);
    r.onsuccess = ()=>res(r.result); r.onerror = ()=>rej(r.error);
  });
}

// ---------- CONFIG ----------
const CONFIG_DEFAULT = {
  clave: '1234',
  escuela: 'Mi Escuela',
  profesor: 'Prof. Docente',
  color: '#d4af37',
  sonido: false,
  vibra: true
};
let _configCache = null;
async function cargarConfig(){
  const items = await getAll('config');
  const cfg = {...CONFIG_DEFAULT};
  items.forEach(i => cfg[i.key] = i.value);
  _configCache = cfg;
  return cfg;
}
function getConfig(){ return _configCache || CONFIG_DEFAULT; }
async function guardarConfig(parcial){
  const cfg = {...getConfig(), ...parcial};
  _configCache = cfg;
  for(const k in parcial) await put('config',{key:k,value:parcial[k]});
  aplicarColor(cfg.color);
}
function aplicarColor(color){
  document.documentElement.style.setProperty('--gold', color);
  document.documentElement.style.setProperty('--gold-l', aclarar(color,30));
  document.documentElement.style.setProperty('--gold-d', oscurecer(color,40));
}
function aclarar(hex, pct){
  const n = parseInt(hex.slice(1),16);
  const r = Math.min(255,(n>>16)+pct*2.55);
  const g = Math.min(255,((n>>8)&255)+pct*2.55);
  const b = Math.min(255,(n&255)+pct*2.55);
  return '#'+[r,g,b].map(v=>Math.round(v).toString(16).padStart(2,'0')).join('');
}
function oscurecer(hex, pct){
  const n = parseInt(hex.slice(1),16);
  const r = Math.max(0,(n>>16)-pct*2.55);
  const g = Math.max(0,((n>>8)&255)-pct*2.55);
  const b = Math.max(0,(n&255)-pct*2.55);
  return '#'+[r,g,b].map(v=>Math.round(v).toString(16).padStart(2,'0')).join('');
}

// ---------- ESTADO ----------
let fotoActualBase64 = null;
let editandoAlumnoId = null;
let fotoEditBase64 = null;
let alumnoLogueado = null;
let masivoNombres = [];

// ---------- ARRANQUE ----------
window.addEventListener('DOMContentLoaded', async () => {
  await abrirDB();
  await cargarConfig();
  const cfg = getConfig();
  aplicarColor(cfg.color);
  $('#cfgClave').value = cfg.clave;
  $('#cfgEscuela').value = cfg.escuela;
  $('#cfgProfesor').value = cfg.profesor;
  $('#cfgColor').value = cfg.color;
  $('#cfgSonido').checked = cfg.sonido;
  $('#cfgVibra').checked = cfg.vibra;

  setTimeout(()=>{
    $('#splash').classList.add('hide');
    $('#app').classList.remove('hidden');
  }, 1400);

  bindEventos();
  if('serviceWorker' in navigator){
    navigator.serviceWorker.register('service-worker.js').catch(()=>{});
  }
});

function bindEventos(){
  // Login tabs
  $$('.login-tab').forEach(t => t.onclick = ()=>{
    $$('.login-tab').forEach(x=>x.classList.remove('active'));
    t.classList.add('active');
    if(t.dataset.mode==='docente'){
      $('#loginDocente').classList.remove('hidden');
      $('#loginAlumno').classList.add('hidden');
    }else{
      $('#loginDocente').classList.add('hidden');
      $('#loginAlumno').classList.remove('hidden');
    }
    $('#loginMsg').textContent = '';
  });

  $('#btnLoginDocente').onclick = loginDocente;
  $('#inputClaveDocente').addEventListener('keydown', e=>{ if(e.key==='Enter') loginDocente(); });
  $('#btnLoginAlumno').onclick = loginAlumno;
  $('#inputCodigoAlumno').addEventListener('keydown', e=>{ if(e.key==='Enter') loginAlumno(); });

  // Tabs docente
  $$('#viewDocente .tab').forEach(t => t.onclick = ()=>{
    $$('#viewDocente .tab').forEach(x=>x.classList.remove('active'));
    t.classList.add('active');
    $$('#viewDocente .tab-content').forEach(c=>c.classList.remove('active'));
    $('#tab-'+t.dataset.tab).classList.add('active');
    if(t.dataset.tab==='alumnos') renderAlumnosTab();
    if(t.dataset.tab==='tareas') renderTareasTab();
    if(t.dataset.tab==='entregas') renderEntregasTab();
    if(t.dataset.tab==='resumen') renderResumenTab();
  });

  // Alumno foto
  $('#btnFoto').onclick = ()=> $('#alumnoFoto').click();
  $('#alumnoFoto').onchange = leerFotoNuevo;
  $('#btnQuitarFoto').onclick = ()=>{
    fotoActualBase64 = null;
    $('#fotoPreview').classList.add('hidden');
    $('#btnQuitarFoto').classList.add('hidden');
  };

  // Add alumno
  $('#btnAddAlumno').onclick = agregarAlumno;
  $('#btnCancelEdit').onclick = cancelarEdicion;

  // Masivo
  $('#btnCargarMasivo').onclick = procesarArchivoMasivo;

  // Buscar
  $('#buscarAlumno').oninput = ()=> renderListaAlumnos();

  // Tareas
  $('#btnAddTarea').onclick = agregarTarea;
  $('#filtroGrupoTareas').onchange = ()=> renderTareas();

  // Entregas
  $('#entregaGrupo').onchange = ()=> renderEntregaGrid();

  // Resumen
  $('#resumenGrupo').onchange = ()=> renderResumenGrid();

  // Editar alumno modal
  $('#btnEditFoto').onclick = ()=> $('#editFoto').click();
  $('#editFoto').onchange = leerFotoEdit;
  $('#btnEditQuitarFoto').onclick = ()=>{
    fotoEditBase64 = null;
    $('#editFotoPreview').classList.add('hidden');
    $('#btnEditQuitarFoto').classList.add('hidden');
  };
  $('#btnGuardarEdit').onclick = guardarEdicionAlumno;
  $('#btnCerrarEdit').onclick = ()=> $('#modalEditarAlumno').classList.add('hidden');

  // Config
  $('#btnConfig').onclick = ()=> $('#modalConfig').classList.remove('hidden');
  $('#btnCerrarCfg').onclick = ()=> $('#modalConfig').classList.add('hidden');
  $('#btnGuardarCfg').onclick = guardarConfigForm;
  $('#btnLogout').onclick = logout;

  // Poster
  $('#btnCerrarPoster').onclick = ()=> $('#modalPoster').classList.add('hidden');
  $('#btnCompartirPoster').onclick = compartirPoster;
  $('#btnPosterAlumno').onclick = ()=> generarPoster(alumnoLogueado);
  $('#btnWhatsAppAlumno').onclick = ()=> compartirWhatsApp(alumnoLogueado);

  // Modal resumen alumno — cerrar al tocar fuera
  $('#modalResumenAlumno').onclick = (e)=>{
    if(e.target.id==='modalResumenAlumno') e.target.classList.add('hidden');
  };

  $('#tareaFecha').value = hoy();
}

// ---------- LOGIN ----------
function loginDocente(){
  const cfg = getConfig();
  const val = $('#inputClaveDocente').value.trim();
  if(val === cfg.clave){
    vibrar(30); sonido('ok');
    $('#loginMsg').textContent = '';
    $('#inputClaveDocente').value = '';
    irADocente();
  }else{
    vibrar(80);
    $('#loginMsg').textContent = '❌ Clave incorrecta';
  }
}

async function loginAlumno(){
  const codigo = $('#inputCodigoAlumno').value.trim();
  if(codigo.length !== CODIGO_LEN){
    $('#loginMsg').textContent = '❌ El código debe tener 6 dígitos';
    vibrar(60);
    return;
  }
  const alumnos = await getAll('alumnos');
  const alumno = alumnos.find(a=>a.codigo === codigo);
  if(!alumno){
    $('#loginMsg').textContent = '❌ Código no encontrado';
    vibrar(60);
    return;
  }
  vibrar(30); sonido('ok');
  $('#loginMsg').textContent = '';
  $('#inputCodigoAlumno').value = '';
  alumnoLogueado = alumno;
  irAAlumno();
}

function irADocente(){
  $$('.view').forEach(x=>x.classList.add('hidden'));
  $('#viewDocente').classList.remove('hidden');
  $('#btnConfig').classList.remove('hidden');
  $('#btnLogout').classList.remove('hidden');
  renderAlumnosTab();
}

function irAAlumno(){
  $$('.view').forEach(x=>x.classList.add('hidden'));
  $('#viewAlumno').classList.remove('hidden');
  $('#btnConfig').classList.add('hidden');
  $('#btnLogout').classList.remove('hidden');
  renderAlumnoVista();
}

function logout(){
  alumnoLogueado = null;
  $$('.view').forEach(x=>x.classList.add('hidden'));
  $('#viewLogin').classList.remove('hidden');
  $('#btnConfig').classList.add('hidden');
  $('#btnLogout').classList.add('hidden');
  $('#loginMsg').textContent = '';
  vibrar(20);
}

// ============================================================
// ALUMNOS
// ============================================================
function leerFotoNuevo(e){
  const file = e.target.files[0];
  if(!file) return;
  const reader = new FileReader();
  reader.onload = ev =>{
    fotoActualBase64 = ev.target.result;
    const img = $('#fotoPreview');
    img.src = fotoActualBase64;
    img.classList.remove('hidden');
    $('#btnQuitarFoto').classList.remove('hidden');
  };
  reader.readAsDataURL(file);
}

function leerFotoEdit(e){
  const file = e.target.files[0];
  if(!file) return;
  const reader = new FileReader();
  reader.onload = ev =>{
    fotoEditBase64 = ev.target.result;
    const img = $('#editFotoPreview');
    img.src = fotoEditBase64;
    img.classList.remove('hidden');
    $('#btnEditQuitarFoto').classList.remove('hidden');
  };
  reader.readAsDataURL(file);
}

async function agregarAlumno(){
  const nombre = $('#alumnoNombre').value.trim();
  const grupo = $('#alumnoGrupo').value.trim();
  const asignatura = $('#alumnoAsignatura').value.trim();
  if(!nombre || !grupo || !asignatura){
    toast('Completa todos los campos');
    return;
  }
  // Generar código único
  let codigo = generarCodigo();
  const todos = await getAll('alumnos');
  const codigosExistentes = new Set(todos.map(a=>a.codigo));
  while(codigosExistentes.has(codigo)) codigo = generarCodigo();

  const alumno = {
    id: uid(), nombre, grupo, asignatura,
    codigo, foto: fotoActualBase64 || null,
    creado: Date.now()
  };
  await put('alumnos', alumno);
  vibrar(30); sonido('ok');
  toast(`✅ Alumno agregado · Código: ${codigo}`);
  limpiarFormAlumno();
  await renderAlumnosTab();
}

function limpiarFormAlumno(){
  $('#alumnoNombre').value = '';
  $('#alumnoGrupo').value = '';
  $('#alumnoAsignatura').value = '';
  fotoActualBase64 = null;
  $('#fotoPreview').classList.add('hidden');
  $('#btnQuitarFoto').classList.add('hidden');
  $('#alumnoFoto').value = '';
}

async function renderAlumnosTab(){
  await actualizarDatalists();
  await renderListaAlumnos();
}

async function actualizarDatalists(){
  const alumnos = await getAll('alumnos');
  const grupos = [...new Set(alumnos.map(a=>a.grupo))].sort();
  const asignaturas = [...new Set(alumnos.map(a=>a.asignatura))].sort();
  $('#gruposList').innerHTML = grupos.map(g=>`<option value="${escapeHTML(g)}">`).join('');
  $('#asignaturasList').innerHTML = asignaturas.map(a=>`<option value="${escapeHTML(a)}">`).join('');
}

async function renderListaAlumnos(){
  const alumnos = await getAll('alumnos');
  const filtro = ($('#buscarAlumno').value || '').toLowerCase().trim();
  const filtrados = filtro
    ? alumnos.filter(a => a.nombre.toLowerCase().includes(filtro) || a.grupo.toLowerCase().includes(filtro))
    : alumnos;
  filtrados.sort((a,b)=> a.nombre.localeCompare(b.nombre));

  const cont = $('#listaAlumnos');
  if(filtrados.length === 0){
    cont.innerHTML = '<p class="muted" style="text-align:center;padding:20px">No hay alumnos</p>';
    return;
  }
  cont.innerHTML = filtrados.map(a=>{
    const inicial = a.nombre.trim().charAt(0).toUpperCase();
    const fotoHTML = a.foto
      ? `<img class="item-foto" src="${a.foto}" alt="">`
      : `<div class="item-foto">${inicial}</div>`;
    return `
    <div class="item">
      ${fotoHTML}
      <div class="item-info">
        <strong>${escapeHTML(a.nombre)}</strong>
        <span>${escapeHTML(a.grupo)} · ${escapeHTML(a.asignatura)}</span>
      </div>
      <span class="item-codigo">${a.codigo}</span>
      <div class="item-actions">
        <button class="edit" data-id="${a.id}" title="Editar">✏️</button>
        <button class="del" data-id="${a.id}" title="Eliminar">🗑️</button>
      </div>
    </div>`;
  }).join('');

  cont.querySelectorAll('.edit').forEach(b=>{
    b.onclick = ()=> abrirEdicionAlumno(b.dataset.id);
  });
  cont.querySelectorAll('.del').forEach(b=>{
    b.onclick = ()=> eliminarAlumno(b.dataset.id);
  });
}

async function eliminarAlumno(id){
  if(!confirm('¿Eliminar este alumno y todas sus entregas?')) return;
  await del('alumnos', id);
  const entregas = await getAll('entregas');
  for(const e of entregas){ if(e.alumnoId === id) await del('entregas', e.id); }
  vibrar(50); toast('Eliminado');
  await renderAlumnosTab();
}

// ---------- EDITAR ALUMNO ----------
async function abrirEdicionAlumno(id){
  const alumno = await getById('alumnos', id);
  if(!alumno) return;
  editandoAlumnoId = id;
  fotoEditBase64 = alumno.foto || null;

  $('#editNombre').value = alumno.nombre;
  $('#editGrupo').value = alumno.grupo;
  $('#editAsignatura').value = alumno.asignatura;
  $('#editCodigo').value = alumno.codigo;

  if(alumno.foto){
    $('#editFotoPreview').src = alumno.foto;
    $('#editFotoPreview').classList.remove('hidden');
    $('#btnEditQuitarFoto').classList.remove('hidden');
  }else{
    $('#editFotoPreview').classList.add('hidden');
    $('#btnEditQuitarFoto').classList.add('hidden');
  }
  $('#modalEditarAlumno').classList.remove('hidden');
}

async function guardarEdicionAlumno(){
  if(!editandoAlumnoId) return;
  const nombre = $('#editNombre').value.trim();
  const grupo = $('#editGrupo').value.trim();
  const asignatura = $('#editAsignatura').value.trim();
  const codigo = $('#editCodigo').value.trim();

  if(!nombre || !grupo || !asignatura){
    toast('Completa nombre, grupo y asignatura');
    return;
  }
  if(codigo.length !== CODIGO_LEN || !/^\d{6}$/.test(codigo)){
    toast('El código debe ser de 6 dígitos numéricos');
    return;
  }
  // Verificar que el código no esté usado por otro alumno
  const todos = await getAll('alumnos');
  const duplicado = todos.find(a => a.codigo === codigo && a.id !== editandoAlumnoId);
  if(duplicado){
    toast('Ese código ya lo usa otro alumno');
    return;
  }

  const alumno = await getById('alumnos', editandoAlumnoId);
  alumno.nombre = nombre;
  alumno.grupo = grupo;
  alumno.asignatura = asignatura;
  alumno.codigo = codigo;
  alumno.foto = fotoEditBase64 || null;
  await put('alumnos', alumno);

  vibrar(30); sonido('ok');
  toast('✅ Alumno actualizado');
  $('#modalEditarAlumno').classList.add('hidden');
  editandoAlumnoId = null;
  fotoEditBase64 = null;
  await renderAlumnosTab();
}

function cancelarEdicion(){
  editandoAlumnoId = null;
  fotoActualBase64 = null;
  $('#modalEditarAlumno').classList.add('hidden');
  limpiarFormAlumno();
}

// ============================================================
// CARGA MASIVA (TXT / CSV / XLSX)
// ============================================================
async function procesarArchivoMasivo(){
  const file = $('#archivoMasivo').files[0];
  const grupo = $('#masivoGrupo').value.trim();
  const asignatura = $('#masivoAsignatura').value.trim();
  if(!file){ toast('Selecciona un archivo'); return; }
  if(!grupo || !asignatura){ toast('Indica grupo y asignatura por defecto'); return; }

  const ext = file.name.split('.').pop().toLowerCase();
  let nombres = [];

  try{
    if(ext === 'txt'){
      const texto = await file.text();
      nombres = texto.split(/\r?\n/).map(l=>l.trim()).filter(l=>l.length>0);
    }else if(ext === 'csv'){
      const texto = await file.text();
      nombres = texto.split(/\r?\n/).map(l=>{
        const first = l.split(/[;,]/)[0].trim();
        return first;
      }).filter(l=>l.length>0);
    }else if(ext === 'xlsx' || ext === 'xls'){
      const data = await file.arrayBuffer();
      const wb = XLSX.read(data, {type:'array'});
      const sheet = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json(sheet, {header:1});
      // Tomar columna A, saltar encabezado si parece "nombre"
      rows.forEach((r,i)=>{
        const cell = (r[0]||'').toString().trim();
        if(!cell) return;
        if(i===0 && /nombre|alumno/i.test(cell)) return;
        nombres.push(cell);
      });
    }else{
      toast('Formato no soportado');
      return;
    }
  }catch(err){
    console.error(err);
    toast('Error al leer el archivo');
    return;
  }

  if(nombres.length === 0){
    toast('No se encontraron nombres en el archivo');
    return;
  }

  masivoNombres = nombres;
  mostrarPreviewMasivo(nombres, grupo, asignatura);
}

function mostrarPreviewMasivo(nombres, grupo, asignatura){
  const cont = $('#masivoPreview');
  cont.innerHTML = `
    <div class="masivo-list">
      <strong style="color:var(--gold)">Se agregarán ${nombres.length} alumnos a ${escapeHTML(grupo)} · ${escapeHTML(asignatura)}</strong>
      ${nombres.slice(0,10).map((n,i)=>`<div class="line">${i+1}. ${escapeHTML(n)}</div>`).join('')}
      ${nombres.length>10?`<div class="line">… y ${nombres.length-10} más</div>`:''}
    </div>
    <button id="btnConfirmarMasivo" class="btn btn-gold">✅ Confirmar e importar</button>
  `;
  $('#btnConfirmarMasivo').onclick = ()=> confirmarMasivo(nombres, grupo, asignatura);
}

async function confirmarMasivo(nombres, grupo, asignatura){
  const existentes = await getAll('alumnos');
  const codigosUsados = new Set(existentes.map(a=>a.codigo));
  const nuevos = [];

  for(const nombre of nombres){
    let codigo = generarCodigo();
    while(codigosUsados.has(codigo)) codigo = generarCodigo();
    codigosUsados.add(codigo);
    const alumno = {
      id: uid(), nombre, grupo, asignatura,
      codigo, foto: null, creado: Date.now()
    };
    await put('alumnos', alumno);
    nuevos.push(alumno);
  }
  vibrar(40); sonido('ok');
  toast(`✅ ${nuevos.length} alumnos importados`);
  $('#masivoPreview').innerHTML = '';
  $('#archivoMasivo').value = '';
  $('#masivoGrupo').value = '';
  $('#masivoAsignatura').value = '';
  await renderAlumnosTab();
}

// ============================================================
// TAREAS (por grupo)
// ============================================================
async function agregarTarea(){
  const grupo = $('#tareaGrupo').value.trim();
  const fecha = $('#tareaFecha').value;
  const nombre = $('#tareaNombre').value.trim();
  if(!grupo || !fecha || !nombre){
    toast('Completa grupo, fecha y nombre');
    return;
  }
  const tarea = { id: uid(), grupo, fecha, nombre, creado: Date.now() };
  await put('tareas', tarea);
  vibrar(30); sonido('ok');
  toast('✅ Tarea registrada');
  $('#tareaNombre').value = '';
  await renderTareasTab();
}

async function renderTareasTab(){
  await actualizarDatalists();
  const alumnos = await getAll('alumnos');
  const grupos = [...new Set(alumnos.map(a=>a.grupo))].sort();
  const sel = $('#filtroGrupoTareas');
  const cur = sel.value;
  sel.innerHTML = `<option value="">Todos los grupos</option>` +
    grupos.map(g=>`<option value="${escapeHTML(g)}">${escapeHTML(g)}</option>`).join('');
  if(cur && grupos.includes(cur)) sel.value = cur;
  await renderTareas();
}

async function renderTareas(){
  const tareas = await getAll('tareas');
  const filtro = $('#filtroGrupoTareas').value;
  const filtradas = (filtro ? tareas.filter(t=>t.grupo===filtro) : tareas)
    .sort((a,b)=> b.fecha.localeCompare(a.fecha));

  const cont = $('#listaTareas');
  if(filtradas.length === 0){
    cont.innerHTML = '<p class="muted" style="text-align:center;padding:20px">No hay tareas</p>';
    return;
  }
  cont.innerHTML = filtradas.map(t=>`
    <div class="item">
      <div class="item-info">
        <strong>${escapeHTML(t.nombre)}</strong>
        <span>📅 ${t.fecha} · 👥 ${escapeHTML(t.grupo)}</span>
      </div>
      <div class="item-actions">
        <button class="del" data-id="${t.id}">🗑️</button>
      </div>
    </div>
  `).join('');
  cont.querySelectorAll('.del').forEach(b=>{
    b.onclick = async ()=>{
      if(!confirm('¿Eliminar esta tarea? Se borrarán sus entregas.')) return;
      await del('tareas', b.dataset.id);
      const entregas = await getAll('entregas');
      for(const e of entregas){ if(e.tareaId === b.dataset.id) await del('entregas', e.id); }
      vibrar(50);
      await renderTareas();
    };
  });
}

// ============================================================
// ENTREGAS (grid de chequeo)
// ============================================================
async function renderEntregasTab(){
  const alumnos = await getAll('alumnos');
  const grupos = [...new Set(alumnos.map(a=>a.grupo))].sort();
  const sel = $('#entregaGrupo');
  const cur = sel.value;
  sel.innerHTML = `<option value="">— Selecciona grupo —</option>` +
    grupos.map(g=>`<option value="${escapeHTML(g)}">${escapeHTML(g)}</option>`).join('');
  if(cur && grupos.includes(cur)) sel.value = cur;
  if(!sel.value && grupos.length) sel.value = grupos[0];
  await renderEntregaGrid();
}

async function renderEntregaGrid(){
  const grupo = $('#entregaGrupo').value;
  const cont = $('#entregaGridWrap');
  if(!grupo){
    cont.innerHTML = '<p class="muted" style="text-align:center;padding:20px">Selecciona un grupo</p>';
    return;
  }
  const alumnos = (await getAll('alumnos'))
    .filter(a=>a.grupo===grupo)
    .sort((a,b)=> a.nombre.localeCompare(b.nombre));
  const tareas = (await getAll('tareas'))
    .filter(t=>t.grupo===grupo)
    .sort((a,b)=> a.fecha.localeCompare(b.fecha));
  const entregas = await getAll('entregas');

  if(alumnos.length === 0){
    cont.innerHTML = '<p class="muted" style="text-align:center;padding:20px">No hay alumnos en este grupo</p>';
    return;
  }
  if(tareas.length === 0){
    cont.innerHTML = '<p class="muted" style="text-align:center;padding:20px">No hay tareas para este grupo</p>';
    return;
  }

  // Mapa de entregas: alumnoId|tareaId -> entrega
  const mapEntregas = new Map();
  entregas.forEach(e=>{
    if(e.grupo === grupo) mapEntregas.set(e.alumnoId+'|'+e.tareaId, e);
  });

  const thead = `
    <thead><tr>
      <th class="sticky-col">Alumno</th>
      ${tareas.map(t=>`<th title="${escapeHTML(t.nombre)}">${t.fecha.slice(5)}<br><span style="font-weight:400;font-size:.65rem">${escapeHTML(t.nombre.slice(0,12))}</span></th>`).join('')}
    </tr></thead>
  `;

  const tbody = alumnos.map(a=>{
    const celdas = tareas.map(t=>{
      const key = a.id+'|'+t.id;
      const ent = mapEntregas.get(key);
      const activa = ent && ent.estado === 'entregada';
      return `<td><span class="check-cell ${activa?'on':''}" data-alumno="${a.id}" data-tarea="${t.id}" data-estado="${activa?'entregada':''}">${activa?'✓':'·'}</span></td>`;
    }).join('');
    return `
      <tr>
        <td class="sticky-col">
          <div class="nombre-cell">
            <span class="txt">${escapeHTML(a.nombre)}</span>
          </div>
        </td>
        ${celdas}
      </tr>
    `;
  }).join('');

  cont.innerHTML = `<div class="grid-wrap"><table class="grid">${thead}<tbody>${tbody}</tbody></table></div>`;

  // Bind clicks
  cont.querySelectorAll('.check-cell').forEach(cell=>{
    cell.onclick = async ()=>{
      const alumnoId = cell.dataset.alumno;
      const tareaId = cell.dataset.tarea;
      await toggleEntrega(alumnoId, tareaId, grupo, cell);
    };
  });
}

async function toggleEntrega(alumnoId, tareaId, grupo, cell){
  const entregas = await getAll('entregas');
  const existente = entregas.find(e => e.alumnoId===alumnoId && e.tareaId===tareaId);

  if(existente){
    if(existente.estado === 'entregada'){
      // Pasar a no entregada
      existente.estado = 'no-entregada';
      await put('entregas', existente);
      cell.classList.remove('on');
      cell.classList.add('off');
      cell.textContent = '✗';
    }else{
      // Volver a entregada
      existente.estado = 'entregada';
      await put('entregas', existente);
      cell.classList.remove('off');
      cell.classList.add('on');
      cell.textContent = '✓';
    }
  }else{
    const nueva = {
      id: uid(), alumnoId, tareaId, grupo,
      estado: 'entregada', fecha: Date.now()
    };
    await put('entregas', nueva);
    cell.classList.add('on');
    cell.textContent = '✓';
  }
  vibrar(15);
}

// ============================================================
// RESUMEN (grid de consulta)
// ============================================================
async function renderResumenTab(){
  const alumnos = await getAll('alumnos');
  const grupos = [...new Set(alumnos.map(a=>a.grupo))].sort();
  const sel = $('#resumenGrupo');
  const cur = sel.value;
  sel.innerHTML = `<option value="">— Selecciona grupo —</option>` +
    grupos.map(g=>`<option value="${escapeHTML(g)}">${escapeHTML(g)}</option>`).join('');
  if(cur && grupos.includes(cur)) sel.value = cur;
  if(!sel.value && grupos.length) sel.value = grupos[0];
  await renderResumenGrid();
}

async function renderResumenGrid(){
  const grupo = $('#resumenGrupo').value;
  const cont = $('#resumenGridWrap');
  if(!grupo){
    cont.innerHTML = '<p class="muted" style="text-align:center;padding:20px">Selecciona un grupo</p>';
    return;
  }
  const alumnos = (await getAll('alumnos'))
    .filter(a=>a.grupo===grupo)
    .sort((a,b)=> a.nombre.localeCompare(b.nombre));
  const tareas = (await getAll('tareas'))
    .filter(t=>t.grupo===grupo)
    .sort((a,b)=> a.fecha.localeCompare(b.fecha));
  const entregas = await getAll('entregas');

  if(alumnos.length === 0){
    cont.innerHTML = '<p class="muted" style="text-align:center;padding:20px">No hay alumnos en este grupo</p>';
    return;
  }
  if(tareas.length === 0){
    cont.innerHTML = '<p class="muted" style="text-align:center;padding:20px">No hay tareas para este grupo</p>';
    return;
  }

  const mapEntregas = new Map();
  entregas.forEach(e=>{
    if(e.grupo === grupo) mapEntregas.set(e.alumnoId+'|'+e.tareaId, e);
  });

  const thead = `
    <thead><tr>
      <th class="sticky-col">Alumno</th>
      ${tareas.map(t=>`<th title="${escapeHTML(t.nombre)}">${t.fecha.slice(5)}<br><span style="font-weight:400;font-size:.65rem">${escapeHTML(t.nombre.slice(0,12))}</span></th>`).join('')}
      <th>%</th>
    </tr></thead>
  `;

  const tbody = alumnos.map(a=>{
    const celdas = tareas.map(t=>{
      const ent = mapEntregas.get(a.id+'|'+t.id);
      const estado = ent ? ent.estado : null;
      let cls = 'check-cell';
      let txt = '·';
      if(estado === 'entregada'){ cls += ' on'; txt = '✓'; }
      else if(estado === 'no-entregada'){ cls += ' off'; txt = '✗'; }
      return `<td><span class="${cls}" style="cursor:default">${txt}</span></td>`;
    }).join('');

    const entregadas = tareas.filter(t=>{
      const ent = mapEntregas.get(a.id+'|'+t.id);
      return ent && ent.estado==='entregada';
    }).length;
    const pct = tareas.length ? Math.round(entregadas / tareas.length * 100) : 0;
    const color = pct >= 80 ? '#22c55e' : pct >= 50 ? '#eab308' : '#ef4444';

    return `
      <tr>
        <td class="sticky-col">
          <div class="nombre-cell">
            <button class="btn-report" data-alumno="${a.id}" title="Ver reporte">📄</button>
            <span class="txt">${escapeHTML(a.nombre)}</span>
          </div>
        </td>
        ${celdas}
        <td>
          <div class="pct-cell">
            <span class="num" style="color:${color}">${pct}%</span>
            <div class="pct-bar"><div class="pct-fill" style="width:${pct}%;background:${color}"></div></div>
          </div>
        </td>
      </tr>
    `;
  }).join('');

  cont.innerHTML = `<div class="grid-wrap"><table class="grid">${thead}<tbody>${tbody}</tbody></table></div>`;

  cont.querySelectorAll('.btn-report').forEach(b=>{
    b.onclick = ()=> abrirResumenAlumno(b.dataset.alumno, grupo);
  });
}

// ---------- MODAL RESUMEN ALUMNO ----------
async function abrirResumenAlumno(alumnoId, grupo){
  const alumno = await getById('alumnos', alumnoId);
  if(!alumno) return;
  const tareas = (await getAll('tareas'))
    .filter(t=>t.grupo===grupo)
    .sort((a,b)=> a.fecha.localeCompare(b.fecha));
  const entregas = await getAll('entregas');
  const mapEntregas = new Map();
  entregas.forEach(e=>{
    if(e.alumnoId===alumnoId) mapEntregas.set(e.tareaId, e);
  });

  const total = tareas.length;
  const entregadas = tareas.filter(t=>{
    const e = mapEntregas.get(t.id);
    return e && e.estado==='entregada';
  }).length;
  const noEntregadas = tareas.filter(t=>{
    const e = mapEntregas.get(t.id);
    return e && e.estado==='no-entregada';
  }).length;
  const pendientes = total - entregadas - noEntregadas;
  const pct = total ? Math.round(entregadas/total*100) : 0;
  const color = pct>=80 ? '#22c55e' : pct>=50 ? '#eab308' : '#ef4444';

  const cfg = getConfig();
  const filas = tareas.map(t=>{
    const e = mapEntregas.get(t.id);
    const est = e ? e.estado : 'pendiente';
    const icon = est==='entregada' ? '✅' : est==='no-entregada' ? '❌' : '⏳';
    return `
      <tr>
        <td>${t.fecha}</td>
        <td style="text-align:left">${escapeHTML(t.nombre)}</td>
        <td>${icon}</td>
      </tr>
    `;
  }).join('');

  const fotoHTML = alumno.foto
    ? `<img src="${alumno.foto}" style="width:80px;height:80px;border-radius:50%;border:3px solid var(--gold);object-fit:cover">`
    : `<div style="width:80px;height:80px;border-radius:50%;border:3px solid var(--gold);display:flex;align-items:center;justify-content:center;font-size:2rem;color:var(--gold);font-weight:800">${escapeHTML(alumno.nombre.charAt(0).toUpperCase())}</div>`;

  $('#modalResumenContent').innerHTML = `
    <div style="display:flex;align-items:center;gap:14px;margin-bottom:16px">
      ${fotoHTML}
      <div style="flex:1;min-width:0">
        <h3 style="margin:0">${escapeHTML(alumno.nombre)}</h3>
        <p class="muted" style="margin-top:4px">${escapeHTML(alumno.grupo)} · ${escapeHTML(alumno.asignatura)}</p>
        <p class="muted" style="font-size:.78rem;margin-top:2px">Código: <b style="color:var(--gold)">${alumno.codigo}</b></p>
      </div>
    </div>
    <div class="stat-grid">
      <div class="stat"><strong>${total}</strong><span>TOTAL</span></div>
      <div class="stat"><strong style="color:#22c55e">${entregadas}</strong><span>ENTREGADAS</span></div>
      <div class="stat"><strong style="color:#ef4444">${noEntregadas}</strong><span>NO ENTREGADAS</span></div>
      <div class="stat"><strong style="color:${color}">${pct}%</strong><span>CUMPLIMIENTO</span></div>
    </div>
    <div style="margin-top:14px">
      <div class="pct-bar"><div class="pct-fill" style="width:${pct}%;background:${color}"></div></div>
    </div>
    <h3 style="margin-top:18px;font-size:.95rem">Detalle</h3>
    <div class="grid-wrap">
      <table class="grid" style="width:100%">
        <thead><tr><th>Fecha</th><th>Tarea</th><th>Estado</th></tr></thead>
        <tbody>${filas || '<tr><td colspan="3" class="muted">Sin tareas</td></tr>'}</tbody>
      </table>
    </div>
    <div class="modal-actions" style="margin-top:16px;flex-direction:column">
      <button id="btnPosterDesdeModal" class="btn btn-gold">🖼️ Generar poster</button>
      <button id="btnWhatsDesdeModal" class="btn btn-whatsapp">💬 Compartir WhatsApp</button>
      <button id="btnCerrarModalResumen" class="btn btn-ghost">Cerrar</button>
    </div>
  `;
  $('#modalResumenAlumno').classList.remove('hidden');
  $('#btnCerrarModalResumen').onclick = ()=> $('#modalResumenAlumno').classList.add('hidden');
  $('#btnPosterDesdeModal').onclick = ()=>{
    $('#modalResumenAlumno').classList.add('hidden');
    generarPoster(alumno, grupo);
  };
  $('#btnWhatsDesdeModal').onclick = ()=> compartirWhatsApp(alumno, grupo);
}

// ============================================================
// VISTA ALUMNO
// ============================================================
async function renderAlumnoVista(){
  const alumno = alumnoLogueado;
  if(!alumno){ return; }
  const grupo = alumno.grupo;
  const tareas = (await getAll('tareas'))
    .filter(t=>t.grupo===grupo)
    .sort((a,b)=> a.fecha.localeCompare(b.fecha));
  const entregas = await getAll('entregas');
  const misEntregas = new Map();
  entregas.filter(e=>e.alumnoId===alumno.id).forEach(e=> misEntregas.set(e.tareaId, e));

  // Header
  const inicial = alumno.nombre.trim().charAt(0).toUpperCase();
  const fotoHTML = alumno.foto
    ? `<img src="${alumno.foto}" style="width:70px;height:70px;border-radius:50%;border:3px solid var(--gold);object-fit:cover">`
    : `<div style="width:70px;height:70px;border-radius:50%;border:3px solid var(--gold);display:flex;align-items:center;justify-content:center;font-size:1.8rem;color:var(--gold);font-weight:800">${inicial}</div>`;
  $('#alumnoHeader').innerHTML = `
    <div style="display:flex;align-items:center;gap:14px">
      ${fotoHTML}
      <div>
        <h3 style="margin:0">${escapeHTML(alumno.nombre)}</h3>
        <p class="muted" style="margin-top:4px">${escapeHTML(alumno.grupo)} · ${escapeHTML(alumno.asignatura)}</p>
      </div>
    </div>
  `;

  // Lista de tareas
  const cont = $('#alumnoTareasList');
  if(tareas.length === 0){
    cont.innerHTML = '<p class="muted" style="text-align:center;padding:14px">No hay tareas registradas para tu grupo</p>';
  }else{
    cont.innerHTML = tareas.map(t=>{
      const e = misEntregas.get(t.id);
      const est = e ? e.estado : 'pendiente';
      const icon = est==='entregada' ? '✅' : est==='no-entregada' ? '❌' : '⏳';
      const txt = est==='entregada' ? 'Entregada' : est==='no-entregada' ? 'No entregada' : 'Pendiente';
      return `
        <div class="item">
          <div class="item-info">
            <strong>${icon} ${escapeHTML(t.nombre)}</strong>
            <span>📅 ${t.fecha} · ${txt}</span>
          </div>
        </div>
      `;
    }).join('');
  }

  // Stats
  const total = tareas.length;
  const entregadas = tareas.filter(t=>{
    const e = misEntregas.get(t.id);
    return e && e.estado==='entregada';
  }).length;
  const noEntregadas = tareas.filter(t=>{
    const e = misEntregas.get(t.id);
    return e && e.estado==='no-entregada';
  }).length;
  const pendientes = total - entregadas - noEntregadas;
  const pct = total ? Math.round(entregadas/total*100) : 0;
  const color = pct>=80 ? '#22c55e' : pct>=50 ? '#eab308' : '#ef4444';

  $('#alumnoStats').innerHTML = `
    <div class="stat"><strong>${total}</strong><span>TOTAL</span></div>
    <div class="stat"><strong style="color:#22c55e">${entregadas}</strong><span>ENTREGADAS</span></div>
    <div class="stat"><strong style="color:#ef4444">${noEntregadas}</strong><span>NO ENTREGADAS</span></div>
    <div class="stat"><strong style="color:${color}">${pct}%</strong><span>CUMPLIMIENTO</span></div>
  `;
}

// ============================================================
// POSTER 1080x1920
// ============================================================
async function generarPoster(alumno, grupoOverride){
  if(!alumno) return;
  const grupo = grupoOverride || alumno.grupo;
  const tareas = (await getAll('tareas'))
    .filter(t=>t.grupo===grupo)
    .sort((a,b)=> a.fecha.localeCompare(b.fecha));
  const entregas = await getAll('entregas');
  const mis = new Map();
  entregas.filter(e=>e.alumnoId===alumno.id).forEach(e=> mis.set(e.tareaId, e));

  const total = tareas.length;
  const entregadas = tareas.filter(t=>{
    const e = mis.get(t.id);
    return e && e.estado==='entregada';
  }).length;
  const noEntregadas = tareas.filter(t=>{
    const e = mis.get(t.id);
    return e && e.estado==='no-entregada';
  }).length;
  const pct = total ? Math.round(entregadas/total*100) : 0;
  const cfg = getConfig();

  const canvas = $('#posterCanvas');
  const ctx = canvas.getContext('2d');
  const W = 1080, H = 1920;

  // Fondo
  const grad = ctx.createLinearGradient(0,0,W,H);
  grad.addColorStop(0,'#0a0e1a');
  grad.addColorStop(.5,'#0f172a');
  grad.addColorStop(1,'#050813');
  ctx.fillStyle = grad;
  ctx.fillRect(0,0,W,H);

  const rg = ctx.createRadialGradient(W/2,300,50,W/2,300,600);
  rg.addColorStop(0,'rgba(212,175,55,.35)');
  rg.addColorStop(1,'rgba(212,175,55,0)');
  ctx.fillStyle = rg;
  ctx.fillRect(0,0,W,900);

  // Marco
  ctx.strokeStyle = cfg.color;
  ctx.lineWidth = 8;
  ctx.strokeRect(40,40,W-80,H-80);

  // Header
  ctx.fillStyle = cfg.color;
  ctx.font = 'bold 52px Segoe UI, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('CONTROL DE TAREAS', W/2, 160);
  ctx.font = 'bold 72px Segoe UI, sans-serif';
  ctx.fillStyle = '#ffffff';
  ctx.fillText('REPORTE DE TAREAS', W/2, 240);

  ctx.font = '32px Segoe UI, sans-serif';
  ctx.fillStyle = '#94a3b8';
  ctx.fillText(cfg.escuela, W/2, 320);
  ctx.fillText(cfg.profesor, W/2, 365);

  // Foto
  const fotoSize = 280, fotoX = W/2 - fotoSize/2, fotoY = 430;
  ctx.save();
  ctx.beginPath();
  ctx.arc(W/2, fotoY+fotoSize/2, fotoSize/2, 0, Math.PI*2);
  ctx.closePath();
  ctx.fillStyle = '#1a2338';
  ctx.fill();
  ctx.strokeStyle = cfg.color;
  ctx.lineWidth = 8;
  ctx.stroke();
  if(alumno.foto){
    await new Promise(resolve=>{
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = ()=>{
        ctx.save();
        ctx.beginPath();
        ctx.arc(W/2, fotoY+fotoSize/2, fotoSize/2-6, 0, Math.PI*2);
        ctx.clip();
        ctx.drawImage(img, fotoX+6, fotoY+6, fotoSize-12, fotoSize-12);
        ctx.restore();
        resolve();
      };
      img.onerror = ()=>resolve();
      img.src = alumno.foto;
    });
  }else{
    // Inicial
    ctx.fillStyle = cfg.color;
    ctx.font = 'bold 160px Segoe UI, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(alumno.nombre.charAt(0).toUpperCase(), W/2, fotoY+fotoSize/2);
    ctx.textBaseline = 'alphabetic';
  }
  ctx.restore();

  // Nombre
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 64px Segoe UI, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(alumno.nombre, W/2, 820);

  ctx.font = '40px Segoe UI, sans-serif';
  ctx.fillStyle = cfg.color;
  ctx.fillText(`${alumno.grupo}  ·  ${alumno.asignatura}`, W/2, 890);

  // Stats
  const statsY = 980;
  const boxes = [
    {v:total, l:'TAREAS', c:'#ffffff'},
    {v:entregadas, l:'ENTREGADAS', c:'#22c55e'},
    {v:noEntregadas, l:'NO ENTREGADAS', c:'#ef4444'},
    {v:pct+'%', l:'CUMPLIMIENTO', c:cfg.color},
  ];
  const boxW = 420, boxH = 180, gap = 40;
  const startX = (W - (boxW*2 + gap))/2;
  boxes.forEach((b,i)=>{
    const cx = startX + (i%2)*(boxW+gap);
    const cy = statsY + Math.floor(i/2)*(boxH+gap);
    ctx.fillStyle = 'rgba(20,28,48,.85)';
    ctx.strokeStyle = 'rgba(212,175,55,.35)';
    ctx.lineWidth = 3;
    roundRect(ctx, cx, cy, boxW, boxH, 24);
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = b.c;
    ctx.font = 'bold 80px Segoe UI, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(String(b.v), cx+boxW/2, cy+105);
    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 26px Segoe UI, sans-serif';
    ctx.fillText(b.l, cx+boxW/2, cy+150);
  });

  // Detalle
  ctx.fillStyle = cfg.color;
  ctx.font = 'bold 36px Segoe UI, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('DETALLE DE TAREAS', 100, 1540);

  ctx.font = '28px Segoe UI, sans-serif';
  const maxMostrar = Math.min(tareas.length, 9);
  tareas.slice(0,maxMostrar).forEach((t,i)=>{
    const yPos = 1590 + i*32;
    const e = mis.get(t.id);
    const est = e ? e.estado : 'pendiente';
    const icon = est==='entregada'?'✓':est==='no-entregada'?'✗':'·';
    ctx.fillStyle = est==='entregada'?'#22c55e':est==='no-entregada'?'#ef4444':'#94a3b8';
    ctx.fillText(icon, 100, yPos);
    ctx.fillStyle = '#e2e8f0';
    const txt = `${t.fecha} — ${t.nombre}`;
    ctx.fillText(txt.length>52?txt.slice(0,52)+'…':txt, 140, yPos);
  });
  if(tareas.length > maxMostrar){
    ctx.fillStyle = '#94a3b8';
    ctx.fillText(`… y ${tareas.length-maxMostrar} más`, 140, 1590+maxMostrar*32);
  }

  ctx.fillStyle = cfg.color;
  ctx.font = 'bold 34px Segoe UI, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('✦ CONTROL DE TAREAS PRO ✦', W/2, H-80);

  const dataUrl = canvas.toDataURL('image/png');
  $('#posterImg').src = dataUrl;
  $('#btnDescargarPoster').href = dataUrl;
  $('#btnDescargarPoster').download = `reporte_${alumno.nombre.replace(/\s+/g,'_')}.png`;
  $('#modalPoster').classList.remove('hidden');
  vibrar(40); sonido('ok');
}

function roundRect(ctx, x, y, w, h, r){
  ctx.beginPath();
  ctx.moveTo(x+r,y);
  ctx.arcTo(x+w,y,x+w,y+h,r);
  ctx.arcTo(x+w,y+h,x,y+h,r);
  ctx.arcTo(x,y+h,x,y,r);
  ctx.arcTo(x,y,x+w,y,r);
  ctx.closePath();
}

async function compartirPoster(){
  const img = $('#posterImg').src;
  try{
    const blob = await (await fetch(img)).blob();
    const file = new File([blob],'reporte.png',{type:'image/png'});
    if(navigator.canShare && navigator.canShare({files:[file]})){
      await navigator.share({files:[file], title:'Control de Tareas PRO', text:'Reporte de tareas'});
    }else{
      toast('Descarga la imagen y compártela manualmente');
    }
  }catch(e){ toast('No se pudo compartir'); }
}

async function compartirWhatsApp(alumno, grupoOverride){
  if(!alumno) return;
  const grupo = grupoOverride || alumno.grupo;
  const tareas = (await getAll('tareas')).filter(t=>t.grupo===grupo);
  const entregas = await getAll('entregas');
  const mis = new Map();
  entregas.filter(e=>e.alumnoId===alumno.id).forEach(e=> mis.set(e.tareaId, e));
  const total = tareas.length;
  const entregadas = tareas.filter(t=>{
    const e = mis.get(t.id);
    return e && e.estado==='entregada';
  }).length;
  const noEntregadas = tareas.filter(t=>{
    const e = mis.get(t.id);
    return e && e.estado==='no-entregada';
  }).length;
  const pct = total ? Math.round(entregadas/total*100) : 0;
  const cfg = getConfig();
  const texto = `🎓 *Control de Tareas PRO*\n\n👤 ${alumno.nombre}\n📚 ${alumno.asignatura} — ${alumno.grupo}\n🏫 ${cfg.escuela}\n\n✅ Entregadas: ${entregadas}\n❌ No entregadas: ${noEntregadas}\n📊 Total: ${total}\n🎯 Cumplimiento: ${pct}%\n\n_${cfg.profesor}_`;
  window.open(`https://wa.me/?text=${encodeURIComponent(texto)}`,'_blank');
  vibrar(30);
}

// ---------- CONFIG ----------
async function guardarConfigForm(){
  const nuevaClave = $('#cfgClave').value.trim();
  if(!nuevaClave){ toast('La clave no puede estar vacía'); return; }
  await guardarConfig({
    clave: nuevaClave,
    escuela: $('#cfgEscuela').value.trim() || 'Mi Escuela',
    profesor: $('#cfgProfesor').value.trim() || 'Prof. Docente',
    color: $('#cfgColor').value,
    sonido: $('#cfgSonido').checked,
    vibra: $('#cfgVibra').checked
  });
  toast('✅ Configuración guardada');
  vibrar(30); sonido('ok');
  $('#modalConfig').classList.add('hidden');
}
