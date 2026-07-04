# Project PhiSCES — Implementation Task Tracker

## Phase 1: Data Schema & Sheet Templates (Module 1)
- [x] Create `sheets/master_hub_template.md` — Hub schema documentation
- [x] Create `sheets/client_spoke_template.md` — Spoke schema documentation
- [x] Create `src/Utils.gs` — Shared utilities

## Phase 2: Ingestion Pipeline + Security (Modules 2 & 3) — Parallel
- [x] Create `src/SpokeClient.gs` — Spoke-to-Hub data push
- [x] Create `src/HubReceiver.gs` — Hub webhook receiver + CO₂e computation
- [x] Create `src/Security.gs` — RBAC enforcement
- [x] Create `src/RBACPolicies.gs` — Role permission definitions

## Phase 3: AI Orchestration (Module 4)
- [x] Create `src/GeminiConnector.gs` — Gemini REST API interface
- [x] Create `src/IndustryAdapter.gs` — Adaptive industry abstraction layer
- [x] Create `src/ComplianceEngine.gs` — Deterministic compliance path
- [x] Create `src/VectorStore.gs` — Firestore vector DB for RAG
- [x] Create `src/InsightsEngine.gs` — Probabilistic RAG insights path

## Phase 4: Shadow Loop + Onboarding + Clarification (Modules 5, 6, 7) — Parallel
- [x] Create `src/ShadowLoop.gs` — Nightly AI weight optimization
- [x] Create `src/Onboarding.gs` — Tenant provisioning (industry-aware)
- [x] Create `src/TenantLifecycle.gs` — Tenant management
- [x] Create `src/ClarificationProtocol.gs` — AI confidence/clarification
- [x] Create `src/ErrorHandler.gs` — Centralized error handling

## Phase 5: Compliance Updater (Module 8)
- [x] Create `src/ComplianceUpdater.gs` — Weekly regulatory update fetcher
- [x] Create `src/RegulatorySourceRegistry.gs` — Tracked regulatory sources config

## Documentation
- [x] Create `docs/deployment_guide.md` — Deployment instructions
