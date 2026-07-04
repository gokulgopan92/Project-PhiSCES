/**
 * @fileoverview Clarification Protocol — AI Safety Net and Trust-Bound Verification.
 *
 * Intercepts low-confidence AI compliance narratives, creates clarification holds,
 * logs issues, and routes questionnaires to users to eliminate hallucinations.
 *
 * @project PhiSCES — ESG Compliance & Sustainability Platform
 * @version 1.0.0
 */

var CONFIDENCE_THRESHOLDS = {
  'compliance_report': 0.95,
  'sustainability_insights': 0.70,
  'shadow_loop': 0.85
};

/**
 * Scans the raw generative AI response for uncertainty triggers or indicators
 * of incomplete context matching.
 *
 * @param {string} geminiResponse — Raw response string.
 * @param {string} type — Context category (compliance_report / sustainability_insights).
 * @returns {Object} Evaluation outcome: `{ isTrusted: boolean, confidenceScore: number, issues: string[] }`
 */
function assessConfidence(geminiResponse, type) {
  var issues = [];
  var score = 1.0;

  // Search for typical low-confidence / ambiguity indicators
  var triggers = [
    { regex: /unsure/i, weight: 0.15, msg: 'Detected uncertainty indicators' },
    { regex: /cannot verify/i, weight: 0.20, msg: 'Detected verification limitations' },
    { regex: /insufficient data/i, weight: 0.25, msg: 'Detected context limitations' },
    { regex: /not clear/i, weight: 0.10, msg: 'Detected clarity limitations' },
    { regex: /conflicting guidelines/i, weight: 0.15, msg: 'Detected rule matching ambiguity' },
    { regex: /placeholder/i, weight: 0.30, msg: 'Detected response placeholder' }
  ];

  triggers.forEach(function(trigger) {
    if (trigger.regex.test(geminiResponse)) {
      score -= trigger.weight;
      issues.push(trigger.msg);
    }
  });

  var threshold = CONFIDENCE_THRESHOLDS[type] || 0.80;
  var isTrusted = score >= threshold;

  return {
    isTrusted: isTrusted,
    confidenceScore: score,
    issues: issues
  };
}

/**
 * Logs a pending clarification hold in the database and dispatches warning notifications.
 * Halts automated generation flow until the user resolves the ambiguity.
 *
 * @param {string} userEmail — User account to answer clarification.
 * @param {string} orgId — Associated organization.
 * @param {string} type — Context category.
 * @param {string[]} issues — Detected issues.
 * @param {string} originalPrompt — Original request prompt.
 * @returns {string} The created clarification record ID.
 */
function triggerClarification(userEmail, orgId, type, issues, originalPrompt) {
  var context = 'ClarificationProtocol.triggerClarification';
  
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName('pending_clarifications');
  
  // Create pending clarifications sheet if not existing
  if (!sheet) {
    sheet = ss.insertSheet('pending_clarifications');
    sheet.appendRow(['clarification_id', 'timestamp', 'org_id', 'user_email', 'type', 'issues', 'prompt_context', 'user_response', 'status']);
    sheet.getRange(1, 1, 1, 9).setFontWeight('bold').setBackground('#fff2cc');
  }

  var clarificationId = 'clar_' + generateRowId().substring(0, 8);
  var timestamp = getCurrentTimestamp();

  sheet.appendRow([
    clarificationId,
    timestamp,
    orgId,
    userEmail,
    type,
    JSON.stringify(issues),
    originalPrompt,
    '', // user_response
    'pending'
  ]);

  // Send clarification prompt to the Sustainability Manager
  try {
    var subject = '⚠️ Clarification Required: ESG Platform Hold [' + clarificationId + ']';
    var body = '<h2>ESG Clarification Protocol</h2>' +
               '<p>The AI engine detected potential ambiguities while generating your report.</p>' +
               '<p><b>Detected Issues:</b></p>' +
               '<ul><li>' + issues.join('</li><li>') + '</li></ul>' +
               '<p>Please open the AppSheet dashboard or use the link below to verify your inputs and resolve this hold:</p>' +
               '<p><a href="' + getScriptProperty('MASTER_HUB_WEBHOOK_URL') + '?action=resolve&id=' + clarificationId + '">Resolve Hold</a></p>';
    
    sendEmail(userEmail, subject, body);
  } catch (e) {
    console.warn('Failed to email user clarification hold notification: ' + e.message);
  }

  console.info('[' + context + '] Clarification hold created with ID: ' + clarificationId);
  return clarificationId;
}

/**
 * Resolves a pending hold, recording the user's response and updating status.
 *
 * @param {string} clarificationId — The PK.
 * @param {string} userResponse — Text response clarifying the ambiguity.
 */
function resolveClarification(clarificationId, userResponse) {
  var context = 'ClarificationProtocol.resolveClarification';
  
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName('pending_clarifications');
  if (!sheet) throw new Error('pending_clarifications sheet not found.');

  var data = sheet.getDataRange().getValues();
  for (var i = 1; i < data.length; i++) {
    if (data[i][0] && data[i][0].toString().trim() === clarificationId) {
      sheet.getRange(i + 1, 8).setValue(userResponse); // user_response column
      sheet.getRange(i + 1, 9).setValue('resolved');     // status column
      
      console.info('[' + context + '] Resolved hold ID: ' + clarificationId);
      return;
    }
  }

  throw new Error('Clarification record not found for ID: ' + clarificationId);
}

// ============================================================================
// TEST FUNCTIONS
// ============================================================================

/**
 * Verifies assessConfidence classifications.
 */
function test_assessConfidence() {
  console.log('=== test_assessConfidence ===');
  
  var r1 = assessConfidence('The carbon footprint is calculated at 4500 kg CO2e.', 'compliance_report');
  if (!r1.isTrusted) throw new Error('Clean response flagged as untrusted.');

  var r2 = assessConfidence('The data is unsure because of insufficient data.', 'compliance_report');
  if (r2.isTrusted) throw new Error('Uncertain response passed validation.');
  if (r2.confidenceScore >= 0.95) throw new Error('Confidence score too high.');

  console.log('✅ test_assessConfidence PASSED');
}
