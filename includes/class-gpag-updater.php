<?php
/**
 * Update dari GitHub Releases.
 * WordPress mengecek rilis terbaru di github.com/txdvil/gphotos-album-gallery lalu
 * menampilkan "Update now" di halaman Plugins seperti plugin biasa.
 * Ada link "Cek update sekarang" di baris plugin untuk mengecek langsung tanpa menunggu.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class GPAG_Updater {

	const SLUG         = 'gphotos-album-gallery';
	const CACHE_KEY    = 'gpag_update_info';
	const ERROR_KEY    = 'gpag_update_error';
	const DEFAULT_REPO = 'txdvil/gphotos-album-gallery';
	const ASSET        = 'gphotos-album-gallery.zip';

	private static $errors         = array();
	private static $last_http      = 0;
	private static $token_rejected = false;

	public static function init() {
		add_filter( 'pre_set_site_transient_update_plugins', array( __CLASS__, 'inject' ) );
		add_filter( 'plugins_api', array( __CLASS__, 'details' ), 20, 3 );
		add_action( 'upgrader_process_complete', array( __CLASS__, 'flush' ), 10, 2 );
		add_filter( 'plugin_row_meta', array( __CLASS__, 'row_meta' ), 10, 2 );
		add_action( 'admin_post_gpag_check_update', array( __CLASS__, 'check_now' ) );
		add_action( 'admin_notices', array( __CLASS__, 'notice' ) );
		add_filter( 'http_request_args', array( __CLASS__, 'auth_download' ), 10, 2 );
	}

	private static function basename() {
		return plugin_basename( GPAG_FILE );
	}

	public static function repo() {
		$r = trim( (string) GPAG_Plugin::opt( 'update_repo' ) );
		return preg_match( '#^[\w.-]+/[\w.-]+$#', $r ) ? $r : self::DEFAULT_REPO;
	}

	private static function token() {
		if ( self::$token_rejected ) {
			return '';
		}
		$t = trim( (string) GPAG_Plugin::opt( 'update_token' ) );
		return preg_match( '/^(ghp_|github_pat_|gho_|ghs_)[A-Za-z0-9_]+$/', $t ) ? $t : '';
	}

	public static function source_label() {
		return 'github.com/' . self::repo() . ' (Releases)';
	}

	public static function last_error() {
		$e = get_transient( self::ERROR_KEY );
		return $e ? $e : '';
	}

	private static function fail( $where, $res ) {
		self::$last_http = is_wp_error( $res ) ? 0 : (int) wp_remote_retrieve_response_code( $res );
		if ( is_wp_error( $res ) ) {
			self::$errors[] = $where . ': ' . $res->get_error_message();
		} else {
			$code = self::$last_http;
			$msg  = $where . ': HTTP ' . $code;
			if ( 403 === $code || 429 === $code ) {
				$msg .= ' (batas akses API GitHub per IP server tercapai)';
			} elseif ( 404 === $code ) {
				$msg .= ' (repo/rilis tidak ditemukan, atau repo private tanpa token)';
			}
			self::$errors[] = $msg;
		}
		return null;
	}

	/** Info rilis terbaru (cache 6 jam; gagal di-cache 30 menit). */
	public static function info( $force = false ) {
		if ( ! $force ) {
			$c = get_transient( self::CACHE_KEY );
			if ( false !== $c ) {
				return $c ? $c : null;
			}
		}

		self::$errors = array();
		$data         = self::from_github();

		if ( ! $data && self::token() && 401 === self::$last_http ) {
			self::$token_rejected = true;
			self::$errors[]       = 'token GitHub ditolak (401), dicoba tanpa token';
			$data                 = self::from_github();
		}
		if ( ! $data && ! self::token() ) {
			$data = self::from_raw(); // cadangan tanpa API (repo public).
		}

		if ( $data ) {
			delete_transient( self::ERROR_KEY );
		} else {
			set_transient( self::ERROR_KEY, implode( ' | ', self::$errors ), DAY_IN_SECONDS );
		}
		set_transient( self::CACHE_KEY, $data ? $data : 0, $data ? 6 * HOUR_IN_SECONDS : 30 * MINUTE_IN_SECONDS );
		return $data;
	}

	private static function from_github() {
		$headers = array(
			'Accept'     => 'application/vnd.github+json',
			'User-Agent' => 'GPhotos-Album-Gallery/' . GPAG_VER,
		);
		if ( self::token() ) {
			$headers['Authorization'] = 'Bearer ' . self::token();
		}
		$res = wp_remote_get(
			'https://api.github.com/repos/' . self::repo() . '/releases/latest',
			array(
				'timeout' => 15,
				'headers' => $headers,
			)
		);
		if ( is_wp_error( $res ) || 200 !== (int) wp_remote_retrieve_response_code( $res ) ) {
			return self::fail( 'API GitHub', $res );
		}
		$r = json_decode( wp_remote_retrieve_body( $res ), true );
		if ( ! is_array( $r ) || empty( $r['tag_name'] ) ) {
			self::$errors[] = 'API GitHub: format rilis tidak dikenali';
			return null;
		}

		$zip = '';
		foreach ( (array) ( isset( $r['assets'] ) ? $r['assets'] : array() ) as $a ) {
			if ( isset( $a['name'] ) && self::ASSET === $a['name'] ) {
				$zip = self::token() ? $a['url'] : $a['browser_download_url'];
				break;
			}
		}
		if ( ! $zip ) {
			self::$errors[] = 'API GitHub: rilis ' . $r['tag_name'] . ' belum berisi ' . self::ASSET;
			return null;
		}

		return array(
			'version'      => ltrim( $r['tag_name'], 'vV' ),
			'download_url' => $zip,
			'homepage'     => isset( $r['html_url'] ) ? $r['html_url'] : 'https://github.com/' . self::repo(),
			'last_updated' => isset( $r['published_at'] ) ? $r['published_at'] : '',
			'requires'     => '5.8',
			'requires_php' => '7.4',
			'sections'     => array(
				'description' => 'Tampilkan semua foto dari link album Google Photos di post WordPress dengan tampilan justified + lightbox seperti Google Photos.',
				'changelog'   => self::md_to_html( (string) ( isset( $r['body'] ) ? $r['body'] : '' ) ),
			),
		);
	}

	/** Cadangan: versi dibaca dari file plugin di branch main, zip dari halaman Release. */
	private static function from_raw() {
		$base = 'https://raw.githubusercontent.com/' . self::repo() . '/main/';
		$res  = wp_remote_get( $base . 'gphotos-album-gallery.php?t=' . time(), array( 'timeout' => 15 ) );
		if ( is_wp_error( $res ) || 200 !== (int) wp_remote_retrieve_response_code( $res ) ) {
			return self::fail( 'raw.githubusercontent.com', $res );
		}
		if ( ! preg_match( '/^\s*\*\s*Version:\s*([0-9.]+)/m', wp_remote_retrieve_body( $res ), $m ) ) {
			self::$errors[] = 'raw: versi tidak terbaca';
			return null;
		}
		$ver       = $m[1];
		$changelog = '';
		$cl        = wp_remote_get( $base . 'CHANGELOG.md?t=' . time(), array( 'timeout' => 10 ) );
		if ( ! is_wp_error( $cl ) && 200 === (int) wp_remote_retrieve_response_code( $cl ) ) {
			$changelog = self::md_to_html( wp_remote_retrieve_body( $cl ) );
		}
		return array(
			'version'      => $ver,
			'download_url' => 'https://github.com/' . self::repo() . '/releases/download/v' . $ver . '/' . self::ASSET,
			'homepage'     => 'https://github.com/' . self::repo() . '/releases',
			'requires'     => '5.8',
			'requires_php' => '7.4',
			'sections'     => array( 'changelog' => $changelog ),
		);
	}

	/** Markdown sederhana → HTML untuk popup "View details". */
	private static function md_to_html( $md ) {
		$out  = '';
		$list = false;
		foreach ( preg_split( '/\r?\n/', esc_html( $md ) ) as $line ) {
			$t = trim( $line );
			if ( preg_match( '/^[-*]\s+(.*)$/', $t, $m ) ) {
				$out .= ( $list ? '' : '<ul>' ) . '<li>' . $m[1] . '</li>';
				$list = true;
				continue;
			}
			if ( $list ) {
				$out .= '</ul>';
				$list = false;
			}
			if ( preg_match( '/^#{1,6}\s+(.*)$/', $t, $m ) ) {
				$out .= '<h4>' . $m[1] . '</h4>';
			} elseif ( '' !== $t ) {
				$out .= '<p>' . $t . '</p>';
			}
		}
		$out .= $list ? '</ul>' : '';
		return preg_replace( '/\*\*(.+?)\*\*/', '<strong>$1</strong>', $out );
	}

	/** Repo private: tambahkan token saat WordPress mengunduh zip lewat API GitHub. */
	public static function auth_download( $args, $url ) {
		if ( self::token() && 0 === strpos( $url, 'https://api.github.com/repos/' . self::repo() . '/releases/assets/' ) ) {
			$args['headers']                  = isset( $args['headers'] ) ? (array) $args['headers'] : array();
			$args['headers']['Authorization'] = 'Bearer ' . self::token();
			$args['headers']['Accept']        = 'application/octet-stream';
		}
		return $args;
	}

	public static function inject( $transient ) {
		if ( ! is_object( $transient ) ) {
			$transient = new stdClass();
		}
		$info = self::info();
		if ( ! $info ) {
			return $transient;
		}
		$item = (object) array(
			'id'           => 'github.com/' . self::repo(),
			'slug'         => self::SLUG,
			'plugin'       => self::basename(),
			'new_version'  => $info['version'],
			'url'          => isset( $info['homepage'] ) ? $info['homepage'] : '',
			'package'      => $info['download_url'],
			'requires'     => isset( $info['requires'] ) ? $info['requires'] : '',
			'requires_php' => isset( $info['requires_php'] ) ? $info['requires_php'] : '',
			'icons'        => array(),
		);
		if ( version_compare( $info['version'], GPAG_VER, '>' ) ) {
			$transient->response[ self::basename() ] = $item;
			unset( $transient->no_update[ self::basename() ] );
		} else {
			// Masuk no_update agar tombol "Enable auto-updates" tetap muncul.
			$transient->no_update[ self::basename() ] = $item;
		}
		return $transient;
	}

	public static function details( $result, $action, $args ) {
		if ( 'plugin_information' !== $action || empty( $args->slug ) || self::SLUG !== $args->slug ) {
			return $result;
		}
		$info = self::info();
		if ( ! $info ) {
			return $result;
		}
		return (object) array(
			'name'          => 'GPhotos Album Gallery',
			'slug'          => self::SLUG,
			'version'       => $info['version'],
			'author'        => '<a href="https://gwigwi.com">GwiGwi</a>',
			'homepage'      => isset( $info['homepage'] ) ? $info['homepage'] : '',
			'requires'      => isset( $info['requires'] ) ? $info['requires'] : '',
			'requires_php'  => isset( $info['requires_php'] ) ? $info['requires_php'] : '',
			'last_updated'  => isset( $info['last_updated'] ) ? $info['last_updated'] : '',
			'download_link' => $info['download_url'],
			'sections'      => (array) ( isset( $info['sections'] ) ? $info['sections'] : array( 'changelog' => '' ) ),
		);
	}

	public static function flush( $upgrader = null, $opts = array() ) {
		delete_transient( self::CACHE_KEY );
	}

	public static function check_url() {
		return wp_nonce_url( admin_url( 'admin-post.php?action=gpag_check_update' ), 'gpag_check_update' );
	}

	public static function row_meta( $links, $file ) {
		if ( self::basename() === $file && current_user_can( 'update_plugins' ) ) {
			$links[] = '<a href="' . esc_url( self::check_url() ) . '"><strong>Cek update sekarang</strong></a>';
		}
		return $links;
	}

	public static function check_now() {
		check_admin_referer( 'gpag_check_update' );
		if ( ! current_user_can( 'update_plugins' ) ) {
			wp_die( 'Tidak diizinkan.' );
		}
		$info = self::info( true );
		delete_site_transient( 'update_plugins' );
		wp_update_plugins();

		if ( ! $info ) {
			$msg  = 'Info rilis tidak bisa dibaca dari ' . self::source_label() . '. Penyebab: ' . ( self::last_error() ? self::last_error() : 'tidak diketahui' );
			$type = 'error';
		} elseif ( version_compare( $info['version'], GPAG_VER, '>' ) ) {
			$msg  = 'Versi baru ' . $info['version'] . ' tersedia (terpasang ' . GPAG_VER . '). Klik "update now" di baris GPhotos Album Gallery.';
			$type = 'warning';
		} else {
			$msg  = 'GPhotos Album Gallery sudah versi terbaru (' . GPAG_VER . ').';
			$type = 'success';
		}
		set_transient( 'gpag_update_notice_' . get_current_user_id(), array( $type, $msg ), 120 );
		wp_safe_redirect( admin_url( 'plugins.php' ) );
		exit;
	}

	public static function notice() {
		$key = 'gpag_update_notice_' . get_current_user_id();
		$n   = get_transient( $key );
		if ( ! is_array( $n ) ) {
			return;
		}
		delete_transient( $key );
		printf(
			'<div class="notice notice-%1$s is-dismissible"><p><strong>GPhotos Album Gallery:</strong> %2$s</p></div>',
			esc_attr( $n[0] ),
			esc_html( $n[1] )
		);
	}
}
