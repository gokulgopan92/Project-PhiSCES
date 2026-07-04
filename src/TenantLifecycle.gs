/**
 * @fileoverview Tenant Lifecycle Management module.
 *
 * Handles administrative organization routines including deactivations, compliance-ready
 * exports, list registries, industry re-classifications, and Super-Admin audits
 * of AI-adapted industry profiles.
 *
 * @project PhiSCES — ESG Compliance & Sustainability Platform
 * @version 1.0.0
 */

/**
 * Lists all registered active organizations for Super-Admin overview.
 *
 * @returns {Object[]} Registries.
 */
function listActiveOrganizations() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName('Org_Registry');
  if (!sheet) return [];

  var data = sheet.getDataRange().getValues();
  var headers = data[0];
  var list = [];

  for (var i = 1; i < data.length; i++) {
    if (data[i][0]) {
      var entry = {};
      for (var j = 0; j < headers.length; j++) {
        entry[headers[j]] = data[i][j];
      }
      list.push(entry);
    }
  }
  return list;
}

/**
 * Soft-deletes a tenant organization. Marks it inactive in registrations
 * and deletes vector stores in Firestore.
 *
 * @param {string} orgId — Target tenant ID.
 */
function deactivateOrganization(orgId) {
  var context = 'TenantLifecycle.deactivateOrganization';
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    
    // 1. Mark status inactive in Registry
    var registrySheet = ss.getSheetByName('Org_Registry');
    if (registrySheet) {
      var data = registrySheet.getDataRange().getValues();
      for (var i = 1; i < data.length; i++) {
        if (data[i][0] && data[i][0].toString() === orgId) {
          // Change name column to indicate deactivated
          registrySheet.getRange(i + 1, 2).setValue(data[i][1] + ' [DEACTIVATED]');
          break;
        }
      }
    }

    // 2. Remove user accounts from directory
    var userSheet = ss.getSheetByName('User_Directory');
    if (userSheet) {
      var users = userSheet.getDataRange().getValues();
      for (var i = 1; i < users.length; i++) {
        if (users[i][1] && users[i][1].toString() === orgId) {
          userSheet.getRange(i + 1, 6).setValue('inactive'); // Column F status
        }
      }
    }

    // 3. Remove document embeddings from vector database
    try {
      deleteOrgDocuments(orgId); // From VectorStore.gs
    } catch (vectorErr) {
      console.warn('[' + context + '] Failed to purge vector stores: ' + vectorErr.message);
    }

    console.info('[' + context + '] Successfully deactivated organization ID: ' + orgId);

  } catch (error) {
    logError(context, error);
    throw error;
  }
}

/**
 * Aggregates all historical structured ledger logs and returns it as a
 * downloadable JSON dataset for audits.
 *
 * @param {string} orgId — Tenant ID.
 * @returns {string} JSON string of data.
 */
function exportOrganizationData(orgId) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var ledgerSheet = ss.getSheetByName('master_emissions_ledger');
  if (!ledgerSheet) return JSON.stringify([]);

  var data = ledgerSheet.getDataRange().getValues();
  var headers = data[0];
  var exportList = [];

  for (var i = 1; i < data.length; i++) {
    if (data[i][1] && data[i][1].toString().trim() === orgId) {
      var row = {};
      for (var j = 0; j < headers.length; j++) {
        row[headers[j]] = data[i][j];
      }
      exportList.push(row);
    }
  }

  return JSON.stringify(exportList, null, 2);
}

/**
 * Re-classifies a tenant's industry and re-hides Spoke tabs dynamically.
 */
function updateOrganizationIndustry(orgId, newIndustryInput) {
  var context = 'TenantLifecycle.updateOrganizationIndustry';
  try {
    var registry = getOrgRegistryEntry(orgId);
    if (!registry) throw new Error('Organization not found: ' + orgId);

    var managerEmail = registry.contact_email || 'unknown@example.com';
    var resolution = resolveIndustry(newIndustryInput, managerEmail, orgId);
    var profile = resolution.profile;

    // Update Spoke configuration
    configureIndustryProfile(registry.spoke_sheet_id, profile);

    // Update Registry sheet row
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ss.getSheetByName('Org_Registry');
    var data = sheet.getDataRange().getValues();

    for (var i = 1; i < data.length; i++) {
      if (data[i][0] && data[i][0].toString() === orgId) {
        sheet.getRange(i + 1, 3).setValue(profile.naceCode);
        sheet.getRange(i + 1, 4).setValue(profile.naceSection);
        sheet.getRange(i + 1, 5).setValue(profile.displayName);
        break;
      }
    }

    console.info('[' + context + '] Reclassified Org: ' + orgId + ' to NACE: ' + profile.naceCode);

  } catch (error) {
    logError(context, error);
    throw error;
  }
}

