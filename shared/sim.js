// Ortak simülasyon: sunucu (Node) ve istemci (tarayıcı) aynı dosyayı kullanır. DOM / Three.js yok.
import { ITEM, EFFECT, resetKartItems, createItems, stepItems } from './items.js';
/* =====================================================================
   CONFIG — kaydırıcıyla ayarlanan değerler + sabit fizik değerleri
   (SIM bölümü yalnızca bunları ve TRACK'i kullanır; ileride sunucuya taşınabilir)
   ===================================================================== */
const TUNABLES = {
  maxSpeed:    { label: 'Azami hız',      min: 15,   max: 50, step: 1,    def: 28,   fmt: v => Math.round(v * 3.6) + ' km/sa' },
  turnRate:    { label: 'Dönüş',          min: 1,    max: 4,  step: 0.1,  def: 2.2,  fmt: v => v.toFixed(1) },
  driftSlip:   { label: 'Drift kayması',  min: 0,    max: 1,  step: 0.05, def: 0.55, fmt: v => Math.round(v * 100) + '%' },
  boostPower:  { label: 'Turbo gücü',     min: 0.2,  max: 1,  step: 0.05, def: 0.45, fmt: v => '+' + Math.round(v * 100) + '% hız' },
  barFillRate: { label: 'Bar dolma hızı', min: 0.05, max: 1,  step: 0.05, def: 0.3,  fmt: v => '%' + Math.round(v * 100) + ' / sn' },
};

const F = {
  accel: 16, brake: 34, reverseMax: 9, reverseAccel: 12, coastDrag: 6,
  gripNormal: 10,            // hareket yönünün burna yetişme hızı
  gripDriftMin: 1.6,         // driftSlip = 1 iken drift tutuşu
  driftMinSpeedFrac: 0.35,   // drift başlatmak için gereken hız (azami hızın oranı)
  driftEndSpeedFrac: 0.25,   // bunun altına düşünce drift biter
  barFillSpeedFrac: 0.55,    // bar dolması için gereken hız
  slipThreshold: 0.1,        // "gerçekten kayıyor" sayılacak açı (radyan)
  miniMinTime: 0.7, miniPower: 0.08, miniDuration: 0.45,
  bigThreshold: 0.5, bigDrain: 0.3,
  miniAccelMul: 1.8, bigAccelMul: 3.5,
  boostFade: 0.3,            // turbo bitince ek hız oranı saniyede bu kadar azalır (yumuşak dönüş)
  offroadSpeedFrac: 0.45, offroadDecel: 22, overspeedDecel: 8,
  wallBounce: 0.3,
  bumpBounce: 0.5,           // araba-araba çarpışması (yarıçap ve ağırlık: VEHICLES)
};

// Start geri sayımı. Pencereler saniye cinsinden, "3" görünmeye başladığı andan itibaren ölçülür.
// Varsayılan: 0–1 sn "3", 1–2 sn "2", 2–3 sn "1", 3. saniyede GO.
const START = {
  readySec: 1.0,             // "HAZIR" yazısı; bu sırada gaz yok sayılır (ama "3"e kadar basılı kalırsa sayılır)
  stepSec: 1.0,              // her rakamın süresi → GO = 3 × stepSec
  blowupWindow: [0, 1.0],    // bu aralıkta gaza basılırsa motor patlar
  boostWindow: [1.0, 2.0],   // gaza İLK kez bu aralıkta basılıp GO'ya kadar tutulursa boost'lu kalkış
  stallSec: 1.5,             // motor patlarsa GO'dan sonra hareketsiz kalma süresi
  boostPower: 0.3,           // kalkış boost'unun ek hız oranı
  boostDuration: 1.0,
  launchSpeedFrac: 0.3,      // boost'lu kalkışta ilk anda verilen hız (azami hızın oranı)
};
const goTime = () => 3 * START.stepSec;
const inWindow = (t, w) => t >= w[0] && t < w[1];


function defaultTuning() {
  const o = {};
  for (const [k, t] of Object.entries(TUNABLES)) o[k] = t.def;
  return o;
}

/* ===================== küçük matematik yardımcıları ===================== */
const TAU = Math.PI * 2;
function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
function lerp(a, b, t) { return a + (b - a) * t; }
function angDiff(a, b) { // a - b, (-π, π] aralığında
  let d = (a - b) % TAU;
  if (d > Math.PI) d -= TAU; else if (d < -Math.PI) d += TAU;
  return d;
}

/* =====================================================================
   TRACK — saf veri + sorgu (Three.js'e bağlı değil)
   ===================================================================== */
// Pist: köşe noktaları [x, z, viraj yarıçapı]. Köşeler arası düz, köşeler verilen yarıçapta yay.
// Yarıçap wallDist'ten büyük olmalı (iç duvar kendine girmesin).
const TRACK_VERSION = 3;               // Çayır Pisti değişince artır → eski rekorlar karışmaz
const TRACK_CORNERS = [
  [-155, -110, 35],                    // 0: start düzlüğüne giriş
  [ 120, -110, 20],                    // 1: uzun düzlük sonu — firkete (1. yarı)
  [ 120,  -68, 20],                    // 2: firkete (2. yarı)
  [  75,  -68, 22],                    // 3-6: S virajları
  [  45,  -30, 22],
  [  10,  -68, 22],
  [ -25,  -30, 22],
  [ -80,  -30, 42],                    // 7-8: uzun geniş drift dönüşü
  [ -80,   60, 42],
  [  90,   60, 30],                    // 9-10: ikinci düzlük sonu
  [  90,  122, 30],
  [-130,  122, 35],                    // 11-13: starta dönüş
  [-130,   45, 30],
  [-155,    5, 30],
];
const TRACK_START = [-85, -110];       // start/bitiş çizgisi (köşe 0 → 1 kenarı üzerinde)

// Şeker Diyarı: özel bölümler için uzun düzlükler bırakır
const CANDY_CORNERS = [
  [-155, -115, 35],                    // 0: start düzlüğüne giriş
  [ 145, -115, 35],                    // 1: alt düzlük sonu
  [ 145,  115, 35],                    // 2: sağ düzlük sonu
  [  50,  115, 30],
  [  50,  -20, 30],                    // 4-5: iç "U"
  [ -50,  -20, 30],
  [ -50,  115, 30],
  [-155,  115, 35],
  [-155,   50, 30],                    // 8-9: sol taraftaki kıvrım
  [-125,   10, 30],
  [-155,  -40, 30],
];

const CANDY_PADS = [{ at: 0.132 }, { at: 0.345, risky: true }, { at: 0.69, risky: true }, { at: 0.93 }];
const CANDY_BOXES = [0.16, 0.39, 0.57, 0.84];

// Buz Diyarı: sağdaki geniş dönüşün (köşe 3–4) içinde donmuş göl var
const ICE_CORNERS = [
  [-150, -120, 35],                    // 0: start düzlüğüne giriş
  [  60, -120, 40],                    // 1-2: çapraz düzlük
  [ 150,  -60, 40],
  [ 150,  120, 65],                    // 3-4: geniş dönüş
  [   0,  120, 65],
  [   0,   10, 30],                    // 5-7: S virajları
  [ -60,   10, 28],
  [ -60,  100, 28],
  [-155,  100, 35],
  [-155,   30, 30],                    // 9-11: sol taraftaki kıvrım
  [-115,  -20, 30],
  [-150,  -70, 30],
];
// göl boyundaki ped ana yolda: güvenli yoldan gidene küçük ödül
const ICE_PADS = [{ at: 0.07 }, { at: 0.40 }, { at: 0.895 }, { at: 0.935 }];
const ICE_BOXES = [0.11, 0.186, 0.508, 0.765];

// Yanardağ: üst düzlük (köşe 5–6) lav nehrine yer bırakır
const VOLCANO_CORNERS = [
  [-150, -115, 35],                    // 0: start düzlüğüne giriş
  [ 150, -115, 40],                    // 1: uzun alt düzlük sonu
  [ 150,  -20, 35],                    // 2-4: sağdaki zikzak
  [  70,   20, 35],
  [ 150,   70, 30],
  [ 150,  122, 30],                    // 5-6: uzun üst düzlük
  [ -15,  122, 35],
  [ -15,   30, 28],                    // 7-8: iç "U"
  [ -80,   30, 28],
  [ -80,  122, 28],
  [-155,  122, 32],
  [-155,   25, 30],                    // 11-12: starta dönüş kıvrımı
  [-100,  -35, 30],
];
const VOLCANO_PADS = [{ at: 0.05 }, { at: 0.285 }, { at: 0.70, risky: true }, { at: 0.92 }];
const VOLCANO_BOXES = [0.175, 0.38, 0.645, 0.755];
// bir noktada yan yana ağızlar: sırayla fışkırırlar
const vents = (at, list) => list.map(([lane, phase]) => ({ at, lane, phase }));

// Oyuncak Odası: iki uzun düzlükte masa altı slalomu
const TOY_CORNERS = [
  [-150, -120, 35],                    // 0: start düzlüğüne giriş
  [ 100, -120, 45],                    // 1-2: çapraz dönüş
  [ 155,  -60, 35],
  [ 155,  115, 35],                    // 2-3: birinci masa
  [  75,  115, 30],
  [  75,    0, 32],                    // 5-6: iç "U"
  [  -5,    0, 32],
  [  -5,  115, 30],
  [-155,  115, 35],                    // 7-8: ikinci masa
  [-155,   30, 32],
  [-105,  -30, 32],
];
const TOY_PADS = [{ at: 0.06 }, { at: 0.37, risky: true }, { at: 0.52 }, { at: 0.87 }];
const TOY_BOXES = [0.17, 0.45, 0.765, 0.93];

// Haritalar: sunucu ve istemci aynı listeden aynı pisti kurar.
// pads: hız pedleri (MECH.pad.spots biçiminde), boxRows: eşya kutusu sıraları, record: rekor anahtarı
const MAPS = {
  meadow: { name: 'Çayır Pisti', corners: TRACK_CORNERS, start: TRACK_START, record: 'track' + TRACK_VERSION },
  candy: {
    name: 'Şeker Diyarı', corners: CANDY_CORNERS, start: [-75, -115], record: 'candy1',
    pads: CANDY_PADS, boxRows: CANDY_BOXES, theme: 'candy',
    // devrilmiş şeker kamışları: side = kapattığı taraf (pist normali yönünde +1)
    canes: [{ at: 0.062, side: 1 }, { at: 0.098, side: -1 }],
    // karamel göletleri: lane = merkezden yana kayma
    caramel: [{ at: 0.74, lane: 4.5 }, { at: 0.775, lane: -4.5 }, { at: 0.89, lane: 0 }],
    // yolu enine geçen dev sakız topları: phase = gidiş gelişin neresinden başladığı (0–1)
    gumballs: [{ at: 0.622, phase: 0 }, { at: 0.652, phase: 0.5 }],
    // zıplama parkuru: from'dan sonra yol biter; şekerler JUMP mesafesi aralıkla dizilir, sonuncudan karşıya inilir
    jumps: [{ from: 0.213, lanes: [0, 6, -1.5, -6.5, 0], radius: [8, 5.5, 5, 4.5, 4.5] }],
    // kenarsız çikolata köprüsü
    bridges: [{ from: 0.449, to: 0.492, halfWidth: 4.5 }],
  },
  ice: {
    name: 'Buz Diyarı', corners: ICE_CORNERS, start: [-60, -120], record: 'ice1',
    pads: ICE_PADS, boxRows: ICE_BOXES, theme: 'ice',
    // kaygan buz: yolun bu parçaları baştan başa buz tutar
    ice: [{ from: 0.132, to: 0.178 }, { from: 0.52, to: 0.578 }, { from: 0.676, to: 0.738 }, { from: 0.802, to: 0.878 }],
    // yolda sürücülere karşı yuvarlanan kartopları: from–to arasında to'dan from'a iner; phase: turun neresinden başladığı
    snowballs: [
      { from: 0.198, to: 0.292, lane: 4.5, phase: 0 }, { from: 0.198, to: 0.292, lane: -4.5, phase: 0.5 },
      { from: 0.592, to: 0.668, lane: 0, phase: 0.25 },
    ],
    // donmuş göl: dönüşün iç duvarı depth kadar açılır (ramp: açılma boyu). holes / route: at pist üzerindeki yer,
    // d merkezden dönüşün içine uzaklık. Delikler hep aynı yerde; route usta botların aralarından izlediği yol.
    lake: {
      from: 0.30, to: 0.50, ramp: 36, depth: 26,
      holes: [
        { at: 0.337, d: 13.5, radius: 4.2 }, { at: 0.362, d: 35, radius: 3.9 }, { at: 0.388, d: 21.3, radius: 3.8 },
        { at: 0.415, d: 36, radius: 3.7 }, { at: 0.432, d: 13, radius: 3 }, { at: 0.455, d: 29.5, radius: 4 },
      ],
      route: [[0.30, 0], [0.325, 22.7], [0.36, 24.6], [0.388, 29], [0.418, 23.4], [0.455, 20.8], [0.485, 10], [0.50, 0]],
    },
  },
  volcano: {
    name: 'Yanardağ', corners: VOLCANO_CORNERS, start: [-70, -115], record: 'volcano1',
    pads: VOLCANO_PADS, boxRows: VOLCANO_BOXES, theme: 'volcano',
    // lav ağızları: lane = merkezden yana kayma, phase = döngünün neresinden başladığı (0–1)
    geysers: [
      ...vents(0.125, [[-5.5, 0], [0, 0.34], [5.5, 0.67]]),
      ...vents(0.215, [[-4.5, 0.15], [4.5, 0.65]]),
      ...vents(0.545, [[-4, 0.5], [4, 0]]),
      ...vents(0.795, [[-5.5, 0.67], [0, 0], [5.5, 0.34]]),
      ...vents(0.862, [[0, 0.2]]),
    ],
    // düşen kayalar: her döngüde lanes listesindeki sıradaki şeride düşer
    rocks: [
      { at: 0.315, lanes: [-4.5, 3, 0, 5, -2], phase: 0 }, { at: 0.35, lanes: [4, -3, 5, 0, -5], phase: 0.5 },
      { at: 0.6, lanes: [0, 5, -4.5, 3, -1.5], phase: 0.25 }, { at: 0.672, lanes: [-5, 1.5, 4.5, -2, 0], phase: 0.75 },
      { at: 0.89, lanes: [3.5, -4, 0, -5.5, 5], phase: 0.4 },
    ],
    // lav nehri: ramp'tan hızlıysan uçarsın, bridge güvenli ama dar; lane merkezden yana kayma, half yarı genişlik
    rivers: [{ from: 0.455, to: 0.471, ramp: { lane: 3.5, half: 3.5 }, bridge: { lane: -6, half: 2.5 } }],
  },
};
MAPS.toy = {
  name: 'Oyuncak Odası', corners: TOY_CORNERS, start: [-70, -120], record: 'toy1',
  pads: TOY_PADS, boxRows: TOY_BOXES, theme: 'toy',
  // dev masalar: from–to arasında yol daralır; rows sırayla dizilen ayak sıralarının kapattığı taraf
  // (pist normali yönünde +1), her sırada öbür taraftan geçilir
  tables: [
    { from: 0.222, to: 0.312, rows: [1, -1, 1, -1] },
    { from: 0.652, to: 0.732, rows: [-1, 1, -1, 1] },
  ],
  // yolu kapatan küp duvarlar: gap açık kalan taraf; kapalı tarafın önünde zıplatan yaylar durur
  barriers: [{ at: 0.105, gap: 1 }, { at: 0.595, gap: -1 }],
  // yolun yarısına devrilen dominolar: side = durduğu kenar, phase = döngünün neresinden başladığı (0–1);
  // art arda gelenler sırayla devrilir
  dominoes: [
    { at: 0.40, side: 1, phase: 0 }, { at: 0.422, side: -1, phase: 0.33 }, { at: 0.482, side: 1, phase: 0.66 },
    { at: 0.795, side: -1, phase: 0.5 }, { at: 0.818, side: 1, phase: 0.83 }, { at: 0.841, side: -1, phase: 0.16 },
  ],
};

