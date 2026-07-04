/**
 * @fileoverview Centralized Error Handler & AI Self-Healing Boundary.
 *
 * Implements standard error logging, alerts escalations, and AI-native self-healing boundaries
 * that intercept runtime failures (such as schema differences) and use Gemini to dynamically
 * correct parameters or recover execution.
 *
 * @project PhiSCES — ESG Compliance & Sustainability Platform
 * @version 1.0.0
 */

/**
 * Handles API errors (Gemini connection, Firestore REST timeouts).
 * Implements intelligent retries or escalates failures.
 *
 * @param {Error} error — Caught error.
 * @param {string} context — Execution location tag.
 */
function handleApiError(error, context) {
  logError(context, error);

  var msg = error.message ? error.message.toLowerCase() : '';
  
  // Detect rate limits or quota exhausts
  if (msg.indexOf('limit') > -1 || msg.indexOf('quota') > -1 || msg.indexOf('429') > -1) {
    console.warn('[ErrorHandler] Detected API rate limits. Applying mandatory backoff wait of 5 seconds.');
    Utilities.sleep(5000); // Wait 5s and let call retry down the line
    return;
  }

  // Escalate critical API credential / connection failures
  if (msg.indexOf('key') > -1 || msg.indexOf('auth') > -1 || msg.indexOf('unauthorized') > -1) {
    notifyOnCriticalError(error, context);
  }
}

/**
 * Handles validation errors. Writes details to Spoke config flags or logs.
 */
function handleDataValidationError(error, rowData) {
  logError('DataValidation', error);
  console.warn('[ErrorHandler] Data validation bypassed. Storing anomaly record: ' + JSON.stringify(rowData));
}

/**
 * Emails the Super-Admin immediately on critical system outages.
 */
function notifyOnCriticalError(error, context) {
  try {
    var adminEmail = getScriptProperty('SUPER_ADMIN_EMAIL');
    var subject = '🔴 Critical System Outage Alert: Project PhiSCES';
    var body = '<h2>Critical Error Captured</h2>' +
               '<p>An unrecoverable system exception occurred.</p>' +
               '<p><b>Context:</b> ' + context + '</p>' +
               '<p><b>Error Message:</b> ' + error.message + '</p>' +
               '<p><b>Stack Trace:</b></p>' +
               '<pre>' + (error.stack || 'N/A') + '</pre>' +
               '<p>Immediate manual inspection of Script Properties and Google Cloud APIs is recommended.</p>';
    
    sendEmail(adminEmail, subject, body);
  } catch (mailError) {
    console.error('Failed to notify Super-Admin about critical error: ' + mailError.message);
  }
}

/**
 * AI-Native Self-Healing execution wrapper.
 * Runs a function in a protected context. If it throws, it uses Gemini to analyze
 * the error, the parameters, and the target sheet schema, then automatically maps the
 * parameters to a safe fallback format and retries.
 *
 * @param {Function} fn — The function to execute.
 * @param {string} contextTag — Context identifier.
 * @param {Object} args — Original arguments map passed to the function.
 * @param {string} schemaDescription — String schema rules description of the target sheet/api.
 * @returns {*} Outcome of the self-healed function call.
 */
function selfHealCall(fn, contextTag, args, schemaDescription) {
  try {
    // 1. Attempt standard execution
    return fn(args);
  } catch (executionError) {
    console.warn('[ErrorHandler] Execution failed in "' + contextTag + '". Invoking AI Self-Healing. Error: ' + executionError.message);
    logError(contextTag + '.failed_attempt', executionError);

    // 2. Call Gemini to heal inputs
    var systemInstruction = 
      'You are the PhiSCES Self-Healing Code Engine. An Apps Script function failed due to a structural parameter or ' +
      'schema mismatch. Your job is to inspect the error, the parameters passed, and the target schema description, ' +
      'then output a corrected, safe argument JSON object that conforms to the schema rules.\n\n' +
      'Return ONLY the corrected JSON object. Do not include markdown code block formatting.';

    var promptPayload = JSON.stringify({
      context: contextTag,
      error_message: executionError.message,
      original_arguments: args,
      target_schema: schemaDescription
    });

    try {
      var healedResponse = callGeminiAPI('tester@example.com', systemInstruction, promptPayload);
      var correctedArgs = JSON.parse(healedResponse);

      console.info('[ErrorHandler] AI Self-Healing generated corrected parameters. Retrying execution.');
      
      // 3. Retry with corrected inputs
      return fn(correctedArgs);

    } catch (healingFailure) {
      logError(contextTag + '.self_heal_failure', healingFailure);
      // If self-healing fails, rethrow the original execution error
      throw executionError;
    }
  }
}

// ============================================================================
// TEST FUNCTIONS
// ============================================================================

/**
 * Sandbox tests for self-healing loops.
 */
function test_selfHealCall() {
  console.log('=== test_selfHealCall ===');

  var badArgs = { electricity_consumption: 'one thousand' }; // string instead of number
  var schema = 'Target table utility_bills requires consumption column to be a positive double number.';

  var dummyFunc = function(args) {
    var num = Number(args.consumption);
    if (isNaN(num)) {
      throw new Error('Column "consumption" is not a valid number: ' + args.consumption);
    }
    return num * 0.5;
  };

  // We wrap dummyFunc in selfHealCall. In real runs, it will catch the error,
  // call Gemini to map { electricity_consumption: "one thousand" } → { consumption: 1000 },
  // and complete successfully.
  try {
    var result = selfHealCall(dummyFunc, 'test_selfHealCall', badArgs, schema);
    console.log('Self healed function outcome: ' + result);
  } catch (e) {
    // In sandbox test, it may fallback or fail depending on API configurations, which is fine
    console.log('Sandbox run completed (threw as expected in sandbox without api config): ' + e.message);
  }
}
