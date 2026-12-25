<?php
/**
 * Interlink External cPanel Storage Bridge
 * Generated for a single Interlink tenant workspace.
 *
 * Deployment:
 *   1. Upload this file to your cPanel web directory (e.g. public_html/interlink-storage.php).
 *   2. Files are stored OUTSIDE public_html by default (../interlink_storage)
 *      so private chat and EDMS vault files are never directly web-accessible.
 *   3. Keep INTERLINK_STORAGE_SECRET private.
 */

@ini_set('display_errors', '0');
@set_time_limit(120);

define('INTERLINK_STORAGE_SECRET', '__INTERLINK_STORAGE_SECRET__');
define('INTERLINK_STORAGE_ROOT', '__INTERLINK_STORAGE_ROOT__');

function il_json($status, $payload) {
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('X-Content-Type-Options: nosniff');
    echo json_encode($payload);
    exit;
}

function il_get_storage_root() {
    $configured = trim((string)INTERLINK_STORAGE_ROOT);
    if ($configured === '' || $configured === '__DEFAULT__') {
        return dirname(__DIR__) . DIRECTORY_SEPARATOR . 'interlink_storage';
    }
    return rtrim(str_replace(array('/', '\\'), DIRECTORY_SEPARATOR, $configured), DIRECTORY_SEPARATOR);
}

function il_ensure_dir($dirPath) {
    if (!is_dir($dirPath)) {
        if (!@mkdir($dirPath, 0750, true) && !is_dir($dirPath)) {
            il_json(500, array('success' => false, 'message' => 'Failed to create storage directory.'));
        }
    }
    // Defense-in-depth: drop .htaccess inside root in case storage root is placed inside web root
    $root = il_get_storage_root();
    $htaccess = $root . DIRECTORY_SEPARATOR . '.htaccess';
    if (is_dir($root) && !file_exists($htaccess)) {
        @file_put_contents($htaccess, "Order Deny,Allow\nDeny from all\n");
    }
}

function il_sanitize_scope($rawScope) {
    $allowed = array('public', 'chat_private', 'vault');
    $scope = trim((string)$rawScope);
    if (!in_array($scope, $allowed, true)) {
        il_json(400, array('success' => false, 'message' => 'Invalid storage scope.'));
    }
    return $scope;
}

function il_sanitize_key($rawKey) {
    $key = str_replace('\\', '/', trim((string)$rawKey));
    $key = ltrim($key, '/');
    if ($key === '' || strpos($key, "\0") !== false) {
        il_json(400, array('success' => false, 'message' => 'Invalid storage key.'));
    }
    $parts = explode('/', $key);
    $cleanParts = array();
    foreach ($parts as $part) {
        if ($part === '' || $part === '.' || $part === '..') {
            il_json(400, array('success' => false, 'message' => 'Path traversal blocked.'));
        }
        if (!preg_match('/^[a-zA-Z0-9._\-\(\) ]+$/', $part)) {
            il_json(400, array('success' => false, 'message' => 'Unsupported characters in storage key.'));
        }
        $cleanParts[] = $part;
    }
    return implode('/', $cleanParts);
}

function il_verify_signature($action, $scope, $key, $exp, $disp, $filename, $sig) {
    if (!INTERLINK_STORAGE_SECRET || INTERLINK_STORAGE_SECRET === '__INTERLINK_STORAGE_SECRET__') {
        il_json(500, array('success' => false, 'message' => 'Storage bridge secret is not configured.'));
    }
    $expInt = (int)$exp;
    if ($expInt <= 0 || $expInt < time()) {
        il_json(403, array('success' => false, 'message' => 'Signed storage URL has expired.'));
    }
    if (!is_string($sig) || $sig === '') {
        il_json(403, array('success' => false, 'message' => 'Missing storage signature.'));
    }
    $canonical = $action . "\n" . $scope . "\n" . $key . "\n" . $expInt . "\n" . $disp . "\n" . $filename;
    $expected = hash_hmac('sha256', $canonical, INTERLINK_STORAGE_SECRET);
    if (!hash_equals($expected, strtolower(trim($sig)))) {
        il_json(403, array('success' => false, 'message' => 'Invalid storage signature.'));
    }
}