// Uzay İstasyonu: uzun üst düzlük (köşe 4–5) yürüyen bantlara, sağ düzlük (köşe 3–4) düşük yerçekimi atlayışına yer bırakır
const SPACE_CORNERS = [
  [-150, -120, 35],                    // 0: start düzlüğüne giriş
  [  90, -120, 35],                    // 1-2: alt düzlük sonundaki basamak
  [  90,  -55, 28],
  [ 155,  -55, 30],                    // 3-4: sağ düzlük
  [ 155,  120, 40],
  [ -65,  120, 40],                    // 4-5: uzun üst düzlük
  [ -65,   35, 30],
  [-155,   35, 32],                    // 7-8: starta dönüş kıvrımı
  [-105,  -40, 30],
];
const SPACE_PADS = [{ at: 0.05 }, { at: 0.27 }, { at: 0.70 }, { at: 0.93 }];
const SPACE_BOXES = [0.17, 0.45, 0.665, 0.885];
MAPS.space = {
  name: 'Uzay İstasyonu', corners: SPACE_CORNERS, start: [-70, -120], record: 'space1',
  pads: SPACE_PADS, boxRows: SPACE_BOXES, theme: 'space',
  // yürüyen bantlar: her bölümde side tarafındaki yarı ileri, öbür yarı geri akar; aralarda şerit değiştirilir
  belts: [
    { from: 0.4835, to: 0.507, side: 1 }, { from: 0.523, to: 0.5465, side: -1 },
    { from: 0.5625, to: 0.586, side: 1 }, { from: 0.6025, to: 0.626, side: -1 },
  ],
  // düşük yerçekimi atlayışı: yol biter; ramp'tan hızlıysan süzülerek geçersin, bridge güvenli ama dar bakım köprüsü
  // ring: havadaki boost halkası; at boşluğun başından kaç nokta ileride, lane merkezden yana (sol eksi)
  gaps: [{ from: 0.346, to: 0.392, ramp: { lane: 3.5, half: 3.5 }, bridge: { lane: -6, half: 2.5 }, ring: { at: 24, lane: -4, radius: 2.8 } }],
  // lazer kapıları: phase = açık şerit sırasının kaçıncı adımından başladığı
  lasers: [{ at: 0.10, phase: 0 }, { at: 0.84, phase: 2 }],
};

// Çöl Kasabası: x = 60 hizası alt ve üst düzlükte tren raylarına ayrılmıştır; sağda kanyon, üstte açık çöl
const DESERT_CORNERS = [
  [-150, -120, 35],                    // 0: start düzlüğüne giriş
  [ 150, -120, 40],                    // 1: kasaba caddesinin sonu
  [ 150,  -50, 30],                    // 2-5: kanyon virajları
  [ 100,  -15, 30],
  [ 100,   35, 30],
  [ 155,   75, 30],
  [ 155,  125, 30],                    // 6-7: uzun açık çöl düzlüğü
  [-150,  125, 40],
  [-150,   40, 30],                    // 8-10: starta dönüş kıvrımı
  [-110,  -10, 30],
  [-150,  -60, 30],
];
const DESERT_PADS = [{ at: 0.05 }, { at: 0.40 }, { at: 0.70 }, { at: 0.93 }];
const DESERT_BOXES = [0.17, 0.47, 0.63, 0.86];
MAPS.desert = {
  name: 'Çöl Kasabası', corners: DESERT_CORNERS, start: [-70, -120], record: 'desert8',
  pads: DESERT_PADS, boxRows: DESERT_BOXES, theme: 'desert',
  // yumuşak tepeler (dünya konumunda): biri kanyonda, biri açık çölde; tren hizasından (x = 60) ve pedlerden uzakta
  hills: [{ x: 100, z: 10, radius: 50, height: 3 }, { x: -55, z: 125, radius: 50, height: 3 }],
  // tren yolu: x hizasında z boyunca; tren from'dan +z yönüne gider, ilk turu delay sn sonra başlar,
  // |z| > tunnel olan yerde tünelin içindedir
  rail: { x: 60, from: -275, delay: 7, tunnel: 232 },
  // kum fırtınası: açık çöl düzlüğünde (from–to), ilki delay sn sonra
  storm: { from: 0.545, to: 0.705, delay: 17 },
  // yolu enine gezen kum hortumları: phase = salınımın neresinden başladığı (0–1)
  tornadoes: [{ at: 0.235, phase: 0 }, { at: 0.755, phase: 0.35 }, { at: 0.895, phase: 0.7 }],
};
const DEFAULT_MAP = 'meadow';
const cleanMap = id => Object.hasOwn(MAPS, id) ? id : DEFAULT_MAP;

// Köşeli çokgeni yuvarlatılmış kapalı yola çevirir; ilk nokta start çizgisidir.
function roundedPath(corners, start, spacing = 1) {
  const m = corners.length;
  const arcs = corners.map(([x, z, r], i) => {
    const a = corners[(i - 1 + m) % m], b = corners[(i + 1) % m];
    const lin = Math.hypot(x - a[0], z - a[1]), lout = Math.hypot(b[0] - x, b[1] - z);
    const ux = (x - a[0]) / lin, uz = (z - a[1]) / lin;       // giriş yönü
    const vx = (b[0] - x) / lout, vz = (b[1] - z) / lout;     // çıkış yönü
    const cross = ux * vz - uz * vx;
    const angle = Math.acos(clamp(ux * vx + uz * vz, -1, 1));
    const t = r * Math.tan(angle / 2);                        // köşeden yay başlangıcına uzaklık
    const side = Math.sign(cross);
    const p0 = [x - ux * t, z - uz * t], p1 = [x + vx * t, z + vz * t];
    const c = [p0[0] - uz * r * side, p0[1] + ux * r * side]; // yay merkezi
    return { p0, p1, c, r, angle: angle * side, t, lout };
  });
  arcs.forEach((a, i) => {
    if (a.t + arcs[(i + 1) % m].t > a.lout + 1e-6) console.warn('Pist: köşe ' + i + ' sonrası kenar virajlar için kısa');
  });

  const pts = [];
  const line = (a, b) => {
    const steps = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / spacing));
    for (let k = 0; k < steps; k++) pts.push([lerp(a[0], b[0], k / steps), lerp(a[1], b[1], k / steps)]);
  };
  const arc = a => {
    const a0 = Math.atan2(a.p0[1] - a.c[1], a.p0[0] - a.c[0]);
    const steps = Math.max(1, Math.round(Math.abs(a.angle) * a.r / spacing));
    for (let k = 0; k < steps; k++) {
      const th = a0 + a.angle * k / steps;
      pts.push([a.c[0] + Math.cos(th) * a.r, a.c[1] + Math.sin(th) * a.r]);
    }
  };
  line(start, arcs[1].p0);
  for (let k = 1; k <= m; k++) {
    const i = k % m;
    arc(arcs[i]);
    line(arcs[i].p1, i === 0 ? start : arcs[(i + 1) % m].p0);
  }
  return pts;
}

function createTrack(pts, { roadHalf, wallDist }) {
  const n = pts.length;
  const px = new Float32Array(n), pz = new Float32Array(n);
  const tx = new Float32Array(n), tz = new Float32Array(n);
  const nx = new Float32Array(n), nz = new Float32Array(n);
  for (let i = 0; i < n; i++) { px[i] = pts[i][0]; pz[i] = pts[i][1]; }
  for (let i = 0; i < n; i++) {
    const a = (i - 1 + n) % n, b = (i + 1) % n;
    let dx = px[b] - px[a], dz = pz[b] - pz[a];
    const L = Math.hypot(dx, dz) || 1;
    tx[i] = dx / L; tz[i] = dz / L;
    nx[i] = -tz[i]; nz[i] = tx[i];
  }

  // En yakın merkez çizgisi noktası. hint verilirse yalnızca çevresine bakar.
  function query(x, z, hint) {
    let best = 0, bd = Infinity;
    if (hint == null || hint < 0) {
      for (let i = 0; i < n; i++) {
        const d = (x - px[i]) ** 2 + (z - pz[i]) ** 2;
        if (d < bd) { bd = d; best = i; }
      }
    } else {
      for (let k = -40; k <= 40; k++) {
        const i = (hint + k + n) % n;
        const d = (x - px[i]) ** 2 + (z - pz[i]) ** 2;
        if (d < bd) { bd = d; best = i; }
      }
    }
    let res = null, rd = Infinity;
    for (const i0 of [(best - 1 + n) % n, best]) {
      const i1 = (i0 + 1) % n;
      const ax = px[i0], az = pz[i0], ux = px[i1] - ax, uz = pz[i1] - az;
      const L2 = ux * ux + uz * uz || 1;
      const t = clamp(((x - ax) * ux + (z - az) * uz) / L2, 0, 1);
      const cx = ax + ux * t, cz = az + uz * t;
      const dd = (x - cx) ** 2 + (z - cz) ** 2;
      if (dd < rd) {
        rd = dd;
        const L = Math.sqrt(L2);
        const snx = -uz / L, snz = ux / L;
        res = { idx: best, d: (x - cx) * snx + (z - cz) * snz, nx: snx, nz: snz, tx: ux / L, tz: uz / L };
      }
    }
    return res;
  }

  return { n, px, pz, tx, tz, nx, nz, roadHalf, wallDist, query };
}

// Yokuşlar: pist verisinin parçası. Yükseklik yalnızca konuma bağlıdır; sürüşte yalnızca son hızı etkiler.
const HILL = { speed: 0.1 };             // en dik yerde çıkarken bu pay kadar yavaş, inerken hızlı
function heightAt(track, x, z) {
  let h = 0;
  for (const o of track.hills || []) {
    const d = Math.hypot(x - o.x, z - o.z);
    if (d < o.radius) h += o.height * 0.5 * (1 + Math.cos(Math.PI * d / o.radius));
  }
  return h;
}
// yön açısı boyunca diklik: -1 (en dik iniş) … +1 (en dik çıkış)
function steepness(track, x, z, dir) {
  let s = 0;
  for (const o of track.hills || []) {
    const dx = x - o.x, dz = z - o.z, d = Math.hypot(dx, dz);
    if (d > 1e-6 && d < o.radius) s -= Math.sin(Math.PI * d / o.radius) * (dx * Math.sin(dir) + dz * Math.cos(dir)) / d;
  }
  return clamp(s, -1, 1);
}

// Sürüş mekanikleri (rüzgar koridoru, hız pedi, turboyla itme). enabled: false → hepsi kapalı.
const MECH = {
  enabled: true,
  draft: {
    minSpeedFrac: 0.6,       // koridorun dolması için azami hızın oranı
    near: 3, far: 15,        // öndeki aracın arkasındaki mesafe aralığı
    side: 2.6, angle: 0.35,  // hiza (yana) ve yön farkı sınırı
    fill: 1.2, drain: 2.5,   // dolma süresi (sn); koridor dışında saniyede boşalma (sn)
    duration: 1.5, power: 0.12,
  },
  pad: {
    duration: 0.8, power: 0.3, halfLength: 3, halfWidth: 2.2,
    // at: pist üzerindeki yer (0–1). risky: viraj içinde, yol kenarında
    spots: [{ at: 0.07 }, { at: 0.30, risky: true }, { at: 0.50, risky: true }, { at: 0.70 }],
    riskyLane: 6.3,
  },
  turboWeight: 1.8,          // büyük turbodayken çarpışma ağırlığı çarpanı
};

// hız pedlerini pist üzerine yerleştirir (pist verisinin parçası)
function createPads(track, spots = MECH.pad.spots) {
  return spots.map(({ at, risky }) => {
    const i = Math.round(track.n * at);
    // virajın iç tarafı: en yakın dönüşün yönüne bakılır (normal sürüş yönünün sağıdır)
    let bend = 0;
    for (let k = -20; k < 20; k += 5) bend += angDiff(Math.atan2(track.tx[i + k + 5], track.tz[i + k + 5]), Math.atan2(track.tx[i + k], track.tz[i + k]));
    const lane = risky ? (bend > 0 ? -1 : 1) * MECH.pad.riskyLane : 0;
    return { i, lane, risky: !!risky, x: track.px[i] + track.nx[i] * lane, z: track.pz[i] + track.nz[i] * lane, tx: track.tx[i], tz: track.tz[i] };
  });
}

