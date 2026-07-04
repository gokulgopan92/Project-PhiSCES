/**
 * @fileoverview Shared utility functions for the PhiSCES ESG Platform.
 *
 * This module provides common helpers used across all PhiSCES modules including
 * property management, error logging, data validation, unit conversion, and
 * retry logic for API resilience.
 *
 * @project PhiSCES — ESG Compliance & Sustainability Platform
 * @version 1.0.0
 */

// ============================================================================
// PROPERTY & CONFIGURATION
// ============================================================================

/**
 * Retrieves a script property by key with mandatory-presence enforcement.
 *
 * Wraps `PropertiesService.getScriptProperties().getProperty()` and throws a
 * descriptive error when the requested key is missing or empty, preventing
 * silent failures from un-configured properties.
 *
 * @param {string} key — The script property key to retrieve.
 * @returns {string} The property value.
 * @throws {Error} If the key is not provided, or the property is not set.
 *
 * @example
 *   const apiKey = getScriptProperty('OPENAI_API_KEY');
 */
function getScriptProperty(key) {
  if (!key || typeof key !== 'string') {
    throw new Error('[PhiSCES Utils] getScriptProperty: "key" argument must be a non-empty string.');
  }

  const value = PropertiesService.getScriptProperties().getProperty(key);

  if (value === null || value === undefined || value === '') {
    throw new Error(
      '[PhiSCES Utils] getScriptProperty: Script property "' + key + '" is not set. ' +
      'Please configure it via File → Project properties → Script properties.'
    );
  }

  return value;
}

// ============================================================================
// ERROR LOGGING
// ============================================================================

/**
 * Logs a structured error record to a dedicated `error_log` sheet.
 *
 * Creates the sheet with headers if it does not yet exist. Each row captures:
 * timestamp (ISO 8601), context string, error message, stack trace, and the
 * active user's email address.
 *
 * Also emits a `console.error` so the error surfaces in the Apps Script
 * Execution log for quick debugging.
 *
 * @param {string} context — A human-readable label identifying where the error
 *   occurred (e.g. "DataEntry.submitForm").
 * @param {Error|string} error — The caught error object or a plain message string.
 *
 * @example
 *   try {
 *     riskyOperation();
 *   } catch (e) {
 *     logError('Module.riskyOperation', e);
 *   }
 */
function logError(context, error) {
  var SHEET_NAME = 'error_log';
  var HEADERS = ['Timestamp', 'Context', 'Error Message', 'Stack Trace', 'User Email'];

  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ss.getSheetByName(SHEET_NAME);

    // Create the error_log sheet with headers if it doesn't exist
    if (!sheet) {
      sheet = ss.insertSheet(SHEET_NAME);
      sheet.appendRow(HEADERS);
      sheet.getRange(1, 1, 1, HEADERS.length)
        .setFontWeight('bold')
        .setBackground('#f4cccc');
      sheet.setFrozenRows(1);
    }

    var errorMessage = (error instanceof Error) ? error.message : String(error);
    var stackTrace = (error instanceof Error && error.stack) ? error.stack : 'N/A';
    var userEmail = getActiveUserEmail();
    var timestamp = getCurrentTimestamp();

    sheet.appendRow([timestamp, context, errorMessage, stackTrace, userEmail]);

    // Mirror to the Execution log for convenience
    console.error('[' + context + '] ' + errorMessage);
  } catch (loggingError) {
    // Last-resort: if logging itself fails, at least write to the console
    console.error(
      '[PhiSCES Utils] logError failed while recording an error. ' +
      'Original context: ' + context + ' | Logging failure: ' + loggingError.message
    );
  }
}

// ============================================================================
// ID GENERATION
// ============================================================================

/**
 * Generates a UUID v4 string using the Apps Script built-in `Utilities.getUuid()`.
 *
 * Returns a lowercase, hyphenated UUID suitable for use as a unique row
 * identifier across all PhiSCES data sheets.
 *
 * @returns {string} A UUID v4 string (e.g. "3b241101-e2bb-4d7a-8f49-a1b5e109cd6f").
 *
 * @example
 *   var id = generateRowId(); // "a7c9e3f0-..."
 */
