# Project PhiSCES — System Design & Implementation Plan

## Background

Project PhiSCES (**P**urpose, **H**uman, **P**lanet, **P**rosperity, **P**rinciples **I**ntegrated **S**ystem for **C**omprehensive **E**SG **S**tandards) is an AI-powered ESG compliance and sustainability platform. It transforms ESG compliance from a manual burden into an automated, strategic asset by combining deterministic compliance logic with probabilistic AI insights.

The platform runs on a **fully serverless Google ecosystem** (AppSheet, Google Sheets, Google Drive, Firestore, Apps Script, Gemini REST API) and uses a **Hub-and-Spoke multi-tenant topology** to isolate client data while enabling portfolio-level aggregation for a Super-Admin.

---

## System Architecture Overview

```mermaid
graph TB
    subgraph "Frontend Layer"
        AS["Google AppSheet<br/>(UX Dashboard)"]
    end

    subgraph "Orchestration Layer"
        GAS["Google Apps Script<br/>(Antigravity Engine)"]
    end

    subgraph "Structured Data Layer"
        subgraph "Hub (Super-Admin)"
            MH["Master Hub Sheet<br/>(Aggregated Ledger)"]
            UD["User Directory Sheet"]
            WM["Weight Matrix Sheet"]
            CR["Compliance_Rules Sheet"]
        end
        subgraph "Spokes (Per Client)"
            CS1["Client Spoke Sheet 1"]
            CS2["Client Spoke Sheet 2"]
            CSn["Client Spoke Sheet N"]
        end
    end

    subgraph "Unstructured Data Layer"
        GD["Google Drive<br/>(PDFs, Reports, Peer Stories)"]
        FS["Cloud Firestore<br/>(Vector Store for RAG)"]
    end

    subgraph "AI Layer"
        GAPI["Gemini REST API<br/>(generativelanguage.googleapis.com)"]
        EMBED["Vertex AI Embeddings API<br/>(text-embedding-005)"]
    end

    subgraph "External Sources"
        REG["Regulatory RSS/URLs<br/>(EFRAG, ISSB, EU OJ)"]
    end

    AS <-->|"RBAC-filtered views"| GAS
    GAS <-->|"Read/Write structured data"| MH
    GAS <-->|"Role lookups"| UD
    GAS <-->|"Weight configs"| WM
    GAS <-->|"Compliance rules"| CR
    CS1 -->|"Webhook POST"| GAS
    CS2 -->|"Webhook POST"| GAS
    CSn -->|"Webhook POST"| GAS
    GAS -->|"Document ingestion"| GD
    GD -->|"Embed & index"| EMBED
    EMBED -->|"Store vectors"| FS
    GAS <-->|"Semantic search"| FS
    GAS <-->|"Inference requests"| GAPI
    REG -->|"Weekly fetch"| GAS
```

---

## Module Breakdown

The implementation is organized into **8 modules**, ordered by dependency. Each module is self-contained with clear inputs, outputs, and testable deliverables.

---

### Module 1: Data Schema & Sheet Templates

**Purpose:** Establish the foundational data layer — all Google Sheets that power the platform. The schema is designed to be **fully industry-agnostic**, supporting any NACE Rev. 2 sector from heavy manufacturing to professional services.

#### Files to Create

#### [NEW] [sheets/master_hub_template.md](file:///Users/gokul/Documents/Project%20PhiSCES/sheets/master_hub_template.md)
Documentation of the Master Hub Sheet schema:
- `master_emissions_ledger` — Columns: `row_id`, `org_id`, `timestamp`, `scope` (1/2/3), `category`, `activity_type`, `raw_value`, `raw_unit`, `emission_factor_id` (auto-resolved), `co2e_kg` (auto-computed by backend), `data_quality_flag`, `contributor_email`, `verified_by`, `verification_timestamp` — **Users never calculate CO₂e; the system computes it from raw activity data**
- `User_Directory` — Columns: `email`, `org_id`, `role` (Super-Admin / Sustainability-Manager / Data-Contributor / Executive-Sponsor), `display_name`, `onboarded_at`, `status`
- `Weight_Matrix` — Columns: `org_id`, `dimension` (Purpose/Human/Planet/Prosperity/Principles), `weight_pct`, `updated_by`, `updated_at`, `ai_suggested_weight`, `ai_suggestion_status`
- `Org_Registry` — Columns: `org_id`, `org_name`, `industry_nace_code`, `industry_nace_section`, `industry_display_name`, `compliance_framework` (EU-CSRD / Global-ISSB / Voluntary-SME), `onboarded_at`, `spoke_sheet_id`, `spoke_folder_id`
- `AI_Shadow_Log` — Columns: `log_id`, `org_id`, `timestamp`, `current_weights`, `suggested_weights`, `delta_roi_pct`, `status` (pending/approved/rejected), `reviewed_by`
- `Compliance_Rules` — Columns: `rule_id`, `framework` (EU-CSRD / Global-ISSB / Voluntary-SME), `category`, `requirement_text`, `effective_date`, `supersedes_rule_id`, `source_url`, `version`, `status` (active/superseded/upcoming), `last_updated`, `ai_change_summary`
- `Compliance_Update_Log` — Columns: `update_id`, `timestamp`, `framework`, `source_url`, `rules_added`, `rules_modified`, `rules_superseded`, `ai_digest`, `admin_review_status` (pending/acknowledged), `reviewed_by`
- `Industry_Profiles` — Columns: `nace_code`, `nace_section` (A–U), `nace_division`, `display_name`, `description`, `primary_emission_scopes`, `key_emission_categories` (JSON array), `applicable_input_sheets` (JSON array), `materiality_topics` (JSON array), `sector_specific_factors_ref`, `peer_group_id`
- `Emission_Factors_Library` — Columns: `factor_id`, `nace_section`, `nace_code` (nullable — null = all industries), `activity_type`, `fuel_or_source`, `unit`, `co2e_per_unit`, `source` (GHG Protocol / DEFRA / EPA / IPCC), `year`, `region` (global/EU/US/UK), `notes`
- `Industry_Data_Templates` — Columns: `template_id`, `nace_section`, `sheet_name`, `is_required` (boolean), `description` — Maps which input sheets are relevant for which industry sectors
- `Industry_Adaptation_Log` — Columns: `adaptation_id`, `timestamp`, `triggered_by_email`, `org_id`, `raw_industry_input`, `ai_resolved_nace_code`, `ai_generated_profile` (JSON), `consistency_check_passed` (boolean), `consistency_issues` (JSON array, nullable), `status` (auto-approved / pending-review / admin-approved / admin-rejected / admin-modified), `reviewed_by`, `review_timestamp`, `review_notes` — Full audit trail of every AI-generated industry adaptation

