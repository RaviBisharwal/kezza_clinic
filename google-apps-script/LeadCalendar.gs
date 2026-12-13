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
  const sheet = getLeadCalendarSheet_();
  const columns = getLeadCalendarColumns_(sheet);
  const calendar = Calendar.CalendarList.get(LEAD_CALENDAR_ID);
  if (!calendar || !['writer', 'owner'].includes(calendar.accessRole)) {
    throw new Error('Calendar sync needs permission to change events on Kezza Manager 1.');
  }

  const owner = Session.getEffectiveUser().getEmail();
  if (!owner) throw new Error('Run the Calendar installer from a signed-in clinic Google account.');

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const properties = PropertiesService.getScriptProperties();
    const saved = properties.getProperty(LEAD_CALENDAR_SETTINGS);
    const settings = saved ? JSON.parse(saved) : getLeadCalendarBaseline_(sheet, columns, owner);
    if (settings.owner !== owner) {
      throw new Error('Use the Google account that already owns the lead Calendar trigger.');
    }

    const installed = ScriptApp.getProjectTriggers().some(function (trigger) {
      return trigger.getHandlerFunction() === 'syncLeadCalendar' &&
        trigger.getEventType() === ScriptApp.EventType.CLOCK;
    });
    if (!saved) properties.setProperty(LEAD_CALENDAR_SETTINGS, JSON.stringify(settings));
    if (!installed) {
      try {
        ScriptApp.newTrigger('syncLeadCalendar').timeBased().everyMinutes(5).create();
      } catch (error) {
        if (!saved) properties.deleteProperty(LEAD_CALENDAR_SETTINGS);
        throw error;
      }
    }
    return { activatedAt: new Date(settings.activatedAt).toISOString(), triggerInstalled: true };
  } finally {
    lock.releaseLock();
  }
}

