# Pewarnaan, bake, dan rig model clay

Kode sumber untuk 29 model clay dan dua bangunan. Sumbernya tidak punya UV, tekstur, atau skeleton: UV dibuat dengan xatlas, pahatan asli dibake ke normal map mesh ringan, dan empat pet tetap memakai semua vertex aslinya. Hasilnya dikemas `tools/build-clay.mjs`. Jalankan dari folder kerja kosong.

```bash
pip install bpy xatlas fast-simplification scipy opencv-python-headless
export CLAY_SRC=<xiuxian-clay-models>/models HALL_SRC=<file .blend> LANGYA_SRC=<folder .obj>
mkdir -p out/raw bout
python tools/clay/prep.py <model>             # las vertex, hitung cavity
python tools/clay/paint.py preview.png <model>  # pratinjau warna per bagian dari specs.py
python tools/clay/bake.py <model>:<segitiga>:<tekstur>   # segitiga 0 = mesh asli
python tools/clay/bake.py <model>             # ulangi detail texel saja dari bake yang tersimpan
python tools/clay/rig.py <model>              # rig lima hero; model lain hanya dikemas
python tools/clay/beastrig.py <model>         # rig lima makhluk tunggangan
python tools/clay/scan.py                     # baca scan Langya
python tools/clay/buildings.py hall|tower|court
python tools/clay/field.py                    # grid ketinggian untuk kolisi Langya
CLAY_OUT=out BUILDING_OUT=bout node tools/build-clay.mjs
```

`materials.py` menetapkan jenis fisik tiap label: metalness hanya 0 atau 1, roughness dibatasi ke rentang materialnya. `detail.py` menumbuhkan helai bulu, serat kain, sisik, dan butir batu mengikuti arah pahatan. Albedo tidak memuat bayangan; AO ada di kanal merah ORM.