#### [NEW] [sheets/client_spoke_template.md](file:///Users/gokul/Documents/Project%20PhiSCES/sheets/client_spoke_template.md)
Documentation of the Client Spoke Sheet schema (cloned per client). **All sheets below are included in the template, but only those relevant to the org's industry are activated** (unhidden) during onboarding based on `Industry_Data_Templates`.

> [!TIP]
> **Raw-data-only design:** End users enter only raw usage data they already have (kWh consumed, liters of fuel, km driven, kg of waste). They **never** need to look up or calculate emission factors or CO₂e values. All carbon computations happen automatically in the backend via `Emission_Factors_Library`.

**Universal sheets** (active for all industries):
- `utility_bills` — Columns: `bill_id`, `type` (electricity/gas/water/steam/cooling), `provider`, `period_start`, `period_end`, `consumption`, `unit` (kWh/m³/liters/therms), `cost`, `currency`, `grid_region` (optional — for region-specific electricity factors), `uploaded_by`, `upload_timestamp`
- `travel_log` — Columns: `trip_id`, `type` (flight/rail/car/bus/ferry), `origin`, `destination`, `distance_km` (auto-computed if origin+destination given), `class` (economy/business/first for flights), `fuel_type` (petrol/diesel/electric/hybrid for cars), `num_passengers`, `logged_by`, `timestamp`
- `purchased_goods` — Columns: `entry_id`, `supplier_name`, `item_description`, `category` (raw materials/finished goods/services/capital goods), `spend_amount`, `currency`, `quantity`, `unit` (kg/tonnes/units), `logged_by`, `timestamp` — Scope 3 spend-based and activity-based tracking
- `employee_commuting` — Columns: `entry_id`, `mode` (car/bus/rail/bicycle/WFH), `distance_km_one_way`, `days_per_week`, `fuel_type` (for car), `num_employees_using`, `logged_by`, `timestamp`
- `config` — Columns: `key`, `value` (stores org preferences, industry NACE code, compliance framework selection, onboarding questionnaire answers)
- `computed_emissions` — **Read-only output sheet** (auto-populated by the backend). Columns: `row_id`, `source_sheet`, `source_row_id`, `scope` (1/2/3), `category`, `activity_description`, `raw_value`, `raw_unit`, `emission_factor_used`, `factor_source`, `co2e_kg`, `computed_at` — Users can see the computed results and the factors used, but cannot edit

**Industry-specific sheets** (activated based on NACE sector):
- `process_emissions` — For manufacturing/industrial (NACE C, B, D). Columns: `process_id`, `process_name`, `input_material`, `output_product`, `ghg_type` (CO2/CH4/N2O/HFCs/PFCs/SF6/NF3), `quantity_kg`, `measurement_method` (direct-metered/mass-balance/engineering-estimate), `equipment_id`, `logged_by`, `timestamp` — Raw process data; GWP conversion done by backend
- `refrigerant_log` — For any org with cooling/HVAC (NACE C, F, G, I). Columns: `unit_id`, `refrigerant_type` (R-410A/R-134a/R-32/etc.), `initial_charge_kg`, `recharge_kg_this_period`, `logged_by`, `timestamp` — User just logs the refrigerant type and recharge amounts; backend applies GWP factors and leakage calculations
- `waste_disposal` — For manufacturing, construction, mining (NACE B, C, F, E). Columns: `waste_id`, `waste_type` (paper/plastic/organic/metal/construction/chemical/electronic), `disposal_method` (landfill/incineration/recycling/composting), `quantity_kg`, `hazardous` (boolean), `logged_by`, `timestamp` — Raw waste quantities; emission factors applied by backend
- `fuel_combustion` — For orgs with on-site fuel burning (NACE A, B, C, D, H). Columns: `entry_id`, `fuel_type` (natural gas/diesel/propane/coal/biomass/HFO), `quantity`, `unit` (liters/m³/kg/therms), `equipment` (boiler/generator/furnace/vehicle), `logged_by`, `timestamp` — Scope 1 direct emissions from fuel; conversion factors applied automatically
- `water_usage` — For water-intensive industries (NACE A, B, C, E). Columns: `entry_id`, `source` (mains/borehole/river/recycled), `volume_m3`, `treatment_type` (municipal/on-site/none), `discharge_destination` (sewer/river/ocean/evaporation), `logged_by`, `timestamp`

#### NACE Rev. 2 Industry Coverage

The `Industry_Profiles` table will be pre-populated with profiles for all 21 NACE sections:

| NACE Section | Industry Sector | Example Sub-Industries | Key Emission Categories |
|---|---|---|---|
| A | Agriculture, Forestry, Fishing | Crop farming, livestock, aquaculture | Enteric fermentation, soil N₂O, land use change |
| B | Mining & Quarrying | Coal, metals, oil/gas extraction | Fugitive methane, diesel equipment, blasting |
| C | Manufacturing | Semiconductor, automotive, food, chemicals, textiles, pharma, steel, cement | Process emissions, industrial heat, chemical reactions, fluorinated gases |
| D | Electricity, Gas, Steam | Power generation, grid distribution | Fuel combustion, grid losses, fugitive gas |
| E | Water & Waste Management | Water treatment, sewage, recycling | Wastewater CH₄/N₂O, landfill methane |
| F | Construction | Building, civil engineering, demolition | Embodied carbon, diesel machinery, concrete/steel |
| G | Wholesale & Retail Trade | Supermarkets, e-commerce, distribution | Refrigeration, logistics, packaging |
| H | Transportation & Storage | Airlines, shipping, trucking, warehousing | Fuel combustion (jet/diesel/HFO), fleet mileage |
| I | Accommodation & Food Service | Hotels, restaurants, catering | Kitchen gas, refrigerants, food waste, laundry |
| J | Information & Communication | Software, telecoms, data centres, media | Data centre energy, network equipment, e-waste |
| K | Financial & Insurance | Banking, asset management, insurance | Financed emissions (Scope 3 Cat 15), office energy |
| L | Real Estate | Property management, REITs | Building energy, tenant emissions, embodied carbon |
| M | Professional & Scientific | Consulting, legal, R&D, architecture | Office energy, business travel, commuting |
| N | Administrative & Support | Staffing, security, cleaning, facilities | Fleet fuel, cleaning chemicals, office energy |
| O | Public Administration & Defence | Government, military, regulatory | Fleet, building energy, procurement |
| P | Education | Schools, universities, training | Campus energy, commuting, labs |
| Q | Health & Social Work | Hospitals, clinics, care homes | Anaesthetic gases, medical waste, energy |
| R | Arts, Entertainment & Recreation | Sports, museums, gaming, events | Venue energy, event logistics, travel |
| S | Other Service Activities | Trade unions, repair shops, personal care | Office energy, travel, chemicals |
| T | Household Activities | Domestic employers, undifferentiated goods | Household energy, personal transport |
| U | Extraterritorial Organisations | Embassies, international bodies | Office energy, diplomatic travel |

---

### Module 2: Multi-Tenant Ingestion Pipeline (Apps Script Core)

**Purpose:** Build the Spoke-to-Hub data flow — the backbone of multi-tenancy.

#### Files to Create

#### [NEW] [src/SpokeClient.gs](file:///Users/gokul/Documents/Project%20PhiSCES/src/SpokeClient.gs)
- `pushDataToMasterHub(rowData)` — Triggered on edit in a Spoke sheet. Packages the row, appends `org_id` from Script Properties, POSTs to Master Hub webhook URL via `UrlFetchApp`. Includes retry logic and error logging.
- `onEditTrigger(e)` — The installable trigger handler that filters relevant sheet changes and calls `pushDataToMasterHub`.

#### [NEW] [src/HubReceiver.gs](file:///Users/gokul/Documents/Project%20PhiSCES/src/HubReceiver.gs)
- `doPost(e)` — Receives JSON payload from Spoke clients. Validates `org_id` against `Org_Registry`, **computes CO₂e from raw activity data**, appends enriched row to `master_emissions_ledger`. Returns JSON success/error.
- `validateIncomingPayload(payload)` — Industry-aware schema validation helper. Checks required fields, data types, and value ranges. Calls `getIndustryValidationRules()` to apply sector-specific validation (e.g., process emissions require `ghg_type` for manufacturing orgs).
- `getIndustryValidationRules(naceCode)` — Reads `Industry_Profiles` to determine which fields are required/optional for the org's industry sector.
- `resolveEmissionFactors(activityData, naceCode)` — Looks up the correct emission factor from `Emission_Factors_Library` based on activity type and the org's NACE code. Falls back to generic factors if no industry-specific factor exists.
- `computeEmissions(rawActivityData, naceCode)` — **Core carbon computation function.** Takes raw usage data (kWh, liters, km, kg) and multiplies by the resolved emission factor to produce CO₂e in kg. Handles unit conversions (e.g., therms → kWh, gallons → liters). Writes the computed result to both `master_emissions_ledger` and the Spoke's `computed_emissions` sheet so the user can see the result.

#### [NEW] [src/Utils.gs](file:///Users/gokul/Documents/Project%20PhiSCES/src/Utils.gs)
- `getScriptProperty(key)` — Wrapper for `PropertiesService.getScriptProperties().getProperty(key)`.
- `logError(context, error)` — Structured error logging to a dedicated `error_log` sheet.
- `generateRowId()` — UUID generator for unique row identification.
- `getSheetByName(spreadsheetId, sheetName)` — Safe sheet accessor with error handling.

---

### Module 3: Security & RBAC Enforcement

**Purpose:** Implement role-based access control and tenant isolation at the Apps Script level.

#### Files to Create

#### [NEW] [src/Security.gs](file:///Users/gokul/Documents/Project%20PhiSCES/src/Security.gs)
- `getUserRoleContext(userEmail)` — Reads `User_Directory` sheet, returns `{ orgId, role, displayName, authorizedScopes }`. Throws if user not found.
- `enforceRolePolicy(roleContext, action)` — Policy engine that checks whether a role is authorized for a given action (e.g., `GENERATE_REPORT`, `VIEW_PORTFOLIO`, `INPUT_DATA`, `MODIFY_WEIGHTS`).
- `buildTenantBoundaryString(orgId)` — Returns the system instruction enforcement string: `"Tenant Boundary Enforcement: You are processing data strictly restricted to Org_ID: [orgId]..."`.
- `isSupeAdmin(userEmail)` — Quick check against `User_Directory` for Super-Admin status.

#### [NEW] [src/RBACPolicies.gs](file:///Users/gokul/Documents/Project%20PhiSCES/src/RBACPolicies.gs)
- `ROLE_PERMISSIONS` constant — A declarative permissions map:
  ```
  {
    "Data-Contributor": ["INPUT_DATA", "VIEW_OWN_SUBMISSIONS"],
    "Sustainability-Manager": ["INPUT_DATA", "VERIFY_DATA", "VIEW_DASHBOARD", "GENERATE_REPORT", "VIEW_RECOMMENDATIONS"],
    "Executive-Sponsor": ["VIEW_DASHBOARD", "VIEW_REPORTS"],
    "Super-Admin": ["*"]  // all permissions
  }
  ```

---

### Module 4: AI Orchestration — Gemini Integration (Antigravity Engine)

**Purpose:** Build the dual-path AI routing engine — deterministic compliance queries and probabilistic RAG insights. All AI interactions are **industry-context-aware**: the system instruction layer injects the org's sector profile so Gemini can apply domain-specific knowledge.

#### Files to Create

