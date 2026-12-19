// Grafik kalitesi: kart adı tanıma ve otomatik kademe. Tarayıcı gerekmez.
import { createQuality, gpuName, isWeakGpu, TIERS } from '../public/quality.js';
let passed = 0, failed = 0;
const check = (name, ok, detail = '') => { if (ok) passed++; else failed++; console.log(`${ok ? 'GEÇTİ' : 'KALDI'}  ${name}${detail && `  (${detail})`}`); };
const gl = name => ({ getExtension: () => ({ UNMASKED_RENDERER_WEBGL: 1 }), getParameter: () => name });
const intel = gpuName(gl('ANGLE (Intel, Intel(R) UHD Graphics (0x000046A3) Direct3D11 vs_5_0 ps_5_0, D3D11)'));
check('kart adı sadeleşir', intel === 'Intel(R) UHD Graphics', intel);
const nv = gpuName(gl('ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 Laptop GPU (0x00002820) Direct3D11 vs_5_0 ps_5_0, D3D11)'));
check('NVIDIA adı', nv === 'NVIDIA GeForce RTX 4070 Laptop GPU', nv);
check('dahili kartlar zayıf sayılır', [intel, 'Intel(R) Iris(R) Xe Graphics', 'AMD Radeon(TM) Graphics', 'AMD Radeon 780M Graphics', 'Google SwiftShader'].every(isWeakGpu));
check('ayrı kartlar zayıf sayılmaz', ![nv, 'Intel(R) Arc(TM) A770 Graphics', 'AMD Radeon RX 7800 XT', 'Apple M2'].some(isWeakGpu));
// fpsOf(kademe): o kademedeki FPS; seconds kadar oynatır
function play(q, fpsOf, seconds) { for (let t = 0; t < seconds;) { const dt = 1 / fpsOf(q.tier); q.frame(dt); t += dt; } }
const make = (weak, choice) => { const seen = []; const q = createQuality({ apply: t => seen.push(t), weak, choice }); return { q, seen }; };
{ const { q } = make(false); play(q, () => 60, 60); check('akıcıysa yüksekte kalır', q.tier === TIERS.high); }
{ const { q } = make(false); play(q, t => [90, 60, 40, 35][t], 30); check('yavaşsa iner ama ortanın altına inmez', q.tier === TIERS.medium, `kademe ${q.tier}`); }
{ const { q } = make(false); play(q, t => [60, 45, 25, 17][t], 4.6); check('çok yavaşsa da otomatik ortada durur', q.tier === TIERS.medium); }
{ const { q } = make(false); play(q, () => 20, 4.6); play(q, () => 144, 30); check('takılma geçince yükseğe geri çıkar', q.tier === TIERS.high, `kademe ${q.tier}`); }
{ const { q, seen } = make(false); play(q, t => t === TIERS.high ? 40 : 60, 120); check('yine yavaşlıyorsa tekrar tekrar denemez', q.tier === TIERS.medium && seen.length === 4, seen.join(' ')); }
{ const { q } = make(false); play(q, () => 30, 60); check('inmek işe yaramazsa eski kademeye döner', q.tier === TIERS.high); }
{ const { q } = make(true); check('zayıf kart ortadan başlar', q.tier === TIERS.medium); }
{ const { q } = make(false, 'high'); play(q, () => 15, 30); check('elle seçim değişmez', q.tier === TIERS.high); q.choose('low'); check('seçim hemen uygulanır', q.tier === TIERS.low); }
{ const { q } = make(false); for (let i = 0; i < 100; i++) q.frame(1); check('arka plandaki uzun kareler sayılmaz', q.tier === TIERS.high); }
console.log(`\n${passed} geçti, ${failed} kaldı`);
process.exit(failed ? 1 : 0);
