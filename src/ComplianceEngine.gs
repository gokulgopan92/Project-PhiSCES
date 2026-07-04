/**
 * @fileoverview Compliance Engine (Antigravity AI Compliance Core).
 *
 * Implements deterministic calculation steps for compliance metrics (GHG Protocol scopes,
 * double materiality assessments) and calls Gemini to write audit-ready regulatory reports.
 *
 * @project PhiSCES — ESG Compliance & Sustainability Platform
 * @version 1.0.0
 */

/**
 * Generates a formal regulatory compliance report for a specific tenant framework.
 *
 * @param {string} userEmail — Google email of active session.
 * @param {string} orgId — The tenant organization ID.
 * @param {string} framework — Targeted framework (EU-CSRD, Global-ISSB, etc.).
 * @returns {Object} JSON payload containing `{ reportText: string, timestamp: string }`.
 * @throws {Error} If user unauthorized or calculation issues occur.
 */
function generateComplianceReport(userEmail, orgId, framework) {
  var context = 'ComplianceEngine.generateComplianceReport';

  try {
    // 1. Authorize user context
    var roleContext = getUserRoleContext(userEmail);
    enforceRolePolicy(roleContext, 'GENERATE_REPORT');

    // Tenant isolation verification
    if (roleContext.orgId && roleContext.orgId !== orgId) {
      throw new Error('Tenant boundary violation: Unauthorized access attempt for Org ID: ' + orgId);
    }

    // 2. Load org profile
    var profile = getIndustryProfile(orgId); // From IndustryAdapter.gs
    if (!profile) {
      throw new Error('No industry profile found for Org ID: ' + orgId);
    }

    // 3. Retrieve relevant compliance rules from Hub
    var rules = getComplianceRules(framework, profile.materialityTopics);

    // 4. Calculate GHG scopes
    var emissionsSummary = getEmissionsLedgerSummary(orgId); // From InsightsEngine.gs

    // 5. Conduct double materiality assessment
    var materialityMatrix = runDoubleMaterialityAssessment(orgId, framework, profile.materialityTopics);

    // 6. Invoke Gemini for narrative generation
    var systemInstruction = 
      'You are the PhiSCES ESG Compliance Narrative Writer. Your job is to draft audit-ready regulatory compliance ' +
      'narratives for organizations. You must write formal, precise text describing the carbon footprint, ' +
      'double materiality matrices, and regulatory alignment of the organization.\n\n' +
      'Strict Factual Grounding: You are only allowed to reference raw metrics and rules provided in the context prompt. ' +
      'Do not extrapolate or invent data. If a specific requirement has no logged activities, report that the data is ' +
      'currently unavailable. Do not use generic statements.';

    var promptPayload = buildCompliancePrompt(framework, rules, emissionsSummary, materialityMatrix, profile);

    var reportText = callGeminiAPI(userEmail, systemInstruction, promptPayload);

    return {
      reportText: reportText,
      timestamp: getCurrentTimestamp()
    };

  } catch (error) {
    logError(context, error);
    throw error;
  }
}

/**
 * Resolves active rules from the central database, filtered by framework and materiality topics.
 *
 * @param {string} framework — Target regulation.
 * @param {string[]} materialityTopics — Selected industry materiality topics.
 * @returns {Object[]} List of matching compliance rules.
 */
function getComplianceRules(framework, materialityTopics) {
  var activeSpreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = activeSpreadsheet.getSheetByName('Compliance_Rules');
  if (!sheet) {
    return [];
  }

  var data = sheet.getDataRange().getValues();
  var headers = data[0];

  var idIdx = headers.indexOf('rule_id');
  var fwIdx = headers.indexOf('framework');
  var catIdx = headers.indexOf('category');
  var txtIdx = headers.indexOf('requirement_text');
  var statusIdx = headers.indexOf('status');

  var rules = [];
  for (var i = 1; i < data.length; i++) {
    var status = data[i][statusIdx] ? data[i][statusIdx].toString().trim().toLowerCase() : '';
    var ruleFw = data[i][fwIdx] ? data[i][fwIdx].toString().trim() : '';

    if (status === 'active' && ruleFw === framework) {
      var category = data[i][catIdx] ? data[i][catIdx].toString().trim() : '';
      
      // Filter rules matching the industry's materiality topics
      var match = false;
      for (var k = 0; k < materialityTopics.length; k++) {
        if (category.toLowerCase().indexOf(materialityTopics[k].toLowerCase()) > -1) {
          match = true;
          break;
        }
      }

      if (match || materialityTopics.length === 0) {
        rules.push({
          rule_id: data[i][idIdx],
          category: category,
          requirement: data[i][txtIdx]
        });
      }
    }
  }

  return rules;
}

/**
 * Conducts a mock double materiality matrix scoring evaluation.
 * Evaluates impact materiality (inside-out) and financial materiality (outside-in).
 *
 * @param {string} orgId — Tenant ID.
 * @param {string} framework — Targeted framework.
 * @param {string[]} topics — Topics list.
 * @returns {Object[]} Matrix results with scores.
 */
function runDoubleMaterialityAssessment(orgId, framework, topics) {
  // Compute scores (impact score & financial score from 1-5 scale)
  // Real implementer would map this to survey records in spokes, we compute default materiality rankings
  var results = [];
  
  topics.forEach(function(topic) {
    var impactScore = 3;
    var financialScore = 3;
    
    // Customize rankings for environmental topics
    if (topic.toLowerCase().indexOf('water') > -1 || topic.toLowerCase().indexOf('emission') > -1) {
      impactScore = 5;
      financialScore = 4;
    }
    
    results.push({
      topic: topic,
      impact_materiality: impactScore,
      financial_materiality: financialScore,
      material: (impactScore >= 3 && financialScore >= 3)
    });
  });

  return results;
}

/**
 * Formats the final RAG payload for compliance narrative writing.
 */
function buildCompliancePrompt(framework, rules, emissions, materiality, profile) {
  return JSON.stringify({
    compliance_framework: framework,
    organization_metadata: {
      industry_name: profile.displayName,
      nace_code: profile.naceCode
    },
    carbon_footprint: {
      scope_1_co2e_kg: emissions.scopes[1],
      scope_2_co2e_kg: emissions.scopes[2],
      scope_3_co2e_kg: emissions.scopes[3],
      total_co2e_kg: emissions.total_co2e_kg
    },
    double_materiality_assessment: materiality,
    applicable_regulatory_rules: rules
  });
}

// ============================================================================
// TEST FUNCTIONS
// ============================================================================

/**
 * Simple validation for getComplianceRules return profiles.
 */
function test_getComplianceRules() {
  console.log('=== test_getComplianceRules ===');
  
  // Verify array is returned, even if empty (clean sandbox fallback)
  var rules = getComplianceRules('EU-CSRD', ['Water', 'Climate']);
  if (!Array.isArray(rules)) {
    throw new Error('getComplianceRules did not return an array.');
  }
  
  console.log('✅ test_getComplianceRules PASSED');
}
