=== GPhotos Album Gallery ===
Contributors: gwigwi
Tags: google photos, gallery, album, justified, lightbox
Requires at least: 5.8
Requires PHP: 7.4
Stable tag: 1.0.0
License: GPLv2 or later

Tampilkan SEMUA foto dari link album Google Photos di post WordPress, dengan tampilan seperti halaman Google Photos.

== Fitur ==
* Mengambil seluruh isi album (paginasi otomatis), tidak terbatas 100 / 300 foto pertama.
* Grid justified (baris rata kiri-kanan, rasio foto asli), sama seperti Google Photos.
* Lightbox layar penuh: panah, keyboard (← → Esc), swipe di HP, download foto asli, auto-hide kontrol.
* Infinite scroll atau muat semua sekaligus.
* Cache (transient) + cadangan 30 hari, galeri tetap tampil walau Google sedang gagal.
* Kotak "Album Google Photos" di editor post → galeri otomatis muncul di single post.
* Shortcode untuk penempatan manual.

== Cara pakai ==
1. Upload folder plugin ke /wp-content/plugins/ lalu aktifkan.
2. Google Photos → buka album → Bagikan → Buat link → salin.
3. Edit post → isi "Album Google Photos" di sidebar → Update.
   Atau: [gphotos_album url="https://photos.app.goo.gl/xxxx"]

Opsi shortcode:
  row_height="220"   tinggi baris target (px)
  gap="4"            jarak antar foto (px)
  load="scroll|all"  infinite scroll / muat semua
  header="1|0"       tampilkan judul & jumlah
  full_width="0|1"   lebar penuh layar
  title="..."        judul custom

Pengaturan: Settings → GPhotos Album.

== Catatan ==
Plugin membaca halaman album publik Google Photos (bukan API resmi). Jika Google mengubah format
halamannya, pengambilan bisa gagal sampai plugin diperbarui; selama itu galeri memakai cadangan cache.
