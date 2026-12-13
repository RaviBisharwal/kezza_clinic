const LEAD_CALENDAR_ID = 'kezzamanager1@gmail.com';
const LEAD_CALENDAR_LEGACY_GUEST = 'kezzaclinic@gmail.com';
const LEAD_CALENDAR_BOOK_ID = '1irDNf3n2se1R-lQEw3EFCYY2zaL5xD9mhDEgf0VV1gI';
const LEAD_CALENDAR_TAB_ID = 0;
const LEAD_CALENDAR_TIME_ZONE = 'Asia/Kolkata';
const LEAD_CALENDAR_SETTINGS = 'KEZZA_CALENDAR_SETTINGS';
const LEAD_CALENDAR_DELIVERY_PREFIX = 'KEZZA_CALENDAR_DELIVERED_';
const LEAD_CALENDAR_MINUTE = 60 * 1000;
const LEAD_CALENDAR_DAY = 24 * 60 * LEAD_CALENDAR_MINUTE;
const LEAD_CALENDAR_IST_OFFSET = 330 * LEAD_CALENDAR_MINUTE;

// Run once as a clinic Google account with permission to edit the lead sheet and calendar.
function installLeadCalendarSync() {
  return { enabled: false, message: 'Automated Calendar reminders are disabled.' };
}

function syncLeadCalendar() {
  return { enabled: false };
}

// Run once in Apps Script to stop the old trigger and remove its guest from upcoming callbacks.
function disableLeadCalendarSync() {
  const triggers = ScriptApp.getProjectTriggers().filter(function (trigger) {
    return trigger.getHandlerFunction() === 'syncLeadCalendar';
  });
  triggers.forEach(function (trigger) { ScriptApp.deleteTrigger(trigger); });

  const properties = PropertiesService.getScriptProperties();
  Object.keys(properties.getProperties()).forEach(function (key) {
    if (key === LEAD_CALENDAR_SETTINGS || key.indexOf(LEAD_CALENDAR_DELIVERY_PREFIX) === 0) {
      properties.deleteProperty(key);
    }
  });

  const guestsRemoved = removeLeadCalendarGuestFromExistingEvents();
  return { triggersRemoved: triggers.length, guestsRemoved: guestsRemoved };
}

function getLeadCalendarSheet_() {
  const sheet = SpreadsheetApp.openById(LEAD_CALENDAR_BOOK_ID).getSheetById(LEAD_CALENDAR_TAB_ID);
  if (!sheet || sheet.getName() !== 'Leads') throw new Error('The Kezza Leads tab is unavailable.');
  return sheet;
}

function getLeadCalendarColumns_(sheet) {
  const headers = sheet.getRange(1, 1, 1, 16).getDisplayValues()[0].map(function (value) {
    return value.trim().toLowerCase();
  });
  const columns = {};
  ['lead id', 'date & time', 'whatsapp', 'status', 'source', 'preferred date', 'preferred time'].forEach(function (header) {
    columns[header] = headers.indexOf(header);
  });
  // The live Leads tab stores references in column A and leaves its heading blank.
  if (columns['lead id'] < 0 && !headers[0]) columns['lead id'] = 0;
  if (['lead id', 'date & time', 'whatsapp', 'status'].some(function (header) { return columns[header] < 0; })) {
    throw new Error('The Leads tab needs the Lead ID, Date & Time, WhatsApp and Status headers.');
  }
  return columns;
}

function getLeadCalendarRows_(sheet) {
  const lastRow = sheet.getLastRow();
  return lastRow > 1 ? sheet.getRange(2, 1, lastRow - 1, 16).getValues() : [];
}

function getLeadCalendarPhone_(value) {
  let phone = String(value || '').replace(/\D/g, '');
  if (phone.length === 12 && phone.startsWith('91')) phone = phone.slice(2);
  if (phone.length === 11 && phone.startsWith('0')) phone = phone.slice(1);
  return /^[6-9]\d{9}$/.test(phone) ? phone : '';
}

function parseLeadCalendarDate_(value) {
  if (value instanceof Date) return value.getTime();
  const text = String(value || '').trim();
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/i.test(text)) {
    return Date.parse(text);
  }

  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  const local = /^(\d{1,2})[- ]([A-Za-z]{3})[- ](\d{4})(?: (\d{2}):(\d{2}):(\d{2}))?$/.exec(text);
  if (!iso && !local) return NaN;

  const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const year = Number(iso ? iso[1] : local[3]);
  const month = iso ? Number(iso[2]) - 1 : months.indexOf(local[2].toLowerCase());
  const day = Number(iso ? iso[3] : local[1]);
  const hour = Number(local && local[4] || 0);
  const minute = Number(local && local[5] || 0);
  const second = Number(local && local[6] || 0);
  if (month < 0 || month > 11 || day < 1 || hour > 23 || minute > 59 || second > 59) return NaN;

  const date = new Date(Date.UTC(year, month, day, hour, minute, second));
  if (date.getUTCDate() !== day) return NaN;
  return date.getTime() - LEAD_CALENDAR_IST_OFFSET;
}