// Haritaya özgü pist tuzakları (pist verisinin parçası; MAPS'te yerleri verilir)
const TRAPS = {
  cane: { radius: 1.3, reach: 0.4 },          // reach: kamışın ucu merkez çizgisini ne kadar geçer
  caramel: { halfLength: 6.5, halfWidth: 4, speed: 0.6 },
  // top: merkezden en çok swing kadar uzaklaşır, bir gidiş geliş period sn; çarpan savrulur
  gumball: { radius: 2.2, swing: 10.5, period: 4.2, push: 15, stun: 0.7, immune: 1.5 },
  // buz (yoldaki ve göldeki): hareket yönü buruna geç yetişir (grip), fren ve gaz zayıflar, ayağı çekince az yavaşlar;
  // araç dönmeye geç başlar ve geç bırakır (response), burun fazla savrulur (turn),
  // düz giderken de buzun izleri burnu sağa sola çeker (sway: rad/sn, swayStep: pist noktası başına dalga)
  // kartopu: indikçe büyür; drop: turun başında gökten indiği pay (bu sırada ve dağılırken çarpmaz)
  snowball: { speed: 13, small: 1.2, big: 2.5, weave: 1.5, drop: 0.09, end: 0.97, push: 14, stun: 0.6, immune: 1.5 },
  // lav ağzı: bir döngü period sn; sonunda warn sn uyarı (kızarma) + blast sn fışkırma. Yakalanan havaya fırlar.
  geyser: { radius: 2.7, period: 3.6, warn: 1.2, blast: 0.8, speedKeep: 0.35, stun: 0.8, immune: 1.6, pop: 0.75, height: 3.5 },
  // lav nehri: rampaya minSpeed altında giren karşıya yetişemez; düşen respawnBack geriden (hızlanabileceği yerden) başlar
  river: { minSpeed: 21, rampLength: 7, rampHeight: 1.2, respawnBack: 46 },
  // düşen kaya: warn sn boyunca gölgesi büyür (son drop sn'de kaya görünerek iner), stay sn yolda engel olarak kalır.
  // İlk impact sn'de altında kalan savrulur; sonrasında kayaya çarpan seker, son crumble sn'de dağılır.
  rock: { radius: 2.1, period: 4.6, warn: 1.7, stay: 1.5, drop: 0.8, height: 16, impact: 0.2, crumble: 0.3, push: 12, stun: 0.8, immune: 1.5 },
  // slalom masası: altında duvarlar edge uzaklığına daralır. Her sırada kapalı taraftaki iki ayak (lanes),
  // pass: açık tarafta botların nişan aldığı uzaklık
  table: { radius: 2.3, edge: 9.4, lanes: [0.3, 5.9], pass: 4.4 },
  // yay: basan araç hızı ne olursa olsun (en az minSpeed ile) time sn havada kalıp duvarı aşar, inince turbo alır.
  // before: duvarın kaç birim önünde, lanes: kapalı tarafa doğru uzaklık; open: duvar ortadan açık tarafa ne kadar taşar
  spring: { time: 1.0, height: 5.8, minSpeed: 21, before: 11, radius: 2.4, lanes: [0.8, 5.8], open: 2.6, thick: 1.2, edge: 9.4 },
  // domino: calm sn dik durur, warn sn sallanır, fall sn'de devrilir, down sn yerde engel olur, rise sn'de kalkar.
  // base: durduğu kenarın merkezden uzaklığı, length: boyu (yolun ortasını biraz geçer)
  domino: { calm: 2.4, warn: 1.1, fall: 0.45, down: 1.1, rise: 0.75, base: 9.6, length: 10, radius: 1.9, edge: 9.6, push: 11, stun: 0.8, immune: 1.5 },
  // yürüyen bant: ileri akan yarı aracı forward birim/sn taşır; geri akan yarı en çok back birim/sn, ama hızın backShare
  // payından fazlasını götürmez (duran ya da yavaş aracı geri sürüklemez). gap: ortadaki sabit şeridin yarı genişliği
  belt: { forward: 9, back: 7, backShare: 0.3, gap: 0.6 },
  // düşük yerçekimi (boşluk, nehirle aynı kurallar): havada time sn kalıp height yüksekliğine çıkılır, havadaki dönüş
  // turn payına iner; rampadan en çok overshoot kadar ileri uçulur (düzlüğün sonundaki virajı aşmasın)
  // boost: halkadan geçip karşıya inen time sn boyunca +power ek hız alır
  gap: { time: 2.2, height: 8, turn: 0.25, overshoot: 18, boost: { time: 2, power: 0.45 } },
  // lazer kapısı: üç şeritten (sol, orta, sağ; sınır lane) yalnızca biri açıktır. Açık şerit hold sn'de bir sırayla (seq)
  // yan şeride geçer; son warn sn uyarı verir. Kapalı şeritten geçen speedKeep payına yavaşlayıp kısa süre sersemler.
  laser: { lane: 3, hold: 2.4, warn: 0.9, seq: [-1, 0, 1, 0], half: 0.8, speedKeep: 0.4, stun: 0.6, immune: 1.5 },
  // tren: period sn'de bir geçer. Geçitte warn sn önceden uyarı başlar, bariyer (yolun yalnızca sağ yarısı) lower sn'de
  // iner. zone: geçidin trene kapalı sayıldığı yarı genişlik. Çarpan geri savrulur. ramp: sol şeritte, en az minSpeed
  // hızla üstünden geçeni trenin üzerinden uçurur (turbo gerekmez); before: raydan kaç birim önce
  train: { period: 16, speed: 34, length: 40, half: 2.3, zone: 11, warn: 3, lower: 0.8, raise: 0.6, speedKeep: 0.15, stun: 0.9, immune: 1.8,
    barrier: { before: 6, thick: 0.5, from: 0.6 }, ramp: { lane: -4.8, half: 2.8, before: 13, length: 6, minSpeed: 15 } },
  // kum fırtınası: period sn'de bir blow sn eser (başta ve sonda ramp sn'de güçlenip diner), warn sn önceden uyarılır.
  // Rüzgar aracı yana en çok push birim/sn kaydırır (yön bir sağa bir sola); sürüşün kendisi değişmez.
  // edge: bölümün başında ve sonunda rüzgarın tam güce ulaştığı pist noktası sayısı
  storm: { period: 15, blow: 9, ramp: 1.2, warn: 2.5, push: 6.5, edge: 18 },
  // kum hortumu: merkezden en çok swing kadar uzaklaşır, bir gidiş geliş period sn. Yakalanan araç dönerek havalanır
  tornado: { radius: 2.3, swing: 6.5, period: 5.5, speedKeep: 0.35, stun: 0.9, immune: 1.7 },
  ice: { grip: 1.0, brake: 0.3, accel: 0.6, drag: 0.2, response: 3.2, turn: 1.15, sway: 0.5, swayStep: 0.11 },
};
const createLasers = (track, spots = []) => spots.map(({ at, phase }) => {
  const i = Math.round(track.n * at);
  return { i, phase, x: track.px[i], z: track.pz[i], tx: track.tx[i], tz: track.tz[i], nx: track.nx[i], nz: track.nz[i] };
});
// kapının yarış saatine göre hali: open açık şerit (-1, 0, 1; pist normali yönünde +1), next sıradaki açık şerit,
// t bu adımda geçen süre, warn değişmek üzere
function laserAt(gate, time) {
  const L = TRAPS.laser, u = time / L.hold + gate.phase, step = Math.floor(u), t = (u - step) * L.hold;
  const lane = k => L.seq[((k % L.seq.length) + L.seq.length) % L.seq.length];
  return { open: lane(step), next: lane(step + 1), t, warn: t > L.hold - L.warn };
}
const laserLane = d => d > TRAPS.laser.lane ? 1 : d < -TRAPS.laser.lane ? -1 : 0;
function hitLasers(s, track, events) {
  const L = TRAPS.laser;
  if (s.immuneTimer > 0) return;
  for (const o of track.lasers || []) {
    const dx = s.x - o.x, dz = s.z - o.z, d = dx * o.nx + dz * o.nz;
    if (Math.abs(dx * o.tx + dz * o.tz) > L.half || Math.abs(d) > track.wallDist + 1) continue;
    if (laserLane(d) === laserAt(o, s.startClock - goTime()).open) continue;
    s.speed *= L.speedKeep;
    Object.assign(s, { stunTimer: L.stun, immuneTimer: L.stun + L.immune, drifting: false, bigActive: false, miniTimer: 0 });
    events.push({ type: 'laser' });
  }
}
const createBelts = (track, spots = []) => spots.map(({ from, to, side }) => ({ from: Math.round(track.n * from), to: Math.round(track.n * to), side }));
// noktadaki bant: 1 ileri akan yarı, -1 geri akan yarı, 0 bant yok
function beltAt(track, i, d) {
  const off = Math.abs(d);
  if (off < TRAPS.belt.gap || off > track.roadHalf) return 0;
  const b = (track.belts || []).find(x => i >= x.from && i < x.to);
  return b ? (Math.sign(d) === b.side ? 1 : -1) : 0;
}
const createIce = (track, spots = []) => spots.map(({ from, to }) => ({ from: Math.round(track.n * from), to: Math.round(track.n * to) }));
// göl (pist verisinin parçası): iç tarafta genişleyen buz, içinde yerleri sabit delikler
function createLake(track, spec) {
  if (!spec) return null;
  const n = track.n, from = Math.round(n * spec.from), to = Math.round(n * spec.to);
  let bend = 0;
  for (let k = from; k + 5 <= to; k += 5) bend += angDiff(Math.atan2(track.tx[k + 5], track.tz[k + 5]), Math.atan2(track.tx[k], track.tz[k]));
  const side = bend > 0 ? -1 : 1;                              // dönüşün içi (pist normali yönünde işaret)
  const extra = new Float32Array(n), ease = u => { const v = clamp(u, 0, 1); return v * v * (3 - 2 * v); };
  for (let i = from; i < to; i++) extra[i] = spec.depth * ease((i - from) / spec.ramp) * ease((to - i) / spec.ramp);
  const holes = spec.holes.map(({ at, d, radius }) => {
    const i = Math.round(n * at);
    return { i, d, radius, x: track.px[i] + track.nx[i] * side * d, z: track.pz[i] + track.nz[i] * side * d };
  });
  const route = spec.route.map(([at, d]) => [Math.round(n * at), d]);
  return { from, to, side, extra, holes, route };
}
// botların gölden geçiş çizgisi: i noktasında merkezden içeri uzaklık
function lakeLine(lake, i) {
  const r = lake.route;
  for (let k = 1; k < r.length; k++) if (i <= r[k][0]) return lerp(r[k - 1][1], r[k][1], clamp((i - r[k - 1][0]) / (r[k][0] - r[k - 1][0]), 0, 1));
  return 0;
}
const inLake = (track, i, d) => { const l = track.lake; return !!l && i >= l.from && i < l.to && d * l.side > track.roadHalf; };
const holeAt = (track, x, z) => track.lake?.holes.find(h => Math.hypot(x - h.x, z - h.z) < h.radius);
// i: pist noktası, d: merkezden uzaklık (yol kenarındaki kar buz sayılmaz)
const inIce = (track, i, d = 0) => inLake(track, i, d) || (Math.abs(d) <= track.roadHalf && (track.ice || []).some(z => i >= z.from && i < z.to));
function createGumballs(track, spots = []) {
  return spots.map(({ at, phase }) => {
    const i = Math.round(track.n * at);
    return { i, phase, x: track.px[i], z: track.pz[i], nx: track.nx[i], nz: track.nz[i], tx: track.tx[i], tz: track.tz[i], radius: TRAPS.gumball.radius };
  });
}
// topun yarış saatine göre yeri: konum yalnızca zamana bağlı → sunucu, istemci ve görünüm aynı yeri hesaplar
function gumballAt(ball, time) {
  const G = TRAPS.gumball, a = (time / G.period + ball.phase) * TAU;
  const d = Math.sin(a) * G.swing, speed = Math.cos(a) * G.swing * TAU / G.period;
  return { x: ball.x + ball.nx * d, z: ball.z + ball.nz * d, d, speed };
}
function hitGumballs(s, track, events) {
  const G = TRAPS.gumball;
  if (s.immuneTimer > 0) return;
  for (const ball of track.gumballs || []) {
    const p = gumballAt(ball, s.startClock - goTime());
    if (smash(s, { ...p, radius: ball.radius, tx: ball.tx, tz: ball.tz }, ball.nx * p.speed, ball.nz * p.speed, G, 'gumball', events)) return;
  }
}
// yuvarlanan topa çarpma: topun dışına ve gittiği yöne (bvx, bvz) savrulur; ağır araç daha az uçar
function smash(s, ball, bvx, bvz, G, type, events) {
  const dx = s.x - ball.x, dz = s.z - ball.z, d = Math.hypot(dx, dz);
  const body = vehicleOf(s.vehicle);
  if (d >= ball.radius + body.wallRadius) return false;
  let vx = (d > 1e-4 ? dx / d : -ball.tx) * G.push + bvx * 0.4 + Math.sin(s.moveDir) * s.speed * 0.25;
  let vz = (d > 1e-4 ? dz / d : -ball.tz) * G.push + bvz * 0.4 + Math.cos(s.moveDir) * s.speed * 0.25;
  const heavy = 1 / Math.sqrt(body.weight);
  vx *= heavy; vz *= heavy;
  const sg = vx * Math.sin(s.heading) + vz * Math.cos(s.heading) >= 0 ? 1 : -1;
  s.speed = sg * Math.hypot(vx, vz); s.moveDir = Math.atan2(sg * vx, sg * vz);
  Object.assign(s, { stunTimer: G.stun, immuneTimer: G.stun + G.immune, drifting: false, bigActive: false, miniTimer: 0 });
  events.push({ type });
  return true;
}
const createSnowballs = (track, spots = []) => spots.map(({ from, to, lane, phase }) =>
  ({ from: Math.round(track.n * from), to: Math.round(track.n * to), lane, phase }));
