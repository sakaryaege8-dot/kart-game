# Kart Game

Tarayıcıda oynanan, özgün karakter ve pistli bir arcade kart yarışı oyunu (Three.js + Node.js + Socket.IO).

## Çalıştırma

Node.js gerekir.

```
npm install
npm start
```

Sonra `http://localhost:5173` adresini aç. Aynı ağdaki cihazlar, sunucunun yazdığı "Aynı ağdan" adresini kullanır.

## Oynanış

- **Online:** biri oda kurar, diğerleri 5 harfli kodla katılır (en çok 8 kişi, boş yerlere bot).
- **Tek başına:** botlarla antrenman; sürüş ayar kaydırıcıları yalnızca burada.

| Tuş | İşlev |
|---|---|
| W / ↑ | Gaz |
| S / ↓ | Fren, geri |
| A D / ← → | Dönüş |
| Space | Drift (0,7 sn sonra bırakınca mini turbo) |
| Shift | Turbo (bar en az %50 iken) |
| R | Yeniden başlat (tek başına) |
| M / H / Esc | Ses / panel / menü |

Geri sayımda "2" sırasında gaza basıp GO'ya kadar tutarsan süper kalkış, "3" sırasında basarsan motor patlar.

## Araçlar

| | Motosiklet | Araba | Kamyon |
|---|---|---|---|
| Azami hız | biraz hızlı | dengeli | biraz yavaş |
| Turbo deposu | küçük | normal | büyük |
| Turbo gücü | düşük | normal | yüksek |
| Dönüş | çevik | normal | hantal |
| Çarpışma | savrulur | normal | iter |

Değerler `shared/sim.js` içindeki `VEHICLES` tablosunda.

## Yapı

| Klasör | İçerik |
|---|---|
| `shared/` | Pist, sürüş, yarış ve bot simülasyonu (sunucu ve istemci ortak) |
| `server/` | Statik sunum, odalar, yetkili yarış döngüsü |
| `public/` | Arayüz, çizim, ses, ağ tahmini |
| `test/` | Başsız online testi: `npm test` (birkaç dakika) |
| `yedek/` | Eski tek dosyalık sürüm |