function il_is_blocked_extension($scope, $key) {
    $ext = strtolower(pathinfo($key, PATHINFO_EXTENSION));
    $blocked = array(
        'php', 'phtml', 'php3', 'php4', 'php5', 'php7', 'phar',
        'exe', 'dll', 'bat', 'cmd', 'sh', 'ps1', 'vbs', 'vbe',
        'js', 'jse', 'wsf', 'wsh', 'msi', 'msp', 'scr', 'pif',
        'com', 'jar', 'hta', 'cpl', 'reg', 'sys', 'drv',
        'html', 'htm', 'xhtml', 'svg', 'cgi', 'pl', 'py'
    );
    if ($scope === 'vault' && $ext === 'vault') {
        return false;
    }
    return in_array($ext, $blocked, true);
}

function il_resolve_path($scope, $key) {
    $root = il_get_storage_root();
    return $root . DIRECTORY_SEPARATOR . $scope . DIRECTORY_SEPARATOR . str_replace('/', DIRECTORY_SEPARATOR, $key);
}

function il_guess_mime($path, $overrideMime = '') {
    $override = trim((string)$overrideMime);
    if ($override !== '' && preg_match('/^[a-z0-9.+\-]+\/[a-z0-9.+\-]+$/i', $override)) {
        return $override;
    }
    if (function_exists('finfo_open')) {
        $finfo = @finfo_open(FILEINFO_MIME_TYPE);
        if ($finfo) {
            $detected = @finfo_file($finfo, $path);
            @finfo_close($finfo);
            if ($detected) return $detected;
        }
    }
    $ext = strtolower(pathinfo($path, PATHINFO_EXTENSION));
    $map = array(
        'png' => 'image/png',
        'jpg' => 'image/jpeg',
        'jpeg' => 'image/jpeg',
        'webp' => 'image/webp',
        'gif' => 'image/gif',
        'pdf' => 'application/pdf',
        'txt' => 'text/plain; charset=utf-8',
        'csv' => 'text/csv; charset=utf-8',
        'json' => 'application/json',
        'doc' => 'application/msword',
        'docx' => 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'xls' => 'application/vnd.ms-excel',
        'xlsx' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'ppt' => 'application/vnd.ms-powerpoint',
        'pptx' => 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        'zip' => 'application/zip',
        'mp4' => 'video/mp4',
        'mp3' => 'audio/mpeg'
    );
    return isset($map[$ext]) ? $map[$ext] : 'application/octet-stream';
}

$method = strtoupper(isset($_SERVER['REQUEST_METHOD']) ? $_SERVER['REQUEST_METHOD'] : 'GET');
if ($method === 'OPTIONS') {
    header('Access-Control-Allow-Origin: *');
    header('Access-Control-Allow-Methods: GET, HEAD, OPTIONS');
    header('Access-Control-Allow-Headers: Range, If-None-Match');
    header('Access-Control-Max-Age: 86400');
    http_response_code(204);
    exit;
}
header('Access-Control-Allow-Origin: *');
header('Access-Control-Expose-Headers: Content-Disposition, Content-Length, Content-Range');
function il_param($name, $default = '') {
    if (isset($_POST[$name])) return $_POST[$name];
    if (isset($_GET[$name])) return $_GET[$name];
    return $default;
}

$action = strtolower(trim((string)il_param('action', 'get')));
$rawScope = il_param('scope', '');
$rawKey = il_param('key', '');
$exp = il_param('exp', isset($_SERVER['HTTP_X_IL_EXP']) ? $_SERVER['HTTP_X_IL_EXP'] : '');
$sig = il_param('sig', isset($_SERVER['HTTP_X_IL_SIG']) ? $_SERVER['HTTP_X_IL_SIG'] : '');
$disp = strtolower(trim((string)il_param('disp', '')));
$filename = (string)il_param('filename', '');

if ($action === 'ping') {
    il_verify_signature('ping', '', '', $exp, '', '', $sig);
    $root = il_get_storage_root();
    il_ensure_dir($root);
    $probeFile = $root . DIRECTORY_SEPARATOR . '.probe_' . bin2hex(random_bytes(6));
    $written = @file_put_contents($probeFile, 'interlink-ok');
    if ($written === false) {
        il_json(500, array('success' => false, 'message' => 'Storage directory is not writable by PHP.'));
    }
    @unlink($probeFile);
    il_json(200, array(
        'success' => true,
        'phpVersion' => PHP_VERSION,
        'storageRoot' => $root,
        'writable' => true
    ));
}

