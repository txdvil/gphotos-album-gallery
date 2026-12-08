<?php
/**
 * Mengambil isi album Google Photos yang dibagikan lewat link.
 *
 * Cara kerja:
 * 1. Link pendek (photos.app.goo.gl/...) di-follow redirect-nya sampai dapat
 *    https://photos.google.com/share/<ALBUM_ID>?key=<KEY>
 * 2. Isi album diambil lewat endpoint internal Google Photos (batchexecute, RPC "snAcKc").
 *    Setiap respons memberi satu halaman foto + token halaman berikutnya.
 *    Kita ulang terus sampai token habis -> SEMUA foto terambil (bukan hanya 100 pertama).
 * 3. Hasil disimpan di transient (cache) + salinan cadangan 30 hari,
 *    jadi kalau Google sedang gagal, galeri tetap tampil dari cadangan.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class GPAG_Fetcher {

	const RPC       = 'snAcKc';
	const ENDPOINT  = 'https://photos.google.com/_/PhotosUi/data/batchexecute';
	const UA        = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
	const MAX_PAGES = 200; // pengaman, ~ puluhan ribu foto.

	/**
	 * Hanya izinkan link album Google Photos (mencegah plugin dipakai sebagai proxy ke situs lain).
	 */
	public static function is_valid_url( $url ) {
		$p = wp_parse_url( trim( (string) $url ) );
		if ( ! $p || empty( $p['host'] ) ) {
			return false;
		}
		$scheme = strtolower( isset( $p['scheme'] ) ? $p['scheme'] : '' );
		if ( 'https' !== $scheme && 'http' !== $scheme ) {
			return false;
		}
		$host = strtolower( $p['host'] );
		$path = isset( $p['path'] ) ? $p['path'] : '';

		if ( 'photos.app.goo.gl' === $host ) {
			return strlen( $path ) > 1;
		}
		if ( 'goo.gl' === $host && 0 === strpos( $path, '/photos/' ) ) {
			return true;
		}
		if ( 'photos.google.com' === $host && preg_match( '#^/(u/\d+/)?share/[A-Za-z0-9_-]+#', $path ) ) {
			return true;
		}
		return false;
	}

	public static function normalize_url( $url ) {
		return esc_url_raw( trim( (string) $url ) );
	}

	private static function cache_key( $url ) {
		return 'gpag_a_' . md5( self::normalize_url( $url ) );
	}

	private static function backup_key( $url ) {
		return 'gpag_b_' . md5( self::normalize_url( $url ) );
	}

	/**
	 * Album dari cache saja (tanpa request ke Google). Null kalau belum ada.
	 */
	public static function get_cached_album( $url ) {
		$c = get_transient( self::cache_key( $url ) );
		return is_array( $c ) ? $c : null;
	}

	public static function clear_cache( $url ) {
		delete_transient( self::cache_key( $url ) );
		delete_transient( 'gpag_r_' . md5( self::normalize_url( $url ) ) );
	}

	/**
	 * Ambil album lengkap (pakai cache kalau ada).
	 *
	 * @return array|WP_Error ['title'=>string,'url'=>string,'items'=>array,'fetched'=>int]
	 */
	public static function get_album( $url, $force = false ) {
		$url = self::normalize_url( $url );
		if ( ! self::is_valid_url( $url ) ) {
			return new WP_Error( 'gpag_invalid', 'Link album Google Photos tidak valid.' );
		}

		if ( ! $force ) {
			$cached = self::get_cached_album( $url );
			if ( $cached ) {
				return $cached;
			}
		}

		$album = self::fetch_album( $url );

		if ( is_wp_error( $album ) ) {
			// Google gagal -> pakai cadangan terakhir kalau ada.
			$backup = get_transient( self::backup_key( $url ) );
			if ( is_array( $backup ) ) {
				// Simpan sebentar supaya tidak membombardir Google tiap page view.
				set_transient( self::cache_key( $url ), $backup, 15 * MINUTE_IN_SECONDS );
				return $backup;
			}
			return $album;
		}

		set_transient( self::cache_key( $url ), $album, GPAG_Plugin::cache_ttl() );
		set_transient( self::backup_key( $url ), $album, 30 * DAY_IN_SECONDS );
		return $album;
	}

	/**
	 * Request ke Google: resolve link lalu ambil semua halaman.
	 */
	private static function fetch_album( $url ) {
		if ( function_exists( 'set_time_limit' ) ) {
			@set_time_limit( 120 ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
		}

		$info = self::resolve( $url );
		if ( is_wp_error( $info ) ) {
			return $info;
		}

		$items = array();
		$seen  = array();
		$title = '';
		$token = null;
		$pages = 0;

		do {
			$page = self::fetch_page( $info['id'], $info['key'], $token );

			if ( is_wp_error( $page ) ) {
				if ( 0 === $pages ) {
					// Fallback: halaman pertama dari HTML (data ds:1).
					$page = self::fetch_first_page_from_html( $info['id'], $info['key'] );
					if ( is_wp_error( $page ) ) {
						return $page;
					}
				} else {
					break; // simpan apa yang sudah didapat.
				}
			}

			if ( '' === $title && ! empty( $page['title'] ) ) {
				$title = $page['title'];
			}
			foreach ( $page['items'] as $it ) {
				if ( isset( $seen[ $it['id'] ] ) ) {
					continue;
				}
				$seen[ $it['id'] ] = true;
				$items[]           = $it;
			}

			$new_token = $page['next'];
			if ( $new_token === $token ) {
				break; // pengaman loop.
			}
			$token = $new_token;
			$pages++;
		} while ( $token && $pages < self::MAX_PAGES );

		if ( empty( $items ) ) {
			return new WP_Error( 'gpag_empty', 'Album kosong atau tidak bisa dibaca. Pastikan link album dibagikan (share link aktif).' );
		}

		return array(
			'title'   => $title,
			'url'     => $url,
			'items'   => $items,
			'fetched' => time(),
		);
	}

	private static function headers( $extra = array() ) {
		return array_merge(
			array(
				'User-Agent'      => self::UA,
				'Accept-Language' => 'en-US,en;q=0.9,id;q=0.8',
			),
			$extra
		);
	}

	/**
	 * Ambil ALBUM_ID dan KEY dari URL photos.google.com/share/...
	 */
	private static function parse_share_url( $url ) {
		$p = wp_parse_url( $url );
		if ( ! $p || empty( $p['host'] ) || 'photos.google.com' !== strtolower( $p['host'] ) ) {
			return null;
		}
		if ( ! preg_match( '#/share/([A-Za-z0-9_-]+)#', isset( $p['path'] ) ? $p['path'] : '', $m ) ) {
			return null;
		}
		$q = array();
		if ( ! empty( $p['query'] ) ) {
			parse_str( $p['query'], $q );
		}
		return array(
			'id'  => $m[1],
			'key' => isset( $q['key'] ) ? (string) $q['key'] : '',
		);
	}

	/**
	 * Follow redirect link pendek -> dapat id & key album.
	 */
	public static function resolve( $url ) {
		$ck     = 'gpag_r_' . md5( $url );
		$cached = get_transient( $ck );
		if ( is_array( $cached ) && ! empty( $cached['id'] ) && ! empty( $cached['key'] ) ) {
			return $cached;
		}

		$current = $url;
		$info    = null;

		for ( $i = 0; $i < 8; $i++ ) {
			$info = self::parse_share_url( $current );
			if ( $info && '' !== $info['key'] ) {
				break;
			}

			$res = wp_remote_get(
				$current,
				array(
					'redirection' => 0,
					'timeout'     => 20,
					'headers'     => self::headers(),
				)
			);
			if ( is_wp_error( $res ) ) {
				return new WP_Error( 'gpag_http', 'Gagal menghubungi Google Photos: ' . $res->get_error_message() );
			}

			$code = (int) wp_remote_retrieve_response_code( $res );
			$loc  = wp_remote_retrieve_header( $res, 'location' );
			if ( is_array( $loc ) ) {
				$loc = end( $loc );
			}

			if ( $code >= 300 && $code < 400 && $loc ) {
				$current = WP_Http::make_absolute_url( $loc, $current );
				continue;
			}

			if ( 200 !== $code ) {
				return new WP_Error( 'gpag_http', 'Google Photos mengembalikan HTTP ' . $code . '. Album mungkin sudah tidak dibagikan.' );
			}

			// Halaman 200 tapi URL belum mengandung key -> cari di HTML.
			$html = wp_remote_retrieve_body( $res );
			if ( preg_match( '#<link[^>]+rel="canonical"[^>]+href="([^"]+)"#i', $html, $m ) ) {
				$info = self::parse_share_url( html_entity_decode( $m[1] ) );
			}
			if ( $info && '' === $info['key'] && preg_match( '#[?&]key=([A-Za-z0-9_-]+)#', $html, $km ) ) {
				$info['key'] = $km[1];
			}
			break;
		}

		if ( ! $info || empty( $info['id'] ) || empty( $info['key'] ) ) {
			return new WP_Error( 'gpag_resolve', 'Tidak bisa membaca ID album dari link. Pastikan link berasal dari tombol "Bagikan" di Google Photos.' );
		}

		set_transient( $ck, $info, 7 * DAY_IN_SECONDS );
		return $info;
	}

	/**
	 * Satu halaman foto via batchexecute.
	 *
	 * @return array|WP_Error ['title'=>string,'items'=>array,'next'=>string|null]
	 */
	private static function fetch_page( $id, $key, $token = null ) {
		$inner = wp_json_encode( array( $id, $token, null, $key ) );
		$freq  = wp_json_encode( array( array( array( self::RPC, $inner, null, 'generic' ) ) ) );

		$res = wp_remote_post(
			self::ENDPOINT . '?' . http_build_query(
				array(
					'rpcids'      => self::RPC,
					'source-path' => '/share/' . $id,
					'hl'          => 'en',
				)
			),
			array(
				'timeout' => 30,
				'headers' => self::headers(
					array(
						'Content-Type' => 'application/x-www-form-urlencoded;charset=UTF-8',
						'Origin'       => 'https://photos.google.com',
						'Referer'      => 'https://photos.google.com/share/' . $id . '?key=' . $key,
					)
				),
				'body'    => array( 'f.req' => $freq ),
			)
		);

		if ( is_wp_error( $res ) ) {
			return $res;
		}
		if ( 200 !== (int) wp_remote_retrieve_response_code( $res ) ) {
			return new WP_Error( 'gpag_rpc', 'batchexecute HTTP ' . wp_remote_retrieve_response_code( $res ) );
		}

		$payload = self::parse_batchexecute( wp_remote_retrieve_body( $res ) );
		if ( ! is_array( $payload ) ) {
			return new WP_Error( 'gpag_rpc', 'Format respons Google Photos tidak dikenali.' );
		}

		return self::parse_payload( $payload );
	}

	/**
	 * Respons batchexecute: ")]}'" lalu JSON (kadang diselingi baris angka panjang chunk).
	 */
	private static function parse_batchexecute( $body ) {
		$body       = preg_replace( "/^\)\]\}'\s*/", '', (string) $body );
		$candidates = array();

		$whole = json_decode( $body, true );
		if ( is_array( $whole ) ) {
			$candidates[] = $whole;
		} else {
			foreach ( preg_split( '/\r?\n/', $body ) as $line ) {
				$line = trim( $line );
				if ( '' !== $line && '[' === $line[0] ) {
					$d = json_decode( $line, true );
					if ( is_array( $d ) ) {
						$candidates[] = $d;
					}
				}
			}
		}

		foreach ( $candidates as $c ) {
			foreach ( $c as $row ) {
				if ( is_array( $row ) && isset( $row[1], $row[2] ) && self::RPC === $row[1] && is_string( $row[2] ) ) {
					$p = json_decode( $row[2], true );
					if ( is_array( $p ) ) {
						return $p;
					}
				}
			}
		}
		return null;
	}

	/**
	 * Struktur data (sama di batchexecute & ds:1):
	 *   [1] = daftar foto: [ id, [url, width, height], timestamp, ..., ]
	 *   [2] = token halaman berikutnya
	 *   [3] = detail album, [3][1] = judul
	 */
	private static function parse_payload( $p ) {
		$items = array();
		$list  = ( isset( $p[1] ) && is_array( $p[1] ) ) ? $p[1] : array();

		foreach ( $list as $e ) {
			if ( ! is_array( $e ) || ! isset( $e[0], $e[1] ) || ! is_string( $e[0] ) || ! is_array( $e[1] ) ) {
				continue;
			}
			$d = $e[1];
			if ( ! isset( $d[0] ) || ! is_string( $d[0] ) || false === strpos( $d[0], 'googleusercontent.com' ) ) {
				continue;
			}
			$w = isset( $d[1] ) ? (int) $d[1] : 0;
			$h = isset( $d[2] ) ? (int) $d[2] : 0;

			$items[] = array(
				'id' => $e[0],
				'u'  => preg_replace( '/=[^\/]*$/', '', $d[0] ), // URL dasar tanpa parameter ukuran.
				'w'  => $w > 0 ? $w : 1000,
				'h'  => $h > 0 ? $h : 750,
				't'  => isset( $e[2] ) && is_numeric( $e[2] ) ? (int) $e[2] : 0,
				'v'  => self::looks_like_video( $e ) ? 1 : 0,
			);
		}

		$title = '';
		if ( isset( $p[3][1] ) && is_string( $p[3][1] ) ) {
			$title = $p[3][1];
		}

		$next = ( isset( $p[2] ) && is_string( $p[2] ) && '' !== $p[2] ) ? $p[2] : null;

		return array(
			'title' => $title,
			'items' => $items,
			'next'  => $next,
		);
	}

	/**
	 * Deteksi video (heuristik): item video membawa metadata durasi dengan kunci "76647426".
	 */
	private static function looks_like_video( $e ) {
		$json = wp_json_encode( $e );
		return is_string( $json ) && false !== strpos( $json, '"76647426"' );
	}

	/**
	 * Cadangan: ambil halaman pertama dari HTML album (AF_initDataCallback key ds:1).
	 */
	private static function fetch_first_page_from_html( $id, $key ) {
		$res = wp_remote_get(
			'https://photos.google.com/share/' . rawurlencode( $id ) . '?key=' . rawurlencode( $key ),
			array(
				'timeout' => 25,
				'headers' => self::headers(),
			)
		);
		if ( is_wp_error( $res ) ) {
			return $res;
		}
		$html = wp_remote_retrieve_body( $res );

		if ( preg_match_all( '#AF_initDataCallback\(\{key:\s*\'(ds:\d+)\'.*?data:(\[.*?\]), sideChannel#s', $html, $mm, PREG_SET_ORDER ) ) {
			// Pilih blok data terbesar yang berisi foto.
			usort(
				$mm,
				function ( $a, $b ) {
					return strlen( $b[2] ) - strlen( $a[2] );
				}
			);
			foreach ( $mm as $m ) {
				$data = json_decode( $m[2], true );
				if ( is_array( $data ) ) {
					$page = self::parse_payload( $data );
					if ( ! empty( $page['items'] ) ) {
						return $page;
					}
				}
			}
		}
		return new WP_Error( 'gpag_parse', 'Tidak bisa membaca data album dari Google Photos.' );
	}
}