// kartopunun yarış saatine göre yeri (sakızlar gibi yalnızca zamana bağlı)
function snowballAt(track, ball, time) {
  const G = TRAPS.snowball, length = ball.to - ball.from;
  const u = ((time * G.speed / length + ball.phase) % 1 + 1) % 1;
  const along = ball.to - u * length, i = Math.floor(along), f = along - i;
  const lane = ball.lane + Math.sin(u * TAU * 2) * G.weave;
  const x = lerp(track.px[i], track.px[i + 1], f) + track.nx[i] * lane, z = lerp(track.pz[i], track.pz[i + 1], f) + track.nz[i] * lane;
  const fall = Math.max(0, 1 - u / G.drop);
  return { x, z, u, i, along, lane, tx: track.tx[i], tz: track.tz[i], radius: lerp(G.small, G.big, u), y: 9 * fall * fall, live: u >= G.drop && u < G.end };
}
function hitSnowballs(s, track, events) {
  const G = TRAPS.snowball;
  for (const ball of track.snowballs || []) {
    if (s.immuneTimer > 0) return;
    const p = snowballAt(track, ball, s.startClock - goTime());
    if (p.live) smash(s, p, -p.tx * G.speed, -p.tz * G.speed, G, 'snow', events);
  }
}
const createGeysers = (track, spots = []) => spots.map(({ at, lane, phase }) => {
  const i = Math.round(track.n * at);
  return { i, lane, phase, x: track.px[i] + track.nx[i] * lane, z: track.pz[i] + track.nz[i] * lane, radius: TRAPS.geyser.radius };
});
// ağzın yarış saatine göre hali: 'calm' | 'warn' | 'blast'; k: o halin ne kadarı geçti (0–1)
function geyserAt(vent, time) {
  const G = TRAPS.geyser, t = (((time / G.period + vent.phase) % 1) + 1) % 1 * G.period;
  const calm = G.period - G.warn - G.blast;
  if (t < calm) return { state: 'calm', k: t / calm };
  if (t < calm + G.warn) return { state: 'warn', k: (t - calm) / G.warn };
  return { state: 'blast', k: (t - calm - G.warn) / G.blast };
}
function hitGeysers(s, track, events) {
  const G = TRAPS.geyser;
  if (s.immuneTimer > 0) return;
  for (const vent of track.geysers || []) {
    if (Math.hypot(s.x - vent.x, s.z - vent.z) >= vent.radius + vehicleOf(s.vehicle).wallRadius * 0.5) continue;
    if (geyserAt(vent, s.startClock - goTime()).state !== 'blast') continue;
    // hızının çoğunu kaybeder, havaya fırlayıp döner; ağır araç daha az yavaşlar
    s.speed *= Math.min(0.7, G.speedKeep * Math.sqrt(vehicleOf(s.vehicle).weight));
    Object.assign(s, { popTimer: G.pop, stunTimer: G.stun, immuneTimer: G.stun + G.immune, drifting: false, bigActive: false, miniTimer: 0 });
    events.push({ type: 'lava' });
    return;
  }
}
const createRocks = (track, spots = []) => spots.map(({ at, lanes, phase }) => ({ i: Math.round(track.n * at), lanes, phase }));
// kayanın yarış saatine göre hali: 'calm' | 'warn' | 'down'; t: o halde geçen süre, lane: bu döngüde düşeceği şerit
function rockAt(track, spot, time) {
  const R = TRAPS.rock, u = time / R.period + spot.phase, cycle = Math.floor(u), now = (u - cycle) * R.period;
  const lane = spot.lanes[((cycle % spot.lanes.length) + spot.lanes.length) % spot.lanes.length];
  const x = track.px[spot.i] + track.nx[spot.i] * lane, z = track.pz[spot.i] + track.nz[spot.i] * lane;
  const calm = R.period - R.warn - R.stay;
  if (now < calm) return { state: 'calm', t: now, lane, x, z, y: R.height };
  if (now < calm + R.warn) {
    const t = now - calm, left = (R.warn - t) / R.drop;             // 1'den küçükse kaya iniyor
    return { state: 'warn', t, lane, x, z, y: left < 1 ? R.height * (1 - (1 - left) ** 2) : R.height };
  }
  return { state: 'down', t: now - calm - R.warn, lane, x, z, y: 0 };
}
function hitRocks(s, track, events) {
  const R = TRAPS.rock;
  for (const spot of track.rocks || []) {
    const p = rockAt(track, spot, s.startClock - goTime());
    if (p.state !== 'down' || p.t > R.stay - R.crumble) continue;
    const dx = p.x - s.x, dz = p.z - s.z, d = Math.hypot(dx, dz), min = R.radius + vehicleOf(s.vehicle).wallRadius;
    if (d >= min) continue;
    if (p.t < R.impact && s.immuneTimer <= 0) smash(s, { ...p, radius: R.radius, tx: track.tx[spot.i], tz: track.tz[spot.i] }, 0, 0, R, 'rock', events);
    else if (d > 1e-4) bounceOff(s, dx / d, dz / d, min - d, events);
  }
}
function createTables(track, spots = []) {
  const T = TRAPS.table;
  return spots.map(({ from, to, rows }) => {
    const a = Math.round(track.n * from), b = Math.round(track.n * to), gap = (b - a) / rows.length;
    const list = rows.map((side, k) => {
      const i = Math.round(a + gap * (k + 0.5));
      return { i, side, pass: -side * T.pass, legs: T.lanes.map(l => {
        const lane = side * l;
        return { i, lane, x: track.px[i] + track.nx[i] * lane, z: track.pz[i] + track.nz[i] * lane, radius: T.radius };
      }) };
    });
    return { from: a, to: b, edge: T.edge, rows: list, legs: list.flatMap(r => r.legs) };
  });
}
function createBarriers(track, spots = []) {
  const S = TRAPS.spring;
  return spots.map(({ at, gap }) => {
    const i = Math.round(track.n * at);
    const point = (k, lane) => ({ x: track.px[k] + track.nx[k] * lane, z: track.pz[k] + track.nz[k] * lane });
    const a = point(i, gap * S.open), b = point(i, -gap * (S.edge + 0.5)), j = (i - S.before + track.n) % track.n;
    return { i, gap, ax: a.x, az: a.z, bx: b.x, bz: b.z, radius: S.thick, from: i - 16, to: i + 7, edge: S.edge,
      springs: S.lanes.map(l => ({ i: j, lane: -gap * l, ...point(j, -gap * l), radius: S.radius })) };
  });
}
function createDominoes(track, spots = []) {
  const D = TRAPS.domino;
  return spots.map(({ at, side, phase }) => {
    const i = Math.round(track.n * at);
    const point = lane => [track.px[i] + track.nx[i] * lane, track.pz[i] + track.nz[i] * lane];
    const [ax, az] = point(side * D.base), [bx, bz] = point(side * (D.base - D.length));
    return { i, side, phase, ax, az, bx, bz, from: i - 8, to: i + 8, edge: D.edge };
  });
}
// hemzemin geçitler: pistin tren yolunu kestiği noktalar
function createCrossings(track, rail) {
  const list = [];
  if (!rail) return list;
  for (let i = 0; i < track.n; i++) {
    const j = (i + 1) % track.n, a = track.px[i] - rail.x, b = track.px[j] - rail.x;
    if ((a < 0) === (b < 0)) continue;
    list.push({ i, x: rail.x, z: track.pz[i], tx: track.tx[i], tz: track.tz[i], nx: track.nx[i], nz: track.nz[i] });
  }
  return list;
}
const wrap = (v, m) => ((v % m) + m) % m;
const createTornadoes = (track, spots = []) => spots.map(({ at, phase }) => {
  const i = Math.round(track.n * at);
  return { i, phase, x: track.px[i], z: track.pz[i], tx: track.tx[i], tz: track.tz[i], nx: track.nx[i], nz: track.nz[i] };
});
// hortumun yarış saatine göre yeri; d merkezden yana uzaklık
function tornadoAt(o, time) {
  const T = TRAPS.tornado, d = T.swing * Math.sin(TAU * (time / T.period + o.phase));
  return { x: o.x + o.nx * d, z: o.z + o.nz * d, d };
}
function hitTornadoes(s, track, events) {
  const T = TRAPS.tornado;
  if (s.immuneTimer > 0) return;
  for (const o of track.tornadoes || []) {
    const p = tornadoAt(o, s.startClock - goTime());
    if (Math.hypot(s.x - p.x, s.z - p.z) > T.radius + vehicleOf(s.vehicle).wallRadius) continue;
    s.speed *= T.speedKeep;
    Object.assign(s, { stunTimer: T.stun, immuneTimer: T.stun + T.immune, popTimer: TRAPS.geyser.pop, drifting: false, bigActive: false, miniTimer: 0 });
    events.push({ type: 'tornado' });
  }
}
const createStorm = (track, spec) => spec ? { from: Math.round(track.n * spec.from), to: Math.round(track.n * spec.to), delay: spec.delay } : null;
// fırtınanın yarış saatine göre hali: 'calm', 'warn' (yaklaşıyor) ya da 'blow'; strength 0–1,
// dir rüzgarın ittiği yön (pist normali yönünde +1: sürücünün sağı)
function stormAt(storm, time) {
  const S = TRAPS.storm, t = time - storm.delay, u = wrap(t, S.period), cycle = Math.floor(t / S.period);
  const dirOf = k => wrap(k, 2) === 0 ? 1 : -1;
  if (cycle >= 0 && u < S.blow) return { state: 'blow', strength: clamp(Math.min(u, S.blow - u) / S.ramp, 0, 1), dir: dirOf(cycle) };
  const soon = u >= S.period - S.warn && cycle >= -1;
  return { state: soon ? 'warn' : 'calm', strength: 0, dir: dirOf(cycle + 1) };
}
// pist noktasında rüzgarın payı: bölümün dışında 0, kenarlarında yumuşak
function stormZone(storm, i) {
  if (!storm || i <= storm.from || i >= storm.to) return 0;
  return clamp(Math.min(i - storm.from, storm.to - i) / TRAPS.storm.edge, 0, 1);
}
// trenin yarış saatine göre yeri: head ön ucu, tail arka ucu (z)
function trainAt(rail, time) {
  const T = TRAPS.train, head = rail.from + T.speed * wrap(time - rail.delay, T.period);
  return { head, tail: head - T.length };
}
// geçidin hali: 'clear', 'warn' (zil ve inen bariyer), 'pass' (tren geçiyor); arm: bariyerin inme oranı
function crossingAt(rail, crossing, time) {
  const T = TRAPS.train, u = wrap(time - rail.delay, T.period);
  const enter = (crossing.z - T.zone - rail.from) / T.speed, leave = (crossing.z + T.zone - rail.from + T.length) / T.speed;
  if (u >= enter && u <= leave) return { state: 'pass', arm: 1, eta: 0 };
  const eta = wrap(enter - u, T.period);
  if (eta <= T.warn) return { state: 'warn', arm: clamp((T.warn - eta) / T.lower, 0, 1), eta };
  return { state: 'clear', arm: clamp(1 - wrap(u - leave, T.period) / T.raise, 0, 1), eta };
}
// rampa, bariyer ve tren; araç rampadan havalandıysa true
function hitCrossings(s, track, events) {
  const T = TRAPS.train, time = s.startClock - goTime(), r = vehicleOf(s.vehicle).wallRadius;
  for (const c of track.crossings || []) {
    const dx = s.x - c.x, dz = s.z - c.z, along = dx * c.tx + dz * c.tz, d = dx * c.nx + dz * c.nz;
    if (Math.abs(along) > 25 || Math.abs(d) > track.wallDist + 2) continue;
    const R = T.ramp;
    if (s.speed >= R.minSpeed && Math.abs(along + R.before) < R.length / 2 && Math.abs(d - R.lane) <= R.half
      && Math.cos(angDiff(s.heading, Math.atan2(c.tx, c.tz))) > 0.7) {
      s.trackIdx = track.query(s.x, s.z, s.trackIdx).idx;
      spring(s, track, events);
      return true;
    }
    const B = T.barrier, off = along + B.before, reach = B.thick + r;
    if (crossingAt(track.rail, c, time).arm > 0.7 && d > B.from - r && Math.abs(off) < reach) {
      const toward = off < 0 ? 1 : -1;
      bounceOff(s, c.tx * toward, c.tz * toward, reach - Math.abs(off), events);
    }
    const train = trainAt(track.rail, time), ox = s.x - track.rail.x, wide = T.half + r;
    if (Math.abs(ox) >= wide || s.z < train.tail - r || s.z > train.head + r) continue;
    const side = ox >= 0 ? 1 : -1;
    if (s.immuneTimer > 0) { bounceOff(s, -side, 0, wide - Math.abs(ox), events); continue; }
    s.x = track.rail.x + side * (wide + 0.4); s.z += 1.5;
    s.speed *= T.speedKeep;
    Object.assign(s, { stunTimer: T.stun, immuneTimer: T.stun + T.immune, popTimer: TRAPS.geyser.pop, drifting: false, bigActive: false, miniTimer: 0 });
    events.push({ type: 'train' });
  }
  return false;
}
// dominonun yarış saatine göre hali; t: o halde geçen süre, tilt: 0 dik, 1 yerde
function dominoAt(domino, time) {
  const D = TRAPS.domino, period = D.calm + D.warn + D.fall + D.down + D.rise;
  let t = (((time / period + domino.phase) % 1) + 1) % 1 * period;
  if (t < D.calm) return { state: 'calm', t, tilt: 0 };
  if ((t -= D.calm) < D.warn) return { state: 'warn', t, tilt: 0 };
  if ((t -= D.warn) < D.fall) return { state: 'fall', t, tilt: (t / D.fall) ** 2 };
  if ((t -= D.fall) < D.down) return { state: 'down', t, tilt: 1 };
  t -= D.down;
  return { state: 'rise', t, tilt: 1 - t / D.rise };
}
function hitDominoes(s, track, events) {
  const D = TRAPS.domino;
  for (const o of track.dominoes || []) {
    const p = dominoAt(o, s.startClock - goTime());
    if (!(p.state === 'down' || (p.state === 'fall' && p.tilt > 0.6))) continue;
    const ux = o.bx - o.ax, uz = o.bz - o.az;
    const along = clamp(((s.x - o.ax) * ux + (s.z - o.az) * uz) / (ux * ux + uz * uz), 0, 1);
    const x = o.ax + ux * along, z = o.az + uz * along, dx = x - s.x, dz = z - s.z, d = Math.hypot(dx, dz);
    const min = D.radius + vehicleOf(s.vehicle).wallRadius;
    if (d >= min) continue;
    // devrilirken (ve yere değdiği anda) altında kalan savrulur; sonrasında yerde duran domino engeldir
    const crushing = p.state === 'fall' || p.t < 0.15;
    if (crushing && s.immuneTimer <= 0) smash(s, { x, z, radius: D.radius, tx: track.tx[o.i], tz: track.tz[o.i] }, 0, 0, D, 'domino', events);
    else if (d > 1e-4) bounceOff(s, dx / d, dz / d, min - d, events);
  }
}
function createCanes(track, spots = []) {
  return spots.map(({ at, side }) => {
    const i = Math.round(track.n * at);
    const point = d => [track.px[i] + track.nx[i] * d, track.pz[i] + track.nz[i] * d];
    const [ax, az] = point(side * (track.wallDist + 0.5)), [bx, bz] = point(-side * TRAPS.cane.reach);
    return { i, side, ax, az, bx, bz, radius: TRAPS.cane.radius };
  });
}
function createCaramel(track, spots = []) {
  return spots.map(({ at, lane }) => {
    const i = Math.round(track.n * at);
    return { i, lane, x: track.px[i] + track.nx[i] * lane, z: track.pz[i] + track.nz[i] * lane, tx: track.tx[i], tz: track.tz[i], ...TRAPS.caramel };
  });
}
// elips biçimli göletin içinde mi
const inCaramel = (track, x, z) => (track.caramel || []).some(p => {
  const dx = x - p.x, dz = z - p.z;
  return ((dx * p.tx + dz * p.tz) / p.halfLength) ** 2 + ((dx * p.tz - dz * p.tx) / p.halfWidth) ** 2 < 1;
});

// Zıplama ve düşme: bütün araçlar aynı sürede aynı yere zıplar; fark yalnızca havadaki dönüşte
// speed: şeker aralığını (speed × time) ve inişteki azami hızı belirler
const JUMP = {
  speed: 24, minSpeed: 17, maxSpeed: 31, time: 0.75, height: 3.2, turn: 0.65,
  alignLaunch: 0.7, alignBounce: 0.5,       // zıplarken yön ne kadar yola doğrultulur
  fallTime: 1.2, respawnBack: 30, respawnSpeed: 10, respawnImmune: 1.5,
};
const FUNNEL = 26;                          // bölüme girerken ve çıkarken duvarların daraldığı mesafe

function createSections(track, map) {
  const n = track.n, list = [];
  const spacing = Math.round(JUMP.speed * JUMP.time);
  for (const j of map.jumps || []) {
    const from = Math.round(n * j.from);
    const platforms = j.lanes.map((lane, k) => {
      const i = from + spacing * (k + 1);
      return { i, x: track.px[i] + track.nx[i] * lane, z: track.pz[i] + track.nz[i] * lane, radius: j.radius[k] };
    });
    list.push({ type: 'jump', from, to: from + spacing * (j.lanes.length + 1), platforms, edge: track.roadHalf });
  }
  for (const b of map.bridges || []) {
    list.push({ type: 'bridge', from: Math.round(n * b.from), to: Math.round(n * b.to), halfWidth: b.halfWidth, edge: b.halfWidth + 1 });
  }
  for (const r of map.rivers || []) {
    list.push({ type: 'river', from: Math.round(n * r.from), to: Math.round(n * r.to), ramp: r.ramp, bridge: r.bridge, edge: track.roadHalf + 1 });
  }
  for (const g of map.gaps || []) {     // uzay boşluğu: lav yerine boşluk olan nehir
    const from = Math.round(n * g.from), ring = g.ring && { ...g.ring, i: from + g.ring.at };
    list.push({ type: 'river', space: true, from, to: Math.round(n * g.to), ramp: g.ramp, bridge: g.bridge, ring, edge: track.roadHalf + 1 });
  }
  return list;
}
// pist boyunca duvar uzaklığı: bölümlerin ağzında huni gibi daralır
function createEdge(track) {
  const edge = new Float32Array(track.n).fill(track.wallDist);
  const tables = [...(track.tables || []), ...(track.barriers || []), ...(track.dominoes || [])];
  for (const t of tables) for (let i = t.from; i < t.to; i++) edge[i] = t.edge;
  for (const s of [...track.sections, ...tables]) {
    for (let k = 0; k <= FUNNEL; k++) {
      const w = lerp(s.edge, track.wallDist, k / FUNNEL);
      for (const i of [s.from - k, s.to + k - 1]) edge[(i + track.n) % track.n] = Math.min(edge[(i + track.n) % track.n], w);
    }
  }
  return edge;
}
// side: merkezin hangi yanı (d'nin işareti); gölün olduğu yanda duvar daha uzaktadır
const edgeAt = (track, i, side = 0) => (track.edge ? track.edge[i] : track.wallDist)
  + (track.lake && side && Math.sign(side) === track.lake.side ? track.lake.extra[i] : 0);
// pist noktası bir bölümün (yolun olmadığı ya da kenarsız olduğu yer) içinde mi
const sectionAt = (track, i) => (track.sections || []).find(s => i >= s.from && i < s.to);
// yerdeki rampanın o noktadaki yüksekliği (nehrin hemen öncesi)
function rampHeight(track, i, d) {
  const R = TRAPS.river;
  for (const s of track.sections || []) {
    if (s.type === 'river' && i >= s.from - R.rampLength && i < s.from && Math.abs(d - s.ramp.lane) <= s.ramp.half) return R.rampHeight * (i - s.from + R.rampLength) / R.rampLength;
  }
  return 0;
}
const airborne = k => k.jumpTime > 0 || k.fallTimer > 0;

/* =====================================================================
   ARAÇLAR — tüm araç farkları yalnızca bu tabloda. Çarpanlar arabaya (= 1) göredir.
   tank: turbo deposu (turbo ne kadar sürer), weight: çarpışma ağırlığı,
   radius / wallRadius: araba-araba ve duvar çarpışma yarıçapı, pitch: motor sesi tonu
   ===================================================================== */
const VEHICLES = {
  moto:  { name: 'Motosiklet', speed: 1.03, turn: 1.15, tank: 0.7,  boost: 0.85, weight: 0.65, radius: 1.05, wallRadius: 0.75, pitch: 1.45 },
  car:   { name: 'Araba',      speed: 1,    turn: 1,    tank: 1,    boost: 1,   weight: 1,    radius: 1.35, wallRadius: 1.0,  pitch: 1 },
  truck: { name: 'Kamyon',     speed: 0.97, turn: 0.88, tank: 1.45, boost: 1.4, weight: 1.7,  radius: 1.7,  wallRadius: 1.3,  pitch: 0.65 },
};
const cleanVehicle = type => Object.hasOwn(VEHICLES, type) ? type : 'car';
const vehicleOf = type => VEHICLES[cleanVehicle(type)];
// sürüş ayarlarını araca göre türetir
function vehicleCfg(cfg, type) {
  const v = vehicleOf(type);
  return {
    maxSpeed: cfg.maxSpeed * v.speed, turnRate: cfg.turnRate * v.turn, driftSlip: cfg.driftSlip,
    boostPower: cfg.boostPower * v.boost, barFillRate: cfg.barFillRate, tank: v.tank,
  };
}

/* =====================================================================
   SIM — kart durumu düz veri; stepKart(state, input, dt, track, cfg)
   DOM / Three.js kullanmaz → ileride Node.js sunucusunda aynen çalışabilir.
   input: { throttle: bool, brake: bool, steer: -1..1 (+ = sol), drift: bool, turbo: bool }
   ===================================================================== */
function createKartState(track, slot, vehicle) {
  const s = { vehicle: cleanVehicle(vehicle) }; // araç türü sıfırlamada korunur
  resetKart(s, track, slot);
  return s;
}

// slot (isteğe bağlı): { back: çizginin gerisinde kaç birim, lane: merkezden yana kayma }
function resetKart(s, track, slot) {
  const back = slot ? slot.back : 10, lane = slot ? slot.lane : 0;
  const i = (track.n - back) % track.n; // başlangıç çizgisinin gerisi
  Object.assign(s, {
    x: track.px[i] + track.nx[i] * lane, z: track.pz[i] + track.nz[i] * lane,
    heading: Math.atan2(track.tx[i], track.tz[i]),
    moveDir: Math.atan2(track.tx[i], track.tz[i]),
    speed: 0, slip: 0, trackIdx: i, offroad: false,
    drifting: false, driftDir: 0, driftTime: 0, driftHitWall: false, driftLatch: false,
    miniTimer: 0, bar: 0, bigActive: false, boostExtra: 0, filling: false,
    draft: 0, draftTimer: 0, padTimer: 0, sticky: false, icy: false, belt: 0, yaw: 0, popTimer: 0, lift: 0, sprung: false, floaty: false, ringCaught: false, ringTimer: 0,
    y: 0, jumpTime: 0, fallTimer: 0, fallSection: 0,
    prevTurbo: false,
    // start: startResult = 'none' | 'armed' | 'cancelled' | 'normal' | 'blown'
    startClock: -START.readySec, startResult: 'none', stallTimer: 0, startBoostTimer: 0,
  });
  resetKartItems(s);
}

// zıplayan pist: her sekiş period sn ve height yüksekliğinde; air üstündeyken tutuş grip'e iner
const BOUNCE = { period: 0.75, height: 2.6, air: 0.5, grip: 2.4 };
const EFFECT_TIMERS = ['padTimer', 'ringTimer', 'draftTimer', 'stunTimer', 'slowTimer', 'zapTimer', 'zapWarn', 'shrinkTimer', 'hammerTimer', 'immuneTimer',
  'reverseTimer', 'glitchTimer', 'bounceWarn', 'bounceTimer'];

