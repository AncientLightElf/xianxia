# Arsitektur

## Streaming dunia

Map berukuran 10.240 m, dibagi tile 128 m. Tidak ada file terrain yang diunduh: tiap tile dihitung dari koordinatnya sendiri (`shared/terrain.ts`), sehingga client dan server selalu mendapat dunia yang sama.

1. `TileStreamer` memilih tile dalam radius pandang, terdekat dulu, lalu mengirimnya ke 1–3 worker. Di bawah 330 m grid-nya 2 m; di luar itu 4 m.
2. Hasil diterapkan satu tile per frame ke `CollisionWorld`, `GroundMaps`, `TerrainRenderer`, `Vegetation`, `Architecture`.
3. Tile yang tertinggal lebih dari radius + 170 m dibuang.
4. Kabut menutup tepat di batas tile yang sudah siap, jadi tepi dunia tidak pernah terlihat.

`GroundMaps` menyimpan tinggi, permukaan, dan arus air di tekstur berukuran tetap yang dialamatkan modulo 2.048 m. Tile baru menimpa tile lama di sisi seberang, sehingga memori GPU tetap berapa pun luas map.

Map baru berarti `layout.ts` baru plus aset khasnya; aset hanya diunduh lewat `AssetManager` saat diminta. Saat ini ada satu map dan belum ada perpindahan antar map.

## Kepulauan dan bioma

`shared/islands.ts` mendefinisikan setiap pulau sebagai gabungan kapsul (posisi + radius di kedua ujung) dan satu bioma. `landAt(x, z)` menghasilkan jarak ke garis pantai dalam meter, ditambah noise untuk teluk dan tanjung. Dari jarak itu terrain membentuk tebing pesisir dengan teluk berpasir sesekali, dangkalan, lalu laut dalam. Jalan yang melintasi selat otomatis menjadi gosong pasir.

Pedalaman didominasi dataran tinggi: `HIGHLAND` di `terrain.ts` mengatur tinggi plateau, pegunungan, dan porsi pantai per bioma. Jalan diberi lembah selebar `ROAD_VALLEY` supaya tetap bisa dilalui berjalan kaki. Pulau melayang ada di `ISLES` (`layout.ts`) dan bisa didarati.

- Menambah pulau: tambahkan satu entri di `ISLANDS`, lalu jalankan `node tools/build-map.mjs` untuk memperbarui gambar peta.
- Bioma mengatur karst (`PEAK_STYLE`), rumput (`GRASS`), pohon (`COVER`), warna tanah (`world/flow.ts`), dan warna peta (`mapPaint.ts`).

## Kultivasi dan gerak

- `shared/motor.ts` menangani jalan, renang, tunggangan, terbang, dash, dan jurus dalam satu simulasi. Jurus hanya mengubah state (`act`, cooldown); gambarnya dibuat `TechniqueEffects`.
- `shared/cultivation.ts` memetakan Qi ke level dan realm. Meditasi memberi Qi, lebih banyak di tempat tinggi. Level memengaruhi kecepatan terbang dan stamina.

## Lobi

`Monuments` memuat makhluk, Grand Hall, dan Langya Pavilion saat pemain mendekat (250–900 m tergantung ukuran) dan membuangnya lagi setelah jauh. Kolisi Langya memakai grid ketinggian 0,5 m di `langyaField.ts`, jadi tangganya bisa dinaiki tanpa memuat model.

Tunggangan tiap karakter ditentukan `travel` di `player/bodies.ts` (darat dan udara) dan daftar `player/mounts.ts`. `Stable` memuat hanya tunggangan karakter aktif dan membuang yang lama. `BeastView` menggerakkan rangka makhluk secara prosedural (langkah, napas, ekor, sayap); `HorseView` memakai klip, `WyvernView` memakai shader. Pedang dan tongkat terbang digambar `PlayerView`.

`LobbyScene` adalah scene terpisah yang meminjam hero dan tunggangannya dari dunia, dengan susunan lampu yang sama supaya shader tidak dikompilasi dua kali. Selama lobi tampil, tile di sekitar karakter terpilih sudah dimuat.

## Tier kualitas

| | Low | Medium | High | Ultra |
| --- | --- | --- | --- | --- |
| Jarak pandang | 420 m | 560 m | 720 m | 900 m |
| Hero | 42k tris | 111k tris | 111k tris | 111k tris |
| Bayangan | blob | 1024 | 2048 | 2048 |
| Pantulan air | langit | 384 px, tiap 2 frame | 512 px | 1024 px |

Mode otomatis menebak tier dari GPU, lalu menurunkan resolusi (sampai 60%) dan akhirnya tier jika FPS di bawah target. Semua angka ada di `core/Quality.ts`.

## Titik sambung multiplayer (belum diimplementasikan)

- **Simulasi**: `stepCharacter(state, command, world, dt)` deterministik, tick 60 Hz, tanpa DOM atau Three. Room Colyseus dapat menjalankannya dengan `new CollisionWorld((x, z) => generateWorldTile(x, z, 1))`.
- **Input**: `LocalPlayer.onCommand` mengeluarkan `InputCommand` bernomor urut untuk dikirim ke server; `state.seq` dipakai untuk rekonsiliasi.
- **Pemain lain**: `PlayerView` hanya menampilkan `CharacterState`, jadi bisa digerakkan snapshot server.
- **Data karakter**: `CharacterStore` adalah interface; versi sekarang memakai localStorage. Ganti dengan implementasi server. Data di perangkat pemain tidak boleh dipercaya untuk ekonomi.
- **Combat, inventory, trading**: harus diputuskan server. Client belum punya kode palsu untuk ini.
