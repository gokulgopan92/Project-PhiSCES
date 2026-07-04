/**
 * @fileoverview Hub Webhook Receiver for processing and calculating tenant emissions.
 *
 * This script runs in the Master Hub context. It exposes a web app endpoint via `doPost(e)`
 * that receives raw activity data payloads from Spoke client instances. It validates payloads,
 * resolves emission factors, computes carbon footprints (in kg CO₂e), records the transaction in the
 * Hub ledger, and writes the output back to the client Spoke's computed_emissions sheet.
 *
 * @project PhiSCES — ESG Compliance & Sustainability Platform
 * @version 1.0.0
 */

/**
 * Endpoint for incoming POST webhooks.
 *
 * @param {Object} e — The POST event object from Apps Script.
 * @returns {GoogleAppsScript.HTML.HtmlOutput} JSON response object.
 */
function doPost(e) {
  var context = 'HubReceiver.doPost';
  
  // Acquire a public lock to prevent concurrent write collisons
  var lock = LockService.getScriptLock();
  try {
    // Attempt to acquire lock for up to 10 seconds
    lock.waitLock(10000);

    if (!e || !e.postData || !e.postData.contents) {
      return buildJsonResponse(false, 'Missing post data content', 400);
    }

    var payload;
    try {
      payload = JSON.parse(e.postData.contents);
    } catch (parseError) {
      return buildJsonResponse(false, 'Malformed JSON payload: ' + parseError.message, 400);
    }

    // 1. Validate payload structure
    var requiredFields = ['org_id', 'sheet_name', 'row_data', 'sender_email', 'timestamp'];
    var validation = validateRequiredFields(payload, requiredFields);
    if (!validation.valid) {
      return buildJsonResponse(false, 'Missing required payload parameters: ' + validation.missingFields.join(', '), 400);
    }

    var orgId = payload.org_id;
    var sheetName = payload.sheet_name;
    var rowData = payload.row_data;

    // 2. Validate tenant registry
    var orgRegistry = getOrgRegistryEntry(orgId);
    if (!orgRegistry) {
      return buildJsonResponse(false, 'Unauthorized or unregistered Organization ID: ' + orgId, 403);
    }

    var naceCode = orgRegistry.industry_nace_code;
    var spokeSheetId = orgRegistry.spoke_sheet_id;

    // 3. Perform schema validation based on NACE and input sheet rules
    var schemaValidation = validateIncomingPayload(rowData, sheetName, naceCode);
    if (!schemaValidation.valid) {
      return buildJsonResponse(false, 'Data validation failed: ' + schemaValidation.errors.join('; '), 422);
    }

    // 4. Compute Emissions
    var computationResult = computeEmissions(rowData, sheetName, naceCode);

    // 5. Append to Master Ledger
    writeToMasterLedger(orgId, payload.sender_email, sheetName, rowData, computationResult);

    // 6. Write back to Spoke sheet's computed_emissions
    writeBackToSpoke(spokeSheetId, sheetName, rowData, computationResult);

    return buildJsonResponse(true, 'Data processed and emissions computed successfully.', 200);

  } catch (error) {
    logError(context, error);
    return buildJsonResponse(false, 'Internal Server Error: ' + error.message, 500);
  } finally {
    lock.releaseLock();
  }
}

/**
 * Resolves organization metadata from the central registry.
 *
 * @param {string} orgId — The tenant organization ID.
 * @returns {Object|null} Map of Org registry column values, or null if not found.
 */
function getOrgRegistryEntry(orgId) {
  var activeSpreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = activeSpreadsheet.getSheetByName('Org_Registry');
  if (!sheet) {
    throw new Error('Org_Registry sheet is missing from the Master Hub.');
  }

  var data = sheet.getDataRange().getValues();
  var headers = data[0];

  for (var i = 1; i < data.length; i++) {
    if (data[i][0] && data[i][0].toString().trim() === orgId) {
      var entry = {};
      for (var j = 0; j < headers.length; j++) {
        entry[headers[j]] = data[i][j];
      }
      return entry;
    }
  }
  return null;
}

