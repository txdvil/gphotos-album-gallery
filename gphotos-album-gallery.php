<?php
/**
 * Plugin Name:       GPhotos Album Gallery
 * Description:       Tampilkan SEMUA foto dari link album Google Photos (photos.app.goo.gl) di post, dengan tampilan justified + lightbox seperti halaman Google Photos. Tanpa batas 100 foto.
 * Version:           1.1.1
 * Requires at least: 5.8
 * Requires PHP:      7.4
 * Author:            GwiGwi
 * Author URI:        https://gwigwi.com
 * License:           GPL-2.0-or-later
 * Text Domain:       gpag
 * Update URI:        https://github.com/txdvil/gphotos-album-gallery
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

define( 'GPAG_VER', '1.1.1' );
define( 'GPAG_FILE', __FILE__ );
define( 'GPAG_DIR', plugin_dir_path( __FILE__ ) );
define( 'GPAG_URL', plugin_dir_url( __FILE__ ) );

require_once GPAG_DIR . 'includes/class-gpag-fetcher.php';
require_once GPAG_DIR . 'includes/class-gpag-plugin.php';
require_once GPAG_DIR . 'includes/class-gpag-updater.php';
require_once GPAG_DIR . 'includes/class-gpag-migrate.php';

GPAG_Plugin::instance();
GPAG_Updater::init();
GPAG_Migrate::init();
