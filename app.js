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
  t.style.cssText = `position:fixed;bottom:24