#### [NEW] [src/GeminiConnector.gs](file:///Users/gokul/Documents/Project%20PhiSCES/src/GeminiConnector.gs)
Uses the **Gemini REST API** (`generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent`) with API key authentication:
- `callGeminiAPI(userEmail, systemInstruction, targetPayload)` — Core inference wrapper. Calls `getUserRoleContext()` first, enforces role restrictions, embeds tenant boundary string **and industry context string** in system instruction, then calls the Gemini REST endpoint via `UrlFetchApp` with the API key from Script Properties (`GEMINI_API_KEY`). Returns parsed response.
- `buildGeminiRequest(systemInstruction, userPrompt, contextData)` — Constructs the Gemini API request body: `{ contents: [...], systemInstruction: {...}, generationConfig: { temperature, topK, topP, maxOutputTokens } }`.
- `parseGeminiResponse(response)` — Extracts `candidates[0].content.parts[0].text` from API response, handles error states (quota, safety blocks, malformed responses).
- `GEMINI_CONFIG` constant — `{ model: "gemini-2.0-flash", apiVersion: "v1beta", baseUrl: "https://generativelanguage.googleapis.com" }`.

#### [NEW] [src/IndustryAdapter.gs](file:///Users/gokul/Documents/Project%20PhiSCES/src/IndustryAdapter.gs)
The **self-adaptive** industry abstraction layer. When an existing profile is found, it returns it directly. When a user inputs an industry that doesn't exist in the library, it uses Gemini to generate a validated profile in real-time.

**Core lookup functions** (used by ComplianceEngine, InsightsEngine, ShadowLoop):
- `getIndustryProfile(orgId)` — Reads `Org_Registry` to get the org's NACE code, then fetches the full profile from `Industry_Profiles`. Returns `{ naceCode, naceSection, displayName, primaryEmissionScopes, keyEmissionCategories, applicableInputSheets, materialityTopics, peerGroupId }`.
- `getApplicableInputSheets(naceCode)` — Returns the list of Spoke input sheets that should be active for this industry.
- `getMaterialityTopics(naceCode, framework)` — Returns the CSRD/ISSB double materiality topics relevant to this industry sector.
- `getIndustryEmissionFactors(naceCode, activityType)` — Fetches industry-specific emission factors from `Emission_Factors_Library`. Falls back to generic factors if no sector-specific match exists.
- `buildIndustryContextString(orgId)` — Constructs a system instruction string for Gemini with full sector context.
- `getPeerGroup(naceCode)` — Returns the peer group ID for benchmarking (orgs in the same NACE section).

**Adaptive Industry Intelligence** (triggered during onboarding when an unknown industry is entered):
- `resolveIndustry(rawIndustryInput)` — The smart entry point. Takes freeform text (e.g., "semiconductor fabrication", "space tourism", "vertical farming"). First attempts fuzzy matching against existing `Industry_Profiles` display names and descriptions. If a match is found with high confidence (≥ 0.85), returns the existing profile. If no match or low confidence, calls `aiGenerateIndustryProfile()`. Returns `{ matched: boolean, profile: {...}, isNewlyGenerated: boolean }`.
- `aiGenerateIndustryProfile(rawIndustryInput, existingProfiles)` — Calls Gemini with a structured prompt that includes:
  1. The user's freeform industry description
  2. The full existing `Industry_Profiles` table as context (for consistency)
  3. The list of all NACE Rev. 2 codes and sections
  4. Instructions to output a complete profile in JSON format:
     ```
     {
       naceCode: "C26.1",        // Best-fit NACE code (can be division/group level)
       naceSection: "C",
       displayName: "Semiconductor Fabrication",
       description: "Manufacturing of electronic components, integrated circuits...",
       primaryEmissionScopes: [1, 2, 3],
       keyEmissionCategories: ["fluorinated gases (PFCs, SF6, NF3)", "ultra-pure water usage", "cleanroom HVAC energy", "chemical waste", ...],
       applicableInputSheets: ["process_emissions", "refrigerant_log", "waste_disposal", "supply_chain_log", "utility_bills"],
       materialityTopics: ["water stress", "hazardous chemicals", "energy intensity", "e-waste", "supply chain minerals"],
       suggestedEmissionFactors: [{activityType: "PFC usage", factor: ..., source: "IPCC AR6", ...}],
       peerGroupId: "C-electronics",
       reasoning: "Classified under NACE C26.1 because..."
     }
     ```
- `validateProfileConsistency(newProfile, existingProfiles)` — Runs a set of deterministic consistency checks before the profile is persisted:
  1. **NACE code validity:** Confirms the AI-suggested NACE code is a real NACE Rev. 2 code
  2. **No duplicate profiles:** Ensures no existing profile already covers this exact NACE code
  3. **Emission factor coherence:** Checks that suggested emission factors don't conflict with existing factors for the same NACE section (e.g., two different CO₂e values for the same activity)
  4. **Input sheet validity:** Confirms all `applicableInputSheets` reference real sheet names in the Spoke template
  5. **Peer group alignment:** Validates the peer group exists or flags that a new peer group will be created
  6. Returns `{ valid: boolean, issues: [{type, severity, message}] }`
- `persistNewProfile(validatedProfile, triggeredByEmail, orgId)` — Atomically writes the new profile to `Industry_Profiles`, adds emission factors to `Emission_Factors_Library`, adds template mappings to `Industry_Data_Templates`, and logs the full event to `Industry_Adaptation_Log`.
- `propagateProfileUpdate(naceCode)` — After a profile is persisted, ensures all dependent systems are consistent: updates `Emission_Factors_Library` index, refreshes `Industry_Data_Templates` mappings, and recalculates peer group memberships.
- `notifySuperAdminOfNewIndustry(adaptationLogEntry)` — Sends you (the Super-Admin) a detailed email containing: the raw user input, the AI-generated profile, consistency check results, the reasoning chain, and a deep link to the Admin Console to **approve**, **reject**, or **modify** the profile. If rejected, the org's Spoke is reconfigured to a fallback generic profile.

