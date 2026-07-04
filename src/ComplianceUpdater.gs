/**
 * @fileoverview Weekly Compliance Regulatory Auto-Updater.
 *
 * Scans international regulatory sources (EFRAG, ISSB, eur-lex), crawls contents,
 * uses Gemini to identify changes or new mandates, updates the Compliance Rules database,
 * and notifies affected tenants. Runs weekly (Sunday 3:00 AM UTC).
 *
 * @project PhiSCES — ESG Compliance & Sustainability Platform
 * @version 1.0.0
 */

/**
 * Main cron function. Iterates over registered regulatory sources and checks for updates.
 */
function runWeeklyComplianceUpdate() {
  var context = 'ComplianceUpdater.runWeeklyComplianceUpdate';
  console.info('[' + context + '] Starting weekly regulatory scan.');

  try {
    var sources = listSources(); // From RegulatorySourceRegistry.gs
    
    sources.forEach(function(source) {
      try {
        // 1. Fetch raw target content
        var rawContent = fetchRegulatorySource(source);
        if (!rawContent || rawContent.trim() === '') {
          console.warn('[' + context + '] Source returned empty content: ' + source.id);
          return;
        }

        // 2. Perform intelligent AI-driven diffing
        var changeSet = diffAgainstCurrentRules(source.framework, rawContent);

        // 3. Persist modifications if updates found
        if (changeSet && (changeSet.added.length > 0 || changeSet.modified.length > 0 || changeSet.superseded.length > 0)) {
          applyRuleChanges(source.framework, changeSet);
          
          // Log update details
          logComplianceUpdate(source.framework, source.url, changeSet);

          // 4. Notify stakeholders (Admin digest and tailored tenant alerts)
          notifyStakeholders(source.framework, changeSet);
        } else {
          console.info('[' + context + '] No regulatory updates detected for source: ' + source.id);
        }

      } catch (innerError) {
        logError(context + '.' + source.id, innerError);
      }
    });

  } catch (error) {
    logError(context, error);
  }
}

/**
 * Crawls a target URL using UrlFetchApp.
 * Handles content length restrictions and basic XML parsing.
 *
 * @param {Object} source — Mapped source config.
 * @returns {string} Raw crawled content text.
 */
function fetchRegulatorySource(source) {
  var context = 'ComplianceUpdater.fetchRegulatorySource';
  
  var options = {
    method: 'get',
    followRedirects: true,
    muteHttpExceptions: true
  };

  try {
    var response = UrlFetchApp.fetch(source.url, options);
    var code = response.getResponseCode();
    
    if (code !== 200) {
      console.warn('[' + context + '] Crawl failed for URL: ' + source.url + '. Status: ' + code);
      return '';
    }

    var content = response.getContentText();

    if (source.type === 'rss') {
      // Basic extraction of item titles and descriptions from XML feeds
      return parseRssContent(content);
    }

    // Return stripped text for html pages (mock stripping tags to reduce tokens)
    return content.replace(/<[^>]*>/g, ' ').substring(0, 10000); // limit to 10k chars to fit context

  } catch (e) {
    console.warn('[' + context + '] Network error fetching URL: ' + source.url + ' : ' + e.message);
    return '';
  }
}

/**
 * Extracts titles and descriptions from XML RSS structure.
 */
function parseRssContent(xmlText) {
  try {
    var document = XmlService.parse(xmlText);
    var root = document.getRootElement();
    var channel = root.getChild('channel');
    if (!channel) return xmlText;

    var items = channel.getChildren('item');
    var list = [];
    items.forEach(function(item) {
      var title = item.getChildText('title') || '';
      var desc = item.getChildText('description') || '';
      list.push('Title: ' + title + ' | Desc: ' + desc);
    });

    return list.join('\n');
  } catch (e) {
    return xmlText.substring(0, 5000); // Fallback to raw text truncated
  }
}

/**
 * Prompts Gemini to analyze changes by comparing current database rules
 * with new raw updates fetched from crawled websites.
 *
 * @returns {Object} JSON change changeset: `{ added[], modified[], superseded[], digest }`
 */
function diffAgainstCurrentRules(framework, newContent) {
  var context = 'ComplianceUpdater.diffAgainstCurrentRules';

  // Fetch currently loaded rules
  var currentRules = getActiveRulesForFramework(framework);

  var systemInstruction = 
    'You are the PhiSCES Regulatory Change Analyzer. Compare the organization\'s currently registered compliance rules ' +
    'with newly crawled regulatory updates. Identify new requirements, modified rules, or superseded/deprecated entries. ' +
    'Return a JSON object matching this structure:\n' +
    '{\n' +
    '  "added": [\n' +
    '    { "rule_id": "CSRD_E1_2", "category": "Climate Change", "text": "New Scope 3 disclosure mandates...", "effective_date": "2027-01-01", "source_url": "..." }\n' +
    '  ],\n' +
    '  "modified": [\n' +
    '    { "rule_id": "CSRD_E1_1", "text": "Modified reporting thresholds..." }\n' +
    '  ],\n' +
    '  "superseded": ["CSRD_OLD_1"],\n' +
    '  "digest": "EFRAG issued updated climate guidelines adding Category 15 Scope 3 exclusions."\n' +
    '}\n' +
    'Do not include markdown code blocks in the output.';

  var prompt = JSON.stringify({
    framework: framework,
    current_database_rules: currentRules,
    newly_crawled_updates: newContent
  });

  var response = callGeminiAPI('tester@example.com', systemInstruction, prompt);

  try {
    return JSON.parse(response);
  } catch (e) {
    console.warn('[' + context + '] AI failed to generate valid changeset: ' + e.message);
    return null;
  }
}

/**
 * Resolves current database rules.
 */
