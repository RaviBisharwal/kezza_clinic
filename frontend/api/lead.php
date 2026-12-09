<?php
/** Same-origin Google Apps Script lead receipt for Apache hosting. */
header('Content-Type: application/json');
header('Cache-Control: no-store');

function lead_error($status, $error) {
    http_response_code($status);
    echo json_encode(['status' => 'ERROR', 'error' => $error]);
    exit;
}

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    header('Allow: POST');
    lead_error(405, 'METHOD_NOT_ALLOWED');
}

$raw = file_get_contents('php://input', false, null, 0, 20001);
if ($raw === false || strlen($raw) > 20000) lead_error(413, 'INVALID_LEAD_SIZE');
$body = json_decode($raw, true);
if (!is_array($body)) lead_error(400, 'INVALID_LEAD');

function lead_value($body, $keys) {
    foreach ($keys as $key) {
        $value = $body[$key] ?? '';
        if (is_string($value) || is_int($value)) {
            $value = trim((string)$value);
            if ($value !== '') return $value;
        }
    }
    return '';
}

if (lead_value($body, ['kz_hp', 'honeypot']) !== '') {
    echo json_encode(['status' => 'SENT', 'sheetSynced' => true, 'leadId' => 'KEZZA-SPAM']);
    exit;
}

$name = lead_value($body, ['name', 'Name', 'full_name']);
$phone = preg_replace('/\D/', '', lead_value($body, ['whatsapp', 'WhatsApp', 'phone', 'mobile_number']));
$phone = preg_replace('/^(?:91(?=\d{10}$)|0(?=\d{10}$))/', '', $phone);
if (!preg_match('/^.{2,200}$/us', $name) || !preg_match('/^[6-9]\d{9}$/', $phone)) {
    lead_error(400, 'INVALID_LEAD');
}
$source = lead_value($body, ['source', 'Source']);
$pilot = preg_match('/\AJaipur Hair Transplant Callback(?: \((?:Direct|Google Search|Google Organic|Google Business Profile|Social|Referral)\))?\z/', $source);
if (($pilot || array_key_exists('consent', $body)) && !in_array($body['consent'] ?? null, [true, 'true', 1, '1'], true)) {
    lead_error(400, 'CONTACT_CONSENT_REQUIRED');
}

$lead = ['name' => $name, 'whatsapp' => $phone, 'phone' => $phone];
$fields = [
    'leadId' => ['leadId', 'consultationId', 'Lead ID'],
    'age' => ['age', 'Age'],
    'city' => ['city', 'location', 'patientLocation', 'Patient Location', 'patient_city'],
    'clinic' => ['clinic', 'Clinic', 'selectedClinic', 'preferred_clinic'],
    'department' => ['department', 'Department'],
    'category' => ['category', 'Category'],
    'treatment' => ['treatment', 'Treatment', 'service'],
    'specialist' => ['specialist', 'Specialist', 'doctor'],
    'Concern / Duration' => ['Concern / Duration', 'concern / duration', 'Concern/Duration', 'concernDuration', 'concern', 'Concern'],
    'duration' => ['duration', 'Duration'],
    'message' => ['message', 'concernDetails'],
    'preferredDate' => ['preferredDate', 'Preferred Date', 'date'],
    'preferredTime' => ['preferredTime', 'Preferred Time', 'time'],
    'preferredSlot' => ['preferredSlot', 'Preferred Slot'],
    'source' => ['source', 'Source'],
    'status' => ['status', 'Status'],
];
foreach ($fields as $key => $aliases) {
    $value = lead_value($body, $aliases);
    if ($value !== '') $lead[$key] = $value;
}
$lead['date'] = $lead['preferredDate'] ?? '';
$lead['time'] = $lead['preferredTime'] ?? $lead['preferredSlot'] ?? '';
$lead['department'] = $lead['department'] ?? $lead['category'] ?? '';
if (array_key_exists('consent', $body)) $lead['consent'] = true;
if (($lead['status'] ?? '') !== 'Pending') $lead['status'] = 'New';

if (!function_exists('curl_init')) lead_error(503, 'SHEET_PROXY_UNAVAILABLE');
$webhook = getenv('SHEET_WEBHOOK_URL') ?: 'https://script.google.com/macros/s/AKfycbwsWmFO6lLgh_UAAZkQpBstzRQ8335TQ_XP3jGnq3cBsfkFNE6eDewuQDRqho1o1CqiuA/exec';
$request = curl_init($webhook);
curl_setopt_array($request, [
    CURLOPT_POST => true,
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_FOLLOWLOCATION => true,
    CURLOPT_MAXREDIRS => 3,
    CURLOPT_CONNECTTIMEOUT => 5,
    CURLOPT_TIMEOUT => 15,
    CURLOPT_HTTPHEADER => ['Content-Type: application/json'],
    CURLOPT_POSTFIELDS => json_encode($lead),
]);
$response = curl_exec($request);
$upstreamStatus = curl_getinfo($request, CURLINFO_HTTP_CODE);
curl_close($request);
$receipt = is_string($response) ? json_decode($response, true) : null;
$acknowledged = is_array($receipt) && (($receipt['ok'] ?? null) === true
    || (!array_key_exists('ok', $receipt) && ($receipt['status'] ?? '') === 'OK'));
if ($upstreamStatus < 200 || $upstreamStatus >= 300 || !$acknowledged
    || !is_string($receipt['leadId'] ?? null) || !preg_match('/\A[A-Za-z0-9_-]{1,60}\z/', $receipt['leadId'])) {
    error_log('Kezza Sheet webhook did not acknowledge lead capture (HTTP ' . $upstreamStatus . ').');
    lead_error(502, 'SHEET_CAPTURE_UNCONFIRMED');
}

echo json_encode(['status' => 'SENT', 'sheetSynced' => true, 'leadId' => $receipt['leadId']]);
