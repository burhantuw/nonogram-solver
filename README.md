# Nonogram Solver

Satu program Node.js yang menjawab 10 puzzle nonogram dalam satu run
(`node main.ts`, tanpa dependensi, hanya standard library).

## Cara kerja

1. **Line solving eksak** — tiap baris/kolom diselesaikan dengan DP
   forward/backward: semua penempatan blok yang konsisten dengan sel yang
   sudah diketahui dihitung, lalu sel yang sama di semua penempatan
   ditetapkan. Diulang sampai fixpoint.
2. **Probing** — tiap sel yang masih unknown dicoba dua-duanya (isi dan
   kosong) dengan propagasi; nilai yang kontradiksi dicoret, sel yang sama
   di kedua percobaan ditetapkan.
3. **Depth-first search** — kalau masih macet, cabang pada baris/kolom
   dengan unknown paling sedikit, mencoba semua penempatannya yang
   konsisten, dengan propagasi + probing di tiap node.

## Determinisme dan anggaran

Semua batas dihitung dari **jumlah kerja** (pemanggilan line solver),
bukan dari jam — dua eksekusi menulis byte yang sama. Anggaran kerja
total 1.000.000 untuk 10 puzzle; tiap puzzle dibatasi 400.000 (puzzle
60–70 dibatasi 100.000 supaya run cepat selesai). Tidak ada randomness,
tidak ada baca jam, tidak ada akses jaringan.

## Menjalankan lokal (practice set dari kit)

```sh
MAKEFUN_INPUT_DIR=path/ke/practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

Membaca `puzzle.txt` tiap instance (`i001`–`i010`) dan menulis
`solution.txt` (`#` isi, `.` kosong, satu baris per baris puzzle).

## Hasil practice set (kit)

Skor **600.000** (6 dari 10 puzzle terpecahkan penuh), baseline house
`line-guess 1.0.0` mendapat 200.000 di set yang sama. Runtime ~13 detik
dari batas 60 detik; dua run menulis byte yang identik.
