# Project PhiSCES — Deployment Guide

This guide details the step-by-step instructions to configure, deploy, and link the Google Sheets schemas, Apps Script orchestration files, and Google Cloud Platform services for the PhiSCES ESG Platform.

---

## Prerequisites & Setup Requirements

To deploy the platform, you will need:
1. **Google Workspace / Google Drive access**: To house the Master Hub spreadsheet and provision Spoke templates.
2. **Google Cloud Platform (GCP) Account**: To deploy Firestore and resolve generative AI services.
3. **Gemini API Access Key**: Authenticating REST operations.

---

## Step 1: Google Cloud Platform Configuration

### 1. Create a GCP Project
1. Open the [GCP Console](https://console.cloud.google.com/).
2. Click **Create Project**, name it `Project-PhiSCES`, and select your organization.
3. Record your **Project ID**.

### 2. Enable Required APIs
Navigate to **APIs & Services > Library** and enable the following APIs:
- `Generative Language API` (enables the Gemini REST endpoint calls)
- `Vertex AI API` (required for text embeddings `text-embedding-005` model)
- `Cloud Firestore API` (vector storage index)

### 3. Deploy Firestore Vector Database
1. In the GCP Console, search for and select **Firestore**.
2. Click **Create Database**.
3. Select **Firestore Native Mode** (highly recommended for serverless applications).
4. Set the Location (select a region close to your target users/facilities).
5. Click **Create Database**.
6. Once provisioned, add a collection named `rag_documents`. Configure a vector index on the `embedding` field path with `768` dimensions and `COSINE` distance measure.

---

## Step 2: Google Sheets Setup

### 1. Create the Master Hub Sheet
1. Create a blank Google Sheet, name it `PhiSCES Master Hub`.
2. Add the following tabs exactly matching the schemas documented in [master_hub_template.md](../sheets/master_hub_template.md):
   * `master_emissions_ledger`
   * `User_Directory`
   * `Weight_Matrix`
   * `Org_Registry`
   * `AI_Shadow_Log`
   * `Compliance_Rules`
   * `Compliance_Update_Log`
   * `Industry_Profiles`
   * `Emission_Factors_Library`
   * `Industry_Data_Templates`
   * `Industry_Adaptation_Log`
   * `pending_clarifications` (optional — will auto-create on first hold)
   * `error_log` (optional — will auto-create on first error)
3. Write column headers in the first row of each tab.

### 2. Create the Spoke Template Sheet
1. Create another blank Google Sheet, name it `PhiSCES Client Spoke Template`.
2. Add the following tabs matching the schemas documented in [client_spoke_template.md](../sheets/client_spoke_template.md):
   * `utility_bills`
   * `travel_log`
   * `purchased_goods`
   * `employee_commuting`
   * `config`
   * `computed_emissions` (read-only output)
   * `process_emissions`
   * `refrigerant_log`
   * `waste_disposal`
   * `fuel_combustion`
   * `water_usage`
3. Write headers. Protect the `computed_emissions` sheet to make it read-only.
4. Record the File ID of this sheet from the URL bar (e.g. `1aBcDeFgHiJkLmNoPqR`). This is your `SPOKE_TEMPLATE_SHEET_ID`.

---

## Step 3: Apps Script Deployment

### 1. Open the Hub Script Editor
1. In your `PhiSCES Master Hub` sheet, navigate to **Extensions > Apps Script**.
2. Erase the default code in `Code.gs`.
3. Create new files matching the structure in `src/`:
   * `Utils.gs`
   * `HubReceiver.gs`
   * `Security.gs`
   * `RBACPolicies.gs`
   * `IndustryAdapter.gs`
   * `GeminiConnector.gs`
   * `ComplianceEngine.gs`
   * `VectorStore.gs`
   * `InsightsEngine.gs`
   * `ShadowLoop.gs`
   * `Onboarding.gs`
   * `TenantLifecycle.gs`
   * `ClarificationProtocol.gs`
   * `ErrorHandler.gs`
   * `ComplianceUpdater.gs`
   * `RegulatorySourceRegistry.gs`
4. Copy the code from the corresponding files in this repository into each script.

### 2. Configure Script Properties
In the Apps Script Editor, go to **Project Settings** (gear icon) and add the following **Script Properties**:

| Property Key | Example Value | Description |
|---|---|---|
| `GEMINI_API_KEY` | `AIzaSyD-1234567890...` | Your Google Generative Language API key. |
| `FIRESTORE_PROJECT_ID` | `project-phisces` | Your Google Cloud Project ID. |
| `FIRESTORE_DATABASE_ID` | `(default)` | Mapped database name (default is `(default)`). |
| `SPOKE_TEMPLATE_SHEET_ID`| `1aBcDeFg...` | Cloned Spoke template spreadsheet ID. |
| `TENANTS_PARENT_FOLDER_ID`| `1xYzAbCd...` | Drive folder where tenant sheets/files are stored. |
| `MASTER_HUB_WEBHOOK_URL` | `https://script.google.com/macros/s/.../exec` | The URL received after deploying Web App (see below). |
| `SUPER_ADMIN_EMAIL` | `superadmin@example.com` | Email where alerts, audits, and digests are sent. |

### 3. Deploy the Hub Web App
1. In the editor, click **Deploy > New deployment**.
2. Select type **Web app**.
3. Configure settings:
   * **Description**: `PhiSCES Hub Receiver Webhook`
   * **Execute as**: `Me (your-email@gmail.com)`
   * **Who has access**: `Anyone` (required to receive Spoke webhooks securely)
4. Click **Deploy**. Authorize Google scopes when prompted.
5. Copy the **Web App URL**. Paste it into the `MASTER_HUB_WEBHOOK_URL` script property.

---

## Step 4: Spoke Trigger Setup

For each tenant Spoke spreadsheet:
1. Open the sheet, go to **Extensions > Apps Script**.
2. Create two files:
   * `Utils.gs` (copy the local utility functions)
   * `SpokeClient.gs` (handles data push triggers)
3. Navigate to **Triggers** (clock icon on the left menu).
4. Click **Add Trigger**.
5. Select function: `onEditTrigger`.
6. Select event source: `From spreadsheet`.
7. Select event type: `On edit`.
8. Click **Save** and authorize.

---

## Step 5: Chron Timers Configuration

To activate automated background jobs:
1. **Shadow Loop**: Open the Hub script editor, open `ShadowLoop.gs` in your browser, select `installShadowLoopTrigger` from the function dropdown at the top, and click **Run**. This schedules the 2:00 AM nightly evaluation.
2. **Weekly Regulatory Update**: Open `ComplianceUpdater.gs`, select `runWeeklyComplianceUpdate` function. Create a time-driven trigger for this function set to run **weekly on Sundays** (e.g. between 3 AM and 4 AM).