/**
 * Super-Admin review endpoint for evaluating AI-adapted industry profiles.
 *
 * @param {string} adaptationId — Log entry row PK.
 * @param {string} decision — Enum: `approve`, `reject`, `modify`.
 * @param {Object} [modifiedProfile] — Modified profile structure if modified.
 */
function reviewAdaptedIndustry(adaptationId, decision, modifiedProfile) {
  var context = 'TenantLifecycle.reviewAdaptedIndustry';
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var logSheet = ss.getSheetByName('Industry_Adaptation_Log');
    if (!logSheet) throw new Error('Industry_Adaptation_Log is missing.');

    var logData = logSheet.getDataRange().getValues();
    var headers = logData[0];

    var matchRow = 0;
    var orgId = '';
    var naceCode = '';
    var rawProfileString = '';

    for (var i = 1; i < logData.length; i++) {
      if (logData[i][0] && logData[i][0].toString().trim() === adaptationId) {
        matchRow = i + 1;
        orgId = logData[i][3].toString();
        naceCode = logData[i][5].toString();
        rawProfileString = logData[i][6].toString();
        break;
      }
    }

    if (matchRow === 0) {
      throw new Error('Adaptation record not found for ID: ' + adaptationId);
    }

    var targetProfile = modifiedProfile || JSON.parse(rawProfileString);

    if (decision === 'approve') {
      // 1. Mark approved in log
      logSheet.getRange(matchRow, 10).setValue('admin-approved'); // Column J status
      logSheet.getRange(matchRow, 11).setValue(getActiveUserEmail());
      logSheet.getRange(matchRow, 12).setValue(getCurrentTimestamp());

      // No spoke changes needed as they are already running on the AI-generated profile

    } else if (decision === 'reject') {
      // 1. Mark rejected in log
      logSheet.getRange(matchRow, 10).setValue('admin-rejected');
      logSheet.getRange(matchRow, 11).setValue(getActiveUserEmail());
      logSheet.getRange(matchRow, 12).setValue(getCurrentTimestamp());

      // 2. Revert Spoke structure to generic fallback section profile
      var fallback = getFallbackSectionProfile(targetProfile.naceSection);
      var registry = getOrgRegistryEntry(orgId);
      if (registry) {
        configureIndustryProfile(registry.spoke_sheet_id, fallback);
        
        // Update Registry
        var registrySheet = ss.getSheetByName('Org_Registry');
        var data = registrySheet.getDataRange().getValues();
        for (var k = 1; k < data.length; k++) {
          if (data[k][0] && data[k][0].toString() === orgId) {
            registrySheet.getRange(k + 1, 3).setValue(fallback.naceCode);
            registrySheet.getRange(k + 1, 4).setValue(fallback.naceSection);
            registrySheet.getRange(k + 1, 5).setValue(fallback.displayName);
            break;
          }
        }
      }

    } else if (decision === 'modify') {
      // 1. Validate consistency of modifications
      var validation = validateProfileConsistency(targetProfile, listActiveProfiles());
      if (!validation.valid) {
        throw new Error('Modified profile is inconsistent: ' + validation.errors.join('; '));
      }

      // 2. Mark modified in log and store final JSON
      logSheet.getRange(matchRow, 10).setValue('admin-modified');
      logSheet.getRange(matchRow, 7).setValue(JSON.stringify(targetProfile)); // Update profile JSON column
      logSheet.getRange(matchRow, 11).setValue(getActiveUserEmail());
      logSheet.getRange(matchRow, 12).setValue(getCurrentTimestamp());

      // 3. Reconfigure Spoke
      var registry = getOrgRegistryEntry(orgId);
      if (registry) {
        configureIndustryProfile(registry.spoke_sheet_id, targetProfile);
      }
    }

    console.info('[' + context + '] Administrative review completed for adaptation ID: ' + adaptationId + ' | Decision: ' + decision);

  } catch (error) {
    logError(context, error);
    throw error;
  }
}

/**
 * Helper to fetch profiles list.
 */
function listActiveProfiles() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName('Industry_Profiles');
  if (!sheet) return [];
  var data = sheet.getDataRange().getValues();
  var headers = data[0];
  var list = [];
  for (var i = 1; i < data.length; i++) {
    var p = {};
    for (var j = 0; j < headers.length; j++) {
      p[headers[j]] = data[i][j];
    }
    list.push(p);
  }
  return list;
}
