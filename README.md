# GPhotos Album Gallery

Plugin WordPress untuk menampilkan **semua** foto dari link album Google Photos
(`https://photos.app.goo.gl/...`) di post, dengan tampilan seperti halaman Google Photos:
grid justified, infinite scroll, dan lightbox layar penuh. Tidak terbatas 100 foto pertama.

## Pasang
1. Download `gphotos-album-gallery.zip` dari [Releases](../../releases/latest).
2. WordPress → Plugins → Add New → Upload Plugin → aktifkan.

## Pakai
- Edit post → kotak **Album Google Photos** di sidebar → tempel link album → Update.
- Atau shortcode: `[gphotos_album url="https://photos.app.goo.gl/xxxx"]`
  Opsi: `row_height="220" gap="4" load="scroll|all" header="1|0" full_width="0|1" title="..."`
- Pengaturan: **Settings → GPhotos Album**.

## Update
Di halaman Plugins ada link **Cek update sekarang**. WordPress juga mengecek otomatis tiap ±12 jam
dan menampilkan "Update now" bila ada rilis baru. Aktifkan *Enable auto-updates* untuk update otomatis.

## Merilis versi baru
1. Naikkan versi di header `Version:` **dan** konstanta `GPAG_VER` di `gphotos-album-gallery.php`.
2. Tambahkan catatan di `CHANGELOG.md` (`## x.y.z`).
3. Push ke `main` → GitHub Actions membuat tag `vx.y.z`, zip, dan Release otomatis.

## Cara kerja singkat
Link pendek di-resolve ke `photos.google.com/share/<id>?key=<key>`, lalu isi album diambil halaman
demi halaman lewat endpoint internal Google Photos (`batchexecute`, RPC `snAcKc`) sampai token habis.
Hasil disimpan di transient. Ini bukan API resmi; jika Google mengubah formatnya, galeri memakai
cadangan cache sampai plugin diperbarui.
