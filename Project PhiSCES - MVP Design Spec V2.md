# **Project PhiSCES: MVP System Design Specification**

**Purpose, Human, Planet, Prosperity, Principles Integrated System for Comprehensive ESG Standards**

This document details the Minimum Viable Product (MVP) architecture, data schema, stakeholder workflows, and AI orchestration mechanisms for Project PhiSCES. Designed for both human engineering teams and AI agents, it outlines an agile, customizable platform that transforms ESG compliance from a manual burden into an automated, strategic asset.

## **1\. Core Architecture & AI Orchestration**

The system leverages the Antigrativity engine as the primary orchestrator, directing user intents and data ingestion streams into the appropriate processing pipelines. It utilizes a hybrid approach, balancing strict deterministic logic for compliance reporting with probabilistic AI models for strategic recommendations.

### **1.1 Antigrativity Routing Logic**

When an input is received (via user query or webhook), the orchestrator classifies the intent:

* **Deterministic Path (Compliance Engine):** Triggers text-to-SQL generation. Interacts strictly with the relational database containing structured emissions data, utility metrics, and NACE industry codes.  
* **Probabilistic Path (PhiSCES Insights Engine):** Triggers the Retrieval-Augmented Generation (RAG) pipeline. Interacts with the vector database to perform semantic search across unstructured news, sustainability stories, and peer initiatives.

### **1.2 The Built-In Clarification Protocol**

To prevent hallucinations in compliance-critical data, Antigrativity utilizes an automated Clarification Protocol. If the AI's confidence score drops below a predefined threshold (e.g., missing data, ambiguous industry classifications), it halts execution and issues a structured query to the user.

## **2\. Serverless Google Ecosystem Architecture**

To minimize overhead for the solo builder, Project PhiSCES uses a serverless GCP/Workspace stack. This eliminates external server costs while natively integrating with Gemini API.

* **Frontend UX / Web App:** Google AppSheet (Provides the interactive UX dashboard, onboarding forms, and metric visualization displays).  
* **Relational State Manager:** Google Sheets (Hub & Spoke model storing structured data, emissions ledgers, configurations, and super-admin weighting inputs).  
* **Unstructured Data Store:** Google Drive Folders (Holds scraped PDFs, RSS pulls, and sustainability reports ready for Gemini context ingestion).  
* **AI Orchestrator Logic:** Google Apps Script (The 'Antigrativity' code running securely to fetch Sheet data and call the Vertex AI APIs).  
* **AI Inference Engine:** Gemini API via Vertex AI (Generates reports, parses text, and identifies ROI metrics based on the provided context).

## **3\. The Multi-Tenant Hub-and-Spoke Topology**

To achieve secure multi-tenancy, data ingestion isolates tenants at the source layer using dynamic Workspace folder bindings.

* **The Isolated Spoke Sheets (Clients):** Each onboarding customer receives a unique template clone. Clients only see, enter, and configure data inside their designated file footprint.  
* **The Consolidated Admin Hub (Super-Admin):** An orchestration webhook handles incoming client packets. It auto-injects data into a unified, secure master ledger visible strictly to the Super-Admin, passing corporate rows with indexed org\_id anchors.

## **4\. Dual-Layer UI/UX & Role-Based Access Control (RBAC)**

AppSheet dynamically changes the UI/UX based on the login email by cross-referencing a hidden User\_Directory table.

### **4.1 Super-Admin vs. Organization Split**

* **Super-Admin UX:** Has access to the Portfolio Aggregator Dashboard, the Shadow Loop Optimization Console, Tenant Lifecycle Management, and the Global Weight Matrix Modifier.  
* **Organization UX (Client View):** Locked to their specific org\_id via Row-Level Security. Features an Onboarding Wizard, Data Ingestion Dashboard, TBL Recommendation Hub, and Report Exporter.

### **4.2 Internal Stakeholder Hierarchy (Client Level)**

Within each client's Spoke, features are further restricted based on internal user roles:

* **Data Contributor:** Can only access input forms (uploading utility bills, logging flights). Cannot view the executive dashboard or generate reports.  
* **Sustainability Manager:** Full read/write access for their organization. Can verify Contributor data, view Gemini TBL Recommendations, and trigger the final CSRD compliance report generation.  
* **Executive Sponsor:** Read-only access to high-level dashboards, aggregated carbon footprints, and completed compliance reports.

## **5\. Agile Customization & The Shadow Loop**

The application dynamically routes users based on an onboard questionnaire (EU CSRD, Global ISSB, Voluntary SME) saving user preference overrides to the Sheet.

**The AI Shadow Loop:**

1. Apps Script runs a nightly trigger to evaluate the current Super-Admin weightings against newly ingested peer stories.  
2. If Gemini detects an optimization anomaly (e.g., re-weighting 'Human' metrics yields a 15% better peer-benchmarked ROI), it flags the database.  
3. AppSheet triggers an automated email to the Super-Admin, providing a deep link into the Admin Console to review and approve the AI's suggested weighting change.

## **6\. AI Agent Instructions: Code Generation Blueprints**

**Instruction to AI Orchestrator / Code Generator:** When drafting the initial Code.gs file to establish the baseline connection between Google Sheets and the Gemini API (Vertex AI), adhere to the following architecture and generation prompt. This modular approach ensures that the data engineering pipelines mirror the strict validation requirements necessary for handling complex heterogeneous data sets.

### **6.1 Multi-Tenant Ingestion Prompts**

* **Component A: Client Spoke Push Client:** "Write a Google Apps Script function pushDataToMasterHub(rowData) that triggers on edit. It must package the newly appended row data, append the client's org\_id from Script Properties, and execute a UrlFetchApp POST request to the Master Hub webhook URL. Include error handling."  
* **Component B: Master Hub Receiver Webhook:** "Write a Google Apps Script doPost(e) function. It must parse an incoming JSON payload from a Spoke client, extract the org\_id and emissions metrics, and append a new row to the master\_emissions\_ledger sheet using SpreadsheetApp. Return a JSON success/error response."

### **6.2 Role-Aware AI Context Pipeline**

* **Component C: Security Enforcer & Gemini Connector:** "Act as a Principal Enterprise Data Engineer. Extend the Project PhiSCES Google Apps Script core library to enforce user-role context isolation when making external API inference requests to Vertex AI.  
  Requirements:  
  1. Include a validation function getUserRoleContext(userEmail) that returns a combined object containing the caller's Org\_ID, Internal\_Role, and authorized data scope by reading from the 'User\_Directory' data sheet.  
  2. The core inference wrapper callGeminiAPI(userEmail, systemInstruction, targetPayload) must execute the validation function first.  
  3. If the caller's role is 'Contributor', the code must throw a security exception if the prompt attempts to execute portfolio-wide actions or generate official regulatory files.  
  4. If the caller's role is 'Executive', the script must format the data payloads passed to Gemini as read-only summaries and suppress all raw operational transaction editing commands.  
  5. All constructed prompt payloads passed to the model must include an embedded tenant boundary verification string in the system instruction layer: 'Tenant Boundary Enforcement: You are processing data strictly restricted to Org\_ID: \[Org\_ID\]. Ensure no comparative metrics outside of aggregated, anonymized peer-group arrays are exposed.'"

