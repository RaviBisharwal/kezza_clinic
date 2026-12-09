/**
 * Kezza Clinic — Google Apps Script Lead Webhook (doPost)
 * Writes to the Leads tab of the clinic workbook.
 * Handles leads from:
 *   1. Contact Us Form ("Contact Us Form")
 *   2. AI Face & Scalp Scanner Modal ("AI Scanner Modal")
 *   3. AI Chatbot Consultant ("AI Chatbot")
 * 
 * Features:
 *   - LockService concurrency protection (prevents race conditions & duplicate IDs)
 *   - Formula injection sanitization (=, +, -, @ prefixed with ')
 *   - Dynamic header-based column mapping (A–P)
 *   - Lead ID generation (KEZZA-<year>-<4 digits>) with collision verification
 *   - IST timestamp (Asia/Kolkata)
 *   - Anti-spam honeypot detection
 *   - Server-side validation
 *   - Column Q+ protection (never touches or overwrites column Q onward)
 */

var LEAD_WORKBOOK_ID = "1irDNf3n2se1R-lQEw3EFCYY2zaL5xD9mhDEgf0VV1gI";
var LEAD_SHEET_NAME = "Leads";
var LEAD_SHEET_WIDTH = 16;
var LEAD_TIME_ZONE = "Asia/Kolkata";
var LEAD_ID_PATTERN = /^KEZZA-[A-Za-z0-9][A-Za-z0-9_-]{0,53}$/;

function getLeadSheet_() {
  var sheet = SpreadsheetApp.openById(LEAD_WORKBOOK_ID).getSheetByName(LEAD_SHEET_NAME);
  if (!sheet) throw new Error("Lead worksheet is missing.");
  return sheet;
}

function getLeadColumns_(headers) {
  var columns = Object.create(null);
  headers.forEach(function(header, index) {
    var name = String(header).trim().toLowerCase().replace(/\s+/g, " ");
    if (name && columns[name] === undefined) columns[name] = index;
  });
  // The existing Leads tab stores its generated reference in column A with a blank A1.
  if (columns["lead id"] === undefined && !String(headers[0]).trim()) columns["lead id"] = 0;
  ["lead id", "date & time", "whatsapp"].forEach(function(name) {
    if (columns[name] === undefined) throw new Error("Missing lead column: " + name);
  });
  return columns;
}

function normalizeLeadPhone_(value) {
  var digits = String(value || "").replace(/\D/g, "");
  if (/^91[6-9]\d{9}$/.test(digits)) digits = digits.slice(2);
  if (/^0[6-9]\d{9}$/.test(digits)) digits = digits.slice(1);
  return /^[6-9]\d{9}$/.test(digits) ? digits : "";
}

