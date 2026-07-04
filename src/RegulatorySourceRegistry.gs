/**
 * @fileoverview Regulatory Source Registry Module.
 *
 * Maintains a declarative registry of all RSS feeds, HTML URL targets, and documentation endpoints
 * crawled by the weekly compliance regulatory updater.
 *
 * @project PhiSCES — ESG Compliance & Sustainability Platform
 * @version 1.0.0
 */

/**
 * Static registry of tracking sources.
 * Includes frameworks mapping, scraping types, and document boundaries.
 */
var REGULATORY_SOURCES = [
  {
    id: 'efrag-esrs',
    framework: 'EU-CSRD',
    name: 'EFRAG European Sustainability Reporting Standards',
    url: 'https://efrag.org/lab6',
    type: 'html',
    lastChecked: null
  },
  {
    id: 'eu-oj-rss',
    framework: 'EU-CSRD',
    name: 'EU Official Journal RSS',
    url: 'https://eur-lex.europa.eu/JOIndex.do?ihere=JO',
    type: 'rss',
    lastChecked: null
  },
  {
    id: 'ifrs-issb',
    framework: 'Global-ISSB',
    name: 'IFRS ISSB Standards Update Feed',
    url: 'https://ifrs.org/news-and-events/updates/issb-updates/',
    type: 'html',
    lastChecked: null
  },
  {
    id: 'gri-standards',
    framework: 'Voluntary-SME',
    name: 'GRI Standards Global Reporting Feed',
    url: 'https://globalreporting.org/news/',
    type: 'html',
    lastChecked: null
  },
  {
    id: 'defra-factors',
    framework: 'ALL',
    name: 'UK DEFRA Emission Factors Publication Feed',
    url: 'https://gov.uk/government/publications',
    type: 'html',
    lastChecked: null
  }
];

/**
 * Returns all active regulatory sources, optionally filtered by compliance framework.
 *
 * @param {string} [framework] — Framework to filter.
 * @returns {Object[]} Matching sources list.
 */
function listSources(framework) {
  if (framework) {
    return REGULATORY_SOURCES.filter(function(src) {
      return src.framework === framework || src.framework === 'ALL';
    });
  }
  return REGULATORY_SOURCES;
}

/**
 * Adds a new source to the registry at runtime (in-memory for active session).
 *
 * @param {Object} sourceConfig — `{ id, framework, name, url, type }`
 */
function addSource(sourceConfig) {
  var requiredFields = ['id', 'framework', 'name', 'url', 'type'];
  var check = validateRequiredFields(sourceConfig, requiredFields);
  if (!check.valid) {
    throw new Error('[Registry] Cannot register source: missing fields: ' + check.missingFields.join(', '));
  }
  
  REGULATORY_SOURCES.push(sourceConfig);
}

/**
 * Removes a source from registry by ID.
 *
 * @param {string} sourceId — Source identifier.
 */
function removeSource(sourceId) {
  REGULATORY_SOURCES = REGULATORY_SOURCES.filter(function(src) {
    return src.id !== sourceId;
  });
}
