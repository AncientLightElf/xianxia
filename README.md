# Immortal Realms — Phase 1: World Foundation

Dunia kultivasi third-person yang ringan di browser: Three.js, TypeScript, Vite. Satu map 10×10 km berupa kepulauan dengan tujuh bioma, di-stream per tile, mobile-first.

## Menjalankan

Butuh Node 22+.

```bash
npm install
```

```bash
npm run dev
```

Vite mencetak alamat lokal dan alamat LAN; buka alamat LAN dari HP di jaringan yang sama.

## Build untuk web

```bash
npm run build
```

Hasilnya folder statis `dist/` dengan path relatif, jadi bisa ditaruh di hosting statis mana pun, termasuk sub-folder. Cek hasil build:

```bash
npm run preview
```

### GitHub Pages

`.github/workflows/pages.yml` menguji, mem-build, dan men-deploy setiap push. Sekali saja di awal: **Settings → Pages → Source: GitHub Actions**. Alamatnya https://ancientlightelf.github.io/xianxia/.

| Script | Fungsi |
| --- | --- |
| `npm test` | Uji terrain, tile, dan motor karakter (berjalan di semua jalan, dua arah) |
| `npm run typecheck` | TypeScript strict |
| `node tools/build-clay.mjs` | Mengemas model clay dan bangunan yang sudah di-bake (lihat `tools/clay/README.md`) |
| `npm run assets` | Membangun ulang `public/assets` dari `assets-src/` (sumber mentah tidak di-commit) |

## Kontrol

| Aksi | Desktop | Mobile |
| --- | --- | --- |
| Gerak | WASD / panah | Joystick kiri |
| Kamera | Mouse, scroll untuk zoom | Geser layar, cubit untuk zoom |
| Tebas pedang | J, atau klik kiri saat kursor terkunci | Tombol pedang besar |
| Lompat / terbang naik | Spasi | Tombol panah atas |
| Pedang terbang / turun | G / C | Tombol sayap / panah bawah |
| Lari | Shift | Tombol lari (toggle) |
| Gelombang Qi / Dash | 1 / 2 | Hotbar |
| Meditasi / Kembali ke dermaga | 3 / 4 | Hotbar |
| Kuda / Salam / Lampion | F / V / L | Tombol sisi kiri |
| Kultivasi / Peta / Pengaturan | K / M / O | Tombol atas |
| Sembunyikan HUD / Performa | H / F3 | Ikon mata / Pengaturan |
| Jalan pelan | X | Dorong joystick sedikit |

Lobi menampung sampai tiga karakter (nama dan salah satu dari lima tampilan di `src/player/bodies.ts`). Data tersimpan di browser perangkat, belum di server.

## Struktur

```
src/shared/      Logika murni tanpa DOM/Three: pulau dan bioma, terrain, vegetasi, kolisi, motor karakter. Dipakai ulang server.
src/world/       Render dunia: streamer tile, terrain LOD, air, rumput, vegetasi, bangunan, langit
src/player/      Hero, kuda, pedang, efek jurus, animasi, kamera
src/core/        Game loop, lobi 3D, kualitas adaptif, monitor performa
src/ui/          HUD, pemilihan karakter, kontrol sentuh, peta, bahasa
src/persistence/ Penyimpanan karakter dan pengaturan
tools/           Pipeline aset (GLB, tekstur, peta)
tests/           Vitest
```

Detail streaming, anggaran performa, dan titik sambung multiplayer ada di [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Lisensi aset: [ATTRIBUTION.md](ATTRIBUTION.md).
