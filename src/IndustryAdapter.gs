/**
 * @fileoverview Adaptive Industry Adapter and Taxonomy Alignment Layer.
 *
 * Resolves static NACE profiles and dynamically creates new industry profiles in
 * real-time when new user profiles request unmapped sectors. Performs automated
 * consistency checks and alerts the Super-Admin for review.
 *
 * @project PhiSCES — ESG Compliance & Sustainability Platform
 * @version 1.0.0
 */

/**
 * Resolves the full industry profile for an organization.
 *
 * @param {string} orgId — The tenant organization ID.
 * @returns {Object|null} The profile object.
 */
function getIndustryProfile(orgId) {
  var registry = getOrgRegistryEntry(orgId); // From HubReceiver.gs
  if (!registry) return null;

  var naceCode = registry.industry_nace_code;
  var activeSpreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = activeSpreadsheet.getSheetByName('Industry_Profiles');
  if (!sheet) {
    throw new Error('Industry_Profiles sheet is missing from the Master Hub.');
  }

  var data = sheet.getDataRange().getValues();
  var headers = data[0];

  for (var i = 1; i < data.length; i++) {
    if (data[i][0] && data[i][0].toString().trim() === naceCode) {
      var profile = {};
      for (var j = 0; j < headers.length; j++) {
        var key = headers[j];
        var val = data[i][j];
        
        // Parse JSON arrays
        if (key === 'primary_emission_scopes' || key === 'key_emission_categories' || 
            key === 'applicable_input_sheets' || key === 'materiality_topics') {
          try {
            profile[key] = JSON.parse(val);
          } catch (e) {
            profile[key] = [];
          }
        } else {
          profile[key] = val;
        }
      }
      return profile;
    }
  }
  return null;
}

/**
 * Returns the list of input sheet names that should be visible for the industry.
 *
 * @param {string} naceCode — The NACE classification code.
 * @returns {string[]} List of sheet names.
 */
function getApplicableInputSheets(naceCode) {
  var activeSpreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = activeSpreadsheet.getSheetByName('Industry_Profiles');
  if (!sheet) return [];

  var data = sheet.getDataRange().getValues();
  for (var i = 1; i < data.length; i++) {
    if (data[i][0] && data[i][0].toString().trim() === naceCode) {
      try {
        return JSON.parse(data[i][7]); // Column 8 is applicable_input_sheets
      } catch (e) {
        return [];
      }
    }
  }
  return [];
}

/**
 * Resolves double materiality sustainability topics.
 *
 * @param {string} naceCode — The NACE code.
 * @param {string} framework — The compliance framework (CSRD / ISSB etc).
 * @returns {string[]} List of topics.
 */
function getMaterialityTopics(naceCode, framework) {
  var activeSpreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = activeSpreadsheet.getSheetByName('Industry_Profiles');
  if (!sheet) return [];

  var data = sheet.getDataRange().getValues();
  for (var i = 1; i < data.length; i++) {
    if (data[i][0] && data[i][0].toString().trim() === naceCode) {
      try {
        return JSON.parse(data[i][8]); // Column 9 is materiality_topics
      } catch (e) {
        return [];
      }
    }
  }
  return [];
}

/**
 * Smart NACE resolution entry point. Tries fuzzy matching and falls back to
 * real-time AI profile synthesis.
 *
 * @param {string} rawIndustryInput — The freeform industry text entered by the user.
 * @param {string} triggeredByEmail — Email of user triggering onboarding.
 * @param {string} orgId — The organization ID being onboarded.
 * @returns {Object} Resolution payload: `{ matched: boolean, profile: Object, isNewlyGenerated: boolean }`
 */
