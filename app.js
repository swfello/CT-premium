/* ============================================================
   CONTROL DE TAREAS PRO — Lógica principal
   ============================================================ */
'use strict';

const DB_NAME = 'ControlTareasPro';
const DB_VERSION = 1;
let db;

// ---------- UTILIDADES ----------
const $ = (s) => document.querySelector(s);
const $$ = (s) => document.querySelectorAll(s);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2,7);
const hoy = () => new Date().toISOString().split('T')[0];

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
    animation:pop .3s ease`;
  document.body.appendChild(t);
  setTimeout(()=>t.remove(),2200);
}

// ---------- INDEXEDDB ----------
function abrirDB(){
  return new Promise((resolve,reject)=>{
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e)=>{
      const d = e.target.result;
      if(!d.objectStoreNames.contains('alumnos')){
        const s = d.createObjectStore('alumnos',{keyPath:'id'});
        s.createIndex('nombre','nombre',{unique:false});
      }
      if(!d.objectStoreNames.contains('tareas')){
        const s = d.createObjectStore('tareas',{keyPath:'id'});
        s.createIndex('alumnoId','alumnoId',{unique:false});
        s.createIndex('fecha','fecha',{unique:false});
      }
      if(!d.objectStoreNames.contains('config')){
        d.createObjectStore('config',{keyPath:'key'});
      }
    };
    req.onsuccess = e => { db = e.target.result; resolve(db); };
    req.onerror = e => reject(e.target.error);
  });
}
function tx(store, mode='readonly'){
  return db.transaction(store, mode).objectStore(store);
}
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
function getConfig(){
  return _configCache || CONFIG_DEFAULT;
}
async function guardarConfig(parcial){
  const cfg = {...getConfig(), ...parcial};
  _configCache = cfg;
  for(const k in parcial) await put('config',{key:k,value:parcial[k]});
  aplicarColor(cfg.color);
}
function aplicarColor(color){
  document.documentElement.style.setProperty('--gold', color);
  // Aclarar/oscurecer
  const light = aclarar(color, 30);
  const dark = oscurecer(color, 40);
  document.documentElement.style.setProperty('--gold-l', light);
  document.documentElement.style.setProperty('--gold-d', dark);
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

// ---------- ARRANQUE ----------
let fotoActualBase64 = null;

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
  // Login
  $('#btnLogin').onclick = hacerLogin;
  $('#inputClave').addEventListener('keydown', e => { if(e.key==='Enter') hacerLogin(); });
  $('#btnModoAlumno').onclick = () => mostrarVista('alumno');

  // Tabs docente
  $$('#viewDocente .tab').forEach(t => t.onclick = ()=>{
    $$('#viewDocente .tab').forEach(x=>x.classList.remove('active'));
    t.classList.add('active');
    $$('#viewDocente .tab-content').forEach(c=>c.classList.remove('active'));
    $('#tab-'+t.dataset.tab).classList.add('active');
    if(t.dataset.tab==='alumnos') renderAlumnos();
    if(t.dataset.tab==='tareas') renderTareasTab();
    if(t.dataset.tab==='resumen') renderResumenTab();
  });

  // Tabs alumno
  $$('#viewAlumno .tab').forEach(t => t.onclick = ()=>{
    $$('#viewAlumno .tab').forEach(x=>x.classList.remove('active'));
    t.classList.add('active');
    $$('#viewAlumno .tab-content').forEach(c=>c.classList.remove('active'));
    $('#tab-'+t.dataset.tab).classList.add('active');
  });

  // Alumno foto
  $('#btnFoto').onclick = ()=> $('#alumnoFoto').click();
  $('#alumnoFoto').onchange = leerFoto;

  // Add alumno
  $('#btnAddAlumno').onclick = agregarAlumno;

  // Add tarea
  $('#btnAddTarea').onclick = agregarTarea;

  // Resumen
  $('#btnGenerarResumen').onclick = generarResumen;
  $('#btnVerResumen').onclick = verResumenAlumno;
  $('#btnPoster').onclick = generarPoster;

  // WhatsApp
  $('#btnWhatsApp').onclick = compartirWhatsApp;

  // Config
  $('#btnConfig').onclick = ()=> $('#modalConfig').classList.remove('hidden');
  $('#btnCerrarCfg').onclick = ()=> $('#modalConfig').classList.add('hidden');
  $('#btnGuardarCfg').onclick = guardarConfigForm;
  $('#btnCerrarPoster').onclick = ()=> $('#modalPoster').classList.add('hidden');
  $('#btnCompartirPoster').onclick = compartirPoster;
  $('#btnDescargarPoster').onclick = ()=>{/* usa href + download */};

  // Defaults fecha
  $('#tareaFecha').value = hoy();
  const now = new Date();
  const mesActual = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}`;
  $('#resumenMes').value = mesActual;
  $('#alumnoMes').value = mesActual;
}