function generateRowId() {
  return Utilities.getUuid();
}

// ============================================================================
// SHEET ACCESS
// ============================================================================

/**
 * Safely retrieves a `Sheet` object by name from a spreadsheet identified by ID.
 *
 * Opens the spreadsheet via `SpreadsheetApp.openById` and locates the sheet by
 * name. Throws descriptive errors for invalid IDs or missing sheet names so
 * callers receive actionable diagnostics.
 *
 * @param {string} spreadsheetId — The Google Sheets file ID.
 * @param {string} sheetName — The name of the tab/sheet to retrieve.
 * @returns {GoogleAppsScript.Spreadsheet.Sheet} The requested Sheet object.
 * @throws {Error} If the spreadsheet cannot be opened or the sheet name is not found.
 *
 * @example
 *   var sheet = getSheetByName('1aBcDeFgHiJkLmNoPqR', 'Emissions Data');
 */
function getSheetByName(spreadsheetId, sheetName) {
  if (!spreadsheetId || typeof spreadsheetId !== 'string') {
    throw new Error(
      '[PhiSCES Utils] getSheetByName: "spreadsheetId" must be a non-empty string.'
    );
  }
  if (!sheetName || typeof sheetName !== 'string') {
    throw new Error(
      '[PhiSCES Utils] getSheetByName: "sheetName" must be a non-empty string.'
    );
  }

  var spreadsheet;
  try {
    spreadsheet = SpreadsheetApp.openById(spreadsheetId);
  } catch (e) {
    throw new Error(
      '[PhiSCES Utils] getSheetByName: Unable to open spreadsheet with ID "' +
      spreadsheetId + '". Ensure the ID is correct and you have access. ' +
      'Original error: ' + e.message
    );
  }

  var sheet = spreadsheet.getSheetByName(sheetName);
  if (!sheet) {
    throw new Error(
      '[PhiSCES Utils] getSheetByName: Sheet "' + sheetName +
      '" not found in spreadsheet "' + spreadsheet.getName() +
      '" (ID: ' + spreadsheetId + '). Available sheets: ' +
      spreadsheet.getSheets().map(function (s) { return s.getName(); }).join(', ')
    );
  }

  return sheet;
}

// ============================================================================
// TIMESTAMPS
// ============================================================================

/**
 * Returns the current date-time as an ISO 8601 formatted string.
 *
 * @returns {string} ISO 8601 timestamp (e.g. "2026-07-04T09:54:57.123Z").
 *
 * @example
 *   var ts = getCurrentTimestamp(); // "2026-07-04T..."
 */
function getCurrentTimestamp() {
  return new Date().toISOString();
}

// ============================================================================
// USER IDENTITY
// ============================================================================

/**
 * Returns the email address of the currently active user.
 *
 * Falls back to `Session.getEffectiveUser()` if `getActiveUser()` returns an
 * empty string (which can happen in certain trigger/add-on execution modes).
 * Returns `'unknown'` as a last resort so downstream logic never receives null.
 *
 * @returns {string} The user's email address, or `'unknown'`.
 *
 * @example
 *   var email = getActiveUserEmail(); // "user@example.com"
 */
function getActiveUserEmail() {
  try {
    var email = Session.getActiveUser().getEmail();
    if (email && email !== '') {
      return email;
    }
    // Fallback for trigger / installable-trigger context
    var effectiveEmail = Session.getEffectiveUser().getEmail();
    if (effectiveEmail && effectiveEmail !== '') {
      return effectiveEmail;
    }
    return 'unknown';
  } catch (e) {
    return 'unknown';
  }
}

// ============================================================================
// VALIDATION
// ============================================================================