/**
 * Validates the raw input data fields based on the source sheet rules.
 *
 * @param {Object} rowData — The raw row values.
 * @param {string} sheetName — The source sheet/table name.
 * @param {string} naceCode — The tenant NACE industry code.
 * @returns {Object} Validation outcome: `{valid: boolean, errors: string[]}`.
 */
function validateIncomingPayload(rowData, sheetName, naceCode) {
  var errors = [];
  var requiredFields = [];

  // Determine required columns per sheet type
  switch (sheetName) {
    case 'utility_bills':
      requiredFields = ['bill_id', 'type', 'consumption', 'unit', 'cost'];
      break;
    case 'travel_log':
      requiredFields = ['trip_id', 'type', 'origin', 'destination', 'distance_km'];
      break;
    case 'purchased_goods':
      requiredFields = ['entry_id', 'spend_amount', 'currency'];
      break;
    case 'employee_commuting':
      requiredFields = ['entry_id', 'mode', 'distance_km_one_way', 'days_per_week', 'num_employees_using'];
      break;
    case 'process_emissions':
      requiredFields = ['process_id', 'input_material', 'ghg_type', 'quantity_kg'];
      break;
    case 'refrigerant_log':
      requiredFields = ['unit_id', 'refrigerant_type', 'initial_charge_kg', 'recharge_kg_this_period'];
      break;
    case 'waste_disposal':
      requiredFields = ['waste_id', 'waste_type', 'disposal_method', 'quantity_kg'];
      break;
    case 'fuel_combustion':
      requiredFields = ['entry_id', 'fuel_type', 'quantity', 'unit'];
      break;
    case 'water_usage':
      requiredFields = ['entry_id', 'source', 'volume_m3'];
      break;
    default:
      errors.push('Unsupported sheet name: ' + sheetName);
      return { valid: false, errors: errors };
  }

  var check = validateRequiredFields(rowData, requiredFields);
  if (!check.valid) {
    errors = errors.concat(check.missingFields.map(function(f) { return 'Missing column: ' + f; }));
  }

  return {
    valid: errors.length === 0,
    errors: errors
  };
}

/**
 * Performs core greenhouse gas emission computations by matching raw usage to emission factors.
 * Converts values to base units and resolves factors from the library.
 *
 * @param {Object} rowData — The verified raw input row.
 * @param {string} sheetName — The source sheet name.
 * @param {string} naceCode — The NACE classification code.
 * @returns {Object} Computation output: `{ scope, category, raw_value, raw_unit, co2e_kg, factor_used, factor_source, factor_id }`.
 */