function mostrarVista(v){
  $$('.view').forEach(x=>x.classList.add('hidden'));
  if(v==='login') $('#viewLogin').classList.remove('hidden');
  if(v==='docente'){
    $('#viewDocente').classList.remove('hidden');
    renderAlumnos();
  }
  if(v==='alumno'){
    $('#viewAlumno').classList.remove('hidden');
    cargarSelectAlumnos('#selAlumnoVista');
  }
}

// ---------- LOGIN ----------
function hacerLogin(){
  const cfg = getConfig();
  const val = $('#inputClave').value.trim();
  if(val === cfg.clave){
    vibrar(30); sonido('ok');
    $('#loginMsg').textContent = '';
    mostrarVista('docente');
    setTimeout(()=> $('#modalConfig').classList.add('hidden'), 100);
  }else{
    vibrar(80);
    $('#loginMsg').textContent = '❌ Clave incorrecta';
  }
}

// ---------- FOTO ----------
function leerFoto(e){
  const file = e.target.files[0];
  if(!file) return;
  const reader = new FileReader();
  reader.onload = ev =>{
    fotoActualBase64 = ev.target.result;
    const img = $('#fotoPreview');
    img.src = fotoActualBase64;
    img.classList.remove('hidden');
  };
  reader.readAsDataURL(file);
}

// ---------- ALUMNOS ----------
async function agregarAlumno(){
  const nombre = $('#alumnoNombre').value.trim();
  const grupo = $('#alumnoGrupo').value.trim();
  const asignatura = $('#alumnoAsignatura').value.trim();
  if(!nombre || !grupo || !asignatura){
    toast('Completa todos los campos');
    return;
  }
  const alumno = {
    id: uid(),
    nombre, grupo, asignatura,
    foto: fotoActualBase64 || null,
    creado: Date.now()
  };
  await put('alumnos', alumno);
  vibrar(30); sonido('ok');
  toast('✅ Alumno agregado');
  $('#alumnoNombre').value = '';
  $('#alumnoGrupo').value = '';
  $('#alumnoAsignatura').value = '';
  $('#fotoPreview').classList.add('hidden');
  fotoActualBase64 = null;
  renderAlumnos();
}

async function renderAlumnos(){
  const alumnos = await getAll('alumnos');
  const cont = $('#listaAlumnos');
  if(alumnos.length === 0){
    cont.innerHTML = '<p class="muted" style="text-align:center;padding:20px">No hay alumnos aún</p>';
    return;
  }
  cont.innerHTML = alumnos.map(a => `
    <div class="item">
      <img class="item-foto" src="${a.foto || ''}" alt="" onerror="this.style.background='#1a2338'">
      <div class="item-info">
        <strong>${a.nombre}</strong>
        <span>${a.grupo} · ${a.asignatura}</span>
      </div>
      <div class="item-actions">
        <button class="del" data-id="${a.id}">🗑️</button>
      </div>
    </div>
  `).join('');
  cont.querySelectorAll('.del').forEach(b=>{
    b.onclick = async ()=>{
      await del('alumnos', b.dataset.id);
      const tareas = await getAll('tareas');
      for(const t of tareas){ if(t.alumnoId === b.dataset.id) await del('tareas', t.id); }
      vibrar(50); toast('Eliminado');
      renderAlumnos();
    };
  });
}

async function cargarSelectAlumnos(selector){
  const alumnos = await getAll('alumnos');
  const sel = $(selector);
  sel.innerHTML = alumnos.map(a => `<option value="${a.id}">${a.nombre} — ${a.grupo}</option>`).join('');
}

// ---------- TAREAS ----------
async function renderTareasTab(){
  await cargarSelectAlumnos('#selAlumnoTarea');
  await renderTareas();
}
async function agregarTarea(){
  const alumnoId = $('#selAlumnoTarea').value;
  const fecha = $('#tareaFecha').value;
  const nombre = $('#tareaNombre').value.trim();
  const estado = $('#tareaEstado').value;
  if(!alumnoId || !fecha || !nombre){
    toast('Completa todos los campos');
    return;
  }
  const tarea = { id: uid(), alumnoId, fecha, nombre, estado, creado: Date.now() };
  await put('tareas', tarea);
  vibrar(30); sonido('ok');
  toast('✅ Tarea registrada');
  $('#tareaNombre').value = '';
  renderTareas();
}

