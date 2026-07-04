/**
 * @fileoverview Shadow Loop — ESG Weight Matrix Optimizer.
 *
 * Runs nightly simulations comparing organization emissions profiles to peer benchmarks
 * in the same industry sector. Uses Gemini to identify weight rebalancing opportunities,
 * logs anomalies, and alerts the Super-Admin.
 *
 * @project PhiSCES — ESG Compliance & Sustainability Platform
 * @version 1.0.0
 */

/**
 * Main execution entry point. Iterates over all active organizations, groups them
 * by industry peer groups, evaluates performance metrics, and triggers weight optimizations.
 */
function runNightlyShadowLoop() {
  var context = 'ShadowLoop.runNightlyShadowLoop';
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var orgSheet = ss.getSheetByName('Org_Registry');
    if (!orgSheet) {
      throw new Error('Org_Registry sheet is missing from the Master Hub.');
    }

    var orgs = orgSheet.getDataRange().getValues();
    var headers = orgs[0];
    
    // Group active organizations by NACE section peer groups
    var orgList = [];
    for (var i = 1; i < orgs.length; i++) {
      if (orgs[i][0]) {
        orgList.push({
          orgId: orgs[i][0].toString(),
          orgName: orgs[i][1].toString(),
          naceCode: orgs[i][2].toString(),
          peerGroup: getPeerGroup(orgs[i][2].toString()) // From IndustryAdapter.gs
        });
      }
    }

    // 1. Fetch aggregate metrics for peer comparison
    var peerBenchmarks = computePeerBenchmarks(orgList);

    // 2. Iterate and evaluate weights optimization per organization
    orgList.forEach(function(org) {
      try {
        var currentWeights = getOrganizationWeights(org.orgId);
        var peerMetrics = peerBenchmarks[org.peerGroup] || { avg_co2e_kg: 0 };
        var industryProfile = getIndustryProfile(org.orgId);

        var optimization = evaluateWeightOptimization(org.orgId, currentWeights, peerMetrics, industryProfile);

        // If the suggested optimization ROI improvement is significant (> 5%), flag it
        if (optimization && optimization.delta_roi_pct > 5.0) {
          flagOptimizationAnomaly(org.orgId, currentWeights, optimization.suggested_weights, optimization.delta_roi_pct);
        }
      } catch (innerError) {
        logError('ShadowLoop.evaluateOrgs: ' + org.orgId, innerError);
      }
    });

  } catch (error) {
    logError(context, error);
  }
}

/**
 * Installs the nightly execution trigger.
 * Note: Not auto-installed. Super-Admin must invoke this manually to activate.
 */
function installShadowLoopTrigger() {
  var context = 'ShadowLoop.installShadowLoopTrigger';
  var functionName = 'runNightlyShadowLoop';

  // Check if trigger already exists
  var triggers = ScriptApp.getProjectTriggers();
  for (var i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === functionName) {
      console.log('[' + context + '] Nightly trigger is already installed.');
      return;
    }
  }

  // Configure nightly trigger for 2:00 AM UTC (approximate)
  ScriptApp.newTrigger(functionName)
    .timeBased()
    .everyDays(1)
    .atHour(2)
    .create();

  console.info('[' + context + '] Nightly time-driven trigger configured successfully for 2:00 AM.');
}

/**
 * Computes baseline peer benchmarks (average co2e emissions) for NACE sections.
 */
function computePeerBenchmarks(orgList) {
  var benchmarks = {};
  var totals = {};
  var counts = {};

  orgList.forEach(function(org) {
    var summary = getEmissionsLedgerSummary(org.orgId);
    var co2e = summary.total_co2e_kg;

    if (!totals[org.peerGroup]) {
      totals[org.peerGroup] = 0;
      counts[org.peerGroup] = 0;
    }
    totals[org.peerGroup] += co2e;
    counts[org.peerGroup] += 1;
  });

  for (var group in totals) {
    benchmarks[group] = {
      avg_co2e_kg: totals[group] / counts[group]
    };
  }

  return benchmarks;
}

/**
 * Resolves current ESG dimension weights from the Hub sheet.
 *
 * @param {string} orgId — The organization ID.
 * @returns {Object} Key-value map of weights.
 */