function leadResponse_(body) {
  return ContentService.createTextOutput(JSON.stringify(body))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet() {
  try {
    getLeadColumns_(getLeadSheet_().getRange(1, 1, 1, LEAD_SHEET_WIDTH).getValues()[0]);
    return leadResponse_({ status: "OK", message: "Kezza lead worksheet is readable" });
  } catch (err) {
    console.error("Lead worksheet health check failed: " + err.message);
    return leadResponse_({ status: "ERROR", message: "Kezza lead worksheet is unavailable" });
  }
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    // Wait up to 30 seconds for concurrent requests
    lock.waitLock(30000);
  } catch (lockErr) {
    return ContentService.createTextOutput(JSON.stringify({
      ok: false,
      error: "Server is busy processing other leads. Please try again."
    })).setMimeType(ContentService.MimeType.JSON);
  }

  try {
    var rawData = {};
    if (e && e.postData && e.postData.contents) {
      try {
        rawData = JSON.parse(e.postData.contents);
      } catch (jsonErr) {
        rawData = e.parameter || {};
      }
    } else if (e && e.parameter) {
      rawData = e.parameter;
    }

    // 1. Anti-spam Honeypot Check
    var honeypot = (rawData.kz_hp || rawData.honeypot || "").toString().trim();
    if (honeypot !== "") {
      // Silently succeed for bots without writing to sheet
      return ContentService.createTextOutput(JSON.stringify({
        ok: true,
        leadId: "KEZZA-" + new Date().getFullYear() + "-SPAM"
      })).setMimeType(ContentService.MimeType.JSON);
    }

    // 2. Extract & Normalize Core Fields
    var name = (rawData.name || rawData.Name || rawData.full_name || "").toString().trim();
    var rawPhone = (rawData.whatsapp || rawData.WhatsApp || rawData.phone || rawData.mobile_number || "").toString().trim();
    
    var cleanPhone = normalizeLeadPhone_(rawPhone);

    // Server-side validation
    if (!name || name.length < 2) {
      return ContentService.createTextOutput(JSON.stringify({
        ok: false,
        error: "Full name is required."
      })).setMimeType(ContentService.MimeType.JSON);
    }

    if (!cleanPhone) {
      return ContentService.createTextOutput(JSON.stringify({
        ok: false,
        error: "Valid 10-digit Indian WhatsApp number is required."
      })).setMimeType(ContentService.MimeType.JSON);
    }

    // 3. Open Spreadsheet & Sheet
    var sheet = getLeadSheet_();
    var headers = sheet.getRange(1, 1, 1, LEAD_SHEET_WIDTH).getValues()[0];
    var columns = getLeadColumns_(headers);

    // 4. Generate Unique Lead ID (KEZZA-<year>-<4 digits>)
    var now = new Date();
    var year = Utilities.formatDate(now, LEAD_TIME_ZONE, "yyyy");
    var leadId = String(rawData.leadId || rawData.lead_id || rawData.consultationId || "").trim();
    var existingIds = Object.create(null);
    var lastRow = sheet.getLastRow();
    if (lastRow > 1) {
      var storedIds = sheet.getRange(2, columns["lead id"] + 1, lastRow - 1, 1).getValues();
      for (var r = 0; r < storedIds.length; r++) {
        var storedId = String(storedIds[r][0]).trim();
        if (!storedId) continue;
        if (storedId === leadId && normalizeLeadPhone_(sheet.getRange(r + 2, columns.whatsapp + 1).getValue()) === cleanPhone) {
          return leadResponse_({ ok: true, status: "OK", leadId: leadId, duplicate: true });
        }
        existingIds[storedId] = true;
      }
    }

    if (!LEAD_ID_PATTERN.test(leadId) || existingIds[leadId]) {
      var attempts = 0;
      do {
        var randomNum = Math.floor(1000 + Math.random() * 9000);
        leadId = "KEZZA-" + year + "-" + randomNum;
        attempts++;
      } while (existingIds[leadId] && attempts < 100);
      if (existingIds[leadId]) leadId = "KEZZA-" + year + "-" + Utilities.getUuid();
    }

    // 5. Build Formatted Field Values (Columns A–P)
    var timestampIST = Utilities.formatDate(now, LEAD_TIME_ZONE, "dd-MMM-yyyy HH:mm:ss");

    var ageVal = rawData.age || rawData.Age || "";
    if (ageVal !== "") {
      var parsedAge = parseInt(ageVal, 10);
      ageVal = (!isNaN(parsedAge) && parsedAge >= 10 && parsedAge <= 90) ? parsedAge : ageVal;
    }

    var locationVal = (rawData.location || rawData["Patient Location"] || rawData.patientLocation || rawData.city || rawData.patient_city || "").toString().trim();
    var clinicVal   = (rawData.clinic || rawData.Clinic || rawData.selectedClinic || rawData.preferred_clinic || "").toString().trim();
    var deptVal     = (rawData.department || rawData.Department || rawData.category || rawData.Category || "").toString().trim();
    var treatVal    = (rawData.treatment || rawData.Treatment || rawData.service || "").toString().trim();
    var specialist  = (rawData.specialist || rawData.Specialist || rawData.doctor || "").toString().trim();

    // Concern / Duration
    var durationVal = (rawData.duration || rawData.Duration || "").toString().trim();
    var messageVal  = (rawData.message || rawData.concernDetails || "").toString().trim();
    var rawConcern  = (rawData["Concern / Duration"] || rawData.concern || rawData.Concern || "").toString().trim();

    var concernDurationVal = rawConcern;
    if (!concernDurationVal) {
      if (durationVal && messageVal) {
        concernDurationVal = "Duration: " + durationVal + ". " + messageVal;
      } else if (durationVal) {
        concernDurationVal = "Duration: " + durationVal;
      } else if (messageVal) {
        concernDurationVal = messageVal;
      }
    }

    // Preferred Date (dd MMM yyyy, e.g. 26 Sep 2026)
    var prefDate = (rawData.preferredDate || rawData["Preferred Date"] || rawData.date || "").toString().trim();
    if (prefDate && /^\d{4}-\d{2}-\d{2}$/.test(prefDate)) {
      var dateChoice = new Date(prefDate + "T00:00:00+05:30");
      if (!isNaN(dateChoice.getTime())) prefDate = Utilities.formatDate(dateChoice, LEAD_TIME_ZONE, "dd MMM yyyy");
    }

    var prefTime = (rawData.preferredTime || rawData["Preferred Time"] || rawData.time || "").toString().trim();
    if (!prefTime || /^any\s*time$/i.test(prefTime)) {
      prefTime = String(rawData.preferredSlot || rawData["Preferred Slot"] || prefTime || "Any Time").trim();
    }
    var sourceVal = (rawData.source || rawData.Source || "Contact Us Form").toString().trim();
    var statusVal = (rawData.status || rawData.Status || "New").toString().trim();

    // Map Canonical Columns A–P
    var rowDataMap = {
      "lead id": leadId,
      "date & time": timestampIST,
      "name": name,
      "age": ageVal,
      "patient location": locationVal,
      "clinic": clinicVal,
      "category": deptVal,
      "treatment": treatVal,
      "specialist": specialist,
      "concern / duration": concernDurationVal,
      "preferred date": prefDate,
      "preferred time": prefTime,
      "whatsapp": cleanPhone,
      "department": deptVal,
      "source": sourceVal,
      "status": statusVal
    };

    // 6. Formula Injection Sanitization Helper
    function sanitize(val) {
      if (typeof val === "string") {
        var trimmed = val.trim();
        if (trimmed.length > 0 && (trimmed.charAt(0) === "=" || trimmed.charAt(0) === "+" || trimmed.charAt(0) === "-" || trimmed.charAt(0) === "@")) {
          return "'" + trimmed;
        }
        return trimmed;
      }
      return val;
    }

    // 7. Construct Row Array by matching header names
    var rowArray = [];
    for (var k = 0; k < LEAD_SHEET_WIDTH; k++) {
      var h = String(headers[k] || "").trim().toLowerCase().replace(/\s+/g, " ");
      var valToInsert = "";
      if (h && rowDataMap.hasOwnProperty(h)) {
        valToInsert = rowDataMap[h];
      } else {
        // Fallback by column position A–P
        switch (k) {
          case 0:  valToInsert = leadId; break;
          case 1:  valToInsert = timestampIST; break;
          case 2:  valToInsert = name; break;
          case 3:  valToInsert = ageVal; break;
          case 4:  valToInsert = locationVal; break;
          case 5:  valToInsert = clinicVal; break;
          case 6:  valToInsert = deptVal; break;
          case 7:  valToInsert = treatVal; break;
          case 8:  valToInsert = specialist; break;
          case 9:  valToInsert = concernDurationVal; break;
          case 10: valToInsert = prefDate; break;
          case 11: valToInsert = prefTime; break;
          case 12: valToInsert = cleanPhone; break;
          case 13: valToInsert = deptVal; break;
          case 14: valToInsert = sourceVal; break;
          case 15: valToInsert = statusVal; break;
        }
      }
      rowArray.push(sanitize(valToInsert));
    }

    // 8. Append Row to Sheet (Strictly Columns A–P, rowArray length 16)
    var nextRow = sheet.getLastRow() + 1;
    sheet.getRange(nextRow, columns.whatsapp + 1).setNumberFormat("@");
    sheet.getRange(nextRow, 1, 1, LEAD_SHEET_WIDTH).setValues([rowArray]);

    SpreadsheetApp.flush();

    return leadResponse_({ ok: true, status: "OK", leadId: leadId });

  } catch (err) {
    console.error("Lead worksheet write failed: " + err.message);
    return leadResponse_({ ok: false, error: "Unable to save the lead. Please try again." });

  } finally {
    lock.releaseLock();
  }
}