async function renderTareas(){
  const tareas = await getAll('tareas');
  const alumnos = await getAll('alumnos');
  const mapA = Object.fromEntries(alumnos.map(a=>[a.id,a]));
  const cont = $('#listaTareas');
  if(tareas.length === 0){
    cont.innerHTML = '<p class="muted" style="text-align:center;padding:20px">No hay tareas</p>';
    return;
  }
  const ordenadas = tareas.sort((a,b)=> b.fecha.localeCompare(a.fecha));
  cont.innerHTML = ordenadas.map(t => {
    const al = mapA[t.alumnoId];
    return `
    <div class="item">
      <div class="item-info">
        <strong>${t.estado==='entregada'?'✅':'❌'} ${t.nombre}</strong>
        <span>${al?al.nombre:'?'} · ${t.fecha}</span>
      </div>
      <div class="item-actions">
        <button class="del" data-id="${t.id}">🗑️</button>
      </div>
    </div>`;
  }).join('');
  cont.querySelectorAll('.del').forEach(b=>{
    b.onclick = async ()=>{
      await del('tareas', b.dataset.id);
      vibrar(50); renderTareas();
    };
  });
}

// ---------- RESUMEN ----------
async function renderResumenTab(){
  await cargarSelectAlumnos('#selAlumnoResumen');
}

function filtrarMes(tareas, alumnoId, mes){
  return tareas.filter(t=> t.alumnoId === alumnoId && t.fecha.startsWith(mes));
}

async function calcularResumen(alumnoId, mes){
  const tareas = await getAll('tareas');
  const delMes = filtrarMes(tareas, alumnoId, mes);
  const entregadas = delMes.filter(t=>t.estado==='entregada').length;
  const noEntregadas = delMes.filter(t=>t.estado==='no-entregada').length;
  return { total: delMes.length, entregadas, noEntregadas, tareas: delMes };
}

async function generarResumen(){
  const alumnoId = $('#selAlumnoResumen').value;
  const mes = $('#resumenMes').value;
  if(!alumnoId || !mes){ toast('Selecciona alumno y mes'); return; }
  const alumnos = await getAll('alumnos');
  const alumno = alumnos.find(a=>a.id===alumnoId);
  const res = await calcularResumen(alumnoId, mes);
  const cont = $('#resumenContenido');
  cont.innerHTML = `
    <div class="card glass">
      <h3>${alumno.nombre} — ${alumno.grupo}</h3>
      <p class="muted">${alumno.asignatura} · ${mes}</p>
      <div class="stat-grid">
        <div class="stat"><strong>${res.total}</strong><span>TOTAL</span></div>
        <div class="stat"><strong style="color:#22c55e">${res.entregadas}</strong><span>ENTREGADAS</span></div>
        <div class="stat"><strong style="color:#ef4444">${res.noEntregadas}</strong><span>NO ENTREGADAS</span></div>
        <div class="stat"><strong>${res.total?Math.round(res.entregadas/res.total*100):0}%</strong><span>CUMPLIMIENTO</span></div>
      </div>
    </div>
  `;
}

// ---------- VISTA ALUMNO ----------
async function verResumenAlumno(){
  const alumnoId = $('#selAlumnoVista').value;
  const mes = $('#alumnoMes').value;
  if(!alumnoId || !mes){ toast('Selecciona alumno y mes'); return; }
  const alumnos = await getAll('alumnos');
  const alumno = alumnos.find(a=>a.id===alumnoId);
  const res = await calcularResumen(alumnoId, mes);

  const cont = $('#alumnoResumen');
  cont.classList.remove('hidden');
  cont.innerHTML = `
    <h3>${alumno.nombre}</h3>
    <p class="muted">${alumno.grupo} · ${alumno.asignatura}</p>
    <div class="stat-grid">
      <div class="stat"><strong>${res.total}</strong><span>TOTAL</span></div>
      <div class="stat"><strong style="color:#22c55e">${res.entregadas}</strong><span>ENTREGADAS</span></div>
      <div class="stat"><strong style="color:#ef4444">${res.noEntregadas}</strong><span>NO ENTREGADAS</span></div>
      <div class="stat"><strong>${res.total?Math.round(res.entregadas/res.total*100):0}%</strong><span>CUMPLIMIENTO</span></div>
    </div>
  `;

  // Perfil
  $('#perfilAlumno').innerHTML = `
    ${alumno.foto?`<img src="${alumno.foto}" style="width:100px;height:100px;border-radius:50%;border:3px solid var(--gold);display:block;margin:0 auto 14px">`:''}
    <h3 style="text-align:center">${alumno.nombre}</h3>
    <p style="text-align:center" class="muted">${alumno.grupo}</p>
    <p style="text-align:center;margin-top:8px">${alumno.asignatura}</p>
  `;

  $('#btnPoster').classList.remove('hidden');
  $('#btnWhatsApp').classList.remove('hidden');
  vibrar(20);
}