function computeEmissions(rowData, sheetName, naceCode) {
  var scope = 3;
  var category = 'Other Scope 3';
  var rawValue = 0;
  var rawUnit = '';
  var activityType = '';
  var fuelOrSource = '';

  // 1. Map input sheets to GHG categories and extract target parameters
  switch (sheetName) {
    case 'utility_bills':
      rawValue = Number(rowData.consumption);
      rawUnit = rowData.unit;
      activityType = 'Grid Electricity';
      fuelOrSource = rowData.type; // electricity, gas, water, steam, cooling
      if (fuelOrSource === 'electricity') {
        scope = 2;
        category = 'Scope 2 Purchased Electricity';
      } else if (fuelOrSource === 'gas' || fuelOrSource === 'steam' || fuelOrSource === 'cooling') {
        scope = 1;
        category = 'Scope 1 Direct Energy';
      } else {
        scope = 3;
        category = 'Scope 3 Water Supply';
      }
      break;

    case 'travel_log':
      rawValue = Number(rowData.distance_km);
      rawUnit = 'km';
      activityType = 'Business Travel';
      fuelOrSource = rowData.type; // flight, rail, car, bus, ferry
      scope = 3;
      category = 'Scope 3 Category 6 Business Travel';
      break;

    case 'purchased_goods':
      rawValue = Number(rowData.spend_amount);
      rawUnit = rowData.currency;
      activityType = 'Procured Items';
      fuelOrSource = rowData.category; // raw materials, finished goods, services, capital goods
      scope = 3;
      category = 'Scope 3 Category 1 Purchased Goods & Services';
      break;

    case 'employee_commuting':
      // Calculate total weekly commuter-km = distance_km_one_way * 2 * days_per_week * num_employees_using
      var distance = Number(rowData.distance_km_one_way);
      var days = Number(rowData.days_per_week);
      var employees = Number(rowData.num_employees_using);
      rawValue = distance * 2 * days * employees;
      rawUnit = 'km';
      activityType = 'Employee Commuting';
      fuelOrSource = rowData.mode; // car, bus, rail, etc.
      scope = 3;
      category = 'Scope 3 Category 7 Employee Commuting';
      break;

    case 'process_emissions':
      rawValue = Number(rowData.quantity_kg);
      rawUnit = 'kg';
      activityType = 'Process Emissions';
      fuelOrSource = rowData.ghg_type; // CO2, CH4, N2O, HFCs, etc.
      scope = 1;
      category = 'Scope 1 Direct Process Emissions';
      break;

    case 'refrigerant_log':
      rawValue = Number(rowData.recharge_kg_this_period);
      rawUnit = 'kg';
      activityType = 'Fugitive Emissions';
      fuelOrSource = rowData.refrigerant_type; // R-410A, R-134a, etc.
      scope = 1;
      category = 'Scope 1 Fugitive Emissions';
      break;

    case 'waste_disposal':
      rawValue = Number(rowData.quantity_kg);
      rawUnit = 'kg';
      activityType = 'Waste Disposal';
      fuelOrSource = rowData.waste_type; // paper, plastic, organic, etc.
      scope = 3;
      category = 'Scope 3 Category 5 Waste Generated in Operations';
      break;

    case 'fuel_combustion':
      rawValue = Number(rowData.quantity);
      rawUnit = rowData.unit; // liters, m3, kg, therms
      activityType = 'Stationary Combustion';
      fuelOrSource = rowData.fuel_type; // natural gas, diesel, coal, biomass, HFO
      scope = 1;
      category = 'Scope 1 Stationary Combustion';
      break;

    case 'water_usage':
      rawValue = Number(rowData.volume_m3);
      rawUnit = 'm3';
      activityType = 'Water Extraction';
      fuelOrSource = rowData.source; // mains, borehole, river, recycled
      scope = 3;
      category = 'Scope 3 Water Footprint';
      break;
  }

  // 2. Resolve Carbon Emission Conversion Factor
  var resolvedFactor = resolveEmissionFactors(activityType, fuelOrSource, rawUnit, naceCode);
  if (!resolvedFactor) {
    throw new Error('Could not find matching emission factor in library for Activity: ' + activityType + ', Source: ' + fuelOrSource + ', Unit: ' + rawUnit);
  }

  // 3. Compute final CO₂e value
  // If the raw unit is different from the emission factor library unit, convert raw value first
  var finalValue = rawValue;
  if (rawUnit.toLowerCase() !== resolvedFactor.unit.toLowerCase()) {
    finalValue = convertUnits(rawValue, rawUnit, resolvedFactor.unit);
  }

  var co2eKg = finalValue * resolvedFactor.co2e_per_unit;

  return {
    scope: scope,
    category: category,
    raw_value: rawValue,
    raw_unit: rawUnit,
    co2e_kg: co2eKg,
    factor_used: resolvedFactor.co2e_per_unit,
    factor_source: resolvedFactor.source + ' (' + resolvedFactor.year + ')',
    factor_id: resolvedFactor.factor_id
  };
}

/**
 * Searches the central `Emission_Factors_Library` sheet to find the most specific factor.
 * Priority: (1) Exact NACE code, (2) NACE Section match, (3) Generic fallback (no NACE filters).
 *
 * @param {string} activityType — Broad emission activity category.
 * @param {string} fuelOrSource — Material, fuel, or resource.
 * @param {string} unit — Input unit.
 * @param {string} naceCode — The tenant NACE code.
 * @returns {Object|null} Map of factor details, or null if none found.
 */
