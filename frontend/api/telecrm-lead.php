<?php
/**
 * TeleCRM proxy for Apache hosting. The token never reaches the browser.
 *
 * Create kezza-secrets.php ONE LEVEL ABOVE the web root (not inside it):
 *
 *   <?php return ['enterprise_id' => '...', 'token' => '...'];
 */
header('Content-Type: application/json');
header('Cache-Control: no-store');

function fail($code, $error) {
    http_response_code($code);
    echo json_encode(['error' => $error]);
    exit;
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') fail(405, 'METHOD_NOT_ALLOWED');

$file = dirname($_SERVER['DOCUMENT_ROOT']) . '/kezza-secrets.php';
$secrets = is_file($file) ? require $file : [];
$eid = $secrets['enterprise_id'] ?? '';
$token = $secrets['token'] ?? '';
if (!$eid || !$token) fail(503, 'CRM_NOT_CONFIGURED');

$raw = file_get_contents('php://input', false, null, 0, 20000);
$body = json_decode($raw, true);
$input = (is_array($body) && isset($body['fields']) && is_array($body['fields'])) ? $body['fields'] : [];

$allowed = ['name', 'phone', 'email', 'city', 'clinic', 'treatment', 'category', 'source', 'preferred_slot', 'lead_id', 'notes'];
$fields = [];
foreach ($allowed as $key) {
    if (!isset($input[$key]) || !is_string($input[$key]) || trim($input[$key]) === '') continue;
    $limit = $key === 'notes' ? 1500 : 200;
    $value = trim($input[$key]);
    $fields[$key] = function_exists('mb_substr') ? mb_substr($value, 0, $limit, 'UTF-8') : substr($value, 0, $limit);
}
if (empty($fields['name']) || !preg_match('/^91[6-9]\d{9}$/', $fields['phone'] ?? '')) fail(400, 'INVALID_LEAD');

$ch = curl_init('https://next-api.telecrm.in/enterprise/' . rawurlencode($eid) . '/autoupdatelead');
curl_setopt_array($ch, [
    CURLOPT_POST => true,
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_TIMEOUT => 8,
    CURLOPT_HTTPHEADER => ['Content-Type: application/json', 'Authorization: Bearer ' . $token],
    CURLOPT_POSTFIELDS => json_encode([
        'fields' => $fields,
        'actions' => [['type' => 'SYSTEM_NOTE', 'fields' => ['note' => $fields['notes'] ?? 'Website lead']]],
    ]),
]);
$response = curl_exec($ch);
$status = curl_getinfo($ch, CURLINFO_HTTP_CODE);
curl_close($ch);
if ($response === false || !$status) fail(502, 'CRM_UNREACHABLE');

http_response_code($status);
echo $response;
