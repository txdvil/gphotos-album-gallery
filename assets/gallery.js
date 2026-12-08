/* GPhotos Album Gallery — justified grid + lightbox ala Google Photos */
(function () {
	'use strict';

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
			this.stage.addEventListener('click', function (e) {
				if (e.target === self.stage) self.close();
			});

			document.addEventListener('keydown', function (e) {
				if (!self.isOpen) return;
				if (e.key === 'Escape') self.close();
				else if (e.key === 'ArrowLeft') self.go(-1);
				else if (e.key === 'ArrowRight') self.go(1);
			});

			// Swipe di HP.
			var sx = 0, sy = 0, tracking = false;
			this.stage.addEventListener('touchstart', function (e) {
				if (e.touches.length !== 1) { tracking = false; return; }
				tracking = true; sx = e.touches[0].clientX; sy = e.touches[0].clientY;
			}, { passive: true });
			this.stage.addEventListener('touchend', function (e) {
				if (!tracking) return;
				tracking = false;
				var dx = e.changedTouches[0].clientX - sx;
				var dy = e.changedTouches[0].clientY - sy;
				if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) self.go(dx < 0 ? 1 : -1);
				else if (dy > 90 && Math.abs(dy) > Math.abs(dx)) self.close();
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

		go: function (d) {
			var g = this.gallery, n = this.index + d;
			if (n < 0) return;
			if (n >= g.items.length) {
				if (!g.done) {
					var self = this;
					g.load().then(function () { if (n < g.items.length) self.show(n); });
				}
				return;
			}
			this.show(n);
		},

		bigSize: function () {
			var dpr = Math.min(window.devicePixelRatio || 1, 2);
			return {
				w: Math.ceil((window.innerWidth * dpr) / 200) * 200,
				h: Math.ceil((window.innerHeight * dpr) / 200) * 200
			};
		},

		show: function (i) {
			var g = this.gallery, it = g.items[i];
			if (!it) return;
			this.index = i;
			var s = this.bigSize();
			var thumb = g.tiles[i].firstChild.currentSrc || g.tiles[i].firstChild.src;

			this.stage.innerHTML = '';
			if (it.v) {
				var v = el('video', 'gpag-lb-media');
				v.controls = true;
				v.autoplay = true;
				v.playsInline = true;
				v.poster = sizeUrl(it.u, s.w, s.h);
				v.src = it.u + '=dv';
				this.stage.appendChild(v);
			} else {
				var img = el('img', 'gpag-lb-media');
				img.alt = '';
				img.src = thumb; // tampil instan (sudah ter-cache), lalu ganti resolusi tinggi.
				this.stage.appendChild(img);
				var hi = new Image();
				hi.onload = function () { if (img.parentNode) img.src = hi.src; };
				hi.src = sizeUrl(it.u, s.w, s.h);
			}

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
			try { nodes[i]._gpag = new Gallery(nodes[i]); } catch (e) { if (window.console) console.error('[GPAG]', e); }
		}
	}

	if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
	else init();
})();
