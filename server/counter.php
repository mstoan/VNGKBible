<?php
/*
 * VNGKBible — visit counter, with the region each visitor comes from.
 * Same counting as KT-Congu's site/counter.php, but with its own, separate numbers.
 *
 * The app itself is on GitHub Pages, which cannot run PHP or store counts, so this
 * file lives on the mstoan.isa-geek.net server and the app calls it from there.
 * The address is "visitCounterUrl" in app/js/core/config-default.js.
 *
 *   POST {"action":"hit","tz":"Asia/Ho_Chi_Minh"}  counts one visit
 *   POST {"action":"stats","password":"..."}       returns the numbers; admin password required
 *
 * INSTALL (once, on the server, from the folder that contains this file):
 *   sudo install -d /var/www/html/VNGKBible
 *   sudo install -d -o www-data -g www-data /var/www/html/VNGKBible/data
 *   sudo install -m 644 counter.php /var/www/html/VNGKBible/counter.php
 *
 * ADMIN PASSWORD: data/admin.json.php on the server holds a hash of it, in two lines:
 *   <?php exit; ?>
 *   {"hash":"..."}     made with: php -r 'echo password_hash(readline("Password: "), PASSWORD_DEFAULT);'
 * Never put the password or admin.json.php in the repository, which is public.
 *
 * Counts go to data/views.json.php. Visitors are counted once per day by a salted hash
 * of IP + browser; no IP address is stored. Obvious bots are not counted.
 *
 * Region: worked out once per visitor per day, in this order:
 *   1. a country header set by Cloudflare or Apache mod_geoip / mod_maxminddb, if present;
 *   2. "Local network" for addresses inside your own network (192.168.x.x and the like);
 *   3. a lookup of the visitor's IP at ip-api.com (free, no key; the IP is sent to them,
 *      only the country and province/state come back and are kept);
 *   4. if that fails, the time zone the visitor's browser reports, e.g. "Asia/Ho_Chi_Minh".
 * Set $GEO_LOOKUP = false below to never contact ip-api.com.
 *
 * Requirements: PHP 7.2+, and the web server user must be able to write to data/.
 */
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

$DATA = __DIR__ . '/data/';
$FILE = $DATA . 'views.json.php';
$ADMIN = $DATA . 'admin.json.php';
// First line of both data files: opened in a browser they show nothing, even without .htaccess.
const GUARD = "<?php exit; ?>\n";
$KEEP_DAYS = 400;
$GEO_LOOKUP = true;
// Websites whose visits are counted.
$COUNT_FROM = ['https://mstoan.github.io', 'https://mstoan.isa-geek.net'];
// The app on your own computer (RunLocal.bat, or opened from the disk: 'null') may show the
// numbers after login, but opening it there is not counted.
$SHOW_ON = ['http://localhost:8765', 'http://127.0.0.1:8765', 'null'];

function out($code, $arr) { http_response_code($code); echo json_encode($arr, JSON_UNESCAPED_UNICODE); exit; }

$origin = (string)($_SERVER['HTTP_ORIGIN'] ?? '');
header('Vary: Origin');
if (in_array($origin, array_merge($COUNT_FROM, $SHOW_ON), true)) header('Access-Control-Allow-Origin: ' . $origin);

if ($_SERVER['REQUEST_METHOD'] !== 'POST') out(405, ['ok' => false, 'error' => 'method']);
$req = json_decode(file_get_contents('php://input', false, null, 0, 4096), true);
if (!is_array($req)) out(400, ['ok' => false, 'error' => 'bad_json']);
$action = (string)($req['action'] ?? '');

// Open and lock the counter file (created on first use).
function open_counter($file, $write) {
  $fh = @fopen($file, $write ? 'c+' : 'r');
  if (!$fh) return [null, null];
  flock($fh, $write ? LOCK_EX : LOCK_SH);
  $raw = stream_get_contents($fh);
  if (strpos((string)$raw, GUARD) === 0) $raw = substr($raw, strlen(GUARD));
  $d = json_decode($raw ?: '', true);
  if (!is_array($d)) $d = [];
  $d += ['total' => 0, 'since' => date('Y-m-d'), 'days' => [], 'seen_day' => '', 'seen' => [], 'salt' => bin2hex(random_bytes(16)),
         'regions' => [], 'regions_since' => date('Y-m-d')];
  return [$fh, $d];
}

function is_admin($file, $password) {
  $raw = (string)@file_get_contents($file);
  if (strpos($raw, '<?php') === 0) $raw = substr($raw, (int)strpos($raw, "\n") + 1);
  $hash = json_decode($raw, true)['hash'] ?? '';
  return is_string($hash) && $hash !== '' && password_verify($password, $hash);
}

function read_counter($file) {
  [$fh, $d] = is_file($file) ? open_counter($file, false) : [null, null];
  if ($fh) { flock($fh, LOCK_UN); fclose($fh); }
  return $d;
}

function clean($s, $max = 60) {
  $s = trim((string)preg_replace('/[\x00-\x1f|<>]/u', '', (string)$s));
  return function_exists('mb_substr') ? mb_substr($s, 0, $max) : substr($s, 0, $max);
}