**Super-Admin Review Flow:**
```mermaid
sequenceDiagram
    participant User as New User (Onboarding)
    participant IA as IndustryAdapter.gs
    participant Gemini as Gemini API
    participant Sheet as Industry_Profiles Sheet
    participant Log as Industry_Adaptation_Log
    participant Admin as Super-Admin (You)

    User->>IA: "Semiconductor Fabrication"
    IA->>IA: resolveIndustry() — fuzzy match fails
    IA->>Gemini: aiGenerateIndustryProfile()
    Gemini-->>IA: Generated profile (JSON)
    IA->>IA: validateProfileConsistency()
    alt Consistency check passes
        IA->>Sheet: persistNewProfile() (status: pending-review)
        IA->>Log: Log adaptation event
        IA-->>User: Proceed with onboarding (profile active)
        IA->>Admin: Email notification with review link
        Admin->>Sheet: Approve / Reject / Modify
        Admin->>Log: Update review status
    else Consistency issues found
        IA->>Log: Log issues
        IA->>Admin: Urgent email with issues
        IA-->>User: Proceed with closest parent NACE section profile
    end
```

#### [NEW] [src/ComplianceEngine.gs](file:///Users/gokul/Documents/Project%20PhiSCES/src/ComplianceEngine.gs)
- `generateComplianceReport(userEmail, orgId, framework)` — Deterministic path. Loads the org's `IndustryProfile`, fetches structured data from Sheets, applies **industry-specific** calculations (GHG Protocol scopes, CSRD double materiality filtered by sector-relevant topics), calls Gemini for narrative generation with strict factual grounding.
- `calculateScopeEmissions(orgId, scope)` — Aggregates emissions data from the master ledger for a specific scope (1, 2, or 3). Uses `IndustryAdapter.getIndustryEmissionFactors()` for sector-correct factors.
- `applyEmissionFactors(activityData, naceCode)` — Applies **industry-specific** emission factors to raw activity data. A semiconductor fab uses fluorinated gas GWP factors; a logistics company uses diesel/petrol fleet factors.
- `runDoubleMaterialityAssessment(orgId, framework)` — Uses `IndustryAdapter.getMaterialityTopics()` to generate the sector-filtered materiality matrix required by CSRD. Services companies focus on governance/social topics; manufacturers focus on environmental/process topics.

#### [NEW] [src/VectorStore.gs](file:///Users/gokul/Documents/Project%20PhiSCES/src/VectorStore.gs)
Manages the **Firestore vector database** for RAG — handles document embedding, indexing, and semantic search:
- `embedAndIndexDocument(documentContent, metadata)` — Takes a document (PDF text, sustainability report, peer story) and: (1) calls the **Vertex AI Embeddings API** (`text-embedding-005` model) via `UrlFetchApp` to generate a 768-dimensional vector, (2) writes the embedding + metadata + text chunks to a Firestore collection (`rag_documents`) using the Firestore REST API. Metadata includes `{ orgId, documentType, industry, uploadedAt, sourceFileName }`.
- `vectorSearchRelevantDocuments(queryText, orgId, topK)` — Embeds the query text, then performs a **Firestore vector nearest-neighbor search** against the `rag_documents` collection, filtered by `orgId` and/or industry sector. Returns the top-K most semantically relevant document chunks.
- `ingestDriveFolder(orgId)` — Batch ingestion function. Scans an org's Drive folder, extracts text from PDFs (using Gemini's document understanding), and calls `embedAndIndexDocument()` for each. Runs on a schedule or on-demand after document uploads.
- `deleteOrgDocuments(orgId)` — Removes all vectors for an org from Firestore (used during org deactivation).
- `VECTOR_CONFIG` constant — `{ embeddingModel: "text-embedding-005", dimensions: 768, firestoreCollection: "rag_documents", distanceMetric: "COSINE", topKDefault: 5 }`.

#### [NEW] [src/InsightsEngine.gs](file:///Users/gokul/Documents/Project%20PhiSCES/src/InsightsEngine.gs)
- `generateTBLRecommendations(userEmail, orgId)` — Probabilistic path. Loads the org's industry profile, fetches org data from Sheets, performs **semantic search via `VectorStore.vectorSearchRelevantDocuments()`** to retrieve the most relevant peer stories and sustainability reports, constructs RAG context, calls Gemini for Triple Bottom Line recommendations tailored to the sector.
- `fetchDriveContext(orgId, topic)` — Retrieves relevant document chunks from the Firestore vector store (not raw Drive files). Falls back to keyword-based Drive search if vector store is empty for this org.
- `buildRAGPrompt(structuredData, retrievedChunks, query, industryContext)` — Assembles the RAG prompt with structured Sheet data, **semantically retrieved document chunks from vector search**, and industry context string so Gemini can provide sector-specific recommendations grounded in real documents.

---

### Module 5: Shadow Loop — AI Weight Optimization

**Purpose:** Implement the nightly AI optimization loop that suggests weight rebalancing to the Super-Admin. Benchmarking is **industry-aware** — orgs are compared against peers in the same NACE section, not the entire portfolio.

#### Files to Create

#### [NEW] [src/ShadowLoop.gs](file:///Users/gokul/Documents/Project%20PhiSCES/src/ShadowLoop.gs)
- `runNightlyShadowLoop()` — Time-driven trigger function (**not auto-installed** — trigger will be configured at 2:00 AM UTC only when you explicitly request go-live). Iterates over all orgs, groups them by `peer_group_id` (from `IndustryAdapter.getPeerGroup()`), compares current Weight_Matrix values against **industry-specific** peer benchmarks and newly ingested stories. Calls Gemini to detect optimization anomalies.
- `installShadowLoopTrigger()` — **Manual activation function.** Creates the nightly time-driven trigger at 2:00 AM UTC. Call this only when you're ready to go live.
- `evaluateWeightOptimization(orgId, currentWeights, peerData, industryProfile)` — Calls Gemini with a structured prompt that includes the org's industry context. Assesses whether re-weighting PhiSCES dimensions yields better **sector-benchmarked** ROI (e.g., for manufacturing, 'Planet' dimension may carry more weight; for financial services, 'Governance/Principles' may dominate).
- `flagOptimizationAnomaly(orgId, suggestedWeights, deltaROI)` — Writes to `AI_Shadow_Log` and triggers notification email.
- `sendAdminNotification(orgId, anomalyDetails)` — Sends formatted email to Super-Admin with deep link to the Admin Console review page.