function getActiveRulesForFramework(framework) {
  var activeSpreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = activeSpreadsheet.getSheetByName('Compliance_Rules');
  if (!sheet) return [];

  var data = sheet.getDataRange().getValues();
  var headers = data[0];
  var rules = [];

  for (var i = 1; i < data.length; i++) {
    if (data[i][1] && data[i][1].toString().trim() === framework && data[i][8] === 'active') { // Col B framework, Col I status
      rules.push({
        rule_id: data[i][0].toString(),
        category: data[i][2].toString(),
        text: data[i][3].toString()
      });
    }
  }

  return rules;
}

/**
 * Writes the changeset rules directly into the Compliance_Rules table.
 */
function applyRuleChanges(framework, changeSet) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName('Compliance_Rules');
  if (!sheet) return;

  var timestamp = getCurrentTimestamp();

  // 1. Process added rules (marked as upcoming pending admin review)
  changeSet.added.forEach(function(rule) {
    sheet.appendRow([
      rule.rule_id,
      framework,
      rule.category,
      rule.text,
      rule.effective_date || '',
      '', // supersedes_rule_id
      rule.source_url || '',
      '1.0.0', // version
      'upcoming',
      timestamp,
      'AI added via weekly update feed.'
    ]);
  });

  // 2. Process modified rules
  var data = sheet.getDataRange().getValues();
  changeSet.modified.forEach(function(rule) {
    for (var i = 1; i < data.length; i++) {
      if (data[i][0] && data[i][0].toString().trim() === rule.rule_id) {
        sheet.getRange(i + 1, 4).setValue(rule.text); // Update requirement text (Col D)
        sheet.getRange(i + 1, 10).setValue(timestamp); // Col J last_updated
        sheet.getRange(i + 1, 9).setValue('upcoming'); // Mark upcoming for review
        break;
      }
    }
  });

  // 3. Process superseded rules
  changeSet.superseded.forEach(function(ruleId) {
    for (var i = 1; i < data.length; i++) {
      if (data[i][0] && data[i][0].toString().trim() === ruleId) {
        sheet.getRange(i + 1, 9).setValue('superseded');
        break;
      }
    }
  });
}

/**
 * Logs updates into Compliance_Update_Log.
 */
function logComplianceUpdate(framework, url, changeSet) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName('Compliance_Update_Log');
  if (!sheet) return;

  var updateId = generateRowId();
  var timestamp = getCurrentTimestamp();

  sheet.appendRow([
    updateId,
    timestamp,
    framework,
    url,
    changeSet.added.length,
    changeSet.modified.length,
    changeSet.superseded.length,
    changeSet.digest,
    'pending',
    '' // reviewed_by
  ]);
}

/**
 * Emails changesets to the Super-Admin and sends tailored alerts to affected organizations.
 */
function notifyStakeholders(framework, changeSet) {
  var timestamp = getCurrentTimestamp();
  
  // 1. Super-Admin Notification
  try {
    var adminEmail = getScriptProperty('SUPER_ADMIN_EMAIL');
    var subject = '⚖️ Notice: Weekly Compliance Update Found Changes [' + framework + ']';
    var body = '<h2>Weekly Compliance Change Digest</h2>' +
               '<p>The scanner detected updates in regulatory rules for: <b>' + framework + '</b>.</p>' +
               '<p><b>Summary:</b> ' + changeSet.digest + '</p>' +
               '<ul>' +
               '<li><b>New Rules Added:</b> ' + changeSet.added.length + '</li>' +
               '<li><b>Rules Modified:</b> ' + changeSet.modified.length + '</li>' +
               '<li><b>Rules Superseded:</b> ' + changeSet.superseded.length + '</li>' +
               '</ul>' +
               '<p>Rules are staged as <b>upcoming</b>. Log in to approve changes.</p>';
    sendEmail(adminEmail, subject, body);
  } catch (e) {
    console.warn('Admin notification email failed: ' + e.message);
  }

  // 2. Identify affected tenant organizations and send alerts (tailored based on framework)
  var activeSpreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  var orgSheet = activeSpreadsheet.getSheetByName('Org_Registry');
  if (!orgSheet) return;

  var data = orgSheet.getDataRange().getValues();
  for (var i = 1; i < data.length; i++) {
    var orgFw = data[i][5] ? data[i][5].toString().trim() : '';
    if (orgFw === framework) {
      var orgName = data[i][1].toString();
      var managerEmail = getManagerEmailForOrg(data[i][0].toString());

      if (managerEmail) {
        try {
          var tenantSubject = '⚖️ Compliance Alert: Evolving Regulatory Rules for ' + orgName;
          var tenantBody = '<h2>Regulatory Update Notification</h2>' +
                           '<p>Dear Sustainability Manager,</p>' +
                           '<p>Evolving compliance requirements have been recorded under your active framework: <b>' + framework + '</b>.</p>' +
                           '<p><b>Impact Summary:</b> ' + changeSet.digest + '</p>' +
                           '<p>These rules are staged to take effect per the official regulatory timelines. No action is required at this time. ' +
                           'Your compliance reports will automatically integrate these definitions upon activation.</p>';
          sendEmail(managerEmail, tenantSubject, tenantBody);
        } catch (err) {
          console.warn('Tenant notification email failed for manager ' + managerEmail + ' : ' + err.message);
        }
      }
    }
  }
}

/**
 * Locates the manager email.
 */
function getManagerEmailForOrg(orgId) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName('User_Directory');
  if (!sheet) return null;

  var data = sheet.getDataRange().getValues();
  for (var i = 1; i < data.length; i++) {
    if (data[i][1] && data[i][1].toString().trim() === orgId && 
        data[i][2].toString().trim() === 'Sustainability-Manager') {
      return data[i][0].toString().trim();
    }
  }
  return null;
}
