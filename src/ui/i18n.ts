export type Language = 'id' | 'en';

const TEXT = {
  loading: { id: 'Memuat Dunia…', en: 'Loading World…' },
  tip: { id: 'Di dunia yang luas ini, carilah jalan menuju keabadian…', en: 'In this vast world, seek the path of immortality…' },
  enter: { id: 'Masuki Dunia', en: 'Enter World' },
  failed: { id: 'Dunia gagal dimuat. Periksa koneksi lalu coba lagi.', en: 'The world failed to load. Check your connection and try again.' },
  noWebgl: { id: 'Peramban ini tidak mendukung WebGL 2, yang dibutuhkan untuk bermain.', en: 'This browser does not support WebGL 2, which the game needs.' },
  retry: { id: 'Coba lagi', en: 'Try again' },
  jump: { id: 'Lompat', en: 'Jump' },
  swim: { id: 'Loncat keluar', en: 'Leap out' },
  sprint: { id: 'Lari', en: 'Sprint' },
  mount: { id: 'Kuda', en: 'Horse' },
  dismount: { id: 'Turun', en: 'Dismount' },
  meditate: { id: 'Meditasi', en: 'Meditate' },
  map: { id: 'Peta', en: 'Map' },
  settings: { id: 'Pengaturan', en: 'Settings' },
  fullscreen: { id: 'Layar penuh', en: 'Full screen' },
  locate: { id: 'Posisi saya', en: 'My position' },
  explore: { id: 'Penjelajahan', en: 'Exploration' },
  exploreDone: { id: 'Semua tempat telah ditemukan', en: 'Every place has been found' },
  discovered: { id: 'Tempat ditemukan', en: 'Place discovered' },
  unknown: { id: 'Belum ditemukan', en: 'Undiscovered' },
  health: { id: 'Darah', en: 'Health' },
  stamina: { id: 'Stamina', en: 'Stamina' },
  graphics: { id: 'Grafik', en: 'Graphics' },
  auto: { id: 'Otomatis', en: 'Auto' },
  low: { id: 'Rendah', en: 'Low' },
  medium: { id: 'Sedang', en: 'Medium' },
  high: { id: 'Tinggi', en: 'High' },
  ultra: { id: 'Ultra', en: 'Ultra' },
  time: { id: 'Suasana', en: 'Time of day' },
  day: { id: 'Siang', en: 'Day' },
  dusk: { id: 'Senja', en: 'Dusk' },
  fps: { id: 'Batas FPS', en: 'Frame cap' },
  sensitivity: { id: 'Sensitivitas kamera', en: 'Camera sensitivity' },
  autoFollow: { id: 'Kamera mengikuti (sentuh)', en: 'Camera follows (touch)' },
  language: { id: 'Bahasa', en: 'Language' },
  perf: { id: 'Tampilkan performa', en: 'Show performance' },
  respawn: { id: 'Kembali ke dermaga', en: 'Return to the dock' },
  credits: { id: 'Kredit aset', en: 'Asset credits' },
  close: { id: 'Tutup', en: 'Close' },
  keys: { id: 'WASD gerak · Mouse kamera · Spasi lompat · Shift lari · X jalan', en: 'WASD move · Mouse camera · Space jump · Shift sprint · X walk' },
  dock: { id: 'Dermaga Senja', en: 'Dusk Pier' },
  pavilion: { id: 'Paviliun Bunga Gugur', en: 'Fallen Petal Pavilion' },
  bamboo: { id: 'Hutan Bambu Sunyi', en: 'Silent Bamboo Grove' },
  village: { id: 'Balai Sekte Awan', en: 'Cloud Sect Hall' },
  falls: { id: 'Jembatan Air Terjun', en: 'Waterfall Bridge' },
  pagoda: { id: 'Pagoda Tujuh Langit', en: 'Pagoda of Seven Heavens' },
  lotus: { id: 'Paviliun Teratai', en: 'Lotus Pavilion' },
  fishers: { id: 'Desa Nelayan Kabut', en: 'Mistwater Village' },
  northTemple: { id: 'Kuil Angin Utara', en: 'North Wind Temple' },
  southCity: { id: 'Kota Awan Selatan', en: 'South Cloud Town' },
  eastGate: { id: 'Balai Fajar Timur', en: 'Eastern Dawn Hall' },
  skyPagoda: { id: 'Pagoda Penembus Langit', en: 'Skypiercer Pagoda' },
  seaPagoda: { id: 'Pagoda Danau Giok', en: 'Jade Lake Pagoda' },
  westShrine: { id: 'Kuil Kecil Barat', en: 'Western Shrine' },
  heartland: { id: 'Tanah Pusaka', en: 'The Heartland' },
  frost: { id: 'Pulau Salju Abadi', en: 'Everfrost Isle' },
  cinder: { id: 'Pulau Abu Naga', en: 'Dragonash Isle' },
  maple: { id: 'Pulau Daun Merah', en: 'Scarlet Leaf Isle' },
  jungle: { id: 'Pulau Rimba Hijau', en: 'Verdant Isle' },
  dunes: { id: 'Pulau Pasir Emas', en: 'Golden Sand Isle' },
  petals: { id: 'Pulau Seribu Sakura', en: 'Isle of Thousand Blossoms' },
  islets: { id: 'Pulau Kecil', en: 'Outer Islet' },
  sea: { id: 'Laut Abadi', en: 'Immortal Sea' },
  valley: { id: 'Lembah Abadi', en: 'Immortal Valley' },
} as const;

export type TextKey = keyof typeof TEXT;
let language: Language = 'en';

export const t = (key: TextKey): string => TEXT[key][language];

export function setLanguage(next: Language): void {
  language = next;
  document.documentElement.lang = next;
  for (const el of document.querySelectorAll<HTMLElement>('[data-t]')) el.textContent = t(el.dataset.t as TextKey);
  for (const el of document.querySelectorAll<HTMLElement>('[data-label]')) el.setAttribute('aria-label', t(el.dataset.label as TextKey));
}