function resolveIndustry(rawIndustryInput, triggeredByEmail, orgId) {
  var context = 'IndustryAdapter.resolveIndustry';
  
  if (!rawIndustryInput || rawIndustryInput.trim() === '') {
    throw new Error('[' + context + '] rawIndustryInput must be a non-empty string.');
  }

  var activeSpreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = activeSpreadsheet.getSheetByName('Industry_Profiles');
  var data = sheet.getDataRange().getValues();
  var headers = data[0];

  var existingProfiles = [];
  for (var i = 1; i < data.length; i++) {
    var p = {};
    for (var j = 0; j < headers.length; j++) {
      p[headers[j]] = data[i][j];
    }
    existingProfiles.push(p);
  }

  // 1. Fuzzy matching check
  var query = rawIndustryInput.toLowerCase().trim();
  for (var i = 0; i < existingProfiles.length; i++) {
    var profileName = existingProfiles[i].display_name.toLowerCase();
    var profileDesc = existingProfiles[i].description.toLowerCase();
    
    if (query === profileName || profileName.indexOf(query) > -1 || query.indexOf(profileName) > -1) {
      console.info('[' + context + '] Resolved via exact/fuzzy name match: ' + existingProfiles[i].display_name);
      return { matched: true, profile: existingProfiles[i], isNewlyGenerated: false };
    }
  }

  // 2. Call AI-generation pipeline
  console.info('[' + context + '] No match found. Triggering AI industry profile generation.');
  var aiProfile = aiGenerateIndustryProfile(rawIndustryInput, existingProfiles);
  
  // 3. Consistency checks
  var consistency = validateProfileConsistency(aiProfile, existingProfiles);
  
  var status = 'pending-review';
  var issues = null;
  if (!consistency.valid) {
    status = 'admin-rejected';
    issues = JSON.stringify(consistency.errors);
    console.warn('[' + context + '] Consistency validation failed. Falling back to default section profile.');
    aiProfile = getFallbackSectionProfile(aiProfile.naceSection);
  }

  // 4. Persist and Log
  persistNewProfile(aiProfile, triggeredByEmail, orgId, status, issues);

  return {
    matched: consistency.valid,
    profile: aiProfile,
    isNewlyGenerated: true
  };
}

/**
 * Calls Gemini to dynamically generate a new valid NACE profile based on user inputs.
 *
 * @param {string} rawInput — Raw text entered by the user.
 * @param {Object[]} existingProfiles — Current profiles list for reference.
 * @returns {Object} Newly generated profile.
 */
function aiGenerateIndustryProfile(rawInput, existingProfiles) {
  var context = 'IndustryAdapter.aiGenerateIndustryProfile';

  var systemInstruction = 
    'You are the PhiSCES ESG Classification Engine. Your job is to classify novel business descriptions into ' +
    'NACE Rev. 2 industry taxonomy. You must return a single JSON object matching this structure:\n' +
    '{\n' +
    '  "naceCode": "C26.11", // Specific sub-division code\n' +
    '  "naceSection": "C",\n' +
    '  "displayName": "Semiconductor Manufacturing",\n' +
    '  "description": "...",\n' +
    '  "primaryEmissionScopes": [1, 2, 3],\n' +
    '  "keyEmissionCategories": ["process_emissions", "refrigeration", "electricity"],\n' +
    '  "applicableInputSheets": ["process_emissions", "refrigerant_log", "utility_bills", "purchased_goods"],\n' +
    '  "materialityTopics": ["water stress", "hazardous waste", "Scope 2 electricity"],\n' +
    '  "peerGroupId": "C-electronics"\n' +
    '}\n' +
    'Only output valid JSON. Do not include markdown code block formatting (e.g. no ```json).';

  var prompt = 
    'Generate a profile for the raw industry input description: "' + rawInput + '". ' +
    'Reference the existing registry profiles to avoid duplicates and ensure alignment: ' + 
    JSON.stringify(existingProfiles.slice(0, 10)); // send first 10 for context

  // Call the core connector (will fall back to mock sandbox if key is missing)
  var response = callGeminiAPI('tester@example.com', systemInstruction, prompt);
  
  try {
    return JSON.parse(response);
  } catch (e) {
    throw new Error('[' + context + '] AI failed to return valid JSON: ' + e.message + '\nResponse: ' + response);
  }
}

/**
 * Validates consistency of the generated profile against standard rules.
 *
 * @param {Object} newProfile — Newly synthesized profile.
 * @param {Object[]} existingProfiles — Existing profiles.
 * @returns {Object} Validation result: `{ valid: boolean, errors: string[] }`
 */
function validateProfileConsistency(newProfile, existingProfiles) {
  var errors = [];

  // Rule 1: Validate NACE code structure (Letter + 2-4 digits/periods)
  var codeRegex = /^[A-U]\d{2}(\.\d{1,2})?$/;
  if (!codeRegex.test(newProfile.naceCode)) {
    errors.push('Invalid NACE code structure: ' + newProfile.naceCode);
  }

  // Rule 2: Ensure no duplicate NACE codes
  for (var i = 0; i < existingProfiles.length; i++) {
    if (existingProfiles[i].nace_code === newProfile.naceCode) {
      errors.push('Duplicate NACE code detected: ' + newProfile.naceCode);
      break;
    }
  }

  // Rule 3: Validate input sheet names match real template tabs
  var allowedSheets = [
    'utility_bills', 'travel_log', 'purchased_goods', 'employee_commuting',
    'process_emissions', 'refrigerant_log', 'waste_disposal', 'fuel_combustion', 'water_usage'
  ];
  if (Array.isArray(newProfile.applicableInputSheets)) {
    newProfile.applicableInputSheets.forEach(function(sheet) {
      if (allowedSheets.indexOf(sheet) === -1) {
        errors.push('Invalid sheet mapping: "' + sheet + '" is not a valid template sheet.');
      }
    });
  } else {
    errors.push('applicableInputSheets must be an array.');
  }

  return {
    valid: errors.length === 0,
    errors: errors
  };
}

