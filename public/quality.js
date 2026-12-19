// Grafik kalitesi: elle seçilir ya da "Otomatik"te FPS'e göre kendiliğinden hafifler. Zayıf (dahili) ekran kartını da tanır.
// Ağır yükün yarısı manzaranın gölgesinden, geri kalanı çözünürlükten gelir; kademeler bunları sırayla kısar.
const LOW_FPS = 50;            // ortalama bunun altındaysa bir kademe iner
const VERY_LOW_FPS = 28;       // bunun altındaysa iki kademe birden
const WINDOW = 2.5;            // ölçüm süresi (sn)
const SETTLE = 2;              // tur başında ve kademe değişince bu kadar beklenir (ilk kareler hep yavaştır)
const GOOD_FPS = 57;           // bunun üstünde kalındıkça inilen kademe geri alınır
const CLIMB_AFTER = 4;         // geri çıkmadan önce üst üste bu kadar akıcı ölçüm (~10 sn)
const GAIN = 1.1;              // en alta inmek FPS'i bu kadar artırmadıysa sorun grafikte değildir, eski kademeye dönülür
export const TIERS = { high: 3, medium: 2, low: 1, lowest: 0 };
// otomatik bunun altına inmez: daha aşağıda çözünürlük düşüp görüntü çamura döner (isteyen elle seçer)
const FLOOR = TIERS.medium;

export function gpuName(gl) {
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const raw = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || '');
  const angle = /^ANGLE \([^,]*, (.*?)(?: \(0x[0-9a-f]+\))?(?: Direct3D.*)?, [^,]*\)$/i.exec(raw);
  return (angle ? angle[1] : raw).trim();
}
// dahili ya da yazılımla çizen kart (Intel Arc ve Radeon RX ayrı karttır)
export const isWeakGpu = name => /swiftshader|basic render|llvmpipe|software/i.test(name)
  || (/intel/i.test(name) && !/\barc\b/i.test(name)) || /radeon(\(tm\))?( vega \d+| \d{3}m)? graphics/i.test(name);

// apply(kademe): görünüme uygular. choice: 'auto' ya da TIERS anahtarı
export function createQuality({ apply, weak, choice = 'auto' }) {
  const start = weak ? TIERS.medium : TIERS.high;
  let mode = choice, tier, top = start, time = 0, frames = 0, wait = SETTLE, firstFps = null, stuck = false;
  let good = 0, climbed = false, noClimb = false;
  const rest = () => { time = 0; frames = 0; wait = SETTLE; };
  const set = next => { tier = next; rest(); apply(tier); };
  const begin = () => { top = start; firstFps = null; stuck = false; good = 0; climbed = false; noClimb = false; set(mode === 'auto' ? start : TIERS[mode]); };
  begin();
  return {
    get mode() { return mode; },
    get tier() { return tier; },
    choose(next) { mode = next === 'auto' || next in TIERS ? next : 'auto'; begin(); },
    rest,
    // her karede: dt gerçek kare süresi (sn). Sekme arkadayken gelen çok uzun kareler sayılmaz
    frame(dt) {
      if (mode !== 'auto' || stuck || dt > 0.25) return;
      if (wait > 0) { wait -= dt; return; }
      time += dt; frames++;
      if (time < WINDOW) return;
      const fps = frames / time;
      time = 0; frames = 0;
      firstFps ??= fps;
      if (fps >= LOW_FPS) {
        // geçici bir takılmadan sonra eski görüntüye dönülür
        good = fps >= GOOD_FPS && tier < top && !noClimb ? good + 1 : 0;
        if (good >= CLIMB_AFTER) { good = 0; climbed = true; set(tier + 1); }
        return;
      }
      good = 0;
      if (climbed) noClimb = true;                 // çıkınca yine yavaşladı: bir daha denenmez (görüntü gidip gelmesin)
      if (tier > FLOOR) set(Math.max(FLOOR, tier - (fps < VERY_LOW_FPS ? 2 : 1)));
      else { stuck = true; if (fps < firstFps * GAIN) set(top); }
    },
  };
}
