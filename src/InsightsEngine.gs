/**
 * @fileoverview Insights Engine (Antigravity AI RAG Pipeline Core).
 *
 * Generates Triple Bottom Line (TBL) recommendations grounded in structured Sheets data
 * and semantically matching peer stories retrieved from the Firestore vector store.
 *
 * @project PhiSCES — ESG Compliance & Sustainability Platform
 * @version 1.0.0
 */

/**
 * Synthesizes TBL recommendations for a tenant organization using RAG.
 *
 * @param {string} userEmail — Active session user email.
 * @param {string} orgId — The tenant organization ID.
 * @returns {Object} JSON payload: `{ recommendations: string, timestamp: string }`.
 */
function generateTBLRecommendations(userEmail, orgId) {
  var context = 'InsightsEngine.generateTBLRecommendations';

  try {
    // 1. Enforce RBAC validation
    var roleContext = getUserRoleContext(userEmail);
    enforceRolePolicy(roleContext, 'VIEW_RECOMMENDATIONS');

    // Tenant isolation verification: data contributor/manager can only query their own tenant
    if (roleContext.orgId && roleContext.orgId !== orgId) {
      throw new Error('Tenant boundary breach: Unauthorized query for Org ID: ' + orgId);
    }

    // 2. Load Industry profile
    var profile = getIndustryProfile(orgId); // From IndustryAdapter.gs
    if (!profile) {
      throw new Error('No industry profile registered for Org ID: ' + orgId);
    }

    // 3. Summarize structured emissions ledger
    var emissionsSummary = getEmissionsLedgerSummary(orgId);

    // 4. Perform semantic search for relevant peer stories in Firestore Vector DB
    var searchQuery = 'ESG reductions energy circularity efficiency ' + profile.displayName + ' ' + 
                     profile.keyEmissionCategories.join(' ');
    var semanticContext = [];
    try {
      var chunks = vectorSearchRelevantDocuments(searchQuery, orgId, 3);
      semanticContext = chunks.map(function(c) {
        return 'Document: ' + c.filename + '\nContent: ' + c.text;
      });
    } catch (vectorError) {
      console.warn('[' + context + '] Vector RAG search failed: ' + vectorError.message + '. Falling back to empty doc context.');
    }

    // 5. Build RAG Prompt instructions
    var systemInstruction = 
      'You are the PhiSCES ESG Insights Engine. Your role is to analyze an organization\'s carbon footprints ' +
      'and ESG profiles to synthesize actionable, high-impact Triple Bottom Line (TBL) recommendations.\n\n' +
      'Structure your response into 5 specific ESG dimensions:\n' +
      '1. PURPOSE: Strategic alignment with sustainability standards.\n' +
      '2. HUMAN: Social practices, workforce development, and health and safety.\n' +
      '3. PLANET: Practical decarbonization steps to cut Scope 1, 2, and 3 emissions.\n' +
      '4. PROSPERITY: Financial efficiency, carbon ROI, and green cost savings.\n' +
      '5. PRINCIPLES: Operational governance, transparency, and reporting accuracy.\n\n' +
      'Grounded Reasoning Policy: You must strictly ground your recommendations in the provided structured data ' +
      'and retrieved peer stories. Avoid generic, boilerplate advice. Quantify targets where possible based on data.';

    var promptPayload = buildRAGPrompt(emissionsSummary, semanticContext, profile);

    // 6. Invoke Gemini API
    var response = callGeminiAPI(userEmail, systemInstruction, promptPayload);

    return {
      recommendations: response,
      timestamp: getCurrentTimestamp()
    };

  } catch (error) {
    logError(context, error);
    throw error;
  }
}

/**
 * Summarizes emissions data in the Hub ledger for a specific organization.
 *
 * @param {string} orgId — Target tenant ID.
 * @returns {Object} Emissions metadata.
 */
function getEmissionsLedgerSummary(orgId) {
  var activeSpreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = activeSpreadsheet.getSheetByName('master_emissions_ledger');
  if (!sheet) {
    return { total_co2e_kg: 0, scopes: { 1: 0, 2: 0, 3: 0 } };
  }

  var data = sheet.getDataRange().getValues();
  var headers = data[0];

  var orgIdIdx = headers.indexOf('org_id');
  var scopeIdx = headers.indexOf('scope');
  var co2eIdx = headers.indexOf('co2e_kg');

  var total = 0;
  var scopesMap = { 1: 0, 2: 0, 3: 0 };

  for (var i = 1; i < data.length; i++) {
    if (data[i][orgIdIdx] && data[i][orgIdIdx].toString().trim() === orgId) {
      var scope = Number(data[i][scopeIdx]);
      var co2e = Number(data[i][co2eIdx]) || 0;
      
      total += co2e;
      if (scopesMap.hasOwnProperty(scope)) {
        scopesMap[scope] += co2e;
      }
    }
  }

  return {
    total_co2e_kg: total,
    scopes: scopesMap
  };
}

/**
 * Constructs the final prompt string injecting retrieved contexts.
 */
function buildRAGPrompt(emissionsSummary, semanticContext, profile) {
  return JSON.stringify({
    organization_profile: {
      industry: profile.displayName,
      nace_code: profile.naceCode,
      materiality_focus: profile.materialityTopics
    },
    carbon_emissions_summary: {
      total_co2e_kg: emissionsSummary.total_co2e_kg,
      scope_1_kg: emissionsSummary.scopes[1],
      scope_2_kg: emissionsSummary.scopes[2],
      scope_3_kg: emissionsSummary.scopes[3]
    },
    retrieved_sustainability_stories: semanticContext
  });
}

// ============================================================================
// TEST FUNCTIONS
// ============================================================================

/**
 * Verifies getEmissionsLedgerSummary structure.
 */
function test_getEmissionsLedgerSummary() {
  console.log('=== test_getEmissionsLedgerSummary ===');
  
  var summary = getEmissionsLedgerSummary('org_test_1');
  if (typeof summary.total_co2e_kg !== 'number') {
    throw new Error('total_co2e_kg is not a number');
  }
  if (typeof summary.scopes[1] !== 'number') {
    throw new Error('scope 1 emissions are not a number');
  }

  console.log('✅ test_getEmissionsLedgerSummary PASSED');
}