---

### Module 6: Onboarding & Tenant Lifecycle

**Purpose:** Automate client onboarding — from questionnaire to provisioned Spoke. The onboarding flow accepts **freeform industry input** (not just a NACE code picker) and uses the Adaptive Industry Intelligence in `IndustryAdapter.gs` to resolve or generate the industry profile in real-time.

#### Onboarding Flow with Adaptive Industry Intelligence

```mermaid
flowchart TD
    A["Start Onboarding"] --> B["Org Details: Name, Contact"]
    B --> C["Industry Input<br/>(Freeform text or NACE picker)"]
    C --> D{"resolveIndustry()"}
    D -->|"Existing profile found"| E["Use existing Industry Profile"]
    D -->|"No match found"| F["AI generates new profile<br/>(aiGenerateIndustryProfile)"]
    F --> G{"validateProfileConsistency()"}
    G -->|"Passes"| H["Persist new profile<br/>(status: pending-review)"]
    G -->|"Issues found"| I["Fallback to parent<br/>NACE section profile"]
    H --> J["Notify Super-Admin<br/>for review"]
    I --> J
    E --> K["Compliance Framework<br/>(EU-CSRD / ISSB / Voluntary)"]
    J --> K
    K --> L["Clone Spoke Template"]
    L --> M{"Industry-Based<br/>Configuration"}
    M --> N["Activate relevant input sheets"]
    M --> O["Load sector emission factors"]
    M --> P["Set materiality topics"]
    M --> Q["Assign peer group"]
    N & O & P & Q --> R["Provision Drive Folders"]
    R --> S["Register in Org_Registry"]
    S --> T["Install Spoke Triggers"]
    T --> U["Send Welcome Email"]
```

> [!NOTE]
> The adaptive flow is **non-blocking** for the onboarding user. Even if the AI generates a brand-new industry profile, the user can proceed immediately with their configured Spoke. The Super-Admin (you) reviews and approves/rejects the new profile asynchronously. If rejected, the Spoke is reconfigured to the closest standard NACE section profile.

#### Files to Create

#### [NEW] [src/Onboarding.gs](file:///Users/gokul/Documents/Project%20PhiSCES/src/Onboarding.gs)
- `onboardNewOrganization(orgDetails)` — Master onboarding function. Accepts `{ orgName, contactEmail, industryInput (freeform string), complianceFramework, initialUsers[] }`. Calls `IndustryAdapter.resolveIndustry(industryInput)` to get or generate the industry profile. Creates a new Spoke Sheet (cloned from template), **runs industry configuration**, creates a Drive folder, registers in `Org_Registry` (including resolved `industry_nace_code` and `industry_nace_section`), populates `User_Directory` with initial users, sets up Script Properties on the new Spoke.
- `cloneSpokeTemplate(orgId, orgName)` — Copies the Spoke template Sheet, renames it, returns the new Sheet ID.
- `configureIndustryProfile(spokeSheetId, naceCode)` — Core industry setup function. Calls `IndustryAdapter.getApplicableInputSheets(naceCode)` to determine which Spoke sheets to activate, loads sector-specific emission factors into the Spoke's local factor cache, and writes materiality topics to the Spoke's `config` sheet.
- `activateIndustrySheets(spokeSheetId, sheetNames)` — Unhides the industry-relevant input sheets (e.g., `process_emissions` for NACE C, `supply_chain_log` for NACE K) and hides irrelevant ones. This way a consulting firm never sees the `refrigerant_log` sheet, but a supermarket chain does.
- `provisionDriveFolder(orgId, orgName)` — Creates the org's Drive folder structure (`/reports`, `/uploads`, `/peer_stories`).
- `installSpokeTriggers(spokeSheetId)` — Sets up the onEdit trigger on the new Spoke Sheet to push data to the Hub.
- `runOnboardingQuestionnaire(userEmail, responses)` — Processes questionnaire responses including **freeform industry description** (with optional NACE code if the user knows it), compliance framework preference, and org-specific overrides.
- `handleAdaptiveIndustryResult(resolveResult, orgId)` — Handles the output from `resolveIndustry()`. If `isNewlyGenerated` is true, queues the Super-Admin review notification and logs the event. If consistency issues were found, applies the fallback profile and alerts the Super-Admin.

#### [NEW] [src/TenantLifecycle.gs](file:///Users/gokul/Documents/Project%20PhiSCES/src/TenantLifecycle.gs)
- `deactivateOrganization(orgId)` — Soft-deletes an org: marks as inactive in `Org_Registry`, removes triggers, revokes access.
- `exportOrganizationData(orgId)` — Exports all data for an org as a downloadable archive (compliance requirement).
- `listActiveOrganizations()` — Returns all active orgs for the Super-Admin dashboard.
- `updateOrganizationIndustry(orgId, newIndustryInput)` — Allows re-classifying an org's industry using freeform input. Calls `resolveIndustry()` again, which may generate a new profile. Re-runs `configureIndustryProfile()` on the existing Spoke.
- `reviewAdaptedIndustry(adaptationId, decision, modifiedProfile)` — Super-Admin function. Accepts `decision` (approve/reject/modify). If approved, updates status in `Industry_Adaptation_Log`. If rejected, reconfigures the org's Spoke to the fallback NACE section profile and notifies the affected org. If modified, updates the profile with Super-Admin's changes and re-runs consistency validation.

---

### Module 7: Clarification Protocol & Error Handling

**Purpose:** Implement the built-in AI safety net — the Clarification Protocol that prevents hallucinations in compliance-critical contexts.

#### Files to Create

#### [NEW] [src/ClarificationProtocol.gs](file:///Users/gokul/Documents/Project%20PhiSCES/src/ClarificationProtocol.gs)
- `assessConfidence(geminiResponse, context)` — Evaluates the AI response against a confidence threshold. Checks for missing data indicators, ambiguous classifications, and low-confidence markers.
- `triggerClarification(userEmail, issueType, details)` — Halts execution and creates a structured clarification request stored in a `pending_clarifications` sheet. Notifies the user via email/AppSheet notification.
- `resolveClarification(clarificationId, userResponse)` — Processes the user's response to a clarification request, updates the record, and resumes the halted pipeline.
- `CONFIDENCE_THRESHOLDS` constant — Configurable thresholds per context type (emissions calculation: 0.95, recommendations: 0.7, etc.).

