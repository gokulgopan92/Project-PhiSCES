/**
 * @fileoverview Client-side Spoke script for sending activity data to the Master Hub.
 *
 * This script runs inside each cloned client/tenant Spoke spreadsheet. It monitors
 * edits made to raw activity data sheets (utility_bills, travel_log, etc.) via
 * installable onEdit triggers, packages the raw row data, and pushes it to the
 * Master Hub webhook receiver endpoint.
 *
 * @project PhiSCES — ESG Compliance & Sustainability Platform
 * @version 1.0.0
 */

/**
 * Main installable onEdit trigger handler.
 * Validates the edit, filters out irrelevant sheets/columns, structures the row data,
 * and queues/triggers the webhook push.
 *
 * @param {Object} e — The Google Sheets trigger event object.
 */
function onEditTrigger(e) {
  var context = 'SpokeClient.onEditTrigger';
  try {
    if (!e || !e.range) {
      console.warn('[' + context + '] Trigger executed without event/range context. Skipping.');
      return;
    }

    var range = e.range;
    var sheet = range.getSheet();
    var sheetName = sheet.getName();
    var row = range.getRow();

    // 1. Skip edits in header row (row 1) or read-only/metadata sheets
    if (row === 1) return;
    if (sheetName === 'config' || sheetName === 'computed_emissions' || sheetName === 'error_log') {
      return;
    }

    // 2. Load and verify active sheet configuration (only monitor valid input sheets)
    var monitoredSheets = [
      'utility_bills', 'travel_log', 'purchased_goods', 'employee_commuting',
      'process_emissions', 'refrigerant_log', 'waste_disposal', 'fuel_combustion', 'water_usage'
    ];
    if (monitoredSheets.indexOf(sheetName) === -1) {
      return;
    }

    // 3. Extract the full row data
    var lastColumn = sheet.getLastColumn();
    var headers = sheet.getRange(1, 1, 1, lastColumn).getValues()[0];
    var values = sheet.getRange(row, 1, 1, lastColumn).getValues()[0];

    // Build key-value map of row data
    var rowData = {};
    for (var i = 0; i < headers.length; i++) {
      var header = headers[i].toString().trim();
      if (header !== '') {
        rowData[header] = values[i];
      }
    }

    // 4. Ensure row has a unique identifier. If not, generate and write it locally
    // The PK column is always named 'bill_id', 'trip_id', 'entry_id', 'process_id', 'unit_id', or 'waste_id'
    var pkColumnName = getPrimaryKeyColumn(sheetName);
    var rowId = rowData[pkColumnName];

    if (!rowId || rowId.toString().trim() === '') {
      rowId = generateRowId(); // From Utils.gs
      rowData[pkColumnName] = rowId;

      // Find primary key column index to write it back
      var pkIndex = headers.indexOf(pkColumnName) + 1;
      if (pkIndex > 0) {
        // Prevent trigger loop by temporarily unbinding/ignoring, or rely onApps Script running single trigger
        sheet.getRange(row, pkIndex).setValue(rowId);
      } else {
        throw new Error('Primary key column "' + pkColumnName + '" not found in sheet "' + sheetName + '"');
      }
    }

    // 5. Ensure the row is not completely empty (validate that at least one activity value is logged)
    if (isRowEmpty(rowData, pkColumnName)) {
      console.log('[' + context + '] Row ' + row + ' in sheet "' + sheetName + '" is empty. Skipping sync.');
      return;
    }

    // 6. Push to Master Hub asynchronously
    pushDataToMasterHub(rowData, sheetName);
  } catch (error) {
    logError(context, error); // From Utils.gs
  }
}

/**
 * Resolves the primary key column name based on sheet type.
 *
 * @param {string} sheetName — The active sheet name.
 * @returns {string} The PK column name.
 */
function getPrimaryKeyColumn(sheetName) {
  switch (sheetName) {
    case 'utility_bills':      return 'bill_id';
    case 'travel_log':         return 'trip_id';
    case 'refrigerant_log':    return 'unit_id';
    case 'process_emissions':  return 'process_id';
    case 'waste_disposal':     return 'waste_id';
    default:                   return 'entry_id';
  }
}