// engele (duvar ya da devrilmiş şeker) çarpma: (ox, oz) araçtan engele doğru birim yön, pen: iç içe geçme
function bounceOff(s, ox, oz, pen, events) {
  s.x -= ox * pen; s.z -= oz * pen;
  let vx = Math.sin(s.moveDir) * s.speed, vz = Math.cos(s.moveDir) * s.speed;
  const vn = vx * ox + vz * oz;
  if (vn <= 0) return;
  vx -= ox * vn * (1 + F.wallBounce);
  vz -= oz * vn * (1 + F.wallBounce);
  const loss = clamp(vn / (Math.abs(s.speed) + 1e-3), 0, 1); // 0 sıyırma, 1 dik çarpma
  const mag = Math.hypot(vx, vz) * (1 - 0.35 * loss);
  if (s.speed >= 0) { s.moveDir = Math.atan2(vx, vz); s.speed = mag; }
  else { s.moveDir = Math.atan2(-vx, -vz); s.speed = -mag; }
  s.heading += angDiff(s.moveDir, s.heading) * 0.5 * loss;
  if (s.drifting && vn > 0.3) s.driftHitWall = true;
  if (vn > 1.5) events.push({ type: 'wall', strength: vn });
}

// ---- zıplama / düşme ----
// Zıplamanın boyu sıradaki şekere (sondakinde karşı yola) göre ayarlanır; sürücü yalnızca sağa sola nişan alır,
// böylece boyuna sapmalar birikmez.
function launch(s, track, section, align, events) {
  const next = section.platforms.find(p => p.i > s.trackIdx + 8);
  const speed = clamp(((next ? next.i : section.to + 4) - s.trackIdx) / JUMP.time, JUMP.minSpeed, JUMP.maxSpeed);
  const road = Math.atan2(track.tx[s.trackIdx], track.tz[s.trackIdx]);
  s.heading += angDiff(road, s.heading) * align;
  Object.assign(s, { moveDir: s.heading, speed, slip: 0, jumpTime: 1e-6, y: 0, lift: 0, sprung: false, floaty: false,
    drifting: false, bigActive: false, miniTimer: 0, filling: false, sticky: false });
  events.push({ type: 'bounce' });
}
// rampadan nehre sıçrama: yeterince hızlıysa karşıya yetişir, yavaşsa lavın ortasına düşer
function leap(s, track, section, events) {
  const R = TRAPS.river, enough = s.speed >= R.minSpeed;
  const time = section.space ? TRAPS.gap.time : JUMP.time;
  let speed = enough ? Math.max(s.speed, (section.to + 6 - s.trackIdx) / time) : Math.min(s.speed, (section.to - section.from) * 0.55 / time);
  if (section.space) speed = Math.min(speed, (section.to + TRAPS.gap.overshoot - s.trackIdx) / time);
  s.heading += angDiff(Math.atan2(track.tx[s.trackIdx], track.tz[s.trackIdx]), s.heading) * JUMP.alignLaunch;
  Object.assign(s, { moveDir: s.heading, speed, slip: 0, jumpTime: 1e-6, lift: R.rampHeight, sprung: false, floaty: !!section.space,
    drifting: false, bigActive: false, miniTimer: 0, filling: false, sticky: false });
  s.ringCaught = false;
  events.push({ type: 'ramp', space: !!section.space });
}
// section yoksa göl deliğine düşülmüştür (fallSection -1)
// yaydan fırlama: nehirdeki uçuş gibi, ama daha yüksek ve uzun
function spring(s, track, events) {
  s.heading += angDiff(Math.atan2(track.tx[s.trackIdx], track.tz[s.trackIdx]), s.heading) * JUMP.alignLaunch;
  Object.assign(s, { moveDir: s.heading, speed: Math.max(s.speed, TRAPS.spring.minSpeed), slip: 0, jumpTime: 1e-6, y: 0, lift: 0, sprung: true, floaty: false,
    popTimer: 0, drifting: false, bigActive: false, miniTimer: 0, filling: false, sticky: false });
  events.push({ type: 'spring' });
}
function startFall(s, track, section, events) {
  Object.assign(s, { jumpTime: 0, y: 0, lift: 0, floaty: false, ringCaught: false, ringTimer: 0, popTimer: 0, fallTimer: JUMP.fallTime, fallSection: section ? track.sections.indexOf(section) : -1,
    drifting: false, bigActive: false, miniTimer: 0, startBoostTimer: 0, padTimer: 0, draftTimer: 0, boostExtra: 0, filling: false, sticky: false });
  events.push(!section ? { type: 'fall', hole: true } : section.space ? { type: 'fall', space: true } : section.type === 'river' ? { type: 'fall', lava: true } : { type: 'fall' });
}
function advance(s, track, dt) {
  s.x += Math.sin(s.moveDir) * s.speed * dt;
  s.z += Math.cos(s.moveDir) * s.speed * dt;
  const q = track.query(s.x, s.z, s.trackIdx);
  s.trackIdx = q.idx;
  const over = Math.abs(q.d) - (Math.max(track.wallDist, edgeAt(track, q.idx, q.d)) - 1);     // havada da pist alanının dışına çıkılmaz
  if (over > 0) { s.x -= q.nx * Math.sign(q.d) * over; s.z -= q.nz * Math.sign(q.d) * over; }
  return q;
}
// havadaki uçuşun süresi ve yüksekliği: düşük yerçekimi, yay ya da normal zıplama
const airFlight = s => s.floaty ? TRAPS.gap : s.sprung ? TRAPS.spring : JUMP;
function stepAir(s, inp, dt, track, cfg, steerMul, events) {
  s.jumpTime += dt;
  s.immuneTimer = Math.max(s.immuneTimer, 0.15);        // havadayken eşya işlemez
  s.heading += inp.steer * cfg.turnRate * (s.floaty ? TRAPS.gap.turn : JUMP.turn) * steerMul * dt;
  s.moveDir = s.heading; s.slip = 0;
  const was = s.trackIdx, q = advance(s, track, dt);
  // boost halkası: düzleminden havada, hizasındayken geçen yakalar
  if (s.floaty) for (const x of track.sections) {
    const r = x.ring;
    if (!r || s.ringCaught || was >= r.i || q.idx < r.i || Math.abs(q.d - r.lane) > r.radius) continue;
    s.ringCaught = true; events.push({ type: 'ring' });
  }
  const flight = airFlight(s);
  const u = s.jumpTime / flight.time;
  if (u < 1) { s.y = flight.height * 4 * u * (1 - u) + s.lift * (1 - u); return events; }
  s.y = 0; s.jumpTime = 0; s.floaty = false;
  const section = sectionAt(track, s.trackIdx);
  if ((s.lift > 0 || s.sprung) && !section) {      // nehri ya da duvarı uçarak geçen kısa turbo kazanır
    s.lift = 0; s.sprung = false; s.speed = Math.min(s.speed, cfg.maxSpeed); s.padTimer = MECH.pad.duration;
    events.push({ type: 'leap', space: flight === TRAPS.gap, ring: s.ringCaught });
    if (s.ringCaught) { s.ringTimer = TRAPS.gap.boost.time; s.ringCaught = false; }
  } else if (!section || (section.type !== 'river' && s.trackIdx >= section.to - 6)) { s.speed = Math.min(s.speed, JUMP.speed); events.push({ type: 'land' }); }
  else if (section.platforms?.some(p => Math.hypot(s.x - p.x, s.z - p.z) <= p.radius)) launch(s, track, section, JUMP.alignBounce, events);
  else startFall(s, track, section, events);
  return events;
}
function stepFall(s, dt, track, events) {
  s.fallTimer = Math.max(0, s.fallTimer - dt);
  s.immuneTimer = Math.max(s.immuneTimer, 0.15);
  const t = JUMP.fallTime - s.fallTimer;
  s.speed *= Math.exp(-3 * dt);
  const q = advance(s, track, dt);
  s.y = -Math.min(5, 9 * t * t);
  if (s.fallTimer > 0) return events;
  // bölümün (ya da gölün) başında yeniden belirir
  const from = s.fallSection < 0 ? null : track.sections[s.fallSection];
  const back = from?.type === 'river' ? TRAPS.river.respawnBack : JUMP.respawnBack;
  const i = ((from ? from.from : track.lake.from) - back + track.n) % track.n;
  const lane = clamp(q.d, -3, 3), heading = Math.atan2(track.tx[i], track.tz[i]);
  Object.assign(s, { x: track.px[i] + track.nx[i] * lane, z: track.pz[i] + track.nz[i] * lane, trackIdx: i,
    heading, moveDir: heading, speed: JUMP.respawnSpeed, slip: 0, y: 0, immuneTimer: JUMP.respawnImmune, stunTimer: 0, pullX: 0, pullZ: 0 });
  s.teleportSeq++;
  events.push({ type: 'respawn' });
  return events;
}