// Region key: "CC|Country|Region". CC is the 2-letter country code, or "LAN" / "TZ" / "".
function region_of($ip, $tz, $lookup) {
  foreach (['HTTP_CF_IPCOUNTRY', 'GEOIP_COUNTRY_CODE', 'MM_COUNTRY_CODE'] as $h) {
    $cc = strtoupper((string)($_SERVER[$h] ?? ''));
    if (preg_match('/^[A-Z]{2}$/', $cc) && $cc !== 'XX' && $cc !== 'T1') {
      $name = clean($_SERVER['GEOIP_COUNTRY_NAME'] ?? $_SERVER['MM_COUNTRY_NAME'] ?? $cc);
      $reg = clean($_SERVER['GEOIP_REGION_NAME'] ?? $_SERVER['MM_REGION_NAME'] ?? '');
      return "$cc|$name|$reg";
    }
  }
  if ($ip !== '' && filter_var($ip, FILTER_VALIDATE_IP) && !filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE))
    return 'LAN|Local network|';
  if ($lookup && $ip !== '') {
    $url = 'http://ip-api.com/json/' . rawurlencode($ip) . '?fields=status,country,countryCode,regionName';
    $raw = false;
    if (function_exists('curl_init')) {
      $c = curl_init($url);
      curl_setopt_array($c, [CURLOPT_RETURNTRANSFER => true, CURLOPT_CONNECTTIMEOUT => 2, CURLOPT_TIMEOUT => 3]);
      $raw = curl_exec($c); curl_close($c);
    } elseif (ini_get('allow_url_fopen')) {
      $raw = @file_get_contents($url, false, stream_context_create(['http' => ['timeout' => 3]]));
    }
    $g = $raw ? json_decode($raw, true) : null;
    if (is_array($g) && ($g['status'] ?? '') === 'success' && preg_match('/^[A-Z]{2}$/', $g['countryCode'] ?? ''))
      return $g['countryCode'] . '|' . clean($g['country'] ?? '') . '|' . clean($g['regionName'] ?? '');
  }
  $tz = clean($tz, 50);
  if (preg_match('#^[A-Za-z_]+(/[A-Za-z0-9_+\-]+)+$#', $tz)) return "TZ|$tz|";
  return '||';
}

function add_region(&$arr, $key, $newVisitor) {
  if (!isset($arr[$key])) $arr[$key] = ['v' => 0, 'u' => 0];
  $arr[$key]['v']++;
  if ($newVisitor) $arr[$key]['u']++;
}

if ($action === 'hit') {
  if (!in_array($origin, $COUNT_FROM, true)) out(200, ['ok' => true, 'counted' => false]);
  $ua = (string)($_SERVER['HTTP_USER_AGENT'] ?? '');
  if ($ua === '' || preg_match('/bot|crawl|spider|slurp|preview|headless|lighthouse|curl|wget|python/i', $ua)) out(200, ['ok' => true, 'counted' => false]);
  $ip = (string)($_SERVER['REMOTE_ADDR'] ?? '');
  $today = date('Y-m-d');

  // Is this a new visitor today? Look before locking, so the slow IP lookup happens
  // outside the lock; checked again below.
  $d = read_counter($FILE);
  $salt = $d['salt'] ?? null;
  $id = $salt ? substr(hash('sha256', $salt . '|' . $today . '|' . $ip . '|' . $ua), 0, 16) : '';
  $known = $d && $d['seen_day'] === $today && isset($d['seen'][$id]) ? $d['seen'][$id] : null;
  $region = is_string($known) ? $known : region_of($ip, $req['tz'] ?? '', $GEO_LOOKUP);

  [$fh, $d] = open_counter($FILE, true);
  if (!$fh) out(500, ['ok' => false, 'error' => 'not_writable', 'hint' => 'Give the web server write permission on the data/ folder.']);

  if ($d['seen_day'] !== $today) { $d['seen_day'] = $today; $d['seen'] = []; }
  if (!isset($d['days'][$today])) $d['days'][$today] = ['v' => 0, 'u' => 0];
  if (!isset($d['days'][$today]['r'])) $d['days'][$today]['r'] = [];

  $id = substr(hash('sha256', $d['salt'] . '|' . $today . '|' . $ip . '|' . $ua), 0, 16);
  $new = !isset($d['seen'][$id]);
  if (!$new && is_string($d['seen'][$id])) $region = $d['seen'][$id];
  $d['days'][$today]['v']++;
  $d['total']++;
  if ($new) $d['days'][$today]['u']++;
  $d['seen'][$id] = $region;
  add_region($d['days'][$today]['r'], $region, $new);
  add_region($d['regions'], $region, $new);

  if (count($d['days']) > $KEEP_DAYS) { ksort($d['days']); $d['days'] = array_slice($d['days'], -$KEEP_DAYS, null, true); }

  ftruncate($fh, 0); rewind($fh);
  fwrite($fh, GUARD . json_encode($d, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE));
  fflush($fh); flock($fh, LOCK_UN); fclose($fh);
  out(200, ['ok' => true, 'counted' => true]);
}

if ($action === 'stats') {
  if (!is_admin($ADMIN, (string)($req['password'] ?? ''))) { sleep(2); out(403, ['ok' => false, 'error' => 'password']); }
  $d = read_counter($FILE);
  if (!$d) out(200, ['ok' => true, 'total' => 0, 'since' => null, 'days' => [], 'today' => date('Y-m-d'), 'regions' => [], 'regions_since' => null]);

  ksort($d['days']);
  out(200, ['ok' => true, 'total' => $d['total'], 'since' => $d['since'], 'today' => date('Y-m-d'), 'days' => $d['days'],
            'regions' => $d['regions'], 'regions_since' => $d['regions_since']]);
}

out(400, ['ok' => false, 'error' => 'action']);
