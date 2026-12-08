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
		play: '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>'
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
		if (this.loading || this.done) return Promise.resolve();
		var self = this;
		this.loading = true;
		this.setStatus('<span class="gpag-spinner"></span>');

		var u = new URL(this.cfg.rest, window.location.href);
		u.searchParams.set('url', this.cfg.url);
		u.searchParams.set('offset', String(this.next || 0));

		return fetch(u.toString(), { credentials: 'same-origin' })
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
	};

	Gallery.prototype.setStatus = function (html) {
		this.status.innerHTML = html;
	};

	Gallery.prototype.addPage = function (page) {
		var self = this;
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

	/* ================================================================ */
	/* Lightbox (satu untuk semua galeri)                                */
	/* ================================================================ */

	var Lightbox = {
		built: false,

		build: function () {
			var self = this;
			var lb = el('div', 'gpag-lb');
			lb.setAttribute('role', 'dialog');
			lb.setAttribute('aria-modal', 'true');
			lb.setAttribute('aria-label', 'Penampil foto');
			lb.innerHTML =
				'<div class="gpag-lb-top">' +
					'<button type="button" class="gpag-lb-btn gpag-lb-close" aria-label="Tutup">' + ICON.close + '</button>' +
					'<span class="gpag-lb-count"></span>' +
					'<span class="gpag-lb-sp"></span>' +
					'<a class="gpag-lb-btn gpag-lb-dl" target="_blank" rel="noopener" aria-label="Download" title="Download">' + ICON.download + '</a>' +
					'<a class="gpag-lb-btn gpag-lb-open" target="_blank" rel="noopener nofollow" aria-label="Buka di Google Photos" title="Buka di Google Photos">' + ICON.open + '</a>' +
				'</div>' +
				'<div class="gpag-lb-stage"></div>' +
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

			lb.querySelector('.gpag-lb-close').onclick = function () { self.close(); };
			this.prevBtn.onclick = function () { self.go(-1); };
			this.nextBtn.onclick = function () { self.go(1); };
			// Klik area hitam di luar foto = tutup.
			this.stage.addEventListener('click', function (e) {
				var m = e.target;
				if (m === self.stage) { self.close(); return; }
				if (m.tagName !== 'IMG' || !m.naturalWidth) return;
				var r = m.getBoundingClientRect();
				var sc = Math.min(r.width / m.naturalWidth, r.height / m.naturalHeight);
				var w = m.naturalWidth * sc, h = m.naturalHeight * sc;
				var x0 = r.left + (r.width - w) / 2, y0 = r.top + (r.height - h) / 2;
				if (e.clientX < x0 || e.clientX > x0 + w || e.clientY < y0 || e.clientY > y0 + h) self.close();
			});

			document.addEventListener('keydown', function (e) {
				if (!self.isOpen) return;
				if (e.key === 'Escape') self.close();
				else if (e.key === 'ArrowLeft') self.go(-1);
				else if (e.key === 'ArrowRight') self.go(1);
			});

			// Swipe di HP: foto mengikuti jari, lepas untuk pindah.
			var sx = 0, sy = 0, dx = 0, dy = 0, mode = null;
			this.stage.addEventListener('touchstart', function (e) {
				if (e.touches.length !== 1) { mode = null; return; }
				sx = e.touches[0].clientX; sy = e.touches[0].clientY; dx = dy = 0; mode = 'pending';
			}, { passive: true });
			this.stage.addEventListener('touchmove', function (e) {
				if (!mode || e.touches.length !== 1) return;
				dx = e.touches[0].clientX - sx; dy = e.touches[0].clientY - sy;
				if (mode === 'pending' && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) {
					mode = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
					lb.classList.add('is-dragging');
				}
				var m = self.stage.querySelector('.gpag-lb-media:not(.gpag-out-next):not(.gpag-out-prev)');
				if (!m) return;
				if (mode === 'x') m.style.transform = 'translateX(' + dx + 'px)';
				else if (mode === 'y' && dy > 0) {
					m.style.transform = 'translateY(' + dy + 'px) scale(' + Math.max(0.8, 1 - dy / 1500) + ')';
					lb.style.backgroundColor = 'rgba(0,0,0,' + Math.max(0.4, 1 - dy / 500) + ')';
				}
			}, { passive: true });
			this.stage.addEventListener('touchend', function () {
				if (!mode) return;
				var was = mode; mode = null;
				lb.classList.remove('is-dragging');
				var m = self.stage.querySelector('.gpag-lb-media:not(.gpag-out-next):not(.gpag-out-prev)');
				var limit = Math.min(90, window.innerWidth * 0.18);
				if (was === 'x' && Math.abs(dx) > limit && self.canGo(dx < 0 ? 1 : -1)) {
					self.go(dx < 0 ? 1 : -1, true);
				} else if (was === 'y' && dy > 110) {
					self.close();
				} else if (m) {
					m.classList.add('is-snapping');
					m.style.transform = '';
					lb.style.backgroundColor = '';
					setTimeout(function () { m.classList.remove('is-snapping'); }, 230);
				}
			}, { passive: true });

			// Sembunyikan kontrol saat diam (seperti Google Photos).
			var idle;
			lb.addEventListener('mousemove', function () {
				lb.classList.remove('is-idle');
				clearTimeout(idle);
				idle = setTimeout(function () { lb.classList.add('is-idle'); }, 2500);
			});

			this.built = true;
		},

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
			document.documentElement.classList.add('gpag-lock');
			this.show(index);
		},

		close: function () {
			this.isOpen = false;
			this.lb.classList.remove('is-open');
			document.documentElement.classList.remove('gpag-lock');
			this.stage.innerHTML = '';
			var t = this.gallery && this.gallery.tiles[this.index];
			if (t && t.scrollIntoView) {
				var r = t.getBoundingClientRect();
				if (r.top < 0 || r.bottom > window.innerHeight) t.scrollIntoView({ block: 'center' });
			}
		},

		canGo: function (d) {
			var g = this.gallery, n = this.index + d;
			return n >= 0 && (n < g.items.length || !g.done);
		},

		go: function (d, fromSwipe) {
			var g = this.gallery, n = this.index + d, self = this;
			if (n < 0) return;
			if (n >= g.items.length) {
				if (!g.done) {
					g.load().then(function () { if (n < g.items.length) self.show(n, d, fromSwipe); });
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

		show: function (i, dir, fromSwipe) {
			var g = this.gallery, it = g.items[i];
			if (!it) return;
			this.index = i;
			var s = this.bigSize();
			var timg = g.tiles[i].firstChild;
			var thumb = timg.currentSrc || timg.src || sizeUrl(it.u, 400, 400);
			var stage = this.stage;
			this.lb.style.backgroundColor = '';

			// Animasi geser: foto lama keluar, foto baru masuk.
			var old = stage.querySelectorAll('.gpag-lb-media');
			for (var k = 0; k < old.length; k++) {
				var o = old[k];
				if (o.tagName === 'VIDEO') { try { o.pause(); } catch (e) {} }
				if (dir) {
					if (fromSwipe) o.style.transform = '';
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
				hi.onload = function () { if (media.parentNode) media.src = hi.src; };
				hi.src = sizeUrl(it.u, s.w, s.h);
			}
			if (dir) media.classList.add(dir > 0 ? 'gpag-in-next' : 'gpag-in-prev');
			stage.appendChild(media);

			this.dl.href = it.u + '=d';
			this.openLink.href = g.cfg.url;
			this.updateUi();

			// Preload tetangga.
			[i - 1, i + 1, i + 2].forEach(function (k) {
				var n = g.items[k];
				if (n && !n.v) { var p = new Image(); p.src = sizeUrl(n.u, s.w, s.h); }
			});

			// Hampir di ujung -> muat batch berikutnya.
			if (!g.done && i >= g.items.length - 5) g.load();
		},

		updateUi: function () {
			var g = this.gallery;
			var total = g.total || g.items.length;
			this.countEl.textContent = fmt(this.index + 1) + ' / ' + fmt(total);
			this.prevBtn.hidden = this.index <= 0;
			this.nextBtn.hidden = this.index >= total - 1 && g.done;
		}
	};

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
	}

	if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
	else init();
})();
