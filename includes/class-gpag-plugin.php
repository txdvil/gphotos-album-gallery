<?php
/**
 * Shortcode, meta box di editor post, auto-tampil di single post, REST API, dan halaman pengaturan.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class GPAG_Plugin {

	const OPT       = 'gpag_options';
	const META_URL  = '_gpag_album_url';
	const META_POS  = '_gpag_position';
	const CHUNK     = 150; // jumlah foto per batch yang dikirim ke browser.

	private static $instance = null;

	public static function instance() {
		if ( null === self::$instance ) {
			self::$instance = new self();
		}
		return self::$instance;
	}

	private function __construct() {
		add_action( 'init', array( $this, 'register_assets' ) );
		add_action( 'wp_enqueue_scripts', array( $this, 'maybe_enqueue_early' ) );
		add_shortcode( 'gphotos_album', array( $this, 'shortcode' ) );
		add_filter( 'the_content', array( $this, 'auto_insert' ), 20 );
		add_action( 'rest_api_init', array( $this, 'register_rest' ) );

		if ( is_admin() ) {
			add_action( 'add_meta_boxes', array( $this, 'add_meta_box' ) );
			add_action( 'save_post', array( $this, 'save_meta' ), 10, 2 );
			add_action( 'admin_menu', array( $this, 'admin_menu' ) );
			add_action( 'admin_init', array( $this, 'register_settings' ) );
			add_action( 'admin_post_gpag_clear_cache', array( $this, 'handle_clear_cache' ) );
			add_filter( 'plugin_action_links_' . plugin_basename( GPAG_FILE ), array( $this, 'action_links' ) );
		}
	}

	/* ------------------------------------------------------------------ *
	 * Options
	 * ------------------------------------------------------------------ */

	public static function defaults() {
		return array(
			'row_height'    => 220,
			'gap'           => 4,
			'cache_minutes' => 360,
			'load_mode'     => 'scroll', // scroll = infinite scroll, all = muat semua otomatis.
			'show_header'   => 1,
			'full_width'    => 0,
			'position'      => 'after',  // posisi default auto-insert.
			'slideshow'     => 4,        // detik per foto saat slideshow.
			'update_repo'   => '',
			'update_token'  => '',
		);
	}

	public static function opt( $key ) {
		$o = wp_parse_args( (array) get_option( self::OPT, array() ), self::defaults() );
		return isset( $o[ $key ] ) ? $o[ $key ] : null;
	}

	public static function cache_ttl() {
		return max( 5, (int) self::opt( 'cache_minutes' ) ) * MINUTE_IN_SECONDS;
	}

	/* ------------------------------------------------------------------ *
	 * Front-end
	 * ------------------------------------------------------------------ */

	public function register_assets() {
		wp_register_style( 'gpag', GPAG_URL . 'assets/gallery.css', array(), GPAG_VER );
		wp_register_script( 'gpag', GPAG_URL . 'assets/gallery.js', array(), GPAG_VER, true );
	}

	private static $css_printed = false;

	/**
	 * Muat CSS di <head> kalau post ini jelas memakai galeri.
	 */
	public function maybe_enqueue_early() {
		if ( ! is_singular() ) {
			return;
		}
		$post = get_queried_object();
		if ( ! $post instanceof WP_Post ) {
			return;
		}
		if ( get_post_meta( $post->ID, self::META_URL, true ) || has_shortcode( (string) $post->post_content, 'gphotos_album' ) ) {
			wp_enqueue_style( 'gpag' );
		}
	}

	/**
	 * Beberapa tema/page builder (mis. Elementor) tidak mencetak CSS yang di-enqueue
	 * setelah <head>. Kalau CSS belum dimuat, cetak <link> langsung di dalam galeri.
	 */
	private function style_tag() {
		if ( self::$css_printed || wp_style_is( 'gpag', 'done' ) ) {
			return '';
		}
		if ( ! did_action( 'wp_head' ) ) {
			wp_enqueue_style( 'gpag' ); // <head> belum dicetak: cara normal.
			return '';
		}
		// <head> sudah lewat: cetak sekarang dan tandai selesai agar tidak dobel di footer.
		self::$css_printed     = true;
		wp_styles()->done[]    = 'gpag';
		return '<link rel="stylesheet" id="gpag-inline-css" href="' . esc_url( add_query_arg( 'ver', GPAG_VER, GPAG_URL . 'assets/gallery.css' ) ) . '" media="all">' . "\n";
	}

	/**
	 * [gphotos_album url="https://photos.app.goo.gl/xxxx" row_height="220" gap="4" load="scroll|all" header="1" full_width="0"]
	 */
	public function shortcode( $atts ) {
		$atts = shortcode_atts(
			array(
				'url'        => '',
				'row_height' => self::opt( 'row_height' ),
				'gap'        => self::opt( 'gap' ),
				'load'       => self::opt( 'load_mode' ),
				'header'     => self::opt( 'show_header' ),
				'full_width' => self::opt( 'full_width' ),
				'title'      => '',
			),
			$atts,
			'gphotos_album'
		);

		$url = GPAG_Fetcher::normalize_url( $atts['url'] );
		if ( ! GPAG_Fetcher::is_valid_url( $url ) ) {
			return current_user_can( 'edit_posts' )
				? '<p class="gpag-error">[GPhotos Album] Link album tidak valid. Gunakan link dari tombol Bagikan Google Photos, misalnya https://photos.app.goo.gl/xxxx</p>'
				: '';
		}

		wp_enqueue_script( 'gpag' );
		$css_tag = $this->style_tag();

		// Kalau sudah ada di cache, sisipkan batch pertama langsung (tanpa request tambahan).
		$initial = null;
		$cached  = GPAG_Fetcher::get_cached_album( $url );
		if ( $cached ) {
			$initial = $this->slice_album( $cached, 0, self::CHUNK );
		}

		$config = array(
			'url'       => $url,
			'rest'      => esc_url_raw( rest_url( 'gpag/v1/album' ) ),
			'initial'   => $initial,
			'rowHeight' => max( 80, min( 600, (int) $atts['row_height'] ) ),
			'gap'       => max( 0, min( 30, (int) $atts['gap'] ) ),
			'load'      => 'all' === $atts['load'] ? 'all' : 'scroll',
			'title'     => sanitize_text_field( $atts['title'] ),
			'slide'     => max( 2, min( 30, (int) self::opt( 'slideshow' ) ) ),
		);

		$classes = 'gpag';
		if ( ! empty( $atts['full_width'] ) && '0' !== (string) $atts['full_width'] ) {
			$classes .= ' gpag--full';
		}
		$show_header = ! empty( $atts['header'] ) && '0' !== (string) $atts['header'];

		ob_start();
		echo $css_tag; // phpcs:ignore WordPress.Security.EscapeOutput -- dibuat dengan esc_url.
		?>
		<div class="<?php echo esc_attr( $classes ); ?>" data-gpag="<?php echo esc_attr( wp_json_encode( $config ) ); ?>">
			<?php if ( $show_header ) : ?>
				<div class="gpag-head">
					<h2 class="gpag-title"><?php echo esc_html( $config['title'] ? $config['title'] : ( $cached ? $cached['title'] : '' ) ); ?></h2>
					<div class="gpag-meta">
						<span class="gpag-count"><?php echo $cached ? esc_html( number_format_i18n( count( $cached['items'] ) ) . ' item' ) : ''; ?></span>
						<a class="gpag-open" href="<?php echo esc_url( $url ); ?>" target="_blank" rel="noopener nofollow">Buka di Google Photos</a>
					</div>
				</div>
			<?php endif; ?>
			<div class="gpag-grid" role="list"></div>
			<div class="gpag-status" aria-live="polite"></div>
			<div class="gpag-sentinel" aria-hidden="true"></div>
			<?php if ( $initial ) : ?>
				<noscript>
					<div class="gpag-noscript">
						<?php foreach ( $initial['items'] as $it ) : ?>
							<img src="<?php echo esc_url( $it['u'] . '=w400-h300-no' ); ?>" alt="" loading="lazy" width="400" height="<?php echo (int) round( 400 * $it['h'] / max( 1, $it['w'] ) ); ?>">
						<?php endforeach; ?>
					</div>
				</noscript>
			<?php endif; ?>
		</div>
		<?php
		return ob_get_clean();
	}

	private function slice_album( $album, $offset, $limit ) {
		$total  = count( $album['items'] );
		$offset = max( 0, (int) $offset );
		$items  = array_slice( $album['items'], $offset, $limit );
		$next   = $offset + count( $items );
		return array(
			'title' => $album['title'],
			'total' => $total,
			'items' => $items,
			'next'  => $next < $total ? $next : null,
		);
	}

	/**
	 * Tampilkan galeri otomatis di single post jika field "Link Album" diisi.
	 */
	public function auto_insert( $content ) {
		if ( ! is_singular() || ! in_the_loop() || ! is_main_query() ) {
			return $content;
		}
		$post_id = get_the_ID();
		$url     = get_post_meta( $post_id, self::META_URL, true );
		if ( ! $url || has_shortcode( $content, 'gphotos_album' ) ) {
			return $content;
		}

		$pos = get_post_meta( $post_id, self::META_POS, true );
		if ( ! $pos || 'default' === $pos ) {
			$pos = self::opt( 'position' );
		}
		if ( 'none' === $pos ) {
			return $content;
		}

		$gallery = do_shortcode( '[gphotos_album url="' . esc_attr( $url ) . '"]' );
		return 'before' === $pos ? $gallery . $content : $content . $gallery;
	}

	/* ------------------------------------------------------------------ *
	 * REST: /wp-json/gpag/v1/album?url=...&offset=0
	 * ------------------------------------------------------------------ */

	public function register_rest() {
		register_rest_route(
			'gpag/v1',
			'/album',
			array(
				'methods'             => 'GET',
				'permission_callback' => '__return_true',
				'callback'            => array( $this, 'rest_album' ),
				'args'                => array(
					'url'    => array(
						'required'          => true,
						'type'              => 'string',
						'validate_callback' => function ( $v ) {
							return GPAG_Fetcher::is_valid_url( $v );
						},
					),
					'offset' => array(
						'type'    => 'integer',
						'default' => 0,
						'minimum' => 0,
					),
				),
			)
		);
	}

	public function rest_album( WP_REST_Request $req ) {
		$album = GPAG_Fetcher::get_album( $req['url'] );
		if ( is_wp_error( $album ) ) {
			return new WP_Error( $album->get_error_code(), $album->get_error_message(), array( 'status' => 502 ) );
		}
		$res = rest_ensure_response( $this->slice_album( $album, (int) $req['offset'], self::CHUNK ) );
		$res->header( 'Cache-Control', 'public, max-age=300' );
		return $res;
	}

	/* ------------------------------------------------------------------ *
	 * Meta box di editor post
	 * ------------------------------------------------------------------ */

	public function add_meta_box() {
		$types = get_post_types( array( 'public' => true ), 'names' );
		unset( $types['attachment'] );
		foreach ( $types as $type ) {
			add_meta_box( 'gpag_box', 'Album Google Photos', array( $this, 'render_meta_box' ), $type, 'side', 'default' );
		}
	}

	public function render_meta_box( $post ) {
		wp_nonce_field( 'gpag_save', 'gpag_nonce' );
		$url = get_post_meta( $post->ID, self::META_URL, true );
		$pos = get_post_meta( $post->ID, self::META_POS, true );
		$pos = $pos ? $pos : 'default';
		?>
		<p>
			<label for="gpag_url"><strong>Link album</strong></label><br>
			<input type="url" id="gpag_url" name="gpag_url" value="<?php echo esc_attr( $url ); ?>" placeholder="https://photos.app.goo.gl/..." style="width:100%">
		</p>
		<p>
			<label for="gpag_pos"><strong>Posisi galeri</strong></label><br>
			<select id="gpag_pos" name="gpag_pos" style="width:100%">
				<option value="default" <?php selected( $pos, 'default' ); ?>>Ikuti pengaturan (<?php echo esc_html( self::opt( 'position' ) ); ?>)</option>
				<option value="after" <?php selected( $pos, 'after' ); ?>>Setelah konten</option>
				<option value="before" <?php selected( $pos, 'before' ); ?>>Sebelum konten</option>
				<option value="none" <?php selected( $pos, 'none' ); ?>>Jangan otomatis (pakai shortcode)</option>
			</select>
		</p>
		<?php if ( $url ) : ?>
			<p><label><input type="checkbox" name="gpag_refresh" value="1"> Ambil ulang foto dari Google saat disimpan</label></p>
		<?php endif; ?>
		<p class="description">Atau sisipkan manual di mana saja: <code>[gphotos_album url="..."]</code></p>
		<?php
	}

	public function save_meta( $post_id, $post ) {
		if ( ! isset( $_POST['gpag_nonce'] ) || ! wp_verify_nonce( sanitize_text_field( wp_unslash( $_POST['gpag_nonce'] ) ), 'gpag_save' ) ) {
			return;
		}
		if ( defined( 'DOING_AUTOSAVE' ) && DOING_AUTOSAVE ) {
			return;
		}
		if ( wp_is_post_revision( $post_id ) || ! current_user_can( 'edit_post', $post_id ) ) {
			return;
		}

		$old = get_post_meta( $post_id, self::META_URL, true );
		$url = isset( $_POST['gpag_url'] ) ? GPAG_Fetcher::normalize_url( wp_unslash( $_POST['gpag_url'] ) ) : ''; // phpcs:ignore WordPress.Security.ValidatedSanitizedInput

		if ( $url && GPAG_Fetcher::is_valid_url( $url ) ) {
			update_post_meta( $post_id, self::META_URL, $url );
		} else {
			delete_post_meta( $post_id, self::META_URL );
		}

		$pos = isset( $_POST['gpag_pos'] ) ? sanitize_key( wp_unslash( $_POST['gpag_pos'] ) ) : 'default';
		if ( in_array( $pos, array( 'default', 'after', 'before', 'none' ), true ) ) {
			update_post_meta( $post_id, self::META_POS, $pos );
		}

		if ( $old && ( ! empty( $_POST['gpag_refresh'] ) || $old !== $url ) ) {
			GPAG_Fetcher::clear_cache( $old );
		}
		if ( $url && ! empty( $_POST['gpag_refresh'] ) ) {
			GPAG_Fetcher::clear_cache( $url );
		}
	}

	/* ------------------------------------------------------------------ *
	 * Halaman pengaturan: Settings > GPhotos Album
	 * ------------------------------------------------------------------ */

	public function action_links( $links ) {
		array_unshift( $links, '<a href="' . esc_url( admin_url( 'options-general.php?page=gpag' ) ) . '">Pengaturan</a>' );
		return $links;
	}

	public function admin_menu() {
		add_options_page( 'GPhotos Album Gallery', 'GPhotos Album', 'manage_options', 'gpag', array( $this, 'render_settings' ) );
	}

	public function register_settings() {
		register_setting(
			'gpag',
			self::OPT,
			array(
				'type'              => 'array',
				'sanitize_callback' => array( $this, 'sanitize_options' ),
				'default'           => self::defaults(),
			)
		);
	}

	public function sanitize_options( $in ) {
		$d   = self::defaults();
		$in  = is_array( $in ) ? $in : array();
		$out = array(
			'row_height'    => isset( $in['row_height'] ) ? max( 80, min( 600, (int) $in['row_height'] ) ) : $d['row_height'],
			'gap'           => isset( $in['gap'] ) ? max( 0, min( 30, (int) $in['gap'] ) ) : $d['gap'],
			'cache_minutes' => isset( $in['cache_minutes'] ) ? max( 5, (int) $in['cache_minutes'] ) : $d['cache_minutes'],
			'load_mode'     => ( isset( $in['load_mode'] ) && 'all' === $in['load_mode'] ) ? 'all' : 'scroll',
			'show_header'   => empty( $in['show_header'] ) ? 0 : 1,
			'full_width'    => empty( $in['full_width'] ) ? 0 : 1,
			'slideshow'     => isset( $in['slideshow'] ) ? max( 2, min( 30, (int) $in['slideshow'] ) ) : $d['slideshow'],
			'position'      => ( isset( $in['position'] ) && in_array( $in['position'], array( 'after', 'before', 'none' ), true ) ) ? $in['position'] : 'after',
		);

		$repo                = isset( $in['update_repo'] ) ? trim( sanitize_text_field( $in['update_repo'] ) ) : '';
		$out['update_repo']  = preg_match( '#^[\w.-]+/[\w.-]+$#', $repo ) ? $repo : '';
		$tok                 = isset( $in['update_token'] ) ? trim( sanitize_text_field( $in['update_token'] ) ) : '';
		$out['update_token'] = preg_match( '/^(ghp_|github_pat_|gho_|ghs_)[A-Za-z0-9_]+$/', $tok ) ? $tok : '';

		// Sumber update berubah -> cek ulang.
		$old = wp_parse_args( (array) get_option( self::OPT, array() ), $d );
		if ( $old['update_repo'] !== $out['update_repo'] || $old['update_token'] !== $out['update_token'] ) {
			delete_transient( GPAG_Updater::CACHE_KEY );
		}
		return $out;
	}

	public function handle_clear_cache() {
		if ( ! current_user_can( 'manage_options' ) ) {
			wp_die( 'Tidak diizinkan.' );
		}
		check_admin_referer( 'gpag_clear_cache' );
		global $wpdb;
		// Hapus cache album & resolve (cadangan 30 hari gpag_b_ sengaja dibiarkan).
		$wpdb->query( "DELETE FROM {$wpdb->options} WHERE option_name LIKE '\_transient\_gpag\_a\_%' OR option_name LIKE '\_transient\_timeout\_gpag\_a\_%' OR option_name LIKE '\_transient\_gpag\_r\_%' OR option_name LIKE '\_transient\_timeout\_gpag\_r\_%'" ); // phpcs:ignore WordPress.DB.DirectDatabaseQuery
		if ( function_exists( 'wp_cache_flush_group' ) && wp_using_ext_object_cache() ) {
			wp_cache_flush_group( 'transient' );
		}
		wp_safe_redirect( admin_url( 'options-general.php?page=gpag&cleared=1' ) );
		exit;
	}

	public function render_settings() {
		$o = wp_parse_args( (array) get_option( self::OPT, array() ), self::defaults() );
		$n = self::OPT;
		?>
		<div class="wrap">
			<h1>GPhotos Album Gallery</h1>
			<?php if ( isset( $_GET['cleared'] ) ) : // phpcs:ignore WordPress.Security.NonceVerification ?>
				<div class="notice notice-success is-dismissible"><p>Cache album dihapus. Foto akan diambil ulang dari Google saat halaman dibuka.</p></div>
			<?php endif; ?>
			<form method="post" action="options.php">
				<?php settings_fields( 'gpag' ); ?>
				<table class="form-table" role="presentation">
					<tr>
						<th scope="row"><label for="gpag_rh">Tinggi baris (px)</label></th>
						<td><input id="gpag_rh" type="number" min="80" max="600" name="<?php echo esc_attr( $n ); ?>[row_height]" value="<?php echo esc_attr( $o['row_height'] ); ?>" class="small-text">
						<p class="description">Target tinggi baris di desktop. Di HP otomatis lebih kecil. Google Photos ± 220–260.</p></td>
					</tr>
					<tr>
						<th scope="row"><label for="gpag_gap">Jarak antar foto (px)</label></th>
						<td><input id="gpag_gap" type="number" min="0" max="30" name="<?php echo esc_attr( $n ); ?>[gap]" value="<?php echo esc_attr( $o['gap'] ); ?>" class="small-text"></td>
					</tr>
					<tr>
						<th scope="row">Cara memuat foto</th>
						<td>
							<label><input type="radio" name="<?php echo esc_attr( $n ); ?>[load_mode]" value="scroll" <?php checked( $o['load_mode'], 'scroll' ); ?>> Infinite scroll (seperti Google Photos, hemat)</label><br>
							<label><input type="radio" name="<?php echo esc_attr( $n ); ?>[load_mode]" value="all" <?php checked( $o['load_mode'], 'all' ); ?>> Muat semua langsung</label>
						</td>
					</tr>
					<tr>
						<th scope="row">Posisi default di single post</th>
						<td>
							<select name="<?php echo esc_attr( $n ); ?>[position]">
								<option value="after" <?php selected( $o['position'], 'after' ); ?>>Setelah konten</option>
								<option value="before" <?php selected( $o['position'], 'before' ); ?>>Sebelum konten</option>
								<option value="none" <?php selected( $o['position'], 'none' ); ?>>Tidak otomatis (shortcode saja)</option>
							</select>
						</td>
					</tr>
					<tr>
						<th scope="row">Tampilan</th>
						<td>
							<label><input type="checkbox" name="<?php echo esc_attr( $n ); ?>[show_header]" value="1" <?php checked( $o['show_header'], 1 ); ?>> Tampilkan judul album &amp; jumlah foto</label><br>
							<label><input type="checkbox" name="<?php echo esc_attr( $n ); ?>[full_width]" value="1" <?php checked( $o['full_width'], 1 ); ?>> Lebar penuh layar (keluar dari kolom konten tema)</label>
						</td>
					</tr>
					<tr>
						<th scope="row"><label for="gpag_slide">Slideshow (detik per foto)</label></th>
						<td><input id="gpag_slide" type="number" min="2" max="30" name="<?php echo esc_attr( $n ); ?>[slideshow]" value="<?php echo esc_attr( $o['slideshow'] ); ?>" class="small-text"></td>
					</tr>
					<tr>
						<th scope="row"><label for="gpag_cache">Cache (menit)</label></th>
						<td><input id="gpag_cache" type="number" min="5" name="<?php echo esc_attr( $n ); ?>[cache_minutes]" value="<?php echo esc_attr( $o['cache_minutes'] ); ?>" class="small-text">
						<p class="description">Berapa lama daftar foto disimpan sebelum diambil ulang dari Google. Foto baru di album muncul setelah cache habis.</p></td>
					</tr>
					<tr>
						<th scope="row">Update plugin</th>
						<td>
							<p>Versi terpasang: <strong><?php echo esc_html( GPAG_VER ); ?></strong> · sumber: <code><?php echo esc_html( GPAG_Updater::source_label() ); ?></code>
							&nbsp; <a class="button button-small" href="<?php echo esc_url( GPAG_Updater::check_url() ); ?>">Cek update sekarang</a></p>
							<?php if ( GPAG_Updater::last_error() ) : ?>
								<p class="description" style="color:#b32d2e">Cek terakhir gagal: <?php echo esc_html( GPAG_Updater::last_error() ); ?></p>
							<?php endif; ?>
							<p>Repo GitHub <input type="text" class="regular-text code" name="<?php echo esc_attr( $n ); ?>[update_repo]" value="<?php echo esc_attr( $o['update_repo'] ); ?>" placeholder="<?php echo esc_attr( GPAG_Updater::DEFAULT_REPO ); ?>"></p>
							<p>Token GitHub <input type="password" class="regular-text code" name="<?php echo esc_attr( $n ); ?>[update_token]" value="<?php echo esc_attr( $o['update_token'] ); ?>" autocomplete="new-password" placeholder="kosongkan untuk repo public"> <span class="description">hanya untuk repo private</span></p>
							<p class="description">Aktifkan <strong>Enable auto-updates</strong> di halaman Plugins supaya versi baru terpasang otomatis.</p>
						</td>
					</tr>
				</table>
				<?php submit_button(); ?>
			</form>

			<hr>
			<h2>Cache</h2>
			<form method="post" action="<?php echo esc_url( admin_url( 'admin-post.php' ) ); ?>">
				<input type="hidden" name="action" value="gpag_clear_cache">
				<?php wp_nonce_field( 'gpag_clear_cache' ); ?>
				<?php submit_button( 'Hapus semua cache album', 'secondary', 'submit', false ); ?>
			</form>

			<?php GPAG_Migrate::render_section(); ?>

			<hr>
			<h2>Cara pakai</h2>
			<ol>
				<li>Di Google Photos, buka album → <em>Bagikan</em> → <em>Buat link</em>, salin linknya.</li>
				<li>Di editor post, isi kotak <strong>Album Google Photos</strong> di sidebar, lalu publish. Galeri otomatis muncul di single post.</li>
				<li>Atau pakai shortcode: <code>[gphotos_album url="https://photos.app.goo.gl/xxxx"]</code><br>
				Opsi: <code>row_height="260" gap="2" load="all" header="0" full_width="1" title="Judul custom"</code></li>
			</ol>
		</div>
		<?php
	}
}