// ---------- POSTER CANVAS 1080x1920 ----------
async function generarPoster(){
  const alumnoId = $('#selAlumnoVista').value;
  const mes = $('#alumnoMes').value;
  const alumnos = await getAll('alumnos');
  const alumno = alumnos.find(a=>a.id===alumnoId);
  const res = await calcularResumen(alumnoId, mes);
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

  // Glow dorado superior
  const rg = ctx.createRadialGradient(W/2,300,50,W/2,300,600);
  rg.addColorStop(0,'rgba(212,175,55,.35)');
  rg.addColorStop(1,'rgba(212,175,55,0)');
  ctx.fillStyle = rg;
  ctx.fillRect(0,0,W,900);

  // Marco dorado
  ctx.strokeStyle = cfg.color;
  ctx.lineWidth = 8;
  ctx.strokeRect(40,40,W-80,H-80);

  // Encabezado
  ctx.fillStyle = cfg.color;
  ctx.font = 'bold 52px Segoe UI, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('CONTROL DE TAREAS', W/2, 160);
  ctx.font = 'bold 72px Segoe UI, sans-serif';
  ctx.fillStyle = '#ffffff';
  ctx.fillText('RESUMEN MENSUAL', W/2, 240);

  // Escuela
  ctx.font = '32px Segoe UI, sans-serif';
  ctx.fillStyle = '#94a3b8';
  ctx.fillText(cfg.escuela, W/2, 320);
  ctx.fillText(cfg.profesor, W/2, 365);

  // Foto del alumno
  const fotoSize = 280;
  const fotoX = W/2 - fotoSize/2;
  const fotoY = 430;
  ctx.save();
  ctx.beginPath();
  ctx.arc(W/2, fotoY + fotoSize/2, fotoSize/2, 0, Math.PI*2);
  ctx.closePath();
  ctx.fillStyle = '#1a2338';
  ctx.fill();
  ctx.strokeStyle = cfg.color;
  ctx.lineWidth = 8;
  ctx.stroke();
  if(alumno.foto){
    await new Promise((resolve)=>{
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = ()=>{
        ctx.save();
        ctx.beginPath();
        ctx.arc(W/2, fotoY + fotoSize/2, fotoSize/2 - 6, 0, Math.PI*2);
        ctx.clip();
        ctx.drawImage(img, fotoX+6, fotoY+6, fotoSize-12, fotoSize-12);
        ctx.restore();
        resolve();
      };
      img.onerror = ()=>resolve();
      img.src = alumno.foto;
    });
  }
  ctx.restore();

  // Nombre
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 64px Segoe UI, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(alumno.nombre, W/2, 820);

  // Grupo y asignatura
  ctx.font = '40px Segoe UI, sans-serif';
  ctx.fillStyle = cfg.color;
  ctx.fillText(`${alumno.grupo}  ·  ${alumno.asignatura}`, W/2, 890);

  // Mes
  const [y,m] = mes.split('-');
  const meses = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
  const mesTxt = `${meses[parseInt(m)-1]} ${y}`;
  ctx.fillStyle = '#94a3b8';
  ctx.font = '36px Segoe UI, sans-serif';
  ctx.fillText(mesTxt, W/2, 960);

  // Estadísticas
  const statsY = 1080;
  const boxes = [
    {v:res.total, l:'TAREAS', c:'#ffffff'},
    {v:res.entregadas, l:'ENTREGADAS', c:'#22c55e'},
    {v:res.noEntregadas, l:'NO ENTREGADAS', c:'#ef4444'},
    {v:res.total?Math.round(res.entregadas/res.total*100)+'%':'0%', l:'CUMPLIMIENTO', c:cfg.color},
  ];
  const boxW = 420, boxH = 180, gap = 40;
  const startX = (W - (boxW*2 + gap)) / 2;
  boxes.forEach((b,i)=>{
    const cx = startX + (i%2)*(boxW+gap);
    const cy = statsY + Math.floor(i/2)*(boxH+gap);
    // Caja
    ctx.fillStyle = 'rgba(20,28,48,.85)';
    ctx.strokeStyle = 'rgba(212,175,55,.35)';
    ctx.lineWidth = 3;
    roundRect(ctx, cx, cy, boxW, boxH, 24);
    ctx.fill(); ctx.stroke();
    // Valor
    ctx.fillStyle = b.c;
    ctx.font = 'bold 80px Segoe UI, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(String(b.v), cx + boxW/2, cy + 105);
    // Etiqueta
    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 26px Segoe UI, sans-serif';
    ctx.fillText(b.l, cx + boxW/2, cy + 150);
  });

  // Lista de tareas
  ctx.fillStyle = cfg.color;
  ctx.font = 'bold 36px Segoe UI, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('DETALLE DE TAREAS', 100, 1540);

  ctx.font = '28px Segoe UI, sans-serif';
  ctx.fillStyle = '#e2e8f0';
  const tareasOrdenadas = res.tareas.sort((a,b)=>a.fecha.localeCompare(b.fecha));
  const maxMostrar = Math.min(tareasOrdenadas.length, 9);
  tareasOrdenadas.slice(0,maxMostrar).forEach((t,i)=>{
    const yPos = 1590 + i*32;
    const icon = t.estado==='entregada' ? '✓' : '✗';
    ctx.fillStyle = t.estado==='entregada' ? '#22c55e' : '#ef4444';
    ctx.fillText(icon, 100, yPos);
    ctx.fillStyle = '#e2e8f0';
    const txt = `${t.fecha} — ${t.nombre}`;
    ctx.fillText(txt.length>52?txt.slice(0,52)+'…':txt, 140, yPos);
  });
  if(tareasOrdenadas.length > maxMostrar){
    ctx.fillStyle = '#94a3b8';
    ctx.fillText(`… y ${tareasOrdenadas.length - maxMostrar} más`, 140, 1590 + maxMostrar*32);
  }

  // Footer
  ctx.fillStyle = cfg.color;
  ctx.font = 'bold 34px Segoe UI, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('✦ CONTROL DE TAREAS PRO ✦', W/2, H - 80);

  // Mostrar en modal
  const dataUrl = canvas.toDataURL('image/png');
  $('#posterImg').src = dataUrl;
  $('#btnDescargarPoster').href = dataUrl;
  $('#btnDescargarPoster').download = `poster_${alumno.nombre.replace(/\s+/g,'_')}_${mes}.png`;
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

// ---------- COMPARTIR ----------
async function compartirPoster(){
  const img = $('#posterImg').src;
  try{
    const blob = await (await fetch(img)).blob();
    const file = new File([blob],'poster.png',{type:'image/png'});
    if(navigator.canShare && navigator.canShare({files:[file]})){
      await navigator.share({
        files:[file],
        title:'Control de Tareas PRO',
        text:'Resumen mensual de tareas'
      });
    }else{
      toast('Descarga la imagen y compártela manualmente');
    }
  }catch(e){
    console.error(e);
    toast('No se pudo compartir');
  }
}

async function compartirWhatsApp(){
  const alumnoId = $('#selAlumnoVista').value;
  const mes = $('#alumnoMes').value;
  const alumnos = await getAll('alumnos');
  const alumno = alumnos.find(a=>a.id===alumnoId);
  const res = await calcularResumen(alumnoId, mes);
  const cfg = getConfig();
  const [y,m] = mes.split('-');
  const meses = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
  const texto = `🎓 *Control de Tareas PRO*\n\n👤 ${alumno.nombre}\n📚 ${alumno.asignatura} — ${alumno.grupo}\n🏫 ${cfg.escuela}\n\n📅 *${meses[parseInt(m)-1]} ${y}*\n\n✅ Entregadas: ${res.entregadas}\n❌ No entregadas: ${res.noEntregadas}\n📊 Total: ${res.total}\n🎯 Cumplimiento: ${res.total?Math.round(res.entregadas/res.total*100):0}%\n\n_${cfg.profesor}_`;
  const url = `https://wa.me/?text=${encodeURIComponent(texto)}`;
  window.open(url,'_blank');
  vibrar(30);
}

// ---------- CONFIG FORM ----------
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