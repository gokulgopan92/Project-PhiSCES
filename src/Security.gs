/**
 * @fileoverview Security and Role-Based Access Control (RBAC) Enforcement module.
 *
 * This module manages authorization, user roles context resolution, tenant boundaries,
 * and permissions evaluation across the PhiSCES platform. It ensures strict multi-tenant
 * isolation at the application level.
 *
 * @project PhiSCES — ESG Compliance & Sustainability Platform
 * @version 1.0.0
 */

/**
 * Resolves permissions and metadata context for an active user.
 *
 * @param {string} userEmail — Google account email of the active session.
 * @returns {Object} User context: `{ orgId, role, displayName, authorizedScopes }`.
 * @throws {Error} If user not found, disabled, or missing authorization.
 */
function getUserRoleContext(userEmail) {
  var context = 'Security.getUserRoleContext';
  
  if (!userEmail || typeof userEmail !== 'string') {
    throw new Error('[' + context + '] Valid user email string is required.');
  }

  var activeSpreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = activeSpreadsheet.getSheetByName('User_Directory');
  if (!sheet) {
    throw new Error('[' + context + '] Security registry "User_Directory" is missing in Hub.');
  }

  var data = sheet.getDataRange().getValues();
  var headers = data[0];

  var emailIdx = headers.indexOf('email');
  var orgIdIdx = headers.indexOf('org_id');
  var roleIdx = headers.indexOf('role');
  var nameIdx = headers.indexOf('display_name');
  var statusIdx = headers.indexOf('status');

  if (emailIdx === -1 || roleIdx === -1 || statusIdx === -1) {
    throw new Error('[' + context + '] User_Directory has invalid column structure. Expected email, role, status.');
  }

  // Iterate to find matching user profile
  for (var i = 1; i < data.length; i++) {
    var email = data[i][emailIdx] ? data[i][emailIdx].toString().trim().toLowerCase() : '';
    if (email === userEmail.trim().toLowerCase()) {
      var status = data[i][statusIdx] ? data[i][statusIdx].toString().trim().toLowerCase() : 'inactive';
      
      if (status !== 'active') {
        throw new Error('[' + context + '] Access denied: User profile "' + userEmail + '" is disabled or inactive.');
      }

      var role = data[i][roleIdx].toString().trim();
      var orgId = orgIdIdx !== -1 && data[i][orgIdIdx] ? data[i][orgIdIdx].toString().trim() : null;
      var displayName = nameIdx !== -1 && data[i][nameIdx] ? data[i][nameIdx].toString().trim() : userEmail;

      // Fetch permissions from policy map
      var scopes = getPermissionsForRole(role);

      return {
        orgId: orgId,
        role: role,
        displayName: displayName,
        authorizedScopes: scopes
      };
    }
  }

  // If user not found in registry, default deny access
  throw new Error('[' + context + '] Access denied: Email "' + userEmail + '" is not registered in the system.');
}

/**
 * Validates whether the resolved user context is permitted to perform the specified action.
 *
 * @param {Object} roleContext — User context returned from `getUserRoleContext()`.
 * @param {string} action — The targeted operation/permission scope to check.
 * @returns {boolean} True if authorized.
 * @throws {Error} If unauthorized (for inline policy blocking).
 */
function enforceRolePolicy(roleContext, action) {
  var context = 'Security.enforceRolePolicy';

  if (!roleContext || !roleContext.authorizedScopes) {
    throw new Error('[' + context + '] Invalid authorization context.');
  }

  var scopes = roleContext.authorizedScopes;

  // Super-Admins bypass all policy restrictions
  if (scopes.indexOf('*') > -1) {
    return true;
  }

  // Evaluate if action matches permissions
  if (scopes.indexOf(action) > -1) {
    return true;
  }

  throw new Error(
    '[' + context + '] Security policy violation: User with role "' + 
    roleContext.role + '" is not authorized for scope: "' + action + '".'
  );
}

/**
 * Validates if the user is a Super-Admin.
 *
 * @param {string} userEmail — The session email to evaluate.
 * @returns {boolean} True if user is a registered active Super-Admin.
 */
function isSuperAdmin(userEmail) {
  try {
    var context = getUserRoleContext(userEmail);
    return context.role === 'Super-Admin';
  } catch (e) {
    return false;
  }
}

/**
 * Builds the text-based tenant boundary enforcement instruction for the Gemini prompt.
 * Forces the LLM to restrict its context analysis to a single tenant's scope.
 *
 * @param {string} orgId — The tenant organization ID.
 * @returns {string} The prompt instruction segment.
 */
function buildTenantBoundaryString(orgId) {
  if (!orgId || orgId.trim() === '') {
    // If no org ID, default to administrative context (Super-Admin portfolio mode)
    return 'Tenant Boundary Mode: Super-Admin Administrative Context. You are authorized to review all aggregated tenant files.';
  }

  return (
    'CRITICAL SECURITY BOUNDARY: You are operating in a multi-tenant environment. ' +
    'You are strictly restricted to processing data and generating insights for Organization ID: [' + orgId + ']. ' +
    'Do not reference, leak, or merge any data, benchmarks, or context from other organizations. ' +
    'All output recommendations must strictly adhere to the limits of Org ID: [' + orgId + '].'
  );
}

// ============================================================================
// TEST FUNCTIONS
// ============================================================================

/**
 * Mock context test for role policy verification.
 */
function test_enforceRolePolicy() {
  console.log('=== test_enforceRolePolicy ===');
  
  var mockUserContext = {
    orgId: 'org_test_1',
    role: 'Data-Contributor',
    displayName: 'Test User',
    authorizedScopes: ['INPUT_DATA', 'VIEW_OWN_SUBMISSIONS']
  };

  // 1. Check valid operation
  var pass = enforceRolePolicy(mockUserContext, 'INPUT_DATA');
  console.log('Authorised action check: ' + pass);
  if (!pass) throw new Error('Valid action test failed');

  // 2. Check unauthorized operation
  var threw = false;
  try {
    enforceRolePolicy(mockUserContext, 'GENERATE_REPORT');
  } catch (e) {
    threw = true;
    console.log('Intercepted policy block: ' + e.message);
  }
  if (!threw) throw new Error('Security did not throw policy block exception');

  console.log('✅ test_enforceRolePolicy PASSED');
}