#### [NEW] [src/ErrorHandler.gs](file:///Users/gokul/Documents/Project%20PhiSCES/src/ErrorHandler.gs)
- `handleApiError(error, context)` — Centralized API error handler with retry logic and escalation.
- `handleDataValidationError(error, rowData)` — Handles data quality issues, flags rows for review.
- `notifyOnCriticalError(error, context)` — Sends alerts for critical failures (API quota exceeded, auth failures, data corruption).

---

### Module 8: Compliance Regulatory Auto-Updater

**Purpose:** Automatically track and ingest the latest regulatory changes across all supported compliance frameworks (EU CSRD, Global ISSB, Voluntary SME). Runs on a **weekly schedule** — regulatory standards evolve in batches (typically via quarterly EFRAG/ISSB releases, EU Official Journal publications), but weekly checks ensure no significant update is missed while staying within Apps Script trigger quotas.

#### How It Works

```mermaid
sequenceDiagram
    participant Trigger as Weekly Trigger (Sunday 3 AM UTC)
    participant CRU as ComplianceUpdater.gs
    participant Sources as Regulatory Sources (RSS/URLs)
    participant Gemini as Gemini API
    participant Sheet as Compliance_Rules Sheet
    participant Admin as Super-Admin
    participant Tenants as Affected Tenants

    Trigger->>CRU: runWeeklyComplianceUpdate()
    CRU->>Sources: Fetch latest content (UrlFetchApp)
    Sources-->>CRU: Raw HTML/XML/JSON
    CRU->>Gemini: Parse & diff against current rules
    Gemini-->>CRU: Structured change set + AI digest
    alt Changes detected
        CRU->>Sheet: Write new/modified rules (status: upcoming)
        CRU->>Sheet: Log update to Compliance_Update_Log
        CRU->>Admin: Email alert with change digest & review link
        CRU->>Tenants: Notify affected orgs (by framework)
    else No changes
        CRU->>Sheet: Log "no changes" to Compliance_Update_Log
    end
```

#### Regulatory Sources Tracked

| Framework | Source | URL/Feed | Content Type |
|-----------|--------|----------|-------------|
| EU CSRD | EFRAG Standards | `efrag.org/lab6` | HTML (standards page) |
| EU CSRD | EU Official Journal | `eur-lex.europa.eu` RSS | XML (RSS feed) |
| Global ISSB | IFRS/ISSB Updates | `ifrs.org/issued-standards` | HTML |
| Voluntary SME | GRI Standards | `globalreporting.org/standards` | HTML |
| Emission Factors | UK DEFRA/BEIS | `gov.uk/government/publications` | Excel/CSV |

#### Files to Create

#### [NEW] [src/ComplianceUpdater.gs](file:///Users/gokul/Documents/Project%20PhiSCES/src/ComplianceUpdater.gs)
- `runWeeklyComplianceUpdate()` — Weekly time-driven trigger (Sunday 3:00 AM UTC). Iterates over all registered regulatory sources, fetches latest content, compares against current `Compliance_Rules`, and processes any changes.
- `fetchRegulatorySource(sourceConfig)` — Fetches content from a regulatory URL via `UrlFetchApp`. Handles RSS/XML parsing, HTML scraping, and rate limiting. Returns raw content.
- `diffAgainstCurrentRules(framework, newContent)` — Reads current rules for a framework from `Compliance_Rules` sheet, sends both current rules and new content to Gemini with a structured diff prompt. Returns a change set: `{ added: [], modified: [], superseded: [] }`.
- `applyRuleChanges(changeSet)` — Writes new rules to `Compliance_Rules` (status: `upcoming` until admin review), marks superseded rules, and logs the update to `Compliance_Update_Log`.
- `notifyStakeholders(changeSet, digest)` — Sends formatted email to Super-Admin with an AI-generated change digest. Also identifies affected tenant organizations (by `compliance_framework` in `Org_Registry`) and sends them a tailored notification highlighting only the changes relevant to their framework.
- `buildDiffPrompt(currentRules, newContent, framework)` — Constructs the Gemini prompt for intelligent regulatory diffing. Instructs the AI to identify: new requirements, modified thresholds/timelines, deprecated provisions, and effective dates.

#### [NEW] [src/RegulatorySourceRegistry.gs](file:///Users/gokul/Documents/Project%20PhiSCES/src/RegulatorySourceRegistry.gs)
- `REGULATORY_SOURCES` constant — Declarative registry of all tracked regulatory sources:
  ```
  [
    { id: "efrag-esrs", framework: "EU-CSRD", name: "EFRAG European Sustainability Reporting Standards", url: "...", type: "html", selector: "...", lastChecked: null },
    { id: "eu-oj-rss", framework: "EU-CSRD", name: "EU Official Journal RSS", url: "...", type: "rss", lastChecked: null },
    { id: "ifrs-issb", framework: "Global-ISSB", name: "IFRS ISSB Standards", url: "...", type: "html", selector: "...", lastChecked: null },
    { id: "gri-standards", framework: "Voluntary-SME", name: "GRI Standards", url: "...", type: "html", selector: "...", lastChecked: null },
    { id: "defra-factors", framework: "ALL", name: "UK DEFRA Emission Factors", url: "...", type: "csv", lastChecked: null }
  ]
  ```
- `addSource(sourceConfig)` — Adds a new regulatory source to the registry.
- `removeSource(sourceId)` — Removes a source from tracking.
- `listSources(framework)` — Lists all sources, optionally filtered by framework.

---

## Dependency Order & Implementation Sequence

```mermaid
graph LR
    M1["Module 1<br/>Data Schema"] --> M2["Module 2<br/>Ingestion Pipeline"]
    M1 --> M3["Module 3<br/>Security & RBAC"]
    M2 --> M4["Module 4<br/>AI Orchestration"]
    M3 --> M4
    M4 --> M5["Module 5<br/>Shadow Loop"]
    M1 --> M6["Module 6<br/>Onboarding"]
    M2 --> M6
    M3 --> M6
    M4 --> M7["Module 7<br/>Clarification Protocol"]
    M1 --> M8["Module 8<br/>Compliance Updater"]
    M4 --> M8
    M6 --> M8
```