/**
 * Validates that a data object contains all required fields.
 *
 * Checks each field name in `requiredFields` against the keys of `data`.
 * A field is considered missing if it is `undefined`, `null`, or an empty
 * string after trimming.
 *
 * @param {Object} data — The data object to validate.
 * @param {string[]} requiredFields — Array of field names that must be present
 *   and non-empty.
 * @returns {{valid: boolean, missingFields: string[]}} Result object indicating
 *   whether validation passed and which fields are missing.
 *
 * @example
 *   var result = validateRequiredFields(
 *     { name: 'Plant A', type: '' },
 *     ['name', 'type', 'region']
 *   );
 *   // { valid: false, missingFields: ['type', 'region'] }
 */
function validateRequiredFields(data, requiredFields) {
  if (!data || typeof data !== 'object') {
    return { valid: false, missingFields: requiredFields.slice() };
  }
  if (!Array.isArray(requiredFields)) {
    throw new Error(
      '[PhiSCES Utils] validateRequiredFields: "requiredFields" must be an array of strings.'
    );
  }

  var missingFields = requiredFields.filter(function (field) {
    var value = data[field];
    if (value === undefined || value === null) {
      return true;
    }
    if (typeof value === 'string' && value.trim() === '') {
      return true;
    }
    return false;
  });

  return {
    valid: missingFields.length === 0,
    missingFields: missingFields
  };
}

// ============================================================================
// ARRAY UTILITIES
// ============================================================================

/**
 * Splits an array into smaller arrays (chunks) of a specified maximum size.
 *
 * Useful for batching operations that must respect Google Apps Script quotas
 * (e.g. UrlFetchApp calls, SpreadsheetApp writes).
 *
 * @param {Array} array — The source array to split.
 * @param {number} chunkSize — Maximum number of elements per chunk (must be ≥ 1).
 * @returns {Array[]} An array of chunk arrays.
 * @throws {Error} If inputs are invalid.
 *
 * @example
 *   chunkArray([1,2,3,4,5], 2); // [[1,2], [3,4], [5]]
 */
function chunkArray(array, chunkSize) {
  if (!Array.isArray(array)) {
    throw new Error('[PhiSCES Utils] chunkArray: "array" argument must be an Array.');
  }
  if (typeof chunkSize !== 'number' || chunkSize < 1 || !isFinite(chunkSize)) {
    throw new Error('[PhiSCES Utils] chunkArray: "chunkSize" must be a positive integer ≥ 1.');
  }

  chunkSize = Math.floor(chunkSize);
  var chunks = [];
  for (var i = 0; i < array.length; i += chunkSize) {
    chunks.push(array.slice(i, i + chunkSize));
  }
  return chunks;
}

// ============================================================================
// RETRY LOGIC
// ============================================================================

/**
 * Executes a function with exponential-backoff retry logic.
 *
 * On each failure the delay doubles (with a small random jitter) before the
 * next attempt. After exhausting all retries the last error is re-thrown.
 *
 * Designed for wrapping unreliable external API calls (e.g. UrlFetchApp,
 * third-party REST endpoints).
 *
 * @param {Function} fn — The function to execute. Receives no arguments; use a
 *   closure to pass parameters.
 * @param {number} [maxRetries=3] — Maximum number of retry attempts (total
 *   executions = maxRetries + 1).
 * @param {number} [initialDelayMs=1000] — Delay in milliseconds before the
 *   first retry. Subsequent retries double this value.
 * @returns {*} The return value of `fn` on the first successful execution.
 * @throws {Error} The error from the final failed attempt if all retries are
 *   exhausted.
 *
 * @example
 *   var response = retryWithBackoff(function () {
 *     return UrlFetchApp.fetch('https://api.example.com/data');
 *   }, 5, 500);
 */