function resolveEmissionFactors(activityType, fuelOrSource, unit, naceCode) {
  var activeSpreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = activeSpreadsheet.getSheetByName('Emission_Factors_Library');
  if (!sheet) {
    throw new Error('Emission_Factors_Library sheet is missing from the Master Hub.');
  }

  var data = sheet.getDataRange().getValues();
  var headers = data[0];
  var section = naceCode ? naceCode.charAt(0) : null;

  var bestMatch = null;
  var matchScore = 0; // 3 = exact NACE, 2 = NACE Section, 1 = generic, 0 = no match

  // Lowercase targets for robust matching
  var targetActivity = activityType.toLowerCase().trim();
  var targetFuel = fuelOrSource.toLowerCase().trim();

  // Helper mapping families to base conversion compatibilities
  // We can convert within energy, volume, mass, distance
  var unitFamily = getUnitFamily(unit);

  for (var i = 1; i < data.length; i++) {
    var row = {};
    for (var j = 0; j < headers.length; j++) {
      row[headers[j]] = data[i][j];
    }

    var rowActivity = row.activity_type.toLowerCase().trim();
    var rowFuel = row.fuel_or_source.toLowerCase().trim();
    var rowUnit = row.unit.toLowerCase().trim();
    var rowUnitFamily = getUnitFamily(rowUnit);

    // Filter by activity type, source description, and unit family compatibility
    if (rowActivity === targetActivity && rowFuel === targetFuel && unitFamily === rowUnitFamily) {
      var score = 0;
      var rowNaceCode = row.nace_code ? row.nace_code.toString().trim() : '';
      var rowNaceSection = row.nace_section ? row.nace_section.toString().trim() : '';

      if (naceCode && rowNaceCode === naceCode) {
        score = 3; // Exact match
      } else if (section && rowNaceSection === section && rowNaceCode === '') {
        score = 2; // NACE section match
      } else if (rowNaceCode === '' && rowNaceSection === '') {
        score = 1; // Generic fallback
      }

      if (score > matchScore) {
        matchScore = score;
        bestMatch = row;
      }
    }
  }

  return bestMatch;
}

/**
 * Returns the unit category family for conversion checks.
 *
 * @param {string} unit — The unit to categorize.
 * @returns {string} The family name.
 */
function getUnitFamily(unit) {
  var u = unit.toLowerCase().trim();
  var energy = ['kwh', 'therms', 'mj', 'gj'];
  var volume = ['liters', 'litres', 'gallons', 'm3', 'm³'];
  var mass = ['kg', 'tonnes', 'lbs'];
  var distance = ['km', 'miles'];

  if (energy.indexOf(u) > -1) return 'energy';
  if (volume.indexOf(u) > -1) return 'volume';
  if (mass.indexOf(u) > -1) return 'mass';
  if (distance.indexOf(u) > -1) return 'distance';
  return u; // Return currency or self for raw non-convertible items
}

/**
 * Appends the final computed calculation record to the central Hub ledger.
 *
 * @param {string} orgId — Tenant identifier.
 * @param {string} contributorEmail — Data Contributor.
 * @param {string} sourceSheet — Source sheet.
 * @param {Object} rowData — The raw row data.
 * @param {Object} calc — The calculation result.
 */
function writeToMasterLedger(orgId, contributorEmail, sourceSheet, rowData, calc) {
  var activeSpreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = activeSpreadsheet.getSheetByName('master_emissions_ledger');
  if (!sheet) {
    throw new Error('master_emissions_ledger sheet is missing in Master Hub.');
  }

  var pkName = getSpokePrimaryKey(sourceSheet);
  var sourceRowId = rowData[pkName];
  var rowId = generateRowId();
  var timestamp = getCurrentTimestamp();

  var headers = sheet.getDataRange().getValues()[0];
  var newRow = new Array(headers.length).fill(null);

  // Map to matching column indexes in Hub ledger
  newRow[headers.indexOf('row_id')] = rowId;
  newRow[headers.indexOf('org_id')] = orgId;
  newRow[headers.indexOf('timestamp')] = timestamp;
  newRow[headers.indexOf('scope')] = calc.scope;
  newRow[headers.indexOf('category')] = calc.category;
  newRow[headers.indexOf('activity_type')] = sourceSheet;
  newRow[headers.indexOf('raw_value')] = calc.raw_value;
  newRow[headers.indexOf('raw_unit')] = calc.raw_unit;
  newRow[headers.indexOf('emission_factor_id')] = calc.factor_id;
  newRow[headers.indexOf('co2e_kg')] = calc.co2e_kg;
  newRow[headers.indexOf('data_quality_flag')] = 'primary';
  newRow[headers.indexOf('contributor_email')] = contributorEmail;

  sheet.appendRow(newRow);
}

