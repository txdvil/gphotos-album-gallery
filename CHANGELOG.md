# Changelog

## 1.1.1
- Migrasi juga mendukung shortcode `[embed-google-photos-album link="..."]` (plugin Embed Google Photos album easily).

## 1.1.0
- **Slideshow otomatis**: tombol play/pause (atau tombol Spasi), bilah progres, kecepatan bisa diatur di pengaturan.
- **Zoom**: pinch & double-tap di HP; scroll mouse, double-click, dan tombol kaca pembesar di desktop. Geser foto saat diperbesar; resolusi asli dimuat otomatis supaya tetap tajam.
- **Bagikan per foto**: menu bagikan bawaan HP, atau WhatsApp / Facebook / X / salin link di desktop. Link membuka langsung foto tersebut (#foto-12).
- URL berubah per foto saat dilihat; tombol Back di HP menutup penampil.
- Tap foto di HP untuk menyembunyikan/menampilkan tombol.
- **Migrasi**: alat di Settings → GPhotos Album untuk mengubah semua `[jzsa-album link="..."]` (isi post & Elementor) menjadi `[gphotos_album]`. Revisi/cadangan disimpan.
- Shortcode `[jzsa-album]` otomatis ditampilkan dengan galeri ini bila plugin lamanya dinonaktifkan.

## 1.0.1
- Perbaikan: foto tidak bisa diklik/diperbesar di tema Elementor karena CSS galeri tidak termuat. CSS kini dimuat di <head>, dicetak langsung bila tema terlambat, dan dimuat oleh JS sebagai cadangan.
- Tombol penampil foto tidak lagi tertimpa gaya tombol dari tema.
- Foto langsung tampil penuh layar saat dibuka (tidak kecil dulu).
- Efek geser (slide) antar foto seperti Google Photos; swipe di HP mengikuti jari, geser ke bawah untuk menutup.
- Klik area hitam di luar foto untuk menutup.

## 1.0.0
- Rilis pertama.
- Ambil **semua** foto dari link album Google Photos (paginasi otomatis, tidak terbatas 100 foto).
- Grid justified + lightbox layar penuh seperti Google Photos (keyboard, swipe, download).
- Kotak "Album Google Photos" di editor post, galeri otomatis tampil di single post.
- Shortcode `[gphotos_album url="..."]`.
- Cache + cadangan 30 hari.
- Update dari GitHub Releases dengan link **Cek update sekarang** di halaman Plugins.