function retryWithBackoff(fn, maxRetries, initialDelayMs) {
  if (typeof fn !== 'function') {
    throw new Error('[PhiSCES Utils] retryWithBackoff: "fn" must be a function.');
  }

  maxRetries = (maxRetries !== undefined && maxRetries !== null) ? maxRetries : 3;
  initialDelayMs = (initialDelayMs !== undefined && initialDelayMs !== null) ? initialDelayMs : 1000;

  var lastError;
  var delay = initialDelayMs;

  for (var attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return fn();
    } catch (e) {
      lastError = e;
      if (attempt < maxRetries) {
        // Add ±25 % jitter to prevent thundering-herd
        var jitter = delay * 0.25 * (Math.random() * 2 - 1);
        var sleepMs = Math.max(0, Math.round(delay + jitter));
        Utilities.sleep(sleepMs);
        delay *= 2; // exponential backoff
      }
    }
  }

  throw new Error(
    '[PhiSCES Utils] retryWithBackoff: All ' + (maxRetries + 1) +
    ' attempts failed. Last error: ' + lastError.message
  );
}

// ============================================================================
// FORMATTING
// ============================================================================

/**
 * Formats a numeric amount as a currency string.
 *
 * Supports common currency codes (USD, EUR, GBP, INR, ZAR, JPY, CNY, AUD,
 * CAD, CHF). Uses locale-appropriate symbols and decimal places.
 *
 * @param {number} amount — The numeric value to format.
 * @param {string} [currency='USD'] — An ISO 4217 currency code.
 * @returns {string} The formatted currency string (e.g. "$1,234.56").
 *
 * @example
 *   formatCurrency(1234.5, 'EUR'); // "€1,234.50"
 *   formatCurrency(1000, 'JPY');   // "¥1,000"
 */
function formatCurrency(amount, currency) {
  if (typeof amount !== 'number' || !isFinite(amount)) {
    throw new Error('[PhiSCES Utils] formatCurrency: "amount" must be a finite number.');
  }

  currency = (currency || 'USD').toUpperCase();

  var CURRENCY_MAP = {
    'USD': { symbol: '$',  decimals: 2 },
    'EUR': { symbol: '€',  decimals: 2 },
    'GBP': { symbol: '£',  decimals: 2 },
    'INR': { symbol: '₹',  decimals: 2 },
    'ZAR': { symbol: 'R',  decimals: 2 },
    'JPY': { symbol: '¥',  decimals: 0 },
    'CNY': { symbol: '¥',  decimals: 2 },
    'AUD': { symbol: 'A$', decimals: 2 },
    'CAD': { symbol: 'C$', decimals: 2 },
    'CHF': { symbol: 'CHF ', decimals: 2 }
  };

  var config = CURRENCY_MAP[currency];
  if (!config) {
    // Graceful fallback for unknown currencies
    config = { symbol: currency + ' ', decimals: 2 };
  }

  var isNegative = amount < 0;
  var absAmount = Math.abs(amount);
  var fixed = absAmount.toFixed(config.decimals);

  // Insert thousands separators
  var parts = fixed.split('.');
  var intPart = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  var formatted = config.decimals > 0 ? intPart + '.' + parts[1] : intPart;

  return (isNegative ? '-' : '') + config.symbol + formatted;
}

// ============================================================================
// INPUT SANITIZATION
// ============================================================================

/**
 * Sanitizes a user-input string for safe storage and display.
 *
 * Operations performed:
 *   1. Trims leading/trailing whitespace.
 *   2. Strips HTML/script tags to prevent XSS-style injection.
 *   3. Removes potentially dangerous characters and control characters.
 *   4. Collapses multiple consecutive spaces into one.
 *
 * Returns an empty string for non-string / falsy inputs.
 *
 * @param {*} input — The raw input value to sanitize.
 * @returns {string} The sanitized string.
 *
 * @example
 *   sanitizeInput('  Hello <script>alert("xss")</script> World  ');
 *   // "Hello World"
 */
