# Pewarnaan, bake, dan rig model clay

Kode sumber untuk 14 model clay dan dua bangunan. Hasilnya dikemas `tools/build-clay.mjs`. Jalankan dari folder kerja kosong.

```bash
pip install bpy fast-simplification scipy opencv-python-headless
export CLAY_SRC=<xiuxian-clay-models>/models HALL_SRC=<file .blend> LANGYA_SRC=<folder .obj>
mkdir -p out bout
python tools/clay/prep.py <model>             # las vertex, hitung cavity
python tools/clay/paint.py preview.png <model>  # pratinjau warna per bagian dari specs.py
python tools/clay/bake.py <model>:<segitiga>:<tekstur>
python tools/clay/rig.py <model>              # hanya untuk empat hero
python tools/clay/scan.py                     # baca scan Langya
python tools/clay/buildings.py hall|tower|court
python tools/clay/field.py                    # grid ketinggian untuk kolisi Langya
CLAY_OUT=out BUILDING_OUT=bout node tools/build-clay.mjs
```