function stepKart(s, inp, dt, track, baseCfg) {
  const cfg = vehicleCfg(baseCfg, s.vehicle);
  const events = [];
  const turboPressed = inp.turbo && !s.prevTurbo;
  s.prevTurbo = inp.turbo;

  // ---- start geri sayımı: GO'ya kadar araba kıpırdamaz ----
  // startClock GO'dan sonra da saymaya devam eder (yarış süresi olarak kullanılabilir)
  const beforeGo = s.startClock < goTime();
  s.startClock += dt;
  if (beforeGo) {
    const t = s.startClock;
    if (t >= 0) {
      if (inp.throttle) {
        if (inWindow(t, START.blowupWindow)) {
          if (s.startResult !== 'blown') { s.startResult = 'blown'; events.push({ type: 'blowup' }); }
        } else if (s.startResult === 'none') {
          s.startResult = inWindow(t, START.boostWindow) ? 'armed' : 'normal';
        }
      } else if (s.startResult === 'armed') {
        s.startResult = 'cancelled'; // "2"de basıp bıraktı → boost iptal
      }
    }
    if (s.startClock < goTime()) { s.speed = 0; return events; }
    events.push({ type: 'go' });
    if (s.startResult === 'blown') s.stallTimer = START.stallSec;
    else if (s.startResult === 'armed' && inp.throttle) {
      s.startBoostTimer = START.boostDuration;
      s.speed = cfg.maxSpeed * START.launchSpeedFrac;
      events.push({ type: 'startBoost' });
    }
  }
  if (s.stallTimer > 0) {
    s.stallTimer = Math.max(0, s.stallTimer - dt);
    s.speed = 0;
    return events;
  }

  // ---- eşya etkileri (zamanlayıcılar items.js tarafından kurulur) ----
  for (const key of EFFECT_TIMERS) if (s[key] > 0) s[key] = Math.max(0, s[key] - dt);
  const stunned = s.stunTimer > 0;
  if (stunned) inp = NEUTRAL_INPUT; // kontrol kaybı
  else if (s.reverseTimer > 0) inp = { ...inp, steer: -inp.steer }; // ters kontrol: sağ sol yer değiştirir
  const sticky = inCaramel(track, s.x, s.z);
  if (sticky && !s.sticky) events.push({ type: 'caramel' });
  s.sticky = sticky;
  const speedMul = (s.zapTimer > 0 ? EFFECT.zapSpeed : 1) * (s.slowTimer > 0 ? EFFECT.slowSpeed : 1)
    * (s.shrinkTimer > 0 ? EFFECT.shrinkSpeed : 1) * (sticky ? TRAPS.caramel.speed : 1);
  const accelMul = s.shrinkTimer > 0 ? EFFECT.shrinkAccel : 1;
  const steerMul = s.zapTimer > 0 ? EFFECT.zapSteer : 1;

  if (s.fallTimer > 0) return stepFall(s, dt, track, events);
  if (s.jumpTime > 0) return stepAir(s, inp, dt, track, cfg, steerMul, events);

  const here = track.query(s.x, s.z, s.trackIdx);
  s.trackIdx = here.idx;
  s.offroad = Math.abs(here.d) > track.roadHalf && !inLake(track, here.idx, here.d);
  // zıplayan pist: parkur, köprü, nehir ve gölde (haksız düşme olmasın diye) zıplatmaz
  const bouncing = s.bounceTimer > 0 && s.bounceWarn <= 0 && !inLake(track, here.idx, here.d)
    && !(track.sections || []).some(x => here.idx >= x.from - 20 && here.idx < x.to + 5);
  const hop = bouncing ? Math.abs(Math.sin((ITEM.bounceTime - s.bounceTimer) / BOUNCE.period * Math.PI)) * BOUNCE.height : 0;
  if (s.popTimer <= 0) s.y = hop;
  const icy = inIce(track, here.idx, here.d);
  if (icy && !s.icy && s.speed > 8) events.push({ type: 'ice' });
  s.icy = icy;
  const ice = TRAPS.ice;
  const belt = hop > BOUNCE.air ? 0 : beltAt(track, here.idx, here.d);
  if (belt && belt !== s.belt) events.push({ type: 'belt', fast: belt > 0 });
  s.belt = belt;

  // ---- drift başlat / bitir ----
  if (!inp.drift) s.driftLatch = false;
  if (hop > BOUNCE.air) s.drifting = false;            // havadayken drift tutmaz
  if (!s.drifting) {
    if (hop <= BOUNCE.air && inp.drift && !s.driftLatch && inp.steer !== 0 && s.speed > cfg.maxSpeed * F.driftMinSpeedFrac) {
      s.drifting = true;
      s.driftDir = Math.sign(inp.steer);   // yön burada kilitlenir
      s.driftTime = 0;
      s.driftHitWall = false;
      events.push({ type: 'driftStart' });
    }
  } else {
    const tooSlow = s.speed < cfg.maxSpeed * F.driftEndSpeedFrac;
    if (!inp.drift || tooSlow) {
      if (!inp.drift && s.driftTime >= F.miniMinTime && !s.driftHitWall) {
        s.miniTimer = F.miniDuration;
        events.push({ type: 'mini' });
      }
      if (inp.drift) s.driftLatch = true; // yavaşlayıp bittiyse yeniden basmak gerekir
      s.drifting = false;
    }
  }

  // ---- dönüş ----
  const absSpeed = Math.abs(s.speed);
  const speedFactor = clamp(absSpeed / 6, 0, 1) * (1 - 0.3 * clamp(absSpeed / cfg.maxSpeed, 0, 1));
  let turn;
  if (s.drifting) {
    // k = +1 içe doğru, 0 nötr, -1 ters tuş. Çarpan her zaman pozitif → yön asla değişmez,
    // ters tuş yalnızca dönüşü açar (yay genişler).
    const k = inp.steer * s.driftDir;
    const amount = 0.8 + 0.5 * k; // 1.3 / 0.8 / 0.3
    turn = s.driftDir * amount * cfg.turnRate * Math.max(speedFactor, 0.6);
    s.driftTime += dt;
  } else {
    turn = inp.steer * cfg.turnRate * speedFactor * (s.speed < 0 ? -1 : 1);
  }
  if (icy) {
    s.yaw += (turn * ice.turn - s.yaw) * Math.min(1, ice.response * dt);
    turn = s.yaw + Math.sin(here.idx * ice.swayStep) * ice.sway * clamp(absSpeed / cfg.maxSpeed, 0, 1);
  } else s.yaw = turn;
  s.heading += turn * steerMul * dt;

  // ---- turbo ----
  if (turboPressed && !s.bigActive && s.bar >= F.bigThreshold) {
    s.bigActive = true;
    events.push({ type: 'big' });
  }
  if (s.bigActive) {
    if (!inp.turbo) s.bigActive = false;
    else {
      s.bar -= F.bigDrain / cfg.tank * dt;
      if (s.bar <= 0) { s.bar = 0; s.bigActive = false; }
    }
  }
  if (s.miniTimer > 0) s.miniTimer = Math.max(0, s.miniTimer - dt);
  if (s.startBoostTimer > 0) s.startBoostTimer = Math.max(0, s.startBoostTimer - dt);
  // hız pedi: üstünden ileri geçince (konum pist verisinden → istemci tahmini de aynı anda görür)
  if (MECH.enabled && !stunned && s.speed > 0) {
    for (const p of track.pads || []) {
      const dx = s.x - p.x, dz = s.z - p.z;
      if (Math.abs(dx * p.tx + dz * p.tz) > MECH.pad.halfLength || Math.abs(dx * p.tz - dz * p.tx) > MECH.pad.halfWidth) continue;
      if (s.padTimer < MECH.pad.duration - 0.25) events.push({ type: 'pad' });
      s.padTimer = MECH.pad.duration;
    }
  }
  const forced = Math.max(s.bigActive ? cfg.boostPower : 0, s.miniTimer > 0 ? F.miniPower : 0,
    s.startBoostTimer > 0 ? START.boostPower : 0);
  // ek hızlar toplanmaz, güçlü olan geçerli. Ped ve koridor gazı zorlamaz, freni engellemez.
  const boostTarget = Math.max(forced, s.ringTimer > 0 ? TRAPS.gap.boost.power : 0, s.padTimer > 0 ? MECH.pad.power : 0, s.draftTimer > 0 ? MECH.draft.power : 0);
  if (boostTarget >= s.boostExtra) s.boostExtra = boostTarget;
  else s.boostExtra = Math.max(boostTarget, s.boostExtra - F.boostFade * dt); // yumuşak düşüş
  const boosting = forced > 0;

  // ---- hız ----
  s.hill = 1 - HILL.speed * steepness(track, s.x, s.z, s.moveDir);   // botlar da bu çarpanı okur
  const maxNow = cfg.maxSpeed * (s.offroad ? F.offroadSpeedFrac : 1) * (1 + s.boostExtra) * speedMul * s.hill;
  if (s.speed > maxNow) {
    const decel = speedMul < 1 ? EFFECT.slowedDecel : s.offroad ? F.offroadDecel : F.overspeedDecel;
    s.speed = Math.max(maxNow, s.speed - decel * dt);
  }
  const gas = inp.throttle || boosting;
  if (inp.brake && !boosting) {
    if (s.speed > 0.5) s.speed -= F.brake * (icy ? ice.brake : 1) * dt;
    else s.speed = Math.max(-F.reverseMax * (s.offroad ? 0.6 : 1), s.speed - F.reverseAccel * dt);
  } else if (gas) {
    if (s.speed < 0) s.speed = Math.min(0, s.speed + F.brake * dt);
    else if (s.speed < maxNow) {
      const mul = (s.bigActive || s.startBoostTimer > 0 || s.padTimer > 0 || s.ringTimer > 0) ? F.bigAccelMul
        : (boosting || s.draftTimer > 0) ? F.miniAccelMul : 1;
      s.speed = Math.min(maxNow, s.speed + F.accel * mul * accelMul * (icy ? ice.accel : 1) * dt * (1 - 0.6 * s.speed / maxNow));
    }
  } else if (!stunned) {
    const drag = F.coastDrag * dt * (s.offroad ? 2 : 1) * (icy ? ice.drag : 1);
    s.speed = Math.abs(s.speed) <= drag ? 0 : s.speed - Math.sign(s.speed) * drag;
  }

  // ---- tutuş / kayma ----
  const dryGrip = stunned ? EFFECT.stunGrip : s.drifting ? lerp(F.gripNormal * 0.6, F.gripDriftMin, cfg.driftSlip) : F.gripNormal;
  const grip = Math.min(icy ? Math.min(dryGrip, ice.grip) : dryGrip, hop > BOUNCE.air ? BOUNCE.grip : Infinity); // havada geç döner
  if (Math.abs(s.speed) < 0.5) s.moveDir = s.heading;
  else s.moveDir += angDiff(s.heading, s.moveDir) * Math.min(1, grip * dt);
  s.slip = angDiff(s.heading, s.moveDir);

  // ---- turbo barı: yalnızca hızlıyken gerçekten kayarken dolar ----
  s.filling = s.drifting && !s.bigActive && s.speed > cfg.maxSpeed * F.barFillSpeedFrac && Math.abs(s.slip) > F.slipThreshold;
  if (s.filling) s.bar = Math.min(1, s.bar + cfg.barFillRate * dt);

  // ---- hareket ----
  s.x += (Math.sin(s.moveDir) * s.speed + s.pullX) * dt;   // pull: kara delik çekimi
  s.z += (Math.cos(s.moveDir) * s.speed + s.pullZ) * dt;
  if (belt) {                                          // bant aracı pist boyunca taşır; sürüşün kendisi değişmez
    const B = TRAPS.belt, carry = belt > 0 ? B.forward : -Math.min(B.back, Math.max(0, s.speed) * B.backShare);
    s.x += here.tx * carry * dt; s.z += here.tz * carry * dt;
  }

  // kum fırtınasının rüzgarı aracı yana kaydırır (yeri yalnızca yarış saatine bağlı)
  const gust = stormZone(track.storm, here.idx);
  if (gust > 0) {
    const wind = stormAt(track.storm, s.startClock - goTime()), shift = wind.dir * wind.strength * gust * TRAPS.storm.push * dt;
    s.x += here.nx * shift; s.z += here.nz * shift;
  }

  // ---- devrilmiş şekerler ----
  for (const o of track.canes || []) {
    const ux = o.bx - o.ax, uz = o.bz - o.az;
    const t = clamp(((s.x - o.ax) * ux + (s.z - o.az) * uz) / (ux * ux + uz * uz), 0, 1);
    const dx = o.ax + ux * t - s.x, dz = o.az + uz * t - s.z, d = Math.hypot(dx, dz);
    const min = o.radius + vehicleOf(s.vehicle).wallRadius;
    if (d < min && d > 1e-4) bounceOff(s, dx / d, dz / d, min - d, events);
  }

  hitGumballs(s, track, events);
  hitSnowballs(s, track, events);
  hitGeysers(s, track, events);
  hitRocks(s, track, events);
  hitDominoes(s, track, events);
  hitLasers(s, track, events);
  hitTornadoes(s, track, events);
  // lavın fırlattığı araç kısa bir yay çizer
  if (s.popTimer > 0) {
    s.popTimer = Math.max(0, s.popTimer - dt);
    const u = 1 - s.popTimer / TRAPS.geyser.pop;
    s.y = TRAPS.geyser.height * 4 * u * (1 - u);
  }

  for (const table of track.tables || []) for (const leg of table.legs) {   // masa ayakları
    const dx = leg.x - s.x, dz = leg.z - s.z, d = Math.hypot(dx, dz), min = leg.radius + vehicleOf(s.vehicle).wallRadius;
    if (d < min && d > 1e-4) bounceOff(s, dx / d, dz / d, min - d, events);
  }

  for (const wall of track.barriers || []) {
    const ux = wall.bx - wall.ax, uz = wall.bz - wall.az;
    const t = clamp(((s.x - wall.ax) * ux + (s.z - wall.az) * uz) / (ux * ux + uz * uz), 0, 1);
    const dx = wall.ax + ux * t - s.x, dz = wall.az + uz * t - s.z, d = Math.hypot(dx, dz);
    const min = wall.radius + vehicleOf(s.vehicle).wallRadius;
    if (d < min && d > 1e-4) bounceOff(s, dx / d, dz / d, min - d, events);
    if (s.speed > 0 && wall.springs.some(p => Math.hypot(s.x - p.x, s.z - p.z) < p.radius)) {
      s.trackIdx = track.query(s.x, s.z, s.trackIdx).idx;
      spring(s, track, events);
      return events;
    }
  }

  if (hitCrossings(s, track, events)) return events;

  // ---- bölümler: yolun bittiği yerde zıpla; boşluğa ya da köprünün dışına çıkan düşer ----
  const c = track.query(s.x, s.z, s.trackIdx);
  s.trackIdx = c.idx;
  const section = sectionAt(track, c.idx);
  if (section) {
    if (section.type === 'jump') {
      const ahead = Math.cos(angDiff(s.heading, Math.atan2(c.tx, c.tz)));
      if (c.idx < section.from + 8 && s.speed >= 0 && ahead > 0) launch(s, track, section, JUMP.alignLaunch, events);
      else startFall(s, track, section, events);
    } else if (section.type === 'river') {
      const { ramp, bridge } = section;
      const forward = s.speed >= 0 && Math.cos(angDiff(s.heading, Math.atan2(c.tx, c.tz))) > 0;
      const over = Math.abs(c.d - bridge.lane) - bridge.half;
      if (forward && c.idx < section.from + 4 && Math.abs(c.d - ramp.lane) <= ramp.half) leap(s, track, section, events);
      else if (over > 0) {
        const sg = Math.sign(c.d - bridge.lane);
        if (c.idx < section.from + 5 && over < 1.2) bounceOff(s, c.nx * sg, c.nz * sg, over, events);   // köprü ağzındaki taş
        else startFall(s, track, section, events);
      }
    } else if (Math.abs(c.d) > section.halfWidth) {
      // köprü ağzında kısa korkuluk: hafif geniş giren düşmez, içeri itilir
      const over = Math.abs(c.d) - section.halfWidth;
      if (c.idx < section.from + 6 && over < 1.5) bounceOff(s, c.nx * Math.sign(c.d), c.nz * Math.sign(c.d), over, events);
      else startFall(s, track, section, events);
    }
    return events;
  }

  // ---- göl delikleri ----
  if (inLake(track, c.idx, c.d) && holeAt(track, s.x, s.z)) { startFall(s, track, null, events); return events; }

  // ---- duvar ----
  if (s.popTimer <= 0) s.y = rampHeight(track, c.idx, c.d) || hop;
  const limit = edgeAt(track, c.idx, c.d) - vehicleOf(s.vehicle).wallRadius;
  if (Math.abs(c.d) > limit) {
    const sg = Math.sign(c.d);
    bounceOff(s, c.nx * sg, c.nz * sg, Math.abs(c.d) - limit, events);
  }
  return events;
}

/* =====================================================================
   RACE — tur / kontrol noktası / süre. SIM gibi saf veri; DOM kullanmaz.
   Her adımda stepKart'tan SONRA çağrılır (online'da sunucu her kart için çalıştırır).
   ===================================================================== */
const RACE = { laps: 3, checkpoints: 8 };

function lineAlong(kart, track) { // start çizgisine göre ileri/geri uzaklık
  return (kart.x - track.px[0]) * track.tx[0] + (kart.z - track.pz[0]) * track.tz[0];
}

function createRaceState(kart, track) {
  const r = {};
  resetRace(r, kart, track);
  return r;
}

function resetRace(r, kart, track) {
  Object.assign(r, {
    phase: 'countdown',          // 'countdown' | 'racing' | 'finished'
    time: 0, total: 0,
    lap: 1, lapStart: 0, lapTimes: [], lapEligible: [],
    nextCp: 0,                   // sıradaki kontrol noktası
    lineSeen: false,             // başlangıçtaki ilk çizgi geçişi yapıldı mı
    modified: false,             // bu turda ayarlar varsayılandan farklıydı (rekor sayılmaz)
    prevIdx: kart.trackIdx, prevAlong: lineAlong(kart, track),
  });
}

function stepRace(r, kart, track, dt, tuningModified) {
  const events = [];
  const n = track.n, idx = kart.trackIdx;
  const along = lineAlong(kart, track);
  const raceTime = kart.startClock - goTime();

  if (r.phase === 'countdown' && raceTime >= 0) r.phase = 'racing';

  if (r.phase === 'racing') {
    r.time = raceTime;
    if (tuningModified) r.modified = true;

    // gizli kontrol noktaları: yalnızca ileri yönde ve sırayla
    const delta = ((idx - r.prevIdx + n + (n >> 1)) % n) - (n >> 1);
    if (delta > 0 && r.nextCp < RACE.checkpoints) {
      const gate = Math.round(n * (r.nextCp + 1) / (RACE.checkpoints + 1));
      const ahead = (gate - r.prevIdx + n) % n;
      if (ahead > 0 && ahead <= delta) r.nextCp++;
    }

    // bitiş çizgisi: geriden ileriye geçiş
    const nearLine = Math.min(idx, n - idx) < 15;
    if (nearLine && r.prevAlong < 0 && along >= 0) {
      if (r.nextCp >= RACE.checkpoints) {
        const frac = along / (along - r.prevAlong);       // adım içinde tam geçiş anı
        const crossTime = raceTime - dt * frac;
        const time = crossTime - r.lapStart;
        const eligible = !r.modified;
        r.lapTimes.push(time); r.lapEligible.push(eligible);
        events.push({ type: 'lap', number: r.lap, time, eligible });
        r.lapStart = crossTime; r.nextCp = 0; r.modified = false;
        if (r.lapTimes.length >= RACE.laps) {
          r.phase = 'finished'; r.total = crossTime; r.time = crossTime;
          events.push({ type: 'finish', total: crossTime });
        } else r.lap++;
      } else if (r.lineSeen && raceTime - r.lapStart > 4) {
        // tur yeni sayıldıysa (ör. darbeyle çizginin gerisine savrulup dönmek) uyarma
        events.push({ type: 'lapRejected' });
      }
      r.lineSeen = true;
    }
  }
  r.prevIdx = idx; r.prevAlong = along;
  return events;
}

// yarış bitince oyuncu kontrolü kapanır
const NEUTRAL_INPUT = Object.freeze({ throttle: false, brake: false, steer: 0, drift: false, turbo: false });

/* =====================================================================
   BOT — bilgisayar sürücüsü. Oyuncuyla aynı girdiyi üretir (stepKart değişmez). Saf veri.
   ===================================================================== */
const BOTS = {
  count: 7,                  // rakip sayısı (toplam 8 araba)
  skill: [0.88, 0.99],       // düz yolda azami hızın ne kadarını kullandıkları (en yavaş, en hızlı)
  driftSkill: 0.90,          // bu becerinin üstündekiler drift yapar
  lakeSkill: 0.93,           // bu becerinin üstündekiler göl kestirmesini dener (iki kez düşen vazgeçer)
  boostStartChance: 0.5,     // süper kalkış denemesi olasılığı
  blowupChance: 0.07,        // motor patlatma olasılığı
};