$scope = il_sanitize_scope($rawScope);
$key = il_sanitize_key($rawKey);

if ($action === 'put' && ($method === 'PUT' || $method === 'POST')) {
    il_verify_signature('put', $scope, $key, $exp, '', '', $sig);
    if (il_is_blocked_extension($scope, $key)) {
        il_json(400, array('success' => false, 'message' => 'File extension is blocked for security reasons.'));
    }
    $destPath = il_resolve_path($scope, $key);
    il_ensure_dir(dirname($destPath));

    $tmpPath = $destPath . '.tmp_' . bin2hex(random_bytes(6));
    $chunkIndex = isset($_POST['chunk_index']) ? (int)$_POST['chunk_index'] : 0;
    $totalChunks = isset($_POST['total_chunks']) ? (int)$_POST['total_chunks'] : 1;
    $rawUploadId = isset($_POST['upload_id']) ? preg_replace('/[^a-zA-Z0-9_-]/', '', (string)$_POST['upload_id']) : '';

    if (isset($_FILES['file']) && is_array($_FILES['file'])) {
        $errCode = isset($_FILES['file']['error']) ? (int)$_FILES['file']['error'] : UPLOAD_ERR_NO_FILE;
        if ($errCode !== UPLOAD_ERR_OK) {
            il_json(400, array('success' => false, 'message' => 'PHP file upload failed with error code ' . $errCode . '.'));
        }
        $uploadedTmp = $_FILES['file']['tmp_name'];
        $bytes = (int)filesize($uploadedTmp);

        if ($totalChunks > 1) {
            if ($rawUploadId === '' || $chunkIndex < 0 || $chunkIndex >= $totalChunks) {
                il_json(400, array('success' => false, 'message' => 'Invalid chunk metadata.'));
            }
            $partPath = $destPath . '.part_' . $rawUploadId;
            $in = @fopen($uploadedTmp, 'rb');
            $out = @fopen($partPath, $chunkIndex === 0 ? 'wb' : 'ab');
            if (!$in || !$out) {
                if ($in) @fclose($in);
                if ($out) @fclose($out);
                il_json(500, array('success' => false, 'message' => 'Failed opening chunk target on cPanel disk.'));
            }
            while (!feof($in)) {
                $buf = fread($in, 65536);
                if ($buf === false) break;
                if ($buf !== '') fwrite($out, $buf);
            }
            @fclose($in);
            @fclose($out);

            if ($chunkIndex === $totalChunks - 1) {
                $finalSize = filesize($partPath);
                if (!@rename($partPath, $destPath)) {
                    @unlink($partPath);
                    il_json(500, array('success' => false, 'message' => 'Failed finalizing chunked upload.'));
                }
                il_json(201, array('success' => true, 'scope' => $scope, 'key' => $key, 'sizeBytes' => $finalSize));
            }
            il_json(200, array('success' => true, 'chunkIndex' => $chunkIndex, 'receivedBytes' => $bytes));
        }

        $moved = @move_uploaded_file($uploadedTmp, $tmpPath);
        if (!$moved) {
            if (!@copy($uploadedTmp, $tmpPath)) {
                @unlink($tmpPath);
                il_json(500, array('success' => false, 'message' => 'Failed saving uploaded file to cPanel disk.'));
            }
        }
        if (!@rename($tmpPath, $destPath)) {
            @unlink($tmpPath);
            il_json(500, array('success' => false, 'message' => 'Failed finalizing uploaded file.'));
        }
        il_json(201, array('success' => true, 'scope' => $scope, 'key' => $key, 'sizeBytes' => $bytes));
    }

    $in = @fopen('php://input', 'rb');
    $out = @fopen($tmpPath, 'wb');
    if (!$in || !$out) {
        if ($in) @fclose($in);
        if ($out) @fclose($out);
        @unlink($tmpPath);
        il_json(500, array('success' => false, 'message' => 'Failed opening file stream for upload.'));
    }

    $bytes = 0;
    while (!feof($in)) {
        $chunk = fread($in, 65536);
        if ($chunk === false) break;
        if ($chunk !== '') {
            $written = fwrite($out, $chunk);
            if ($written === false) {
                @fclose($in);
                @fclose($out);
                @unlink($tmpPath);
                il_json(500, array('success' => false, 'message' => 'Failed writing uploaded bytes to cPanel disk.'));
            }
            $bytes += $written;
        }
    }
    @fclose($in);
    @fclose($out);

    if (!@rename($tmpPath, $destPath)) {
        @unlink($tmpPath);
        il_json(500, array('success' => false, 'message' => 'Failed finalizing uploaded file.'));
    }

    il_json(201, array('success' => true, 'scope' => $scope, 'key' => $key, 'sizeBytes' => $bytes));
}