function getLeadCalendarDay_(time) {
  return Math.floor((time + LEAD_CALENDAR_IST_OFFSET) / LEAD_CALENDAR_DAY);
}

function removeLegacyLeadCalendarGuest_(event) {
  const attendees = Array.isArray(event.attendees) ? event.attendees : [];
  const remaining = attendees.filter(function (attendee) {
    return String(attendee.email || '').toLowerCase() !== LEAD_CALENDAR_LEGACY_GUEST;
  });
  if (remaining.length === attendees.length) return false;

  Calendar.Events.patch(
    { attendees: remaining },
    LEAD_CALENDAR_ID,
    event.id,
    { sendUpdates: 'all' }
  );
  return true;
}

// Run once in Apps Script to remove the old guest from upcoming Kezza callback events.
function removeLeadCalendarGuestFromExistingEvents() {
  let pageToken;
  let removed = 0;

  do {
    const options = {
      q: 'Kezza callback',
      timeMin: new Date().toISOString(),
      singleEvents: true,
      orderBy: 'startTime',
      maxResults: 250
    };
    if (pageToken) options.pageToken = pageToken;
    const page = Calendar.Events.list(LEAD_CALENDAR_ID, options);

    (page.items || []).forEach(function (event) {
      const privateProperties = event.extendedProperties && event.extendedProperties.private;
      if (!privateProperties || !privateProperties.kezzaLeadReference) return;
      if (removeLegacyLeadCalendarGuest_(event)) removed++;
    });
    pageToken = page.nextPageToken;
  } while (pageToken);

  console.log('Removed the legacy clinic guest from ' + removed + ' upcoming callback event(s).');
  return removed;
}

// Run manually from the Apps Script editor to log a read-only, aggregate baseline.
function logJaipurHairLeadTrend() {
  const sheet = getLeadCalendarSheet_();
  const columns = getLeadCalendarColumns_(sheet);
  const headers = sheet.getRange(1, 1, 1, 16).getDisplayValues()[0]
    .map(function (header) { return header.trim().toLowerCase(); });
  const clinicColumn = headers.indexOf('clinic');
  const treatmentColumn = headers.indexOf('treatment');
  if (clinicColumn < 0 || treatmentColumn < 0) {
    throw new Error('Lead reporting needs the Clinic and Treatment headers.');
  }

  const today = getLeadCalendarDay_(Date.now());
  const recentStart = today - 7;
  const previousStart = recentStart - 7;
  const reachedStatuses = new Set(['contacted', 'confirmed', 'booked', 'completed', 'attended']);
  const scalpTreatments = new Set([
    'hair transplant', 'scalp hair transplant', 'hair transplant consultation',
    'fue hair transplant', 'sapphire fue hair transplant', 'dhi hair transplant', 'fut hair transplant',
    'fue/dhi hair transplant',
    'hair transplant (fue/dhi)', 'hair transplant (fue)', 'hair transplant (dhi)', 'hair transplant (fut)'
  ]);
  const recentPhones = new Map();
  const previousPhones = new Map();

  getLeadCalendarRows_(sheet).forEach(function (row) {
    const day = getLeadCalendarDay_(parseLeadCalendarDate_(row[columns['date & time']]));
    if (!Number.isFinite(day) || day < previousStart || day >= today) return;

    const clinic = String(row[clinicColumn] || '').trim().toLowerCase();
    const treatment = String(row[treatmentColumn] || '').trim().toLowerCase()
      .replace(/\s+/g, ' ').replace(/\s*\/\s*/g, '/');
    if (!['jaipur', 'jaipur clinic', 'kezza jaipur'].includes(clinic) || !scalpTreatments.has(treatment)) return;

    const phone = getLeadCalendarPhone_(row[columns.whatsapp]);
    if (!phone) return;

    const status = String(row[columns.status] || '').trim().toLowerCase();
    const cohort = day >= recentStart ? recentPhones : previousPhones;
    cohort.set(phone, Boolean(cohort.get(phone)) || reachedStatuses.has(status));
  });

  function dateLabel(day) {
    const midnight = new Date(day * LEAD_CALENDAR_DAY - LEAD_CALENDAR_IST_OFFSET);
    return Utilities.formatDate(midnight, LEAD_CALENDAR_TIME_ZONE, 'yyyy-MM-dd');
  }

  function summarize(phones, start) {
    return {
      from: dateLabel(start),
      through: dateLabel(start + 6),
      unique: phones.size,
      reached: Array.from(phones.values()).filter(Boolean).length
    };
  }

  const result = {
    timeZone: LEAD_CALENDAR_TIME_ZONE,
    previous: summarize(previousPhones, previousStart),
    recent: summarize(recentPhones, recentStart),
    enquiriesFor90PercentGrowth: previousPhones.size ? Math.ceil(previousPhones.size * 190 / 100) : null
  };
  console.log(JSON.stringify(result));
  return result;
}