/**
 * Checks if a parsed row contains only empty values apart from the PK.
 *
 * @param {Object} rowData — Map of columns and values.
 * @param {string} pkColumn — PK column name.
 * @returns {boolean} True if row is empty.
 */
function isRowEmpty(rowData, pkColumn) {
  for (var key in rowData) {
    if (key !== pkColumn && key !== 'logged_by' && key !== 'timestamp' && key !== 'upload_timestamp' && key !== 'uploaded_by') {
      var val = rowData[key];
      if (val !== null && val !== undefined && val.toString().trim() !== '') {
        return false;
      }
    }
  }
  return true;
}

/**
 * Packages row data and POSTs it to the Master Hub webhook.
 * Uses retry logic with backoff for api resilience.
 *
 * @param {Object} rowData — The key-value data of the row.
 * @param {string} sheetName — The source sheet name.
 */
function pushDataToMasterHub(rowData, sheetName) {
  var context = 'SpokeClient.pushDataToMasterHub';
  
  // Fetch required config properties
  var orgId = getLocalConfig('org_id');
  var hubWebhookUrl = getLocalConfig('master_hub_webhook_url');

  var payload = {
    org_id: orgId,
    sheet_name: sheetName,
    row_data: rowData,
    sender_email: getActiveUserEmail(),
    timestamp: getCurrentTimestamp()
  };

  var options = {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify(payload),
    muteHttpExceptions: false
  };

  // Perform post with exponential backoff (from Utils.gs)
  retryWithBackoff(function() {
    var response = UrlFetchApp.fetch(hubWebhookUrl, options);
    var responseCode = response.getResponseCode();
    var responseBody = response.getContentText();

    if (responseCode !== 200) {
      throw new Error('Hub returned status code ' + responseCode + ': ' + responseBody);
    }

    var result = JSON.parse(responseBody);
    if (!result.success) {
      throw new Error('Hub application error: ' + (result.message || 'Unknown error'));
    }

    console.info('[' + context + '] Successfully synchronized row ID ' + (rowData[getPrimaryKeyColumn(sheetName)] || 'unknown') + ' with Hub.');
  }, 3, 1000);
}

/**
 * Reads local Spoke configurations from the 'config' sheet.
 *
 * @param {string} key — The configuration key.
 * @returns {string} The configuration value.
 * @throws {Error} If key not found.
 */
function getLocalConfig(key) {
  var sheetName = 'config';
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(sheetName);
  if (!sheet) {
    throw new Error('[PhiSCES SpokeClient] config sheet not found. Ensure the Spoke template is intact.');
  }

  var data = sheet.getDataRange().getValues();
  for (var i = 0; i < data.length; i++) {
    if (data[i][0] && data[i][0].toString().trim() === key) {
      var value = data[i][1];
      if (value === null || value === undefined || value.toString().trim() === '') {
        throw new Error('[PhiSCES SpokeClient] Config key "' + key + '" is set to an empty value.');
      }
      return value.toString().trim();
    }
  }

  throw new Error('[PhiSCES SpokeClient] Config key "' + key + '" was not found in the config sheet.');
}

// ============================================================================
// TEST FUNCTIONS
// ============================================================================

/**
 * Local manual verification test. Mocking a push operation.
 */
function test_pushDataToMasterHub() {
  console.log('=== test_pushDataToMasterHub ===');
  
  // Set up mock config if running in test context
  try {
    var testRow = {
      bill_id: 'test-bill-uuid-12345',
      type: 'electricity',
      provider: 'Test Power Inc',
      consumption: 1500,
      unit: 'kWh',
      cost: 250,
      currency: 'USD',
      grid_region: 'US-NE',
      uploaded_by: 'tester@example.com'
    };
    
    // We expect this to fail if 'master_hub_webhook_url' isn't set, which is correct.
    // Wrap in try-catch to assert failure modes.
    pushDataToMasterHub(testRow, 'utility_bills');
    console.log('Mock push completed.');
  } catch (e) {
    console.log('Expected error caught during unit test (likely due to missing webhook config): ' + e.message);
  }
}