function getOrganizationWeights(orgId) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName('Weight_Matrix');
  if (!sheet) return getDefaultWeights();

  var data = sheet.getDataRange().getValues();
  var weights = {};

  for (var i = 1; i < data.length; i++) {
    if (data[i][0] && data[i][0].toString().trim() === orgId) {
      weights[data[i][1].toString().trim()] = Number(data[i][2]);
    }
  }

  return Object.keys(weights).length === 5 ? weights : getDefaultWeights();
}

/**
 * Default weights assignment.
 */
function getDefaultWeights() {
  return {
    'Purpose': 0.20,
    'Human': 0.20,
    'Planet': 0.20,
    'Prosperity': 0.20,
    'Principles': 0.20
  };
}

/**
 * Calls Gemini to analyze weights balance against peer performance baselines.
 *
 * @returns {Object} Rebalance payload: `{ suggested_weights, delta_roi_pct }`.
 */
function evaluateWeightOptimization(orgId, currentWeights, peerMetrics, industryProfile) {
  var context = 'ShadowLoop.evaluateWeightOptimization';

  var systemInstruction = 
    'You are the PhiSCES ESG Weights Optimizer. Analyze the client\'s current ESG dimension weights ' +
    'and comparative peer carbon performance. Recommend adjustments to the weights to optimize ' +
    'their strategic ESG ROI. Return a JSON object matching this structure:\n' +
    '{\n' +
    '  "suggested_weights": {\n' +
    '    "Purpose": 0.15,\n' +
    '    "Human": 0.20,\n' +
    '    "Planet": 0.35,\n' +
    '    "Prosperity": 0.15,\n' +
    '    "Principles": 0.15\n' +
    '  },\n' +
    '  "delta_roi_pct": 8.5\n' +
    '}\n' +
    'All suggested weights must sum to exactly 1.0. Do not include markdown code block formatting.';

  var prompt = JSON.stringify({
    org_id: orgId,
    current_weights: currentWeights,
    peer_benchmark_co2e_avg: peerMetrics.avg_co2e_kg,
    industry_materiality: industryProfile.materialityTopics
  });

  var response = callGeminiAPI('tester@example.com', systemInstruction, prompt);

  try {
    var result = JSON.parse(response);
    
    // Validate weight totals sum to ~1.0
    var sum = 0;
    for (var dim in result.suggested_weights) {
      sum += Number(result.suggested_weights[dim]);
    }
    if (Math.abs(sum - 1.0) > 0.01) {
      throw new Error('Suggested weights did not sum to 1.0. Sum: ' + sum);
    }

    return result;
  } catch (e) {
    console.warn('[' + context + '] Gemini returned invalid suggestions: ' + e.message);
    return null;
  }
}

/**
 * Logs the optimization anomaly to the matrix table and sends alerts.
 */
function flagOptimizationAnomaly(orgId, currentWeights, suggestedWeights, deltaRoi) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var logSheet = ss.getSheetByName('AI_Shadow_Log');
  if (!logSheet) return;

  var logId = generateRowId();
  var timestamp = getCurrentTimestamp();

  logSheet.appendRow([
    logId,
    orgId,
    timestamp,
    JSON.stringify(currentWeights),
    JSON.stringify(suggestedWeights),
    deltaRoi,
    'pending',
    '' // reviewed_by
  ]);

  sendAdminNotification(orgId, deltaRoi);
}

/**
 * Alerts Super-Admin about optimization recommendations.
 */
function sendAdminNotification(orgId, deltaRoi) {
  try {
    var adminEmail = getScriptProperty('SUPER_ADMIN_EMAIL');
    var subject = '📈 Optimization Notice: ESG Weights Rebalance Recommended';
    var body = '<h2>ESG Weight Matrix Optimizer</h2>' +
               '<p>An optimization anomaly was detected for Organization: <b>' + orgId + '</b>.</p>' +
               '<p>Gemini projects a <b>' + deltaRoi.toFixed(1) + '%</b> strategic ROI improvement if ESG weights are rebalanced.</p>' +
               '<p>Log in to the Super-Admin dashboard to approve or reject this recommendation.</p>';
    sendEmail(adminEmail, subject, body);
  } catch (e) {
    console.warn('Failed to send admin notification: ' + e.message);
  }
}
