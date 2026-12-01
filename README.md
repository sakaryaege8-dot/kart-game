# Kart Game

Tarayıcıda oynanan, özgün karakter ve pistli bir arcade kart yarışı oyunu (Three.js + Node.js + Socket.IO).

## Çalıştırma

Node.js gerekir.

```
npm install
npm start
```

Sonra `http://localhost:5173` adresini aç. Aynı ağdaki cihazlar, sunucunun yazdığı "Aynı ağdan" adresini kullanır.

## İnternete yayınlama (Render)

1. [render.com](https://render.com) hesabınla **New → Blueprint** seç ve bu repoyu bağla. Ayarlar `render.yaml` dosyasından okunur.
2. Yayın bitince verilen `https://….onrender.com` adresini paylaş.
3. Kontrol: `npm run smoke -- https://ADRES` iki sahte oyuncuyla kısa bir yarış başlatıp gecikmeyi ve sunucu yükünü raporlar.

Ücretsiz planda sunucu 15 dakika kullanılmayınca uyur; ilk açılış yaklaşık 1 dakika sürer. `main` dalına her gönderim sunucuyu yeniden yayınlar ve süren yarışları kapatır. Aynı anda en çok `MAX_RACES` (varsayılan 5) yarış yürür.

## Oynanış

- **Online:** biri oda kurar, diğerleri davet linkiyle ya da 5 harfli kodla katılır (en çok 8 kişi, boş yerlere bot). Diğer oyuncuların adı araçlarının üstünde görünür.
- **Turnuva:** oda sahibi 3, 5 ya da 7 yarış seçer; haritalar rastgele gelir, sıraya göre puan verilir (10-8-6-5-4-3-2-1) ve sonunda şampiyonluk kürsüsü çıkar.
- **Eleme:** haritalar sırayla gelir, her yarışın sonuncusu elenir (8 kişiden son kalana). Elenen oyuncu sonraki yarışları izler (← → ile araç değiştirir).
- **Yeniden bağlanma:** bağlantısı kopan ya da sayfayı yenileyen oyuncunun yeri 60 sn saklanır; o sırada arabasını bot sürer.
- **Çöl Kasabası:** yokuşlar, rampayla üstünden uçulabilen tren geçitleri, kum fırtınası ve kum hortumları.
- **Tek başına:** botlarla antrenman; sürüş ayar kaydırıcıları yalnızca burada.

| Tuş | İşlev |
|---|---|
| W / ↑ | Gaz |
| S / ↓ | Fren, geri |
| A D / ← → | Dönüş |
| Space | Drift (0,7 sn sonra bırakınca mini turbo) |
| Shift | Turbo (bar en az %50 iken) |
| E | Eşya kullan |
| R | Yeniden başlat (tek başına; online'da oda sahibi iki kez basar) |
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

## Sürüş mekanikleri

| Mekanik | Nasıl çalışır |
|---|---|
| Rüzgar koridoru | Hızlıyken öndeki aracın hemen arkasında 1,2 sn kal: 1,5 sn'lik küçük ek hız |
| Hız pedi | Pistteki dört mavi şeridin üstünden geç; ikisi viraj içinde, daha riskli |
| Turboyla itme | Büyük turbodayken çarptığın rakip daha çok savrulur |

Değerler `shared/sim.js` içindeki `MECH` tablosunda.

## Eşyalar

Pistteki kutulardan çıkar; aynı anda tek eşya taşınır. Gerideyken güçlü eşya ihtimali artar. Odada kapatılabilir; en iyi tur rekoru yalnızca eşyasız yarışlarda tutulur.

| Eşya | Etki |
|---|---|
| Dev Çekiç | 5 sn önde taşınır; yakın rakibi yana savurur, kontrolünü kaybettirir |
| Yıldırım | 1 sn sonra tüm rakipleri yavaşlatır, direksiyonu zayıflatır |
| Sahte Kutu | Arkaya bırakılır; çarpan savrulur ve yavaşlar |
| Portal | Öne açılır; giren, turun en çok %25'i kadar ileri ya da geri ışınlanır |
| Küçültme Silahı | Öndeki rakibi küçültür: daha yavaş, daha hafif |
| Kara Delik | Arkada oluşur; rakipleri çeker, sonra patlayıp savurur |

Değerler `shared/items.js` içinde.

## Yapı

| Klasör | İçerik |
|---|---|
| `shared/` | Pist, sürüş, yarış ve bot simülasyonu (sunucu ve istemci ortak) |
| `server/` | Statik sunum, odalar, yetkili yarış döngüsü |
| `public/` | Arayüz, çizim, ses, ağ tahmini |
| `test/` | Başsız online testi: `npm test` (birkaç dakika) |
| `yedek/` | Eski tek dosyalık sürüm |