/**
 * Resolves the primary key column for the target Spoke sheet.
 *
 * @param {string} sheetName — Spoke input sheet name.
 * @returns {string} The PK column name.
 */
function getSpokePrimaryKey(sheetName) {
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
 * Writes back computed emissions data to the Client Spoke spreadsheet's read-only sheet.
 *
 * @param {string} spokeSheetId — Target client spreadsheet ID.
 * @param {string} sourceSheet — Source sheet.
 * @param {Object} rowData — Raw row content.
 * @param {Object} calc — The calculation result.
 */
function writeBackToSpoke(spokeSheetId, sourceSheet, rowData, calc) {
  var spokeSheet = getSheetByName(spokeSheetId, 'computed_emissions');
  var pkName = getSpokePrimaryKey(sourceSheet);
  var sourceRowId = rowData[pkName];

  // Check if this row was already calculated previously to avoid duplicate appends.
  // Search sourceRowId in target sheet.
  var lastRow = spokeSheet.getLastRow();
  var rowToUpdate = 0;
  if (lastRow > 1) {
    var data = spokeSheet.getRange(2, 3, lastRow - 1, 1).getValues(); // Column C is source_row_id
    for (var i = 0; i < data.length; i++) {
      if (data[i][0] && data[i][0].toString() === sourceRowId) {
        rowToUpdate = i + 2; // 1-based index including headers
        break;
      }
    }
  }

  var timestamp = getCurrentTimestamp();
  var rowId = generateRowId();
  var newValues = [
    rowId,
    sourceSheet,
    sourceRowId,
    calc.scope,
    calc.category,
    sourceSheet + ' Entry',
    calc.raw_value,
    calc.raw_unit,
    calc.factor_used,
    calc.factor_source,
    calc.co2e_kg,
    timestamp
  ];

  if (rowToUpdate > 0) {
    // Preserve the original local UUID but update the rest
    newValues[0] = spokeSheet.getRange(rowToUpdate, 1).getValue();
    spokeSheet.getRange(rowToUpdate, 1, 1, newValues.length).setValues([newValues]);
  } else {
    spokeSheet.appendRow(newValues);
  }
}

/**
 * Utility helper to build standard JSON response.
 *
 * @param {boolean} success — Success state.
 * @param {string} message — Event log details.
 * @param {number} code — Status code.
 * @returns {GoogleAppsScript.HTML.HtmlOutput} JSON Output response.
 */
function buildJsonResponse(success, message, code) {
  var res = {
    success: success,
    message: message,
    statusCode: code
  };
  return ContentService.createTextOutput(JSON.stringify(res))
    .setMimeType(ContentService.MimeType.JSON);
}

// ============================================================================
// TEST FUNCTIONS
// ============================================================================

/**
 * Tests `getUnitFamily()` — checks energy, volume, mass, distance families.
 */
function test_getUnitFamily() {
  console.log('=== test_getUnitFamily ===');
  if (getUnitFamily('kWh') !== 'energy') throw new Error('kWh family wrong');
  if (getUnitFamily('liters') !== 'volume') throw new Error('liters family wrong');
  if (getUnitFamily('tonnes') !== 'mass') throw new Error('tonnes family wrong');
  if (getUnitFamily('km') !== 'distance') throw new Error('km family wrong');
  console.log('✅ test_getUnitFamily PASSED');
}
