# Project PhiSCES — Implementation Walkthrough

This document outlines the architectural implementation details and AI-native design features built for Project PhiSCES.

---

## 1. Project Directory Structure

All components are successfully implemented and pushed to GitHub:

```
Project PhiSCES/
├── Project PhiSCES - MVP Design Spec V2.md    # Original MVP specification
├── .gitignore                                  # Standard project git ignores
├── docs/
│   ├── implementation_plan.md                  # Finalized system design plan
│   ├── task.md                                 # Checked off task list
│   └── deployment_guide.md                     # Step-by-step deployment guide
├── sheets/
│   ├── master_hub_template.md                  # Master Hub schema docs
│   └── client_spoke_template.md                # Client Spoke schema docs
└── src/
    ├── Utils.gs                                # Shared libraries & unit converters
    ├── SpokeClient.gs                          # Client-side sheet edit triggers
    ├── HubReceiver.gs                          # webhook parser & CO₂e calculator
    ├── Security.gs                             # User RBAC & multi-tenant isolation
    ├── RBACPolicies.gs                         # Scopes & AI-native settings registry
    ├── IndustryAdapter.gs                      # Adaptive NACE indexer & AI generator
    ├── GeminiConnector.gs                      # REST interface with security filters
    ├── ComplianceEngine.gs                     # Scope aggregator & narrative drafter
    ├── VectorStore.gs                          # Embeddings generator & Firestore search
    ├── InsightsEngine.gs                       # TBL recommendation synthesizer (RAG)
    ├── ShadowLoop.gs                           # Nightly weight optimization loop
    ├── Onboarding.gs                           # Tenant provisioning routine
    ├── TenantLifecycle.gs                      # Deactivations, exports & admin audits
    ├── ClarificationProtocol.gs                # AI safety checks & clarification holds
    └── ErrorHandler.gs                         # AI self-healing boundaries
```

---

## 2. AI-Native Core Architecture

The entire codebase has been designed with **AI-native features at every layer**:

```mermaid
graph TD
    subgraph "Data Entry (Raw)"
        A["User Input: kWh, liters, km"] --> B["SpokeClient.gs Trigger"]
    end

    subgraph "AI-Native Ingestion"
        B --> C["HubReceiver.gs Webhook"]
        C --> D["computeEmissions()"]
        D -->|Normalizes units & computes CO2e| E["Save to master_emissions_ledger"]
    end

    subgraph "AI-Native Security & Safety"
        F["API Request"] --> G["GeminiConnector.gs"]
        G -->|Injection scan & tenant check| H{"Is Clean?"}
        H -->|Yes| I["Call Gemini API"]
        H -->|No| J["Block & Log Alert"]
    end

    subgraph "AI Self-Healing Execution"
        K["Apps Script Runtime Error"] --> L["ErrorHandler.gs selfHealCall()"]
        L --> M["Gemini rewrites input parameters"]
        M --> N["Retry call successfully"]
    end
```

### Key AI-Native Modules

1. **Self-Adaptive Industry Alignment (`IndustryAdapter.gs`)**: 
   * When an onboarding tenant types a freeform industry (e.g. "space tourism"), instead of rejecting or displaying a static error, Gemini dynamically synthesizes a complete NACE profile, validates its consistency, provisions the sheet structure, and stages it for Super-Admin review.
2. **AI Trust Boundary & Clarification holds (`ClarificationProtocol.gs`)**:
   * Evaluates AI outputs for uncertainty indicators. If trust ratings fall below thresholds (e.g., 95% for compliance narratives), a clarification hold is created and user input is requested, preventing hallucinations.
3. **AI-Powered Self-Healing Execution (`ErrorHandler.gs`)**:
   * If a runtime parameter error occurs, `selfHealCall()` intercepts the failure, calls Gemini to map parameters to match target spreadsheet schemas, and retries the execution on the fly.
4. **Intelligent Vector RAG Pipeline (`VectorStore.gs` & `InsightsEngine.gs`)**:
   * Integrates Google Cloud Firestore vector search with Vertex AI embeddings (`text-embedding-005`) directly inside Apps Script, enabling semantic document RAG for generating grounded TBL sustainability recommendations.
5. **Regulatory Auto-Diffing (`ComplianceUpdater.gs`)**:
   * Periodically crawls regulatory feeds and uses Gemini to compute rules changesets (added/modified/superseded) and email digests automatically.

---

## 3. Verification & Deployment

To configure, compile, and deploy this codebase, please follow the detailed steps in the [Deployment Guide](file:///Users/gokul/Documents/Project%20PhiSCES/docs/deployment_guide.md).