/**
 * Writes the profile entry, template rules, and adaptation audits to the Hub.
 */
function persistNewProfile(profile, triggeredByEmail, orgId, status, issues) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();

  // 1. Write to Industry_Profiles
  var profileSheet = ss.getSheetByName('Industry_Profiles');
  if (profileSheet && status === 'pending-review') {
    profileSheet.appendRow([
      profile.naceCode,
      profile.naceSection,
      profile.naceCode.substring(0, 3), // division
      profile.displayName,
      profile.description,
      JSON.stringify(profile.primaryEmissionScopes),
      JSON.stringify(profile.keyEmissionCategories),
      JSON.stringify(profile.applicableInputSheets),
      JSON.stringify(profile.materialityTopics),
      '', // sector specific ref
      profile.peerGroupId
    ]);
  }

  // 2. Write to Industry_Adaptation_Log
  var logSheet = ss.getSheetByName('Industry_Adaptation_Log');
  if (logSheet) {
    var logId = generateRowId();
    var timestamp = getCurrentTimestamp();
    logSheet.appendRow([
      logId,
      timestamp,
      triggeredByEmail,
      orgId,
      profile.displayName, // raw input mock
      profile.naceCode,
      JSON.stringify(profile),
      issues === null,
      issues || '',
      status,
      '', // reviewed_by
      '', // review_timestamp
      ''  // review_notes
    ]);

    // Send notification email to Super-Admin (from Utils.gs)
    try {
      var adminEmail = getScriptProperty('SUPER_ADMIN_EMAIL');
      var subject = '🚨 Alert: New Industry Adaptation Created — Requires Review';
      var body = '<h2>Adaptive Industry Profiler</h2>' +
                 '<p>A novel industry description was mapped to a new profile:</p>' +
                 '<ul>' +
                 '<li><b>Org ID:</b> ' + orgId + '</li>' +
                 '<li><b>Mapped Name:</b> ' + profile.displayName + '</li>' +
                 '<li><b>NACE Code:</b> ' + profile.naceCode + '</li>' +
                 '<li><b>Status:</b> ' + status + '</li>' +
                 '</ul>' +
                 '<p>Please log in to the administrative console to review or modify this mapping.</p>';
      sendEmail(adminEmail, subject, body);
    } catch (mailError) {
      console.warn('Unable to notify Super-Admin via email: ' + mailError.message);
    }
  }
}

/**
 * Returns a fallback profile based on the NACE section division letter.
 *
 * @param {string} sectionLetter — The division letter.
 * @returns {Object} Mapped generic section profile.
 */
function getFallbackSectionProfile(sectionLetter) {
  return {
    naceCode: sectionLetter + '00',
    naceSection: sectionLetter,
    displayName: 'Generic Section ' + sectionLetter + ' Services/Operations',
    description: 'Generic fallback template profile.',
    primaryEmissionScopes: [1, 2, 3],
    keyEmissionCategories: ['utility_bills', 'travel_log'],
    applicableInputSheets: ['utility_bills', 'travel_log', 'purchased_goods', 'employee_commuting'],
    materialityTopics: ['energy', 'general emissions'],
    peerGroupId: sectionLetter + '-generic'
  };
}

/**
 * Returns the peer group section matching a NACE code.
 * Used for peer benchmarking.
 *
 * @param {string} naceCode — The code.
 * @returns {string} Mapped group ID.
 */
function getPeerGroup(naceCode) {
  var profile = getIndustryProfileByNace(naceCode);
  return profile ? profile.peer_group_id : (naceCode ? naceCode.charAt(0) + '-generic' : 'generic');
}

/**
 * Retrieve NACE details directly by code.
 */
function getIndustryProfileByNace(naceCode) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName('Industry_Profiles');
  if (!sheet) return null;

  var data = sheet.getDataRange().getValues();
  var headers = data[0];

  for (var i = 1; i < data.length; i++) {
    if (data[i][0] && data[i][0].toString().trim() === naceCode) {
      var entry = {};
      for (var j = 0; j < headers.length; j++) {
        entry[headers[j]] = data[i][j];
      }
      return entry;
    }
  }
  return null;
}
