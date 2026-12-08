<?php
/**
 * Migrasi dari plugin galeri Google Photos lain ke [gphotos_album].
 *
 * Didukung:
 *  - [jzsa-album link="..."]                (Janzeman Shared Albums for Google Photos)
 *  - [embed-google-photos-album link="..."]  (Embed Google Photos album easily)
 * Dicari di isi post (editor klasik / Gutenberg) dan data Elementor (_elementor_data).
 * Isi post diubah lewat wp_update_post sehingga WordPress menyimpan revisi (bisa dikembalikan).
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class GPAG_Migrate {

	const TAGS = array( 'jzsa-album', 'embed-google-photos-album' );

	public static function init() {
		// Selama plugin lama tidak aktif, shortcode lamanya ikut ditampilkan dengan galeri ini.
		add_action( 'init', array( __CLASS__, 'register_aliases' ), 99 );
		if ( is_admin() ) {
			add_action( 'admin_post_gpag_migrate', array( __CLASS__, 'handle' ) );
		}
	}

	public static function register_aliases() {
		foreach ( self::TAGS as $tag ) {
			if ( ! shortcode_exists( $tag ) ) {
				add_shortcode(
					$tag,
					function ( $atts ) {
						$atts = (array) $atts;
						$url  = isset( $atts['link'] ) ? $atts['link'] : ( isset( $atts['url'] ) ? $atts['url'] : '' );
						return GPAG_Plugin::instance()->shortcode( array( 'url' => $url ) );
					}
				);
			}
		}
	}

	private static function tag_regex() {
		return '/\[(' . implode( '|', array_map( 'preg_quote', self::TAGS ) ) . ')\b([^\]]*)\](?:\s*\[\/\1\])?/';
	}

	/**
	 * Ganti shortcode lama di sebuah teks. Mengembalikan [teks_baru, jumlah, daftar_link].
	 */
	public static function convert_text( $text ) {
		$count = 0;
		$links = array();
		$new   = preg_replace_callback(
			self::tag_regex(),
			function ( $m ) use ( &$count, &$links ) {
				$atts = shortcode_parse_atts( html_entity_decode( $m[2], ENT_QUOTES ) );
				$atts = is_array( $atts ) ? $atts : array();
				$url  = '';
				foreach ( array( 'link', 'url', 'href' ) as $k ) {
					if ( ! empty( $atts[ $k ] ) ) {
						$url = $atts[ $k ];
						break;
					}
				}
				$url = trim( str_replace( '&amp;', '&', $url ) );
				if ( ! GPAG_Fetcher::is_valid_url( $url ) ) {
					return $m[0]; // link tidak dikenali: biarkan.
				}
				$count++;
				$links[] = $url;
				return '[gphotos_album url="' . str_replace( array( '"', ']', '[' ), array( '%22', '%5D', '%5B' ), $url ) . '"]';
			},
			(string) $text
		);
		return array( $new, $count, $links );
	}

	private static function has_tag( $text ) {
		foreach ( self::TAGS as $tag ) {
			if ( false !== strpos( (string) $text, '[' . $tag ) || false !== strpos( (string) $text, $tag ) ) {
				return true;
			}
		}
		return false;
	}

	private static function walk( &$node, &$count, &$links ) {
		if ( is_string( $node ) ) {
			if ( self::has_tag( $node ) ) {
				list( $node, $c, $l ) = self::convert_text( $node );
				$count += $c;
				$links  = array_merge( $links, $l );
			}
		} elseif ( is_array( $node ) ) {
			foreach ( $node as &$child ) {
				self::walk( $child, $count, $links );
			}
			unset( $child );
		}
	}

	/**
	 * Daftar post yang masih memakai shortcode lama.
	 */
	public static function scan() {
		global $wpdb;
		$ids_c = array();
		$ids_e = array();
		foreach ( self::TAGS as $tag ) {
			$like  = '%' . $wpdb->esc_like( '[' . $tag ) . '%';
			$ids_c = array_merge( $ids_c, $wpdb->get_col( $wpdb->prepare( "SELECT ID FROM {$wpdb->posts} WHERE post_content LIKE %s AND post_status NOT IN ('trash','auto-draft','inherit') AND post_type <> 'revision'", $like ) ) ); // phpcs:ignore WordPress.DB.DirectDatabaseQuery
			$ids_e = array_merge( $ids_e, $wpdb->get_col( $wpdb->prepare( "SELECT pm.post_id FROM {$wpdb->postmeta} pm JOIN {$wpdb->posts} p ON p.ID = pm.post_id WHERE pm.meta_key = '_elementor_data' AND pm.meta_value LIKE %s AND p.post_status NOT IN ('trash','auto-draft','inherit') AND p.post_type <> 'revision'", '%' . $wpdb->esc_like( $tag ) . '%' ) ) ); // phpcs:ignore WordPress.DB.DirectDatabaseQuery
		}

		$rows = array();
		foreach ( array_unique( array_map( 'intval', array_merge( $ids_c, $ids_e ) ) ) as $id ) {
			$p = get_post( $id );
			if ( ! $p ) {
				continue;
			}
			list( , $n1, $l1 ) = self::convert_text( $p->post_content );
			$n2                = 0;
			$l2                = array();
			$el                = get_post_meta( $id, '_elementor_data', true );
			if ( is_string( $el ) && self::has_tag( $el ) ) {
				$data = json_decode( $el, true );
				if ( is_array( $data ) ) {
					self::walk( $data, $n2, $l2 );
				}
			}
			$rows[] = array(
				'id'        => $id,
				'title'     => get_the_title( $id ),
				'type'      => $p->post_type,
				'status'    => $p->post_status,
				'content'   => $n1,
				'elementor' => $n2,
				'links'     => array_values( array_unique( array_merge( $l1, $l2 ) ) ),
			);
		}
		usort(
			$rows,
			function ( $a, $b ) {
				return $b['id'] - $a['id'];
			}
		);
		return $rows;
	}

	/**
	 * Ubah satu post. Mengembalikan jumlah shortcode yang diganti.
	 */
	public static function convert_post( $id ) {
		$total = 0;
		$p     = get_post( $id );
		if ( ! $p ) {
			return 0;
		}

		list( $new, $n ) = self::convert_text( $p->post_content );
		if ( $n > 0 ) {
			wp_update_post(
				wp_slash(
					array(
						'ID'           => $id,
						'post_content' => $new,
					)
				)
			);
			$total += $n;
		}

		$el = get_post_meta( $id, '_elementor_data', true );
		if ( is_string( $el ) && self::has_tag( $el ) ) {
			$data = json_decode( $el, true );
			if ( is_array( $data ) ) {
				$n2    = 0;
				$links = array();
				self::walk( $data, $n2, $links );
				if ( $n2 > 0 ) {
					update_post_meta( $id, '_gpag_elementor_backup', wp_slash( $el ) ); // cadangan.
					update_post_meta( $id, '_elementor_data', wp_slash( wp_json_encode( $data ) ) );
					delete_post_meta( $id, '_elementor_css' );
					$total += $n2;
				}
			}
		}

		if ( $total > 0 ) {
			clean_post_cache( $id );
		}
		return $total;
	}

	public static function handle() {
		if ( ! current_user_can( 'edit_others_posts' ) ) {
			wp_die( 'Tidak diizinkan.' );
		}
		check_admin_referer( 'gpag_migrate' );

		$posts = 0;
		$codes = 0;
		$only  = isset( $_POST['post_id'] ) ? absint( $_POST['post_id'] ) : 0;
		$ids   = $only ? array( $only ) : wp_list_pluck( self::scan(), 'id' );

		foreach ( $ids as $id ) {
			if ( ! current_user_can( 'edit_post', $id ) ) {
				continue;
			}
			$n = self::convert_post( $id );
			if ( $n > 0 ) {
				$posts++;
				$codes += $n;
			}
		}

		if ( $codes && class_exists( '\Elementor\Plugin' ) && isset( \Elementor\Plugin::$instance->files_manager ) ) {
			\Elementor\Plugin::$instance->files_manager->clear_cache();
		}

		wp_safe_redirect(
			add_query_arg(
				array(
					'page'        => 'gpag',
					'gpag_mposts' => $posts,
					'gpag_mcodes' => $codes,
				),
				admin_url( 'options-general.php' )
			) . '#gpag-migrasi'
		);
		exit;
	}

	/**
	 * Bagian "Migrasi" di halaman pengaturan.
	 */
	public static function render_section() {
		$rows = self::scan();
		?>
		<hr>
		<h2 id="gpag-migrasi">Migrasi dari plugin galeri lain</h2>
		<?php if ( isset( $_GET['gpag_mcodes'] ) ) : // phpcs:ignore WordPress.Security.NonceVerification ?>
			<div class="notice notice-success inline"><p>
				Selesai: <strong><?php echo (int) $_GET['gpag_mcodes']; // phpcs:ignore ?></strong> galeri di <strong><?php echo (int) $_GET['gpag_mposts']; // phpcs:ignore ?></strong> post diubah ke <code>[gphotos_album]</code>.
				Isi lama tersimpan sebagai revisi post. Hapus cache halaman (LiteSpeed/WP Rocket, dll.) bila ada.
			</p></div>
		<?php endif; ?>
		<p>Mencari shortcode <code>[jzsa-album link="..."]</code> dan <code>[embed-google-photos-album link="..."]</code> di isi post dan Elementor, lalu menggantinya dengan <code>[gphotos_album url="..."]</code>.
		Opsi tampilan lama (mode, mosaic, width, dll.) dibuang; galeri memakai pengaturan di halaman ini.</p>

		<?php if ( empty( $rows ) ) : ?>
			<p><strong>Tidak ada post yang memakai shortcode lama.</strong> ✔</p>
		<?php else : ?>
			<p>Ditemukan <strong><?php echo count( $rows ); ?></strong> post:</p>
			<table class="widefat striped" style="max-width:1000px">
				<thead><tr><th>Post</th><th>Status</th><th>Lokasi</th><th>Link album</th><th></th></tr></thead>
				<tbody>
				<?php foreach ( $rows as $r ) : ?>
					<tr>
						<td><a href="<?php echo esc_url( get_edit_post_link( $r['id'] ) ); ?>"><?php echo esc_html( $r['title'] ? $r['title'] : '(tanpa judul)' ); ?></a>
							<br><small><?php echo esc_html( $r['type'] . ' #' . $r['id'] ); ?> · <a href="<?php echo esc_url( get_permalink( $r['id'] ) ); ?>" target="_blank">lihat</a></small></td>
						<td><?php echo esc_html( $r['status'] ); ?></td>
						<td><?php echo esc_html( trim( ( $r['content'] ? 'Konten (' . $r['content'] . ') ' : '' ) . ( $r['elementor'] ? 'Elementor (' . $r['elementor'] . ')' : '' ) ) ); ?></td>
						<td style="word-break:break-all;font-size:12px"><?php echo esc_html( implode( "\n", $r['links'] ) ); ?></td>
						<td>
							<form method="post" action="<?php echo esc_url( admin_url( 'admin-post.php' ) ); ?>">
								<input type="hidden" name="action" value="gpag_migrate">
								<input type="hidden" name="post_id" value="<?php echo (int) $r['id']; ?>">
								<?php wp_nonce_field( 'gpag_migrate' ); ?>
								<button class="button button-small">Ubah</button>
							</form>
						</td>
					</tr>
				<?php endforeach; ?>
				</tbody>
			</table>
			<form method="post" action="<?php echo esc_url( admin_url( 'admin-post.php' ) ); ?>" style="margin-top:12px">
				<input type="hidden" name="action" value="gpag_migrate">
				<?php wp_nonce_field( 'gpag_migrate' ); ?>
				<?php submit_button( 'Ubah semua (' . count( $rows ) . ' post)', 'primary', 'submit', false ); ?>
			</form>
		<?php endif; ?>
		<p class="description">Selama plugin lama dinonaktifkan, shortcode lama yang belum diubah juga otomatis tampil dengan galeri ini.</p>
		<?php
	}
}