function seededRandom(seed) {
  let s = (Math.abs(Math.floor(seed)) % 2147483646) + 1;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

function createBot(index, seed, count = BOTS.count) {
  const rnd = seededRandom(seed * 7919 + index * 104729 + 17);
  rnd(); rnd(); rnd();
  const step = count > 1 ? index / (count - 1) : 1;
  const skill = lerp(BOTS.skill[0], BOTS.skill[1], clamp(step + (rnd() - 0.5) * 0.3, 0, 1));
  const roll = rnd();
  let startPress;
  if (roll < BOTS.blowupChance) startPress = START.blowupWindow[1] - 0.25;
  else if (roll < BOTS.blowupChance + BOTS.boostStartChance) startPress = lerp(START.boostWindow[0] + 0.15, START.boostWindow[1] - 0.15, rnd());
  else startPress = START.boostWindow[1] + 0.2 + rnd() * 1.0;
  return { skill, startPress, lane: (rnd() - 0.5) * 9, turbo: false, falls: 0, falling: false, stuckTime: 0, reverseTime: 0, stuckCount: 0, calmTime: 0, resets: 0 };
}

const headingAt = (track, i) => { const k = ((i % track.n) + track.n) % track.n; return Math.atan2(track.tx[k], track.tz[k]); };
// i+from ile i+to arasındaki toplam yön değişimi (işaretli)
function bendAhead(track, i, from, to) {
  let sum = 0;
  for (let k = from; k < to; k += 5) sum += angDiff(headingAt(track, i + Math.min(k + 5, to)), headingAt(track, i + k));
  return sum;
}

// botun eşya kullanma kararı: uygun an gelince, çok bekletmeden
function botWantsItem(bot, kart, track, others, dt) {
  if (!kart.item) { bot.itemHeld = 0; return false; }
  bot.itemHeld = (bot.itemHeld || 0) + dt;
  const wait = 0.6 + (1 - bot.skill) * 5;
  if (bot.itemHeld < wait) return false;
  const [fx, fz] = [Math.sin(kart.heading), Math.cos(kart.heading)];
  const rival = (from, to, side) => (others || []).some(o => {
    if (o === kart) return false;
    const dx = o.x - kart.x, dz = o.z - kart.z, ahead = dx * fx + dz * fz;
    return ahead > from && ahead < to && Math.abs(dx * fz - dz * fx) < side;
  });
  const patient = bot.itemHeld > 7;
  switch (kart.item) {
    case 'hammer': return patient || rival(0, 18, 7);
    case 'fake': return patient || rival(-28, -3, 8);
    case 'blackhole': return patient || rival(-24, -3, 10);
    case 'shrink': return patient || rival(3, 34, 8);
    case 'portal': return Math.abs(bendAhead(track, kart.trackIdx, 0, 20)) < 0.4;
    case 'bomb': return patient || rival(3, 40, 8);
    default: return true;
  }
}

// portal: botun kendi açık portalı (varsa ona sürer)
function botInput(bot, kart, track, baseCfg, dt, others, portal) {
  const inp = botDrive(bot, kart, track, baseCfg, dt, others, portal);
  // ters kontrol: bot bir süre şaşırır, sonra uyum sağlayıp tuşları ters basar (usta bot daha çabuk)
  if (kart.reverseTimer > 0 && ITEM.reverseTime - kart.reverseTimer > 0.4 + (1 - bot.skill) * 7) inp.steer = -inp.steer;
  // glitch: botun ekranı yok, onun yerine kısa süre yalpalar
  if (kart.glitchTimer > 0) inp.steer = clamp(inp.steer + Math.sin(kart.glitchTimer * 8 + bot.lane) * 0.55, -1, 1);
  return inp;
}
function botDrive(bot, kart, track, baseCfg, dt, others, portal) {
  const cfg = vehicleCfg(baseCfg, kart.vehicle);
  const inp = { throttle: false, brake: false, steer: 0, drift: false, turbo: false, use: false };
  if (kart.startClock < goTime()) { inp.throttle = kart.startClock >= bot.startPress; return inp; }
  if (kart.fallTimer > 0 && !bot.falling) bot.falls++;   // düşen bot sonraki denemede daha dikkatli
  bot.falling = kart.fallTimer > 0;
  if (kart.stallTimer > 0 || kart.fallTimer > 0) return inp;

  const n = track.n, i = kart.trackIdx, speed = kart.speed;

  // zıplama parkuru: sıradaki şekere nişan al (zayıf botlar daha çok şaşar, ara sıra düşer)
  const jump = (track.sections || []).find(s => s.type === 'jump' && (kart.jumpTime > 0 || speed > 3) && i >= s.from - 22 && i < s.to);
  if (jump) {
    const next = jump.platforms.find(p => p.i > i + 4);
    const k = next ? next.i : (jump.to + 8) % n;
    const miss = next ? Math.sin(next.i * 12.9898 + bot.lane * 78.233 + kart.teleportSeq * 3.1) * (1.1 - bot.skill) * 29 * 0.5 ** bot.falls : 0;
    const tx = (next ? next.x : track.px[k]) + track.nx[k] * miss, tz = (next ? next.z : track.pz[k]) + track.nz[k] * miss;
    inp.steer = clamp(angDiff(Math.atan2(tx - kart.x, tz - kart.z), kart.heading) * 4, -1, 1);
    inp.throttle = true;
    bot.stuckTime = 0; bot.turbo = false;
    return inp;
  }
  // kenarsız köprü: ortadan geç, drift ve turbo yok
  const narrow = (track.sections || []).some(s => (s.type === 'bridge' || s.type === 'river') && i >= s.from - 34 && i < s.to + 2);

  // sıkışma: önce geri çık, olmazsa pist ortasına al
  if (bot.reverseTime > 0) {
    bot.reverseTime -= dt;
    const e = angDiff(headingAt(track, i + 8), kart.heading);
    inp.brake = true; inp.steer = clamp(e * 2, -1, 1); // geri giderken direksiyon ters işler
    return inp;
  }
  if (Math.abs(speed) < 3 && kart.startClock > goTime() + 2) bot.stuckTime += dt;
  else { bot.stuckTime = 0; bot.calmTime += dt; if (bot.calmTime > 6) bot.stuckCount = 0; }
  if (bot.stuckTime > 1.2) {
    bot.stuckTime = 0; bot.calmTime = 0; bot.stuckCount++;
    if (bot.stuckCount >= 3) {
      kart.x = track.px[i]; kart.z = track.pz[i];
      kart.heading = kart.moveDir = headingAt(track, i);
      kart.speed = 0; kart.drifting = false;
      bot.stuckCount = 0; bot.resets++;
    } else bot.reverseTime = (track.tables || []).some(t => i >= t.from && i < t.to) ? 1.7 : 0.9;   // masa ayağından kurtulmak için daha çok geri
  }

  // hedef nokta: ileride, kendi şeridinde (keskin virajda ortaya yaklaşır)
  const look = Math.round(7 + Math.abs(speed) * 0.32);
  let lane = bot.lane * clamp(1 - Math.abs(bendAhead(track, i, 0, 30)) * 0.8, 0.2, 1);
  if (MECH.enabled) {
    // rüzgar koridoru: biraz ilerideki aracın arkasına geç
    if (others && kart.draftTimer <= 0) for (const o of others) {
      if (o === kart) continue;
      const dx = o.x - kart.x, dz = o.z - kart.z;
      const ahead = dx * Math.sin(kart.heading) + dz * Math.cos(kart.heading);
      if (ahead > 9 && ahead < MECH.draft.far && Math.abs(dx * Math.cos(kart.heading) - dz * Math.sin(kart.heading)) < 5) {
        lane = clamp(track.query(o.x, o.z, o.trackIdx).d, -5, 5);
        break;
      }
    }
    // hız pedi: ilerideyse ona yönel (riskli olanlara yalnızca usta botlar)
    for (const p of track.pads || []) {
      const gap = (p.i - i + n) % n;
      if (gap < 40 && (!p.risky || bot.skill >= 0.93)) { lane = p.lane; break; }
    }
  }
  // öndeki arabanın yanından geç
  if (others) for (const o of others) {
    if (o === kart) continue;
    const dx = o.x - kart.x, dz = o.z - kart.z;
    const ahead = dx * Math.sin(kart.heading) + dz * Math.cos(kart.heading);
    const side = dx * Math.cos(kart.heading) - dz * Math.sin(kart.heading); // + = solda
    if (ahead > 0 && ahead < 10 && Math.abs(side) < 3) {
      // pist normali (nx,nz) sürüş yönünün sağına bakar
      lane = clamp(lane + (side >= 0 ? 4 : -4), -6, 6);
      break;
    }
  }
  // yürüyen bant: sıradaki bölümün ileri akan yarısına geç; zayıf botlar ara sıra yanlış yarıda kalır
  const band = (track.belts || []).find(b => i >= b.from - 18 && i < b.to - 5);
  if (band) {
    const wrong = Math.abs(Math.sin(band.from * 12.9898 + bot.lane * 78.233 + Math.floor(kart.startClock / 11))) < (1 - bot.skill) * 1.5;
    lane = (wrong ? -band.side : band.side) * 4.5;
  }
  // tuzaklar her şeyden önce gelir: karamelin yanından, devrilmiş şekerin boş tarafından geç
  for (const p of track.caramel || []) {
    if ((p.i - i + n + 6) % n < 46) { lane = p.lane > 0 ? -3.5 : p.lane < 0 ? 3.5 : (bot.lane < 0 ? -6.8 : 6.8); break; }
  }
  let nearest = 60;
  for (const o of track.canes || []) {
    const gap = (o.i - i + n + 4) % n;
    if (gap < nearest) { nearest = gap; lane = -o.side * 6; }
  }
  for (const ball of track.gumballs || []) {
    const gap = (ball.i - i + n) % n;
    if (gap >= 45) continue;
    const there = gumballAt(ball, kart.startClock - goTime() + gap / Math.max(10, speed)).d;
    lane = clamp(there > 0 ? there - 7.5 : there + 7.5, -7.5, 7.5);
    break;
  }
  // kartopu üstüne geliyor: buluşacakları yerde öteki yandan geç
  for (const ball of track.snowballs || []) {
    const now = kart.startClock - goTime(), p = snowballAt(track, ball, now);
    const gap = p.along - i;
    if (gap < -2 || gap > 55) continue;
    const there = snowballAt(track, ball, now + Math.max(0, gap) / (Math.max(10, speed) + TRAPS.snowball.speed));
    if (!there.live || Math.abs(lane - there.lane) > 5.5) continue;
    lane = clamp(there.lane + (there.lane > 0 || (there.lane === 0 && bot.lane < 0) ? -6.5 : 6.5), -7.5, 7.5);
  }
  // kum hortumu: vardığı anda olacağı yerin öteki yanından geç; zayıf botlar yerini yanlış tahmin eder
  for (const o of track.tornadoes || []) {
    const gap = (o.i - i + n + 3) % n - 3;
    if (gap >= 45) continue;
    const eta = kart.startClock - goTime() + Math.max(0, gap) / Math.max(10, speed)
      + Math.sin(o.i * 2.93 + bot.lane * 47.9 + Math.floor(kart.startClock / 9)) * (1.02 - bot.skill) * 4;
    const there = tornadoAt(o, eta).d;
    lane = clamp(there > 0 ? there - 7 : there + 7, -7.5, 7.5);
    break;
  }
  // düşen kaya: vardığı anda kayanın olacağı şeritten uzak dur
  for (const spot of track.rocks || []) {
    const gap = (spot.i - i + n + 4) % n - 4;
    if (gap >= 48) continue;
    const now = kart.startClock - goTime();
    // zayıf botlar zamanlamayı yanlış tahmin eder
    const eta = now + Math.max(0, gap) / Math.max(10, speed) + Math.sin(spot.i * 7.13 + bot.lane * 41.7 + Math.floor(now / 7)) * (1.02 - bot.skill) * 5;
    const falls = [-0.35, 0, 0.35].map(d => rockAt(track, spot, eta + d)).find(p => p.state === 'down' || (p.state === 'warn' && p.t > TRAPS.rock.warn - 0.25));
    if (falls && Math.abs(lane - falls.lane) < TRAPS.rock.radius + 2.2) {
      const side = falls.lane > 0.5 ? -1 : falls.lane < -0.5 ? 1 : bot.lane < 0 ? -1 : 1;
      lane = clamp(falls.lane + side * 5.5, -7, 7);
    }
    break;
  }
  // lav: vardığı anda fışkırmayacak bir şerit seç ve gereksiz yere değiştirme (kararsız kalan araç ortada yakalanır)
  // ahead: ağıza kalan yol; geçtikten hemen sonra da şerit korunur
  const ahead = v => (v.i - i + n + 6) % n - 6;
  const next = (track.geysers || []).filter(v => ahead(v) < 52);
  if (next.length) {
    const now = kart.startClock - goTime(), pace = Math.max(10, speed);
    // zayıf botlar zamanlamayı yanlış tahmin eder, ara sıra yakalanır
    const error = Math.sin(next[0].i * 12.9898 + bot.lane * 78.233 + Math.floor(now / 9)) * (1.02 - bot.skill) * 4;
    const safe = x => next.every(v => {
      if (Math.abs(x - v.lane) > v.radius + 0.8) return true;
      const eta = now + Math.max(0, ahead(v)) / pace + error;
      return [-0.2, 0, 0.2].every(d => geyserAt(v, eta + d).state !== 'blast');
    });
    const kept = bot.vent?.i === next[0].i ? bot.vent.lane : null;
    if (kept === null || (ahead(next[0]) > 14 && !safe(kept))) {
      const choice = [-6.5, -5.5, -2.8, 0, 2.8, 5.5, 6.5].sort((a, b) => Math.abs(a - lane) - Math.abs(b - lane)).find(safe);
      bot.vent = { i: next[0].i, lane: choice ?? lane };
    }
    lane = bot.vent.lane;
  } else bot.vent = null;
  if (narrow) lane = bot.lane * 0.2;
  // lazer kapısı: vardığı anda açık olacak şeritten geç
  for (const o of track.lasers || []) {
    const gap = (o.i - i + n + 3) % n - 3;
    if (gap >= 55) continue;
    // zayıf botlar zamanlamayı yanlış tahmin eder, ara sıra yakalanır
    const eta = kart.startClock - goTime() + Math.max(0, gap) / Math.max(10, speed)
      + Math.sin(o.i * 3.71 + bot.lane * 51.3 + Math.floor(kart.startClock / 9)) * (1.02 - bot.skill) * 2;
    lane = laserAt(o, eta).open * 6;
    break;
  }
  // domino: vardığı anda devrik olacaksa öbür yarıdan geç
  for (const o of track.dominoes || []) {
    const gap = (o.i - i + n + 3) % n - 3;
    if (gap >= 40) continue;
    // zayıf botlar zamanlamayı yanlış tahmin eder
    const eta = kart.startClock - goTime() + Math.max(0, gap) / Math.max(10, speed) + Math.sin(o.i * 5.17 + bot.lane * 33.3 + Math.floor(kart.startClock / 8)) * (1.02 - bot.skill) * 5;
    const falls = [-0.35, 0, 0.35].some(d => { const p = dominoAt(o, eta + d); return p.state === 'fall' || p.state === 'down'; });
    if (falls && lane * o.side > -3.6) lane = -o.side * 4.6;
    break;
  }
  // küp duvar: usta bot yaya basıp üstünden uçar, diğeri açık taraftan dolanır
  let squeeze = false;
  for (const wall of track.barriers || []) {
    const gap = (wall.i - i + n) % n;
    if (gap > 55 && gap < n - 3) continue;
    if (bot.skill >= 0.92) lane = wall.springs[bot.lane < 0 ? 1 : 0].lane;
    else { lane = wall.gap * 6.4; squeeze = true; }
  }
  // masa slalomu: sıradaki ayağın öbür yanından geç, drift ve turbo yok
  let slalom = false;
  for (const table of track.tables || []) {
    if (i < table.from - 30 || i >= table.to) continue;
    slalom = true;
    const row = table.rows.find(r => r.i > i + (bot.stuckCount ? -4 : 2));   // ayağa varmadan sıradakine yönelir; takıldıysa önce bu ayağı dolanır
    if (row) lane = row.pass;
  }
  // lav nehri: hızlı ve usta bot rampadan uçar, diğerleri dar köprüden geçer
  const river = (track.sections || []).find(s => s.type === 'river' && i >= s.from - 48 && i < s.to + 2);
  if (river) {
    if (bot.river?.from !== river.from || i < river.from - 14) {
      bot.river = { from: river.from, ramp: bot.skill >= 0.91 && bot.falls < 2 && speed > TRAPS.river.minSpeed + 2 };
    }
    lane = bot.river.ramp ? river.ramp.lane : river.bridge.lane;
    // usta bot havada boost halkasına kırar, geçince ortaya döner
    if (river.ring && kart.floaty && bot.skill >= 0.94) lane = i < river.ring.i ? river.ring.lane - 1 : 0;
  }
  // tren geçidi: vardığında tren orada olacaksa usta bot rampadan uçar, diğeri bekler;
  // yalnızca bariyer inikse soldaki açık yarıdan geçer
  let waitGap = null;
  for (const c of track.crossings || []) {
    const gap = (c.i - i + n) % n;
    if (gap > 75) continue;
    const T = TRAPS.train, now = kart.startClock - goTime(), pace = Math.max(10, speed);
    const at = time => crossingAt(track.rail, c, time);
    // zayıf botlar zamanlamayı yanlış tahmin eder, ara sıra çarpılır
    const eta = now + gap / pace + Math.sin(c.i * 4.31 + bot.lane * 57.1 + Math.floor(now / T.period)) * (1.02 - bot.skill) * 4;
    const danger = [-0.4, -0.15, 0.1, 0.4].some(d => at(eta + d).state === 'pass');
    const closed = at(eta - T.barrier.before / pace).arm > 0.5;
    if (bot.waiting === c.i && ![0, 0.4, 0.8, 1.2, 1.6, 2].some(d => at(now + d).state === 'pass')) bot.waiting = null;
    if (!danger && !closed && bot.waiting !== c.i) continue;
    const canFly = bot.waiting !== c.i && bot.skill >= 0.9 && speed > T.ramp.minSpeed + 2 && gap > T.ramp.before - 2;
    const wait = (danger || bot.waiting === c.i) && !canFly && gap > T.barrier.before + 1;
    if (wait) { bot.waiting = c.i; waitGap = gap; }
    lane = wait ? -1.4 : T.ramp.lane;                    // bekleyen rampanın yanında durur
  }
  const t = (i + (slalom ? 7 : look)) % n;               // slalomda yakına bakılır
  // göl kestirmesi: usta botlar deliklerin arasından geçer
  const lake = track.lake;
  const shortcut = !!lake && bot.skill >= BOTS.lakeSkill && bot.falls < 2 && i >= lake.from - 20 && i < lake.to - 24;
  if (shortcut) {                                              // buzda geç dönüldüğü için daha ileriye bakılır
    // zayıf botlar çizgiden daha çok şaşar, ara sıra deliğe düşer
    const miss = Math.sin(Math.floor(kart.startClock / 17) * 12.9898 + bot.lane * 78.233) * (1.02 - bot.skill) * 60 * 0.5 ** bot.falls;
    // iç duvar henüz açılmamışken duvara nişan alınmaz
    lane = Math.min(lakeLine(lake, t + 12) + miss, edgeAt(track, (i + 6) % n, lake.side) - 3) * lake.side;
  }
  let want = Math.atan2(track.px[t] + track.nx[t] * lane - kart.x, track.pz[t] + track.nz[t] * lane - kart.z);
  if (portal) {
    const toPortal = Math.atan2(portal.x - kart.x, portal.z - kart.z);
    if (Math.abs(angDiff(toPortal, kart.heading)) < 0.9) want = toPortal;
  }
  // eşya: tuşa bir adım bas, bırak
  inp.use = !bot.usePressed && botWantsItem(bot, kart, track, others, dt);
  bot.usePressed = inp.use;

  // viraj hızı: ilerideki en sıkı yeri bul, oraya yetişecek kadar frenle
  let allowed = Infinity;
  for (let k = 0; k <= 45; k += 5) {
    const bend = Math.abs(angDiff(headingAt(track, i + k + 10), headingAt(track, i + k)));
    if (bend < 0.05) continue;
    const radius = 10 / bend;
    const slick = inIce(track, (i + k + 5) % n) ? 0.72 : 1;      // buzlu viraja daha yavaş girilir
    const vc = cfg.turnRate * 0.6 * radius * bot.skill * slick;
    allowed = Math.min(allowed, Math.sqrt(vc * vc + F.brake * k));
  }

  // drift: uzun virajlarda
  const here = track.query(kart.x, kart.z, i);
  const longBend = bendAhead(track, i, 4, 34);
  const slippery = shortcut || [0, 12, 24].some(k => inIce(track, (i + k) % n));
  if (bot.skill >= BOTS.driftSkill && !narrow && !slalom && (!slippery || kart.drifting)) {
    if (!kart.drifting) {
      if (Math.abs(longBend) > 1.0 && speed > cfg.maxSpeed * 0.6 && Math.abs(here.d) < track.roadHalf - 2) {
        inp.drift = !portal;
        inp.steer = Math.sign(longBend);
        inp.throttle = true;
        return inp;
      }
    } else {
      const exit = bendAhead(track, i, 0, 18) * kart.driftDir < 0.3;
      const wide = Math.abs(here.d) > track.roadHalf + 1;
      inp.drift = !exit && !wide;
    }
  }

  if (kart.drifting) {
    const aim = want + angDiff(want, kart.moveDir) * 0.9;
    const omega = angDiff(aim, kart.heading) * 3.5;
    const amount = omega * kart.driftDir / (cfg.turnRate * 0.75);
    inp.steer = clamp((amount - 0.8) / 0.5, -1, 1) * kart.driftDir;
  } else {
    // buzda araç geç döner: burnu gidiş yönünün ötesine çevirerek telafi et
    const aim = kart.icy ? want + angDiff(want, kart.moveDir) * (shortcut ? 1 : 0.7) : want;
    // buzda dönüş geç bittiği için burnun gideceği yer hesaba katılır
    const nose = kart.icy ? kart.heading + kart.yaw * 0.25 : kart.heading;
    inp.steer = clamp(angDiff(aim, nose) * 4, -1, 1);
  }

  // turbo: bar doluysa ve önü düzse
  const turn40 = Math.abs(bendAhead(track, i, 0, 55));
  if (!bot.turbo && kart.bar >= F.bigThreshold && turn40 < 0.35 && !kart.drifting) bot.turbo = true;
  else if (bot.turbo && (turn40 > 0.6 || kart.bar <= 0)) bot.turbo = false;
  if (narrow || slippery || slalom || squeeze) bot.turbo = false;
  inp.turbo = bot.turbo;

  const cap = Math.min(allowed, cfg.maxSpeed * bot.skill * (1 + kart.boostExtra) * (kart.hill ?? 1));
  inp.throttle = speed < (slalom || squeeze ? cfg.maxSpeed * 0.85 : Infinity) && speed < (shortcut ? Math.min(cap, cfg.maxSpeed * 0.94) : cap);   // gölde biraz temkinli
  inp.brake = speed > allowed + 3;
  if (waitGap !== null) {                               // bariyerin gerisinde durur (geri vitese geçmeden)
    const stop = Math.sqrt(1.2 * F.brake * Math.max(0, waitGap - 9));
    inp.throttle = speed < stop;
    inp.brake = speed > stop && speed > 3;
    inp.turbo = bot.turbo = inp.drift = false;
    bot.stuckTime = 0;
  }
  return inp;
}

/* =====================================================================
   WORLD — tüm arabalar: sürüş, çarpışma, yarış. Saf veri (online'da sunucu döngüsü olur).
   ===================================================================== */
// start gridi: 2 sütun × 4 sıra; botlar önde, insanlar arka sıralarda
function gridSlot(i) { return { back: 8 + Math.floor(i / 2) * 6 + (i % 2) * 3, lane: (i % 2) ? 3.8 : -3.8 }; }

const DRIVERS = [
  { name: 'Mavi', color: 0x1f8fff },
  { name: 'Kırmızı', color: 0xe5383b }, { name: 'Yeşil', color: 0x2fbf5b }, { name: 'Mor', color: 0x8d5bd6 },
  { name: 'Sarı', color: 0xf5c518 }, { name: 'Turuncu', color: 0xff7f1f }, { name: 'Pembe', color: 0xf05fa6 },
  { name: 'Turkuaz', color: 0x1fc8c0 },
];

// humans: insan sürücüler (ad ya da { name, vehicle }; id 0'dan başlar); kalan yerlere botCount kadar bot.
// botSeed verilirse botlara karışık araç atanır, verilmezse hepsi araba kullanır.
function makeRoster(humans, botCount, botSeed) {
  const roster = humans.slice(0, DRIVERS.length).map((h, id) => {
    const { name, vehicle } = typeof h === 'string' ? { name: h } : h;
    return { id, name, color: DRIVERS[id].color, human: true, vehicle: cleanVehicle(vehicle) };
  });
  const bots = clamp(botCount, 0, DRIVERS.length - roster.length);
  const types = Object.keys(VEHICLES);
  const rnd = botSeed === undefined ? null : seededRandom(botSeed * 31 + 7);
  if (rnd) { rnd(); rnd(); rnd(); }
  for (let k = 0; k < bots; k++) {
    const id = roster.length;
    const vehicle = rnd ? types[Math.floor(rnd() * types.length)] : 'car';
    roster.push({ id, name: DRIVERS[id].name, color: DRIVERS[id].color, human: false, vehicle });
  }
  return roster;
}

function createWorld(track, roster, seed = 1, options = {}) {
  const cars = roster.map(r => {
    const kart = createKartState(track, undefined, r.vehicle);
    return { id: r.id, name: r.name, color: r.color, human: r.human, kart, race: createRaceState(kart, track), bot: null };
  });
  const world = { cars, seed, useItems: !!options.items, items: null };
  resetWorld(world, track, seed);
  return world;
}

function resetWorld(world, track, seed) {
  world.seed = seed;
  world.items = world.useItems ? createItems(track, seed) : null;
  const botCount = world.cars.filter(c => !c.human).length;
  let botIndex = 0, humanIndex = 0;
  for (const car of world.cars) {
    const index = car.human ? -1 : botIndex++;
    const slot = gridSlot(car.human ? botCount + humanIndex++ : index);
    resetKart(car.kart, track, slot);
    resetRace(car.race, car.kart, track);
    car.bot = car.human ? null : createBot(index, seed, botCount);
  }
}

// çarpışma gövdesi: küçültülen araç hem daha küçük hem daha hafif
// büyük turbodaki araç daha ağır sayılır (rakibi savurur)
function bodyOf(k) {
  const v = vehicleOf(k.vehicle);
  const shrunk = k.shrinkTimer > 0, turbo = MECH.enabled && k.bigActive;
  if (!shrunk && !turbo) return v;
  return {
    radius: v.radius * (shrunk ? EFFECT.shrinkRadius : 1),
    weight: v.weight * (shrunk ? EFFECT.shrinkWeight : 1) * (turbo ? MECH.turboWeight : 1),
  };
}

// rüzgar koridoru: öndeki aracın arkasında hizada kalınca dolar, dolunca kısa ek hız
function stepDraft(world, dt, cfg, events) {
  const D = MECH.draft;
  for (const car of world.cars) {
    const k = car.kart;
    if (car.race.phase !== 'racing' || k.draftTimer > 0 || airborne(k)) { k.draft = 0; continue; }
    const fx = Math.sin(k.heading), fz = Math.cos(k.heading);
    const fast = k.speed > cfg.maxSpeed * vehicleOf(k.vehicle).speed * D.minSpeedFrac && k.stunTimer <= 0;
    const behind = fast && world.cars.some(o => {
      if (o === car || o.race.phase !== 'racing') return false;
      const dx = o.kart.x - k.x, dz = o.kart.z - k.z, ahead = dx * fx + dz * fz;
      return ahead > D.near && ahead < D.far && Math.abs(dx * fz - dz * fx) < D.side
        && Math.abs(angDiff(o.kart.heading, k.heading)) < D.angle && o.kart.speed > 8;
    });
    k.draft = behind ? k.draft + dt : Math.max(0, k.draft - D.drain * dt);
    if (k.draft >= D.fill) { k.draft = 0; k.draftTimer = D.duration; events.push({ type: 'draft', car: car.id }); }
  }
}

// daire çarpışması: arabaları ayırır ve hız alışverişi yapar. Mini turboyu iptal etmez (yalnızca duvar eder).
function collideKarts(karts, track) {
  const hits = [];
  const keepInside = k => {
    const q = track.query(k.x, k.z, k.trackIdx);
    if (sectionAt(track, q.idx)) return;       // kenarsız yerde rakip aşağı itilebilir
    const over = Math.abs(q.d) - (edgeAt(track, q.idx, q.d) - vehicleOf(k.vehicle).wallRadius);
    if (over > 0) { k.x -= q.nx * Math.sign(q.d) * over; k.z -= q.nz * Math.sign(q.d) * over; }
  };
  const setVelocity = (k, vx, vz) => {
    const mag = Math.hypot(vx, vz);
    if (mag < 0.3) { k.speed = 0; k.moveDir = k.heading; return; }
    const sg = vx * Math.sin(k.heading) + vz * Math.cos(k.heading) >= 0 ? 1 : -1;
    k.speed = sg * mag; k.moveDir = Math.atan2(sg * vx, sg * vz);
  };
  for (let i = 0; i < karts.length; i++) for (let j = i + 1; j < karts.length; j++) {
    const a = karts[i], b = karts[j];
    const va = bodyOf(a), vb = bodyOf(b);
    const min = va.radius + vb.radius, total = va.weight + vb.weight;
    let dx = b.x - a.x, dz = b.z - a.z;
    let d = Math.hypot(dx, dz);
    if (d >= min) continue;
    if (d < 1e-4) { dx = Math.cos(a.heading); dz = -Math.sin(a.heading); d = 1; }
    // hafif araç daha çok itilir
    const nx = dx / d, nz = dz / d, overlap = min - Math.min(d, min);
    const pushA = overlap * (vb.weight / total), pushB = overlap * (va.weight / total);
    a.x -= nx * pushA; a.z -= nz * pushA; b.x += nx * pushB; b.z += nz * pushB;
    keepInside(a); keepInside(b);
    const avx = Math.sin(a.moveDir) * a.speed, avz = Math.cos(a.moveDir) * a.speed;
    const bvx = Math.sin(b.moveDir) * b.speed, bvz = Math.cos(b.moveDir) * b.speed;
    const vn = (bvx - avx) * nx + (bvz - avz) * nz;
    if (vn >= 0) continue; // zaten uzaklaşıyorlar
    const imp = -(1 + F.bumpBounce) * vn / (1 / va.weight + 1 / vb.weight);
    setVelocity(a, avx - nx * imp / va.weight, avz - nz * imp / va.weight);
    setVelocity(b, bvx + nx * imp / vb.weight, bvz + nz * imp / vb.weight);
    if (-vn > 1.5) hits.push({ i, j, strength: -vn });
  }
  return hits;
}

// inputs: { [arabaId]: girdi } — yalnızca insan arabalar için. tuningModified: tek başına modda rekor uygunluğu.
function stepWorld(world, inputs, dt, track, cfg, tuningModified = false) {
  const events = [];
  const karts = world.cars.map(c => c.kart);
  const used = {};
  for (const car of world.cars) {
    const portal = car.bot && world.items?.hazards.find(h => h.type === 'portal' && h.owner === car.id);
    const input = car.race.phase === 'finished' ? NEUTRAL_INPUT
      : car.bot ? botInput(car.bot, car.kart, track, cfg, dt, karts, portal) : (inputs[car.id] || NEUTRAL_INPUT);
    used[car.id] = input;
    for (const e of stepKart(car.kart, input, dt, track, cfg)) events.push({ ...e, car: car.id });
  }
  // yarışı bitirenler çarpışmaya girmez (pistte engel olmasınlar)
  const active = world.cars.filter(c => c.race.phase !== 'finished' && c.kart.startClock >= goTime() && !airborne(c.kart));
  for (const h of collideKarts(active.map(c => c.kart), track)) {
    events.push({ type: 'bump', car: active[h.i].id, other: active[h.j].id, strength: h.strength });
  }
  if (MECH.enabled) stepDraft(world, dt, cfg, events);
  if (world.items) {
    stepItems(world, used, dt, track, events, {
      vehicleOf, raceCheckpoints: RACE.checkpoints,
      // havadayken ve bölümlerde / hemen öncesinde eşya kullanılmaz
      blocked: kart => airborne(kart) || (track.sections || []).some(s => kart.trackIdx >= s.from - 20 && kart.trackIdx < s.to),
      order: () => standings(world, track), lineAlong: kart => lineAlong(kart, track),
    });
  }
  // eşyalı yarışta tur süreleri rekora sayılmaz
  for (const car of world.cars) {
    for (const e of stepRace(car.race, car.kart, track, dt, (car.human && tuningModified) || !!world.items)) events.push({ ...e, car: car.id });
  }
  return events;
}

// sıralama: bitirenler süreye göre, diğerleri tur + pist ilerlemesine göre
function raceProgress(car, track) {
  const n = track.n, r = car.race, idx = car.kart.trackIdx;
  let p = r.lapTimes.length * n + idx;
  // çizginin gerisindeyken (start gridi ya da geri geçiş) bir pist boyu geride say
  if (idx > n / 2 && (!r.lineSeen || r.nextCp === 0)) p -= n;
  return p;
}
function standings(world, track) {
  return [...world.cars].sort((a, b) => {
    const af = a.race.phase === 'finished', bf = b.race.phase === 'finished';
    if (af && bf) return a.race.total - b.race.total;
    if (af !== bf) return af ? -1 : 1;
    return raceProgress(b, track) - raceProgress(a, track);
  });
}

// haritanın pisti (sunucu ve istemci aynı pisti kurar)
function createMapTrack(id) {
  const map = MAPS[cleanMap(id)];
  const track = createTrack(roundedPath(map.corners, map.start), { roadHalf: 9, wallDist: 14 });
  track.id = cleanMap(id);
  track.pads = createPads(track, map.pads);
  track.boxRows = map.boxRows;          // tanımsızsa ITEM.boxRows kullanılır
  track.theme = map.theme || 'meadow';
  track.canes = createCanes(track, map.canes);
  track.caramel = createCaramel(track, map.caramel);
  track.gumballs = createGumballs(track, map.gumballs);
  track.snowballs = createSnowballs(track, map.snowballs);
  track.geysers = createGeysers(track, map.geysers);
  track.rocks = createRocks(track, map.rocks);
  track.ice = createIce(track, map.ice);
  track.belts = createBelts(track, map.belts);
  track.lasers = createLasers(track, map.lasers);
  track.lake = createLake(track, map.lake);
  track.sections = createSections(track, map);
  track.tables = createTables(track, map.tables);
  track.barriers = createBarriers(track, map.barriers);
  track.dominoes = createDominoes(track, map.dominoes);
  track.edge = createEdge(track);
  track.hills = map.hills || [];
  track.rail = map.rail || null;
  track.crossings = createCrossings(track, track.rail);
  track.storm = createStorm(track, map.storm);
  track.tornadoes = createTornadoes(track, map.tornadoes);
  return track;
}
const createDefaultTrack = () => createMapTrack(DEFAULT_MAP);

// ağda girdi tek bir sayı olarak taşınır
const encodeInput = i => (i.throttle ? 1 : 0) | (i.brake ? 2 : 0) | (i.steer > 0 ? 4 : 0) | (i.steer < 0 ? 8 : 0) | (i.drift ? 16 : 0) | (i.turbo ? 32 : 0) | (i.use ? 64 : 0);
const decodeInput = b => ({ throttle: !!(b & 1), brake: !!(b & 2), steer: (b & 4 ? 1 : 0) - (b & 8 ? 1 : 0), drift: !!(b & 16), turbo: !!(b & 32), use: !!(b & 64) });

export { ITEMS, ITEM, EFFECT } from './items.js';
export {
  HILL, heightAt, steepness, trainAt, crossingAt, stormAt, stormZone, tornadoAt, MECH, createPads, TRAPS, inCaramel, inIce, beltAt, laserAt, airFlight, inLake, holeAt, gumballAt, snowballAt, geyserAt, rockAt, dominoAt, JUMP, sectionAt, edgeAt,
  VEHICLES, vehicleOf, cleanVehicle, vehicleCfg,
  encodeInput, decodeInput,
  TUNABLES, F, START, goTime, defaultTuning, TAU, clamp, lerp, angDiff,
  TRACK_VERSION, MAPS, DEFAULT_MAP, cleanMap, roundedPath, createTrack, createMapTrack, createDefaultTrack,
  createKartState, resetKart, stepKart,
  RACE, createRaceState, resetRace, stepRace, NEUTRAL_INPUT,
  BOTS, createBot, botInput,
  DRIVERS, gridSlot, makeRoster, createWorld, resetWorld, collideKarts, stepWorld, raceProgress, standings,
};
