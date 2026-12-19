// Harita temalarının renkleri. Yalnızca görünüm.
export const THEMES = {
  football: {                                              // Araba Futbolu: projektörlü gece stadyumu (saha aydınlık kalır)
    sky: { top: 0x05071c, mid: 0x131a4a, low: 0x33326e, cloud: null },
    ground: ['#232a4e', '#20274a'], bounce: 0x5a68b0, sun: 0xfff6e0, ambient: 0xe4ecff,
  },
  gold: {                                                  // Altın Avı: maden ocağı (loş, fenerli)
    sky: { top: 0x1c1410, mid: 0x3a2a20, low: 0x5a4030, cloud: null },
    ground: ['#4a3a30', '#45362c'], bounce: 0x8a5a30, sun: 0xffd9a0, ambient: 0xffe2c0,
  },
  paint: {                                                 // Boya Meydanı: ressam atölyesi (zemini karolar kendisi çizer)
    sky: { top: 0xfff6e8, mid: 0xfff0dc, low: 0xfff2e0, cloud: null },
    ground: ['#c98d55', '#c1854d'], bounce: 0xd9a066, sun: 0xfff0d8, ambient: 0xfff4e6,
  },
  bomb: {                                                  // Bomba Parkı: akşamüstü lunapark (ışıklar parlasın diye loş)
    sky: { top: 0x24184f, mid: 0xa8457f, low: 0xffa36b, cloud: 0xd884a4 },
    ground: ['#3f8746', '#3a7f42'], bounce: 0x5a3f80, sun: 0xffb48a, ambient: 0xb4a4e6,
  },
  escape: {                                                // Kaçış: lav dalgasından kaçış, volkanik akşam (zemini yol kendisi çizer)
    sky: { top: 0x2a1030, mid: 0xa8382e, low: 0xff8a45, cloud: 0x8a4a4a },
    ground: ['#3a2a2e', '#36272b'], bounce: 0xff5a20, sun: 0xffb486, ambient: 0xffcdb8,
    space: true,
  },
  sumo: {                                                  // Sumo: gün batımında bulutların üstünde gök tapınağı (altı boşluk)
    sky: { top: 0x2c2672, mid: 0xf27a78, low: 0xffbf86, cloud: 0xffc9b4 },
    ground: ['#c9b28a', '#c2aa80'], bounce: 0x9a6a9a, sun: 0xffc896, ambient: 0xffdcd0,
    space: true,                                           // zemin gizli: platformun dışı uçurum
  },
  arena: {                                                 // İz Arenası: boşlukta duran platform
    sky: { top: 0x03040f, mid: 0x090c2a, low: 0x171040, cloud: null },
    ground: ['#171b3b', '#151833'], bounce: 0x6a4ab0, sun: 0xe4e9ff, ambient: 0xcdd6ff,
    space: true,                                           // zemin gizli
  },
  meadow: {
    banner: 'KART YARIŞI',
    sky: { top: 0x2f7fe8, mid: 0x6fc3ff, low: 0xcdeeff, cloud: 0xffffff },
    ground: ['#6fd04a', '#63c442'],
    offroad: [0xeaba57, 0xf2c463], road: 0x59607a, centerLine: 0xdfe4f5, curb: [0xffffff, 0xff3d4f], wall: [0xffd02e, 0x2f8cff],
    gate: 0x2f8cff, roofs: [0xff4d5e, 0x2f8cff, 0xffd23f], steps: [0xc3cee8, 0xdbe4f7],
    flowers: [0xffffff, 0xfff06a, 0xff8fb6, 0xd7a8ff],
    hills: [0x5cc24a, 0x48ad57, 0x74cf52], peak: 0x7f95d6, cap: 0xffffff,
  },
  candy: {
    banner: 'ŞEKER DİYARI',
    sky: { top: 0x9a6bff, mid: 0xff9fd6, low: 0xffe3ef, cloud: 0xffd4ee },
    ground: ['#ffa8cf', '#ff9bc6'],                      // pembe krema
    offroad: [0xffe9bd, 0xffdf9f], road: 0x8a5266, centerLine: 0xfff1d6, curb: [0xffffff, 0x35d6b5], wall: [0xff4f8b, 0xfff4fa],
    gate: 0xff4f8b, roofs: [0xff4f8b, 0x35d6b5, 0xb57bff], steps: [0xe0a566, 0xf0bd7d],   // bisküvi tribün
    flowers: [0xffffff, 0xff2f6d, 0x35d6b5, 0xfff06a, 0x7a5cff],
    hills: [0xff86bd, 0x8fe8cf, 0xfff0c9], peak: 0xd99a55, cap: 0xff9fc9,
  },
  ice: {
    banner: 'BUZ DİYARI',
    sky: { top: 0x2a5fc4, mid: 0x7cc0f5, low: 0xd8efff, cloud: 0xf4fbff },
    ground: ['#cfe0f5', '#c6d9f1'],                      // kar
    offroad: [0xb4cdea, 0xc0d6ef], road: 0x56678c, centerLine: 0xe8f4ff, curb: [0xffffff, 0x2f8cff], wall: [0x6fd3ff, 0xe9f7ff],
    gate: 0x2f8cff, roofs: [0x2f8cff, 0xff4d5e, 0x35c8ff], steps: [0xa9c4e6, 0xc5daf2],
    flowers: [0xffffff, 0x9fe8ff, 0xdcf6ff],             // kar ışıltısı
    hills: [0xdbe9fa, 0xc3dbf5, 0xe8f2ff], peak: 0x6483bd, cap: 0xf2f8ff,
    bounce: 0x8fa8d0, dust: 0xf4f9ff, snowfall: true,
  },
  volcano: {
    banner: 'YANARDAĞ',
    sky: { top: 0x2c1440, mid: 0x8c2f45, low: 0xff9a52, cloud: 0x6e3c52 },
    ground: ['#59383c', '#513236'],                      // kül toprağı
    offroad: [0x7d5750, 0x886058], road: 0x453f4f, centerLine: 0xffd98a, curb: [0xffb31f, 0x2f2029], wall: [0xff6a1f, 0x4a3440],
    gate: 0xc2331f, roofs: [0xff5a1f, 0xffb31f, 0xc2331f], steps: [0x7a5a62, 0x92707a],
    flowers: [0xff6a1f, 0xffc22e, 0xff3d1f],             // yerdeki korlar
    hills: [0x4a2e36, 0x5c3840, 0x3c262e], peak: 0x4a323e, cap: 0xff6a1f,
    bounce: 0xb0503a, dust: 0xa98a86, embers: true,
  },
  toy: {
    banner: 'OYUNCAK ODASI',
    sky: { top: 0xfff4dc, mid: 0xffeccb, low: 0xfff0d6, cloud: 0xffffff },   // tavan
    ground: ['#d59a62', '#c6894f'],                      // parke
    offroad: [0xf2a99a, 0xf8bcae], road: 0x5866a8, centerLine: 0xffe066, curb: [0xffffff, 0xff4d5e], wall: [0xffd23f, 0x3fcf6e],
    gate: 0x9a6bff, roofs: [0xff4d5e, 0x2f8cff, 0x3fcf6e], steps: [0xc8925a, 0xdcab72],
    flowers: [0xff4d5e, 0x2f8cff, 0xffd23f, 0x3fcf6e, 0x9a6bff],   // yere saçılmış boncuklar
    hills: [], peak: 0, cap: 0, indoors: true,
    bounce: 0xc9945a, dust: 0xe8c9a0,
  },
  desert: {
    banner: 'ÇÖL KASABASI',
    sky: { top: 0x4b2f8f, mid: 0xe0628a, low: 0xffc27a, cloud: 0xffab9c },   // gün batımı
    ground: ['#e3a25c', '#da9752'],                      // kum
    offroad: [0xf0bd78, 0xf6c886], road: 0x6e566c, centerLine: 0xffe3b0, curb: [0xffffff, 0xd6452f], wall: [0xa85a30, 0xffd9a0],
    gate: 0xa85a30, roofs: [0xd6452f, 0x2f9c95, 0xffc23f], steps: [0xc8864e, 0xdc9c62],
    flowers: [],
    hills: [], peak: 0, cap: 0, desert: true,
    bounce: 0xd9854a, dust: 0xf2c58c, sun: 0xffd2a0, ambient: 0xffe0d0,
  },
  space: {
    banner: 'UZAY İSTASYONU',
    sky: { top: 0x070a24, mid: 0x121a4a, low: 0x2a2468, cloud: null },       // bulutsuz yıldızlı gök
    ground: ['#39426b', '#343c62'],                      // (zemin gizli: istasyon boşlukta durur)
    offroad: [0x8e9ac0, 0x808cb4], road: 0x4a5274, centerLine: 0x6ff4ff, curb: [0xffffff, 0x8a5cff], wall: [0xe9eeff, 0x35c8ff],
    gate: 0x8a5cff, roofs: [0x35c8ff, 0x8a5cff, 0xff8a1f], steps: [0x9aa8d0, 0xbac6e8],
    flowers: [],
    hills: [], peak: 0, cap: 0, space: true,
    bounce: 0x7a6ad8, dust: 0xb9c4e8,
  },
};