| Phase | Modules | Rationale |
|-------|---------|-----------|
| **Phase 1** | Module 1 (Schema) | Foundation — everything depends on data schema |
| **Phase 2** | Module 2 (Ingestion) + Module 3 (RBAC) | Can be built in parallel; both depend only on schema |
| **Phase 3** | Module 4 (AI Orchestration) | Requires ingestion pipeline and RBAC to be in place |
| **Phase 4** | Module 5 (Shadow Loop) + Module 6 (Onboarding) + Module 7 (Clarification) | Higher-level features built on the core engine |
| **Phase 5** | Module 8 (Compliance Updater) | Requires Gemini connector (for AI diffing), schema (for `Compliance_Rules` sheet), and onboarding (to know which tenants use which framework) |

---

## File Structure

```
Project PhiSCES/
├── Project PhiSCES - MVP Design Spec V2.md    # Original spec (existing)
├── sheets/
│   ├── master_hub_template.md                  # Hub sheet schema documentation
│   └── client_spoke_template.md                # Spoke sheet schema documentation
├── src/
│   ├── Utils.gs                                # Shared utilities
│   ├── SpokeClient.gs                          # Spoke → Hub data push
│   ├── HubReceiver.gs                          # Hub webhook receiver
│   ├── Security.gs                             # RBAC enforcement
│   ├── RBACPolicies.gs                         # Role permission definitions
│   ├── IndustryAdapter.gs                      # Industry abstraction layer (adaptive)
│   ├── GeminiConnector.gs                      # Gemini REST API interface
│   ├── ComplianceEngine.gs                     # Deterministic compliance path
│   ├── VectorStore.gs                          # Firestore vector DB for RAG
│   ├── InsightsEngine.gs                       # Probabilistic RAG insights path
│   ├── ShadowLoop.gs                           # Nightly AI weight optimization
│   ├── Onboarding.gs                           # Tenant provisioning (industry-aware)
│   ├── TenantLifecycle.gs                      # Tenant management
│   ├── ClarificationProtocol.gs               # AI confidence/clarification
│   ├── ErrorHandler.gs                         # Centralized error handling
│   ├── ComplianceUpdater.gs                    # Weekly regulatory update fetcher
│   └── RegulatorySourceRegistry.gs             # Tracked regulatory sources config
└── docs/
    └── deployment_guide.md                     # How to deploy to GAS
```

---

## User Review Required

> [!IMPORTANT]
> **Google Cloud Configuration Needed:** This implementation creates all Apps Script (`.gs`) files locally. To deploy, you will need:
> 1. A Google Cloud project with the following APIs enabled: **Generative Language API**, **Vertex AI API** (for embeddings), **Cloud Firestore API**
> 2. A **Gemini API key** stored in Script Properties as `GEMINI_API_KEY`
> 3. A **Firestore database** (Native mode) in the same GCP project for vector storage
> 4. The Master Hub Google Sheet created manually (or via script), with the documented schema
> 5. The Client Spoke template Sheet created in Google Drive

> [!IMPORTANT]
> **AppSheet UI is out of scope for code generation.** AppSheet UIs are configured via the AppSheet Editor (no-code), not via code. This plan covers the entire backend (Apps Script) and data layer (Sheet schemas). The AppSheet front-end configuration will need to be done manually using AppSheet's visual builder, referencing the schemas documented in Module 1.

## Resolved Decisions

All open questions have been resolved:

| # | Decision | Resolution |
|---|----------|------------|
| 1 | **AI API** | Gemini REST API (`generativelanguage.googleapis.com`) with API key auth. Model: `gemini-2.0-flash`. |
| 2 | **Emission factors** | Lean MVP: GHG Protocol defaults + DEFRA 2024 only. Input sheets capture **raw usage data only** (kWh, liters, km, kg) — users never calculate CO₂e. Backend computes all carbon factors automatically. |
| 3 | **Shadow Loop timing** | 2:00 AM UTC. **Trigger NOT auto-installed** — will be activated only when Super-Admin explicitly requests go-live. |
| 4 | **RAG implementation** | Full RAG with **Firestore vector search** + **Vertex AI Embeddings API** (`text-embedding-005`). Documents from Drive are embedded and stored in Firestore for semantic search. |

---

## Verification Plan

### Automated Tests
- Each `.gs` file will include inline test functions (e.g., `test_pushDataToMasterHub()`) that can be run directly from the Apps Script editor
- Validation functions will be tested with known-good and known-bad payloads

### Manual Verification
- **Module 2:** Create a test Spoke sheet, edit a row, verify it appears in the Master Hub ledger
- **Module 3:** Test with different user emails mapped to different roles; verify access restrictions
- **Module 4 (Compliance):** Send a test compliance query and verify deterministic path produces a report with auto-computed emissions
- **Module 4 (RAG):** Upload a test PDF to an org's Drive folder, run `ingestDriveFolder()`, verify embeddings are stored in Firestore, then run `generateTBLRecommendations()` and verify the response references content from the uploaded document
- **Module 5:** Manually trigger `runNightlyShadowLoop()` and verify the AI_Shadow_Log and email (trigger itself not installed until go-live)
- **Module 6 (standard path):** Run `onboardNewOrganization()` with a known industry (e.g., "Construction"), verify it resolves to existing NACE F profile, Spoke is configured with correct raw-data input sheets
- **Module 6 (adaptive path):** Run `onboardNewOrganization()` with a novel industry (e.g., "Space Tourism" or "Quantum Computing Services"), verify: AI generates a valid profile, consistency checks pass, Spoke is provisioned, and Super-Admin receives review notification email. Then test approve/reject/modify flow via `reviewAdaptedIndustry()`
- **Module 7:** Simulate a low-confidence response and verify the clarification flow triggers
- **Module 8:** Manually trigger `runWeeklyComplianceUpdate()`, verify new rules appear in `Compliance_Rules` sheet, update log is written, and email notifications are sent to Super-Admin and affected tenants