if ($action === 'exists' && ($method === 'GET' || $method === 'HEAD')) {
    il_verify_signature('exists', $scope, $key, $exp, '', '', $sig);
    $filePath = il_resolve_path($scope, $key);
    if (!is_file($filePath)) {
        il_json(404, array('success' => false, 'exists' => false));
    }
    il_json(200, array('success' => true, 'exists' => true, 'sizeBytes' => filesize($filePath)));
}

if ($action === 'delete' && ($method === 'DELETE' || $method === 'POST')) {
    il_verify_signature('delete', $scope, $key, $exp, '', '', $sig);
    $filePath = il_resolve_path($scope, $key);
    if (is_file($filePath)) {
        @unlink($filePath);
    }
    il_json(200, array('success' => true, 'deleted' => true));
}

if ($action === 'get' && ($method === 'GET' || $method === 'HEAD')) {
    $safeDisp = ($disp === 'attachment') ? 'attachment' : 'inline';
    il_verify_signature('get', $scope, $key, $exp, $disp, $filename, $sig);

    $filePath = il_resolve_path($scope, $key);
    if (!is_file($filePath)) {
        il_json(404, array('success' => false, 'message' => 'File not found on cPanel storage.'));
    }

    $size = filesize($filePath);
    $mtime = filemtime($filePath);
    $etag = '"' . md5($scope . ':' . $key . ':' . $size . ':' . $mtime) . '"';
    $mime = il_guess_mime($filePath, isset($_GET['mime']) ? $_GET['mime'] : '');

    if (isset($_SERVER['HTTP_IF_NONE_MATCH']) && trim($_SERVER['HTTP_IF_NONE_MATCH']) === $etag) {
        http_response_code(304);
        exit;
    }

    $dlName = $filename !== '' ? $filename : basename($key);
    $dlName = preg_replace('/["\r\n\\\\\/]+/', '_', $dlName);

    header('X-Content-Type-Options: nosniff');
    header('Content-Type: ' . $mime);
    header('Content-Disposition: ' . $safeDisp . '; filename="' . $dlName . '"');
    header('ETag: ' . $etag);
    header('Accept-Ranges: bytes');
    if ($scope === 'public') {
        header('Cache-Control: public, max-age=86400');
    } else {
        header('Cache-Control: private, max-age=300');
    }

    $start = 0;
    $end = $size - 1;
    $statusCode = 200;

    if (isset($_SERVER['HTTP_RANGE']) && preg_match('/bytes=(\d*)-(\d*)/i', $_SERVER['HTTP_RANGE'], $m)) {
        if ($m[1] !== '') $start = (int)$m[1];
        if ($m[2] !== '') $end = min($end, (int)$m[2]);
        if ($start > $end || $start >= $size) {
            http_response_code(416);
            header('Content-Range: bytes */' . $size);
            exit;
        }
        $statusCode = 206;
        header('Content-Range: bytes ' . $start . '-' . $end . '/' . $size);
    }

    $length = max(0, $end - $start + 1);
    http_response_code($statusCode);
    header('Content-Length: ' . $length);

    if ($method === 'HEAD') {
        exit;
    }

    if (ob_get_level()) {
        @ob_end_clean();
    }

    $fp = @fopen($filePath, 'rb');
    if (!$fp) {
        il_json(500, array('success' => false, 'message' => 'Unable to read stored file.'));
    }
    if ($start > 0) {
        fseek($fp, $start);
    }
    $remaining = $length;
    while ($remaining > 0 && !feof($fp)) {
        $readLen = min(65536, $remaining);
        $buf = fread($fp, $readLen);
        if ($buf === false || $buf === '') break;
        echo $buf;
        flush();
        $remaining -= strlen($buf);
    }
    @fclose($fp);
    exit;
}

il_json(400, array('success' => false, 'message' => 'Unsupported storage action or HTTP method.'));
