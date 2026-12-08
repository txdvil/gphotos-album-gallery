/* GPhotos Album Gallery — justified grid + lightbox ala Google Photos */
(function () {
	'use strict';

	var SCRIPT_SRC = (document.currentScript && document.currentScript.src) || '';

	/* Cadangan: kalau tema tidak memuat gallery.css, muat sendiri. */
	function ensureCss(root) {
		var grid = root.querySelector('.gpag-grid');
		if (!grid || getComputedStyle(grid).position === 'relative') return;
		if (document.getElementById('gpag-js-css') || !SCRIPT_SRC) return;
		var l = document.createElement('link');
		l.rel = 'stylesheet';
		l.id = 'gpag-js-css';
		l.href = SCRIPT_SRC.replace(/gallery\.js(\?.*)?$/, 'gallery.css$1');
		l.onload = function () {
			instances.forEach(function (g) { g.layout(); });
		};
		document.head.appendChild(l);
	}
	var instances = [];

	var ICON = {
		close: '<svg viewBox="0 0 24 24"><path d="M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>',
		prev: '<svg viewBox="0 0 24 24"><path d="M15.41 7.41 14 6l-6 6 6 6 1.41-1.41L10.83 12z"/></svg>',
		next: '<svg viewBox="0 0 24 24"><path d="M8.59 16.59 10 18l6-6-6-6-1.41 1.41L13.17 12z"/></svg>',
		download: '<svg viewBox="0 0 24 24"><path d="M5 20h14v-2H5v2zm7-18v10.17l-3.59-3.58L7 10l5 5 5-5-1.41-1.41L13 12.17V2h-1z"/></svg>',
		open: '<svg viewBox="0 0 24 24"><path d="M19 19H5V5h7V3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14c1.1 0 2-.9 2-2v-7h-2v7zM14 3v2h3.59l-9.83 9.83 1.41 1.41L19 6.41V10h2V3h-7z"/></svg>',
		play: '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>',
		pause: '<svg viewBox="0 0 24 24"><path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/></svg>',
		share: '<svg viewBox="0 0 24 24"><path d="M18 16.08c-.76 0-1.44.3-1.96.77L8.91 12.7c.05-.23.09-.46.09-.7s-.04-.47-.09-.7l7.05-4.11A2.99 2.99 0 0 0 21 5a3 3 0 1 0-5.91.7L8.04 9.81A2.99 2.99 0 0 0 3 12a3 3 0 0 0 5.04 2.19l7.12 4.16c-.05.21-.08.43-.08.65A2.92 2.92 0 1 0 18 16.08z"/></svg>',
		zoomIn: '<svg viewBox="0 0 24 24"><path d="M15.5 14h-.79l-.28-.27A6.47 6.47 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14zm2.5-4h-2v2H9v-2H7V9h2V7h1v2h2v1z"/></svg>',
		zoomOut: '<svg viewBox="0 0 24 24"><path d="M15.5 14h-.79l-.28-.27A6.47 6.47 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14zM7 9h5v1H7z"/></svg>'
	};

	function el(tag, cls, html) {
		var e = document.createElement(tag);
		if (cls) e.className = cls;
		if (html) e.innerHTML = html;
		return e;
	}

	function fmt(n) {
		try { return n.toLocaleString('id-ID'); } catch (e) { return String(n); }
	}

	function sizeUrl(base, w, h) {
		return base + '=w' + Math.round(w) + '-h' + Math.round(h) + '-no';
	}

	/* ================================================================ */
	/* Gallery                                                          */
	/* ================================================================ */

	function Gallery(root) {
		this.root = root;
		this.cfg = JSON.parse(root.getAttribute('data-gpag'));
		this.grid = root.querySelector('.gpag-grid');
		this.status = root.querySelector('.gpag-status');
		this.sentinel = root.querySelector('.gpag-sentinel');
		this.titleEl = root.querySelector('.gpag-title');
		this.countEl = root.querySelector('.gpag-count');
		this.items = [];
		this.tiles = [];
		this.total = 0;
		this.next = 0;
		this.done = false;
		this.loading = false;
		this.lastWidth = 0;
		this.listeners = [];

		var self = this;

		if (this.cfg.initial) {
			this.addPage(this.cfg.initial);
		} else {
			this.load();
		}

		// Relayout saat lebar berubah.
		var t;
		var onResize = function () {
			clearTimeout(t);
			t = setTimeout(function () {
				if (self.grid.clientWidth !== self.lastWidth) self.layout();
			}, 120);
		};
		if ('ResizeObserver' in window) {
			new ResizeObserver(onResize).observe(this.grid);
		} else {
			window.addEventListener('resize', onResize);
		}

		// Infinite scroll.
		if ('IntersectionObserver' in window) {
			this.io = new IntersectionObserver(function (entries) {
				if (entries[0].isIntersecting) self.load();
			}, { rootMargin: '1200px 0px' });
			this.io.observe(this.sentinel);
		} else {
			window.addEventListener('scroll', function () { if (self.nearEnd()) self.load(); }, { passive: true });
		}
	}

	Gallery.prototype.nearEnd = function () {
		var r = this.sentinel.getBoundingClientRect();
		return r.top < window.innerHeight + 1200;
	};

	Gallery.prototype.load = function () {
		if (this.loading) return this._p;
		if (this.done) return Promise.resolve();
		var self = this;
		this.loading = true;
		this.setStatus('<span class="gpag-spinner"></span>');

		var u = new URL(this.cfg.rest, window.location.href);
		u.searchParams.set('url', this.cfg.url);
		u.searchParams.set('offset', String(this.next || 0));

		this._p = fetch(u.toString(), { credentials: 'same-origin' })
			.then(function (r) {
				return r.json().then(function (j) {
					if (!r.ok) throw new Error((j && j.message) || ('HTTP ' + r.status));
					return j;
				});
			})
			.then(function (page) {
				self.loading = false;
				self.setStatus('');
				self.addPage(page);
				// Lanjut kalau mode "all" atau sentinel masih terlihat.
				if (!self.done && (self.cfg.load === 'all' || self.nearEnd())) {
					setTimeout(function () { self.load(); }, 30);
				}
			})
			.catch(function (err) {
				self.loading = false;
				self.setStatus('');
				var box = el('div', 'gpag-err');
				box.textContent = 'Gagal memuat foto: ' + err.message + ' ';
				var btn = el('button', 'gpag-retry');
				btn.type = 'button';
				btn.textContent = 'Coba lagi';
				btn.onclick = function () { self.load(); };
				box.appendChild(btn);
				self.status.innerHTML = '';
				self.status.appendChild(box);
			});
		return this._p;
	};

	Gallery.prototype.setStatus = function (html) {
		this.status.innerHTML = html;
	};

	Gallery.prototype.addPage = function (page) {
		var self = this;
		if (page.title) this.title = page.title;
		if (this.titleEl && !this.titleEl.textContent.trim()) {
			this.titleEl.textContent = this.cfg.title || page.title || '';
		}
		this.total = page.total || this.total;

		var frag = document.createDocumentFragment();
		(page.items || []).forEach(function (it) {
			var idx = self.items.length;
			self.items.push(it);
			var a = el('a', 'gpag-tile' + (it.v ? ' gpag-tile--video' : ''));
			a.href = it.u + '=w2048-h2048-no';
			a.setAttribute('role', 'listitem');
			a.setAttribute('data-i', idx);
			var img = el('img');
			img.alt = '';
			img.loading = 'lazy';
			img.decoding = 'async';
			img.onload = function () { a.classList.add('is-loaded'); };
			a.appendChild(img);
			if (it.v) a.appendChild(el('span', 'gpag-play', ICON.play));
			a.addEventListener('click', function (e) {
				if (e.ctrlKey || e.metaKey || e.shiftKey || e.button === 1) return;
				e.preventDefault();
				Lightbox.open(self, idx);
			});
			self.tiles.push(a);
			frag.appendChild(a);
		});
		this.grid.appendChild(frag);

		this.next = page.next;
		if (page.next === null || page.next === undefined) this.done = true;

		if (this.countEl) {
			var n = this.total || this.items.length;
			this.countEl.textContent = fmt(n) + ' item';
		}

		this.layout();
		this.listeners.forEach(function (fn) { fn(); });
	};

	/* Layout justified seperti Google Photos: tiap baris tingginya disesuaikan
	   agar foto-foto memenuhi lebar penuh, rasio asli dipertahankan. */
	Gallery.prototype.layout = function () {
		var W = this.grid.clientWidth;
		if (!W) return;
		this.lastWidth = W;

		var gap = this.cfg.gap;
		var target = this.cfg.rowHeight;
		if (W < 480) target = Math.round(target * 0.55);
		else if (W < 800) target = Math.round(target * 0.75);
		var maxH = target * 1.6;
		var dpr = Math.min(window.devicePixelRatio || 1, 2.5);

		var items = this.items, tiles = this.tiles;
		var y = 0, row = [], sumAR = 0;

		function place(rowIdx, h, stretch) {
			var x = 0;
			for (var k = 0; k < rowIdx.length; k++) {
				var i = rowIdx[k], it = items[i];
				var ar = it.w / it.h;
				var w = (stretch && k === rowIdx.length - 1) ? (W - x) : Math.round(h * ar);
				var t = tiles[i];
				t.style.transform = 'translate(' + x + 'px,' + y + 'px)';
				t.style.width = w + 'px';
				t.style.height = Math.round(h) + 'px';

				// Pilih ukuran gambar (dibulatkan agar tidak reload terus saat resize).
				var needH = Math.ceil((h * dpr) / 100) * 100;
				var img = t.firstChild;
				if (!img._h || needH > img._h) {
					img._h = needH;
					img.src = sizeUrl(it.u, needH * ar, needH);
				}
				x += w + gap;
			}
			y += Math.round(h) + gap;
		}

		for (var i = 0; i < items.length; i++) {
			var ar = items[i].w / items[i].h;
			if (!isFinite(ar) || ar <= 0) { items[i].w = 4; items[i].h = 3; ar = 4 / 3; }
			row.push(i);
			sumAR += ar;
			var h = (W - gap * (row.length - 1)) / sumAR;
			if (h <= target) {
				place(row, h, true);
				row = []; sumAR = 0;
			}
		}
		if (row.length) {
			var lh = (W - gap * (row.length - 1)) / sumAR;
			// Baris terakhir: kalau album sudah habis jangan di-stretch.
			place(row, Math.min(lh, this.done ? target : maxH), lh <= target);
		}

		this.grid.style.height = Math.max(0, y - gap) + 'px';
	};

	Gallery.prototype.onUpdate = function (fn) { this.listeners.push(fn); };

	/* Muat batch sampai foto ke-n tersedia (untuk link per foto). */
	Gallery.prototype.ensure = function (n) {
		var self = this;
		var tries = 0;
		return new Promise(function (resolve) {
			(function step() {
				if (self.items.length > n || self.done || ++tries > 60) return resolve();
				var p = self.load();
				if (self.loading) p.then(step, resolve); else resolve();
			})();
		});
	};

	/* ================================================================ */
	/* Lightbox (satu untuk semua galeri)                                */
	/* ================================================================ */

	var Lightbox = {
		built: false,
		z: { s: 1, x: 0, y: 0 },

		build: function () {
			var self = this;
			var lb = el('div', 'gpag-lb');
			lb.setAttribute('role', 'dialog');
			lb.setAttribute('aria-modal', 'true');
			lb.setAttribute('aria-label', 'Penampil foto');
			lb.innerHTML =
				'<div class="gpag-lb-top">' +
					'<button type="button" class="gpag-lb-btn gpag-lb-close" aria-label="Tutup" title="Tutup (Esc)">' + ICON.close + '</button>' +
					'<span class="gpag-lb-count"></span>' +
					'<span class="gpag-lb-sp"></span>' +
					'<button type="button" class="gpag-lb-btn gpag-lb-play" aria-label="Slideshow" title="Slideshow (Spasi)">' + ICON.play + '</button>' +
					'<button type="button" class="gpag-lb-btn gpag-lb-zoom" aria-label="Perbesar" title="Perbesar">' + ICON.zoomIn + '</button>' +
					'<button type="button" class="gpag-lb-btn gpag-lb-share-btn" aria-label="Bagikan foto" title="Bagikan foto">' + ICON.share + '</button>' +
					'<a class="gpag-lb-btn gpag-lb-dl" target="_blank" rel="noopener" aria-label="Download" title="Download">' + ICON.download + '</a>' +
					'<a class="gpag-lb-btn gpag-lb-open" target="_blank" rel="noopener nofollow" aria-label="Buka di Google Photos" title="Buka di Google Photos">' + ICON.open + '</a>' +
				'</div>' +
				'<div class="gpag-lb-share" hidden>' +
					'<a class="gpag-sh-wa" target="_blank" rel="noopener">WhatsApp</a>' +
					'<a class="gpag-sh-fb" target="_blank" rel="noopener">Facebook</a>' +
					'<a class="gpag-sh-x" target="_blank" rel="noopener">X / Twitter</a>' +
					'<button type="button" class="gpag-sh-copy">Salin link</button>' +
				'</div>' +
				'<div class="gpag-lb-stage"></div>' +
				'<div class="gpag-lb-toast" aria-live="polite"></div>' +
				'<div class="gpag-lb-progress"><span></span></div>' +
				'<button type="button" class="gpag-lb-nav gpag-lb-prev" aria-label="Sebelumnya">' + ICON.prev + '</button>' +
				'<button type="button" class="gpag-lb-nav gpag-lb-next" aria-label="Berikutnya">' + ICON.next + '</button>';
			document.body.appendChild(lb);

			this.lb = lb;
			this.stage = lb.querySelector('.gpag-lb-stage');
			this.countEl = lb.querySelector('.gpag-lb-count');
			this.dl = lb.querySelector('.gpag-lb-dl');
			this.openLink = lb.querySelector('.gpag-lb-open');
			this.prevBtn = lb.querySelector('.gpag-lb-prev');
			this.nextBtn = lb.querySelector('.gpag-lb-next');
			this.playBtn = lb.querySelector('.gpag-lb-play');
			this.zoomBtn = lb.querySelector('.gpag-lb-zoom');
			this.shareMenu = lb.querySelector('.gpag-lb-share');
			this.toastEl = lb.querySelector('.gpag-lb-toast');
			this.progress = lb.querySelector('.gpag-lb-progress span');

			lb.querySelector('.gpag-lb-close').onclick = function () { self.close(); };
			this.prevBtn.onclick = function () { self.go(-1); };
			this.nextBtn.onclick = function () { self.go(1); };
			this.playBtn.onclick = function () { self.toggleSlideshow(); };
			this.zoomBtn.onclick = function () {
				if (self.z.s > 1) self.resetZoom(true);
				else { var r = self.stage.getBoundingClientRect(); self.zoomAt(2.5, r.left + r.width / 2, r.top + r.height / 2, true); }
			};
			lb.querySelector('.gpag-lb-share-btn').onclick = function (e) { e.stopPropagation(); self.share(); };
			lb.querySelector('.gpag-sh-copy').onclick = function () { self.copyLink(); };
			this.shareMenu.addEventListener('click', function (e) {
				if (e.target.tagName === 'A') self.shareMenu.hidden = true;
			});
			lb.addEventListener('click', function (e) {
				if (!self.shareMenu.hidden && !self.shareMenu.contains(e.target)) self.shareMenu.hidden = true;
			}, true);

			// Klik area hitam di luar foto = tutup (desktop).
			var lastTouch = 0, dragged = false;
			this.stage.addEventListener('click', function (e) {
				if (Date.now() - lastTouch < 700 || dragged) { dragged = false; return; }
				if (self.z.s > 1) return;
				var m = e.target;
				if (m === self.stage) { self.close(); return; }
				if (m.tagName !== 'IMG') return;
				var p = self.painted();
				var r = self.stage.getBoundingClientRect();
				var x0 = r.left + (r.width - p.w) / 2, y0 = r.top + (r.height - p.h) / 2;
				if (e.clientX < x0 || e.clientX > x0 + p.w || e.clientY < y0 || e.clientY > y0 + p.h) self.close();
			});

			document.addEventListener('keydown', function (e) {
				if (!self.isOpen) return;
				if (e.key === 'Escape') { if (!self.shareMenu.hidden) self.shareMenu.hidden = true; else self.close(); }
				else if (e.key === 'ArrowLeft') self.go(-1);
				else if (e.key === 'ArrowRight') self.go(1);
				else if (e.key === ' ' || e.key === 'Spacebar') { e.preventDefault(); self.toggleSlideshow(); }
				else if (e.key === '+' || e.key === '=') self.zoomBy(1.5);
				else if (e.key === '-') self.zoomBy(1 / 1.5);
			});

			window.addEventListener('popstate', function () {
				if (self.isOpen) self.close(true);
			});

			// Desktop: scroll mouse untuk zoom, double-click, drag untuk geser.
			this.stage.addEventListener('wheel', function (e) {
				if (!self.isOpen) return;
				e.preventDefault();
				var ns = self.z.s * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0025));
				self.zoomAt(ns, e.clientX, e.clientY, false);
			}, { passive: false });
			this.stage.addEventListener('dblclick', function (e) {
				if (Date.now() - lastTouch < 700) return;
				if (self.z.s > 1) self.resetZoom(true);
				else self.zoomAt(2.5, e.clientX, e.clientY, true);
			});
			var md = null;
			this.stage.addEventListener('mousedown', function (e) {
				if (self.z.s <= 1 || e.button !== 0) return;
				e.preventDefault();
				md = { x: e.clientX, y: e.clientY, tx: self.z.x, ty: self.z.y };
				lb.classList.add('is-panning');
			});
			window.addEventListener('mousemove', function (e) {
				if (!md) return;
				if (Math.abs(e.clientX - md.x) + Math.abs(e.clientY - md.y) > 4) dragged = true;
				self.z.x = md.tx + e.clientX - md.x;
				self.z.y = md.ty + e.clientY - md.y;
				self.clampZoom(); self.applyZoom(false);
			});
			window.addEventListener('mouseup', function () {
				if (md) { md = null; lb.classList.remove('is-panning'); }
			});

			/* Sentuhan: swipe pindah foto, pinch zoom, geser saat zoom, double-tap, tap = sembunyikan kontrol. */
			var t = { mode: null };
			var lastTap = 0, lastTapX = 0, lastTapY = 0, tapTimer = null;
			function dist(a, b) { return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); }
			function mid(a, b) { return { x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 }; }

			this.stage.addEventListener('touchstart', function (e) {
				lastTouch = Date.now();
				if (e.touches.length === 2) {
					self.stopSlideshow();
					clearTimeout(tapTimer);
					var m0 = mid(e.touches[0], e.touches[1]);
					t = { mode: 'pinch', d0: dist(e.touches[0], e.touches[1]), s0: self.z.s, mx: m0.x, my: m0.y, tx: self.z.x, ty: self.z.y };
					lb.classList.add('is-dragging');
				} else if (e.touches.length === 1) {
					var p = e.touches[0];
					t = { mode: self.z.s > 1 ? 'pan' : 'pending', sx: p.clientX, sy: p.clientY, dx: 0, dy: 0, tx: self.z.x, ty: self.z.y, t0: Date.now() };
					if (t.mode === 'pan') lb.classList.add('is-dragging');
				}
			}, { passive: true });

			this.stage.addEventListener('touchmove', function (e) {
				if (!t.mode) return;
				e.preventDefault();
				lastTouch = Date.now();
				var m = self.media();
				if (t.mode === 'pinch' && e.touches.length >= 2) {
					var r = self.stage.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
					var ns = Math.max(1, Math.min(5, t.s0 * dist(e.touches[0], e.touches[1]) / t.d0));
					var mm = mid(e.touches[0], e.touches[1]);
					var qx = (t.mx - cx - t.tx) / t.s0, qy = (t.my - cy - t.ty) / t.s0;
					self.z.s = ns;
					self.z.x = mm.x - cx - qx * ns;
					self.z.y = mm.y - cy - qy * ns;
					self.clampZoom(); self.applyZoom(false);
					return;
				}
				var p = e.touches[0];
				t.dx = p.clientX - t.sx; t.dy = p.clientY - t.sy;
				if (t.mode === 'pan') {
					self.z.x = t.tx + t.dx; self.z.y = t.ty + t.dy;
					self.clampZoom(); self.applyZoom(false);
					return;
				}
				if (t.mode === 'pending' && (Math.abs(t.dx) > 8 || Math.abs(t.dy) > 8)) {
					t.mode = Math.abs(t.dx) > Math.abs(t.dy) ? 'x' : 'y';
					lb.classList.add('is-dragging');
					self.stopSlideshow();
				}
				if (!m) return;
				if (t.mode === 'x') m.style.transform = 'translateX(' + t.dx + 'px)';
				else if (t.mode === 'y' && t.dy > 0) {
					m.style.transform = 'translateY(' + t.dy + 'px) scale(' + Math.max(0.8, 1 - t.dy / 1500) + ')';
					lb.style.backgroundColor = 'rgba(0,0,0,' + Math.max(0.4, 1 - t.dy / 500) + ')';
				}
			}, { passive: false });

			this.stage.addEventListener('touchend', function (e) {
				lastTouch = Date.now();
				if (!t.mode) return;
				var was = t.mode;
				if (was === 'pinch') {
					if (e.touches.length === 1) {
						// Satu jari tersisa: lanjut geser.
						var p = e.touches[0];
						t = { mode: 'pan', sx: p.clientX, sy: p.clientY, dx: 0, dy: 0, tx: self.z.x, ty: self.z.y };
						return;
					}
					lb.classList.remove('is-dragging');
					if (self.z.s < 1.05) self.resetZoom(true);
					t = { mode: null };
					return;
				}
				lb.classList.remove('is-dragging');
				t.mode = null;
				if (was === 'pan') return;

				var m = self.media();
				var limit = Math.min(90, window.innerWidth * 0.18);
				if (was === 'x' && Math.abs(t.dx) > limit && self.canGo(t.dx < 0 ? 1 : -1)) {
					self.go(t.dx < 0 ? 1 : -1, true);
				} else if (was === 'y' && t.dy > 110) {
					self.close();
				} else if (was === 'pending') {
					// Tap: cek double-tap.
					var now = Date.now();
					if (now - lastTap < 300 && Math.abs(t.sx - lastTapX) < 30 && Math.abs(t.sy - lastTapY) < 30) {
						clearTimeout(tapTimer);
						lastTap = 0;
						if (self.z.s > 1) self.resetZoom(true);
						else self.zoomAt(2.5, t.sx, t.sy, true);
					} else {
						lastTap = now; lastTapX = t.sx; lastTapY = t.sy;
						clearTimeout(tapTimer);
						tapTimer = setTimeout(function () { lb.classList.toggle('is-idle'); }, 300);
					}
				} else if (m) {
					m.classList.add('is-snapping');
					m.style.transform = '';
					lb.style.backgroundColor = '';
					setTimeout(function () { m.classList.remove('is-snapping'); }, 230);
				}
			}, { passive: true });

			// Sembunyikan kontrol saat mouse diam (seperti Google Photos).
			var idle;
			lb.addEventListener('mousemove', function () {
				if (Date.now() - lastTouch < 700) return;
				lb.classList.remove('is-idle');
				clearTimeout(idle);
				idle = setTimeout(function () { if (self.shareMenu.hidden) lb.classList.add('is-idle'); }, 2500);
			});

			this.built = true;
		},

		/* ---------------- buka / tutup / navigasi ---------------- */

		open: function (gallery, index) {
			if (!this.built) this.build();
			var self = this;
			if (this.gallery !== gallery) {
				this.gallery = gallery;
				if (!gallery._lbBound) {
					gallery._lbBound = true;
					gallery.onUpdate(function () {
						if (self.isOpen && self.gallery === gallery) self.updateUi();
					});
				}
			}
			this.isOpen = true;
			this.lb.classList.add('is-open');
			this.lb.classList.remove('is-idle');
			document.documentElement.classList.add('gpag-lock');
			try {
				history.pushState({ gpag: 1 }, '', baseUrl() + hashFor(gallery, index));
				this.pushed = true;
			} catch (e) { this.pushed = false; }
			this.show(index);
		},

		close: function (fromPop) {
			if (!this.isOpen) return;
			this.isOpen = false;
			this.stopSlideshow();
			this.shareMenu.hidden = true;
			this.lb.classList.remove('is-open');
			document.documentElement.classList.remove('gpag-lock');
			this.stage.innerHTML = '';
			if (!fromPop && this.pushed) {
				this.pushed = false;
				try { history.back(); } catch (e) {}
			} else {
				this.pushed = false;
				try { history.replaceState(null, '', baseUrl()); } catch (e) {}
			}
			var tile = this.gallery && this.gallery.tiles[this.index];
			if (tile && tile.scrollIntoView) {
				var r = tile.getBoundingClientRect();
				if (r.top < 0 || r.bottom > window.innerHeight) tile.scrollIntoView({ block: 'center' });
			}
		},

		canGo: function (d) {
			var g = this.gallery, n = this.index + d;
			return n >= 0 && (n < g.items.length || !g.done);
		},

		go: function (d, fromSwipe, auto) {
			if (!auto) this.stopSlideshow();
			var g = this.gallery, n = this.index + d, self = this;
			if (n < 0) return;
			if (n >= g.items.length) {
				if (!g.done) {
					g.load().then(function () { if (n < g.items.length) self.show(n, d, fromSwipe); });
				} else if (auto) {
					this.show(0, 1); // slideshow: ulang dari awal.
				}
				return;
			}
			this.show(n, d, fromSwipe);
		},

		bigSize: function () {
			var dpr = Math.min(window.devicePixelRatio || 1, 2);
			return {
				w: Math.ceil((window.innerWidth * dpr) / 200) * 200,
				h: Math.ceil((window.innerHeight * dpr) / 200) * 200
			};
		},

		media: function () {
			return this.stage.querySelector('.gpag-lb-media:not(.gpag-out-next):not(.gpag-out-prev)');
		},

		show: function (i, dir, fromSwipe) {
			var g = this.gallery, it = g.items[i];
			if (!it) return;
			this.index = i;
			this.z = { s: 1, x: 0, y: 0 };
			this.lb.classList.remove('is-zoomed');
			this.zoomBtn.innerHTML = ICON.zoomIn;
			var s = this.bigSize();
			var timg = g.tiles[i].firstChild;
			var thumb = timg.currentSrc || timg.src || sizeUrl(it.u, 400, 400);
			var stage = this.stage;
			this.lb.style.backgroundColor = '';
			this.shareMenu.hidden = true;

			// Animasi geser: foto lama keluar, foto baru masuk.
			var old = stage.querySelectorAll('.gpag-lb-media');
			for (var k = 0; k < old.length; k++) {
				var o = old[k];
				if (o.tagName === 'VIDEO') { try { o.pause(); } catch (e) {} }
				if (dir) {
					o.style.transition = '';
					if (fromSwipe || o.style.transform.indexOf('scale') > -1) o.style.transform = '';
					o.classList.add(dir > 0 ? 'gpag-out-next' : 'gpag-out-prev');
					(function (n) { setTimeout(function () { if (n.parentNode) n.parentNode.removeChild(n); }, 300); })(o);
				} else {
					o.parentNode.removeChild(o);
				}
			}

			var media;
			if (it.v) {
				media = el('video', 'gpag-lb-media');
				media.controls = true;
				media.autoplay = true;
				media.playsInline = true;
				media.poster = sizeUrl(it.u, s.w, s.h);
				media.src = it.u + '=dv';
			} else {
				media = el('img', 'gpag-lb-media');
				media.alt = '';
				media.draggable = false;
				media.src = thumb; // tampil instan (sudah ter-cache), lalu ganti resolusi tinggi.
				var hi = new Image();
				hi.onload = function () { if (media.parentNode && !media._full) media.src = hi.src; };
				hi.src = sizeUrl(it.u, s.w, s.h);
			}
			if (dir) media.classList.add(dir > 0 ? 'gpag-in-next' : 'gpag-in-prev');
			stage.appendChild(media);

			this.dl.href = it.u + '=d';
			this.openLink.href = g.cfg.url;
			this.updateUi();
			if (this.isOpen && this.pushed) {
				try { history.replaceState({ gpag: 1 }, '', baseUrl() + hashFor(g, i)); } catch (e) {}
			}

			// Preload tetangga.
			[i - 1, i + 1, i + 2].forEach(function (k2) {
				var n = g.items[k2];
				if (n && !n.v) { var p = new Image(); p.src = sizeUrl(n.u, s.w, s.h); }
			});

			// Hampir di ujung -> muat batch berikutnya.
			if (!g.done && i >= g.items.length - 5) g.load();
			if (this.playing) this.scheduleNext();
		},

		updateUi: function () {
			var g = this.gallery;
			var total = g.total || g.items.length;
			this.countEl.textContent = fmt(this.index + 1) + ' / ' + fmt(total);
			this.prevBtn.hidden = this.index <= 0;
			this.nextBtn.hidden = this.index >= total - 1 && g.done;
		},

		/* ---------------- zoom ---------------- */

		painted: function () {
			var r = this.stage.getBoundingClientRect();
			var it = this.gallery.items[this.index] || { w: 4, h: 3 };
			var ar = it.w / it.h;
			if (r.width / r.height > ar) return { w: r.height * ar, h: r.height, W: r.width, H: r.height };
			return { w: r.width, h: r.width / ar, W: r.width, H: r.height };
		},

		clampZoom: function () {
			var p = this.painted(), z = this.z;
			var mx = Math.max(0, (p.w * z.s - p.W) / 2), my = Math.max(0, (p.h * z.s - p.H) / 2);
			z.x = Math.max(-mx, Math.min(mx, z.x));
			z.y = Math.max(-my, Math.min(my, z.y));
		},

		applyZoom: function (animate) {
			var m = this.media();
			if (!m || m.tagName !== 'IMG') return;
			var z = this.z;
			m.style.transition = animate ? 'transform .25s ease' : 'none';
			m.style.transform = z.s > 1.001 ? 'translate(' + z.x + 'px,' + z.y + 'px) scale(' + z.s + ')' : '';
			var zoomed = z.s > 1.001;
			this.lb.classList.toggle('is-zoomed', zoomed);
			this.zoomBtn.innerHTML = zoomed ? ICON.zoomOut : ICON.zoomIn;
			// Saat diperbesar, ganti ke resolusi asli supaya tetap tajam.
			if (zoomed && z.s > 1.4 && !m._full) {
				m._full = true;
				var it = this.gallery.items[this.index];
				var f = Math.min(1, 4096 / Math.max(it.w, it.h));
				var big = new Image();
				big.onload = function () { if (m.parentNode) m.src = big.src; };
				big.src = sizeUrl(it.u, it.w * f, it.h * f);
			}
		},

		zoomAt: function (ns, cx, cy, animate) {
			var m = this.media();
			if (!m || m.tagName !== 'IMG') return;
			this.stopSlideshow();
			ns = Math.max(1, Math.min(5, ns));
			var r = this.stage.getBoundingClientRect();
			var rx = cx - (r.left + r.width / 2), ry = cy - (r.top + r.height / 2);
			var z = this.z;
			var qx = (rx - z.x) / z.s, qy = (ry - z.y) / z.s;
			z.s = ns;
			z.x = rx - qx * ns;
			z.y = ry - qy * ns;
			if (ns <= 1) { z.x = 0; z.y = 0; }
			this.clampZoom();
			this.applyZoom(animate);
		},

		zoomBy: function (f) {
			var r = this.stage.getBoundingClientRect();
			this.zoomAt(this.z.s * f, r.left + r.width / 2, r.top + r.height / 2, true);
		},

		resetZoom: function (animate) {
			this.z = { s: 1, x: 0, y: 0 };
			this.applyZoom(animate);
		},

		/* ---------------- slideshow ---------------- */

		toggleSlideshow: function () {
			if (this.playing) this.stopSlideshow();
			else this.startSlideshow();
		},

		startSlideshow: function () {
			if (this.z.s > 1) this.resetZoom(true);
			this.playing = true;
			this.lb.classList.add('is-playing', 'is-idle');
			this.playBtn.innerHTML = ICON.pause;
			this.playBtn.setAttribute('aria-label', 'Hentikan slideshow');
			this.toast('Slideshow dimulai');
			this.scheduleNext();
		},

		stopSlideshow: function () {
			if (!this.playing) return;
			this.playing = false;
			clearTimeout(this.timer);
			if (this.lb) {
				this.lb.classList.remove('is-playing');
				this.playBtn.innerHTML = ICON.play;
				this.playBtn.setAttribute('aria-label', 'Slideshow');
				this.progress.style.transition = 'none';
				this.progress.style.width = '0';
			}
		},

		scheduleNext: function () {
			var self = this;
			clearTimeout(this.timer);
			var ms = Math.max(2, (this.gallery.cfg.slide || 4)) * 1000;
			var p = this.progress;
			p.style.transition = 'none';
			p.style.width = '0';
			void p.offsetWidth;
			p.style.transition = 'width ' + ms + 'ms linear';
			p.style.width = '100%';
			this.timer = setTimeout(function () {
				if (self.playing && self.isOpen) self.go(1, false, true);
			}, ms);
		},

		/* ---------------- bagikan ---------------- */

		currentLink: function () {
			return location.origin + baseUrl() + hashFor(this.gallery, this.index);
		},

		share: function () {
			var self = this;
			this.stopSlideshow();
			var url = this.currentLink();
			var g = this.gallery;
			var title = (g.cfg.title || g.title || document.title) + ' — foto ' + (this.index + 1);
			if (navigator.share) {
				navigator.share({ title: title, text: title, url: url }).catch(function () {});
				return;
			}
			var enc = encodeURIComponent(url), et = encodeURIComponent(title);
			this.shareMenu.querySelector('.gpag-sh-wa').href = 'https://wa.me/?text=' + et + '%20' + enc;
			this.shareMenu.querySelector('.gpag-sh-fb').href = 'https://www.facebook.com/sharer/sharer.php?u=' + enc;
			this.shareMenu.querySelector('.gpag-sh-x').href = 'https://twitter.com/intent/tweet?text=' + et + '&url=' + enc;
			this.shareMenu.hidden = !this.shareMenu.hidden;
			this.lb.classList.remove('is-idle');
			void self;
		},

		copyLink: function () {
			var self = this, url = this.currentLink();
			this.shareMenu.hidden = true;
			var done = function () { self.toast('Link foto disalin'); };
			if (navigator.clipboard && window.isSecureContext) {
				navigator.clipboard.writeText(url).then(done, function () { fallbackCopy(url); done(); });
			} else { fallbackCopy(url); done(); }
		},

		toast: function (msg) {
			var t = this.toastEl;
			t.textContent = msg;
			t.classList.add('is-show');
			clearTimeout(this._toast);
			this._toast = setTimeout(function () { t.classList.remove('is-show'); }, 1800);
		}
	};

	function fallbackCopy(text) {
		var ta = document.createElement('textarea');
		ta.value = text;
		ta.setAttribute('readonly', '');
		ta.style.position = 'fixed';
		ta.style.opacity = '0';
		document.body.appendChild(ta);
		ta.select();
		try { document.execCommand('copy'); } catch (e) {}
		document.body.removeChild(ta);
	}

	function baseUrl() {
		return location.pathname + location.search;
	}

	/* Link per foto: #foto-12 (galeri pertama) atau #foto-2-12 (galeri kedua, dst). */
	function hashFor(g, i) {
		var gi = instances.indexOf(g);
		return '#foto-' + (gi > 0 ? (gi + 1) + '-' : '') + (i + 1);
	}

	function openFromHash() {
		var m = /^#foto-(?:(\d+)-)?(\d+)$/.exec(location.hash || '');
		if (!m) return;
		var g = instances[(m[1] ? parseInt(m[1], 10) : 1) - 1];
		var n = parseInt(m[2], 10) - 1;
		if (!g || n < 0) return;
		try { history.replaceState(null, '', baseUrl()); } catch (e) {}
		g.ensure(n).then(function () {
			if (n >= g.items.length) return;
			var tile = g.tiles[n];
			if (tile && tile.scrollIntoView) tile.scrollIntoView({ block: 'center' });
			Lightbox.open(g, n);
		});
	}

	function init() {
		var nodes = document.querySelectorAll('.gpag[data-gpag]');
		for (var i = 0; i < nodes.length; i++) {
			if (nodes[i]._gpag) continue;
			try {
				nodes[i]._gpag = new Gallery(nodes[i]);
				instances.push(nodes[i]._gpag);
				ensureCss(nodes[i]);
			} catch (e) { if (window.console) console.error('[GPAG]', e); }
		}
		openFromHash();
	}

	if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
	else init();
})();
