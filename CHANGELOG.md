# Changelog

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