function syncLeadCalendar() {
  const lock = LockService.getUserLock();
  if (!lock.tryLock(1000)) return;
  try {
    const properties = PropertiesService.getScriptProperties();
    const stored = properties.getProperties();
    const saved = stored[LEAD_CALENDAR_SETTINGS];
    if (!saved) return;

    const settings = JSON.parse(saved);
    if (Session.getEffectiveUser().getEmail() !== settings.owner) {
      throw new Error('Run the Calendar sync as its trigger owner.');
    }

    const now = Date.now();
    Object.keys(stored).forEach(function (key) {
      if (key.startsWith(LEAD_CALENDAR_DELIVERY_PREFIX) &&
          Number(stored[key]) < now - 2 * LEAD_CALENDAR_DAY) {
        properties.deleteProperty(key);
      }
    });

    const sheet = getLeadCalendarSheet_();
    const columns = getLeadCalendarColumns_(sheet);
    const leads = getCalendarLeads_(getLeadCalendarRows_(sheet), columns, settings, now);
    const result = { delivered: 0, failed: 0 };
    leads.forEach(function (lead) {
      const eventId = getLeadCalendarEventId_(lead.id);
      const key = LEAD_CALENDAR_DELIVERY_PREFIX + eventId;
      if (stored[key]) return;

      try {
        saveLeadCalendarEvent_(lead, eventId, Date.now());
        stored[key] = String(Date.now());
        properties.setProperty(key, stored[key]);
        result.delivered++;
      } catch (error) {
        result.failed++;
      }
    });
    if (result.failed) {
      console.error('Lead Calendar sync has ' + result.failed + ' pending delivery failure(s).');
    }
    return result;
  } finally {
    lock.releaseLock();
  }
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

function getLeadCalendarBaseline_(sheet, columns, owner) {
  // Existing text timestamps have seconds precision. Exclude rows already present in that second.
  const activatedAt = Math.floor(Date.now() / 1000) * 1000;
  const existingIds = getLeadCalendarRows_(sheet).filter(function (row) {
    const timestamp = parseLeadCalendarDate_(row[columns['date & time']]);
    return timestamp >= activatedAt && timestamp < activatedAt + 1000;
  }).map(function (row) { return String(row[columns['lead id']] || '').trim(); });
  return { owner: owner, activatedAt: activatedAt, existingIds: existingIds };
}

function getCalendarLeads_(rows, columns, settings, now) {
  const earliest = Math.max(settings.activatedAt, now - LEAD_CALENDAR_DAY);
  const historyStart = earliest - LEAD_CALENDAR_DAY;
  const history = [];
  rows.forEach(function (row) {
    const timestamp = parseLeadCalendarDate_(row[columns['date & time']]);
    if (!Number.isFinite(timestamp) || timestamp < historyStart || timestamp > now) return;

    const phone = getLeadCalendarPhone_(row[columns.whatsapp]);
    if (!phone) return;
    history.push({ row: row, phone: phone, timestamp: timestamp });
  });
  history.sort(function (a, b) { return a.timestamp - b.timestamp; });

  const latestByPhone = new Map();
  const leads = [];
  history.forEach(function (entry) {
    const previous = latestByPhone.get(entry.phone);
    latestByPhone.set(entry.phone, entry.timestamp);
    if (entry.timestamp < earliest ||
        (previous !== undefined && entry.timestamp - previous < LEAD_CALENDAR_DAY)) return;

    const row = entry.row;
    const status = String(row[columns.status] || '').trim().toLowerCase();
    const id = String(row[columns['lead id']] || '').trim();
    if (!['new', 'pending'].includes(status) || !/^KEZZA-[A-Za-z0-9][A-Za-z0-9_-]{0,53}$/.test(id)) return;
    if (entry.timestamp < settings.activatedAt + 1000 && settings.existingIds.includes(id)) return;

    leads.push({
      id: id,
      timestamp: entry.timestamp,
      priority: isPriorityCalendarLead_(row, columns, entry.timestamp)
    });
  });
  return leads.sort(function (a, b) {
    return Number(b.priority) - Number(a.priority) || a.timestamp - b.timestamp;
  });
}

function getLeadCalendarPhone_(value) {
  let phone = String(value || '').replace(/\D/g, '');
  if (phone.length === 12 && phone.startsWith('91')) phone = phone.slice(2);
  if (phone.length === 11 && phone.startsWith('0')) phone = phone.slice(1);
  return /^[6-9]\d{9}$/.test(phone) ? phone : '';
}

function isPriorityCalendarLead_(row, columns, timestamp) {
  const source = String(row[columns.source] || '').trim().toLowerCase();
  if (source === 'real slot booking engine' ||
      /^jaipur hair transplant callback(?: \((?:direct|google search|google organic|google business profile|social|referral)\))?$/.test(source)) return true;

  const time = String(row[columns['preferred time']] || '').trim();
  const concreteSlot = /^(?:(?:0?[1-9]|1[0-2]):[0-5]\d\s*[ap]m|(?:[01]?\d|2[0-3]):[0-5]\d)$/i.test(time) ||
    /^(?:morning|afternoon|evening)(?:\s*\([^)]*\))?$/i.test(time);
  if (!concreteSlot) return false;

  const requested = parseLeadCalendarDate_(row[columns['preferred date']]);
  const daysAway = getLeadCalendarDay_(requested) - getLeadCalendarDay_(timestamp);
  return daysAway >= 0 && daysAway <= 3;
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

function getLeadCalendarStart_(lead, now) {
  const delay = (lead.priority ? 15 : 120) * LEAD_CALENDAR_MINUTE;
  const catchUp = now + 5 * LEAD_CALENDAR_MINUTE;
  const target = Math.ceil(Math.max(lead.timestamp + delay, catchUp) / LEAD_CALENDAR_MINUTE) * LEAD_CALENDAR_MINUTE;
  const midnight = getLeadCalendarDay_(target) * LEAD_CALENDAR_DAY - LEAD_CALENDAR_IST_OFFSET;
  const opens = midnight + 9 * 60 * LEAD_CALENDAR_MINUTE;
  const closes = midnight + 20 * 60 * LEAD_CALENDAR_MINUTE;
  if (target < opens) return opens;
  if (target + 10 * LEAD_CALENDAR_MINUTE > closes) return opens + LEAD_CALENDAR_DAY;
  return target;
}

function getLeadCalendarEventId_(leadId) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, 'kezza-follow-up:' + leadId)
    .map(function (byte) { return (byte & 255).toString(16).padStart(2, '0'); })
    .join('');
}

function saveLeadCalendarEvent_(lead, eventId, now) {
  const start = getLeadCalendarStart_(lead, now);
  const event = {
    id: eventId,
    summary: (lead.priority ? 'Priority Kezza callback' : 'Kezza lead callback') + ' · ' + lead.id,
    description: 'Coordinate the follow-up with the Kezza team. Use lead reference ' + lead.id + ' in the clinic lead tracker.',
    start: { dateTime: new Date(start).toISOString(), timeZone: LEAD_CALENDAR_TIME_ZONE },
    end: { dateTime: new Date(start + 10 * LEAD_CALENDAR_MINUTE).toISOString(), timeZone: LEAD_CALENDAR_TIME_ZONE },
    visibility: 'private',
    transparency: 'transparent',
    guestsCanInviteOthers: false,
    reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 5 }] },
    extendedProperties: { private: { kezzaLeadReference: lead.id } }
  };

  try {
    Calendar.Events.insert(event, LEAD_CALENDAR_ID, { sendUpdates: 'none' });
  } catch (insertError) {
    // The insert may already have succeeded before its response was lost.
    let existing;
    try {
      existing = Calendar.Events.get(LEAD_CALENDAR_ID, eventId);
    } catch (getError) {
      throw insertError;
    }
    if (!existing || !existing.extendedProperties || !existing.extendedProperties.private ||
        existing.extendedProperties.private.kezzaLeadReference !== lead.id) throw insertError;
    removeLegacyLeadCalendarGuest_(existing);
  }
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
