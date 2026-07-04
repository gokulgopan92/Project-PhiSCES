/**
 * @fileoverview Declarative Role-Based Access Control (RBAC) Policies.
 *
 * Defines the core permissions matrix, action scopes, and AI-native safety overrides
 * for Project PhiSCES.
 *
 * @project PhiSCES — ESG Compliance & Sustainability Platform
 * @version 1.0.0
 */

/**
 * Master mapping of roles to authorized action scopes.
 * Supports wildcards (*) for administrative roles.
 */
var ROLE_PERMISSIONS = {
  'Super-Admin': ['*'],
  
  'Sustainability-Manager': [
    'INPUT_DATA',
    'VERIFY_DATA',
    'VIEW_DASHBOARD',
    'GENERATE_REPORT',
    'VIEW_RECOMMENDATIONS',
    'MANUAL_RECLASSIFY',
    'TRIGGER_SHADOW_LOOP',
    'AI_ASSISTED_CORRECTION'
  ],
  
  'Data-Contributor': [
    'INPUT_DATA',
    'VIEW_OWN_SUBMISSIONS',
    'AI_ASSISTED_VALIDATION'
  ],
  
  'Executive-Sponsor': [
    'VIEW_DASHBOARD',
    'VIEW_REPORTS',
    'VIEW_BENCHMARKS'
  ]
};

/**
 * AI-native security scopes. Defines actions that require mandatory AI context checking
 * or tenant boundary prompt injection.
 */
var AI_SECURITY_POLICIES = {
  'PROMPT_INJECTION_SCAN': true, // Scan incoming queries for bypass attempts
  'ANOMALY_DETECTION_LEVEL': 'high', // Run AI checks on all incoming ledger entries
  'CLARIFICATION_THRESHOLD': 0.95 // Confidence threshold for auto-processing compliance
};

/**
 * Returns the array of authorized action scopes for a given role.
 * Fallback returns empty array (deny by default).
 *
 * @param {string} role — The user role.
 * @returns {string[]} List of permitted scopes.
 */
function getPermissionsForRole(role) {
  if (ROLE_PERMISSIONS.hasOwnProperty(role)) {
    return ROLE_PERMISSIONS[role];
  }
  return [];
}