function sanitizeInput(input) {
  if (input === null || input === undefined) {
    return '';
  }

  var str = String(input);

  // 1. Trim whitespace
  str = str.trim();

  // 2. Remove HTML / XML tags (including self-closing)
  str = str.replace(/<[^>]*>/g, '');

  // 3. Remove common script-injection patterns
  //    - javascript: protocol
  //    - on* event handlers in residual attribute text
  str = str.replace(/javascript\s*:/gi, '');
  str = str.replace(/on\w+\s*=/gi, '');

  // 4. Remove ASCII control characters (0x00-0x1F except \t \n \r) and DEL (0x7F)
  str = str.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '');

  // 5. Encode dangerous entity characters
  str = str.replace(/&/g, '&amp;');
  str = str.replace(/</g, '&lt;');
  str = str.replace(/>/g, '&gt;');
  str = str.replace(/"/g, '&quot;');
  str = str.replace(/'/g, '&#x27;');

  // 6. Collapse multiple spaces
  str = str.replace(/\s{2,}/g, ' ');

  return str;
}

// ============================================================================
// EMAIL
// ============================================================================

/**
 * Sends an HTML email via GmailApp with error handling and audit logging.
 *
 * Wraps `GmailApp.sendEmail` to provide consistent error capture and an
 * audit trail. On failure the error is recorded via `logError` and re-thrown.
 *
 * @param {string} to — Recipient email address.
 * @param {string} subject — Email subject line.
 * @param {string} htmlBody — The email body as an HTML string.
 * @throws {Error} If any required argument is missing or the send fails.
 *
 * @example
 *   sendEmail(
 *     'stakeholder@example.com',
 *     'Monthly ESG Report — June 2026',
 *     '<h1>Report</h1><p>See attached.</p>'
 *   );
 */
function sendEmail(to, subject, htmlBody) {
  if (!to || typeof to !== 'string') {
    throw new Error('[PhiSCES Utils] sendEmail: "to" must be a non-empty email address string.');
  }
  if (!subject || typeof subject !== 'string') {
    throw new Error('[PhiSCES Utils] sendEmail: "subject" must be a non-empty string.');
  }
  if (!htmlBody || typeof htmlBody !== 'string') {
    throw new Error('[PhiSCES Utils] sendEmail: "htmlBody" must be a non-empty HTML string.');
  }

  try {
    GmailApp.sendEmail(to, subject, '', { htmlBody: htmlBody });
    console.info('[PhiSCES Utils] sendEmail: Email sent successfully to ' + to + ' | Subject: ' + subject);
  } catch (e) {
    logError('Utils.sendEmail', e);
    throw new Error(
      '[PhiSCES Utils] sendEmail: Failed to send email to "' + to + '". Error: ' + e.message
    );
  }
}

// ============================================================================
// UNIT CONVERSION
// ============================================================================

/**
 * Converts a numeric value between common ESG-relevant measurement units.
 *
 * Supported unit families and their canonical base units:
 *   - **Energy**: kWh (base), therms, MJ, GJ
 *   - **Volume**: liters (base), gallons, m3
 *   - **Mass**: kg (base), tonnes, lbs
 *   - **Distance**: km (base), miles
 *
 * The conversion works by normalising the input to the canonical base unit and
 * then converting from the base unit to the target unit.
 *
 * @param {number} value — The numeric value to convert.
 * @param {string} fromUnit — Source unit (case-insensitive).
 * @param {string} toUnit — Target unit (case-insensitive).
 * @returns {number} The converted value.
 * @throws {Error} If the units are unknown or belong to different families.
 *
 * @example
 *   convertUnits(100, 'kWh', 'MJ');      // 360
 *   convertUnits(1, 'tonnes', 'lbs');     // 2204.62262...
 *   convertUnits(10, 'miles', 'km');      // 16.0934...
 */
function convertUnits(value, fromUnit, toUnit) {
  if (typeof value !== 'number' || !isFinite(value)) {
    throw new Error('[PhiSCES Utils] convertUnits: "value" must be a finite number.');
  }
  if (!fromUnit || typeof fromUnit !== 'string') {
    throw new Error('[PhiSCES Utils] convertUnits: "fromUnit" must be a non-empty string.');
  }
  if (!toUnit || typeof toUnit !== 'string') {
    throw new Error('[PhiSCES Utils] convertUnits: "toUnit" must be a non-empty string.');
  }

  var from = fromUnit.toLowerCase().trim();
  var to = toUnit.toLowerCase().trim();

  if (from === to) {
    return value;
  }

  // Each family maps unit → factor-to-base-unit.
  // To convert: value_in_base = value * toBase[from];  result = value_in_base / toBase[to]
  var FAMILIES = {
    energy: {
      'kwh':    1,             // base
      'therms': 29.3001,       // 1 therm = 29.3001 kWh
      'mj':     1 / 3.6,      // 1 MJ = 1/3.6 kWh ≈ 0.27778 kWh
      'gj':     1000 / 3.6    // 1 GJ = 277.778 kWh
    },
    volume: {
      'liters':  1,            // base
      'litres':  1,            // alias
      'gallons': 3.78541,      // 1 US gallon = 3.78541 liters
      'm3':      1000,         // 1 m³ = 1000 liters
      'm³':      1000          // alias
    },
    mass: {
      'kg':     1,             // base
      'tonnes': 1000,          // 1 metric tonne = 1000 kg
      'lbs':    0.453592       // 1 lb = 0.453592 kg
    },
    distance: {
      'km':    1,              // base
      'miles': 1.60934         // 1 mile = 1.60934 km
    }
  };

  // Locate the family for both units
  var fromFamily = null;
  var toFamily = null;
  var fromFactor, toFactor;

  for (var family in FAMILIES) {
    if (FAMILIES.hasOwnProperty(family)) {
      var units = FAMILIES[family];
      if (units.hasOwnProperty(from)) {
        fromFamily = family;
        fromFactor = units[from];
      }
      if (units.hasOwnProperty(to)) {
        toFamily = family;
        toFactor = units[to];
      }
    }
  }

  if (!fromFamily) {
    throw new Error(
      '[PhiSCES Utils] convertUnits: Unknown source unit "' + fromUnit +
      '". Supported units: kWh, therms, MJ, GJ, liters, gallons, m3, kg, tonnes, lbs, km, miles.'
    );
  }
  if (!toFamily) {
    throw new Error(
      '[PhiSCES Utils] convertUnits: Unknown target unit "' + toUnit +
      '". Supported units: kWh, therms, MJ, GJ, liters, gallons, m3, kg, tonnes, lbs, km, miles.'
    );
  }
  if (fromFamily !== toFamily) {
    throw new Error(
      '[PhiSCES Utils] convertUnits: Cannot convert between different unit families ("' +
      fromUnit + '" is ' + fromFamily + ', "' + toUnit + '" is ' + toFamily + ').'
    );
  }

  // Convert: source → base → target
  var baseValue = value * fromFactor;
  return baseValue / toFactor;
}

// ============================================================================
// TEST FUNCTIONS
// ============================================================================

/**
 * Tests `generateRowId()` — verifies UUID v4 format and uniqueness.
 */
function test_generateRowId() {
  console.log('=== test_generateRowId ===');

  var id1 = generateRowId();
  var id2 = generateRowId();

  // Check format: 8-4-4-4-12 hex pattern
  var uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  var formatOk = uuidRegex.test(id1);
  console.log('Format valid: ' + formatOk + ' → ' + id1);

  // Check uniqueness
  var unique = (id1 !== id2);
  console.log('Unique IDs:   ' + unique + ' → ' + id1 + ' vs ' + id2);

  if (!formatOk) throw new Error('UUID format invalid: ' + id1);
  if (!unique) throw new Error('UUIDs are not unique');

  console.log('✅ test_generateRowId PASSED');
}

/**
 * Tests `validateRequiredFields()` — covers valid, missing, and empty-string cases.
 */
function test_validateRequiredFields() {
  console.log('=== test_validateRequiredFields ===');

  // Case 1: All fields present
  var r1 = validateRequiredFields(
    { name: 'Plant A', type: 'Solar', region: 'NA' },
    ['name', 'type', 'region']
  );
  console.log('All present — valid: ' + r1.valid + ', missing: [' + r1.missingFields + ']');
  if (!r1.valid) throw new Error('Case 1 failed: should be valid');
  if (r1.missingFields.length !== 0) throw new Error('Case 1 failed: missingFields should be empty');

  // Case 2: Some fields missing
  var r2 = validateRequiredFields(
    { name: 'Plant A' },
    ['name', 'type', 'region']
  );
  console.log('Some missing — valid: ' + r2.valid + ', missing: [' + r2.missingFields + ']');
  if (r2.valid) throw new Error('Case 2 failed: should be invalid');
  if (r2.missingFields.length !== 2) throw new Error('Case 2 failed: expected 2 missing fields');

  // Case 3: Empty string counts as missing
  var r3 = validateRequiredFields(
    { name: 'Plant A', type: '   ', region: null },
    ['name', 'type', 'region']
  );
  console.log('Empty/null — valid: ' + r3.valid + ', missing: [' + r3.missingFields + ']');
  if (r3.valid) throw new Error('Case 3 failed: should be invalid');
  if (r3.missingFields.indexOf('type') === -1) throw new Error('Case 3 failed: "type" should be missing');
  if (r3.missingFields.indexOf('region') === -1) throw new Error('Case 3 failed: "region" should be missing');

  // Case 4: Null data object
  var r4 = validateRequiredFields(null, ['name']);
  console.log('Null data — valid: ' + r4.valid + ', missing: [' + r4.missingFields + ']');
  if (r4.valid) throw new Error('Case 4 failed: should be invalid');

  // Case 5: Numeric zero is a valid value (not missing)
  var r5 = validateRequiredFields({ count: 0, flag: false }, ['count', 'flag']);
  console.log('Zero/false — valid: ' + r5.valid + ', missing: [' + r5.missingFields + ']');
  if (!r5.valid) throw new Error('Case 5 failed: 0 and false are valid values');

  console.log('✅ test_validateRequiredFields PASSED');
}

/**
 * Tests `chunkArray()` — verifies splitting, edge cases, and error handling.
 */
function test_chunkArray() {
  console.log('=== test_chunkArray ===');

  // Case 1: Even split
  var c1 = chunkArray([1, 2, 3, 4], 2);
  console.log('Even split: ' + JSON.stringify(c1));
  if (c1.length !== 2) throw new Error('Case 1 failed: expected 2 chunks');
  if (c1[0].length !== 2 || c1[1].length !== 2) throw new Error('Case 1 failed: chunk sizes wrong');

  // Case 2: Uneven split
  var c2 = chunkArray([1, 2, 3, 4, 5], 2);
  console.log('Uneven split: ' + JSON.stringify(c2));
  if (c2.length !== 3) throw new Error('Case 2 failed: expected 3 chunks');
  if (c2[2].length !== 1) throw new Error('Case 2 failed: last chunk should have 1 element');

  // Case 3: Chunk size larger than array
  var c3 = chunkArray([1, 2], 10);
  console.log('Large chunk: ' + JSON.stringify(c3));
  if (c3.length !== 1) throw new Error('Case 3 failed: expected 1 chunk');

  // Case 4: Empty array
  var c4 = chunkArray([], 3);
  console.log('Empty array: ' + JSON.stringify(c4));
  if (c4.length !== 0) throw new Error('Case 4 failed: expected 0 chunks');

  // Case 5: Single-element chunks
  var c5 = chunkArray([10, 20, 30], 1);
  console.log('Size-1 chunks: ' + JSON.stringify(c5));
  if (c5.length !== 3) throw new Error('Case 5 failed: expected 3 chunks');

  // Case 6: Invalid chunk size throws
  var threw = false;
  try {
    chunkArray([1], 0);
  } catch (e) {
    threw = true;
  }
  if (!threw) throw new Error('Case 6 failed: should throw on chunkSize=0');

  console.log('✅ test_chunkArray PASSED');
}

/**
 * Tests `retryWithBackoff()` — verifies success, retry behaviour, and exhaustion.
 */
function test_retryWithBackoff() {
  console.log('=== test_retryWithBackoff ===');

  // Case 1: Immediate success
  var result1 = retryWithBackoff(function () { return 42; }, 3, 100);
  console.log('Immediate success: ' + result1);
  if (result1 !== 42) throw new Error('Case 1 failed');

  // Case 2: Succeeds on 3rd attempt (index 2)
  var attemptCount = 0;
  var result2 = retryWithBackoff(function () {
    attemptCount++;
    if (attemptCount < 3) {
      throw new Error('Simulated transient failure #' + attemptCount);
    }
    return 'recovered';
  }, 3, 100);
  console.log('Recovered after retries: ' + result2 + ' (attempts: ' + attemptCount + ')');
  if (result2 !== 'recovered') throw new Error('Case 2 failed: wrong result');
  if (attemptCount !== 3) throw new Error('Case 2 failed: expected 3 attempts');

  // Case 3: Exhausts all retries
  var threw = false;
  try {
    retryWithBackoff(function () {
      throw new Error('Permanent failure');
    }, 2, 100);
  } catch (e) {
    threw = true;
    console.log('Exhaustion error: ' + e.message);
  }
  if (!threw) throw new Error('Case 3 failed: should throw after exhausting retries');

  console.log('✅ test_retryWithBackoff PASSED');
}

/**
 * Tests `convertUnits()` — verifies conversions across all unit families.
 */
function test_convertUnits() {
  console.log('=== test_convertUnits ===');
  var TOLERANCE = 0.01; // allow 1% tolerance for floating-point

  function assertClose(actual, expected, label) {
    var diff = Math.abs(actual - expected);
    var threshold = Math.abs(expected) * TOLERANCE || 0.0001;
    if (diff > threshold) {
      throw new Error(label + ': expected ~' + expected + ', got ' + actual);
    }
    console.log('  ' + label + ': ' + actual + ' ≈ ' + expected + ' ✓');
  }

  // Identity conversion
  assertClose(convertUnits(42, 'kg', 'kg'), 42, 'kg→kg identity');

  // Energy
  assertClose(convertUnits(100, 'kWh', 'MJ'), 360, 'kWh→MJ');
  assertClose(convertUnits(1, 'therms', 'kWh'), 29.3001, 'therms→kWh');
  assertClose(convertUnits(1, 'GJ', 'kWh'), 277.778, 'GJ→kWh');
  assertClose(convertUnits(3600, 'MJ', 'GJ'), 3.6, 'MJ→GJ');

  // Volume
  assertClose(convertUnits(1, 'gallons', 'liters'), 3.78541, 'gallons→liters');
  assertClose(convertUnits(1, 'm3', 'liters'), 1000, 'm3→liters');
  assertClose(convertUnits(1000, 'liters', 'm3'), 1, 'liters→m3');

  // Mass
  assertClose(convertUnits(1, 'tonnes', 'kg'), 1000, 'tonnes→kg');
  assertClose(convertUnits(1, 'tonnes', 'lbs'), 2204.62, 'tonnes→lbs');
  assertClose(convertUnits(1, 'lbs', 'kg'), 0.453592, 'lbs→kg');

  // Distance
  assertClose(convertUnits(1, 'miles', 'km'), 1.60934, 'miles→km');
  assertClose(convertUnits(10, 'km', 'miles'), 6.2137, 'km→miles');

  // Cross-family should throw
  var threw = false;
  try {
    convertUnits(1, 'kg', 'km');
  } catch (e) {
    threw = true;
    console.log('  Cross-family error: ' + e.message + ' ✓');
  }
  if (!threw) throw new Error('Cross-family conversion should throw');

  // Unknown unit should throw
  threw = false;
  try {
    convertUnits(1, 'bananas', 'kg');
  } catch (e) {
    threw = true;
    console.log('  Unknown unit error: ' + e.message + ' ✓');
  }
  if (!threw) throw new Error('Unknown unit should throw');

  console.log('✅ test_convertUnits PASSED');
}
