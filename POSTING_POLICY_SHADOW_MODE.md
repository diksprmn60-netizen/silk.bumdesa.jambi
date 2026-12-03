# CENTRAL JOURNAL POSTING POLICY — SHADOW MODE IMPLEMENTATION

**Branch:** `feature/ui-redesign-v3`  
**Mode:** SHADOW ONLY  
**Scope:** Central policy resolver, call-site metadata, execution log, and deterministic unit-test wiring.  
**Safety boundary:** No posting status, journal schema, subledger, tenant workbook, Master DB, authorization grant, migration, merge, or deployment is changed by this stage.

## 1. What is implemented

### Central engine
- `PostingPolicyEngine.gs` defines a transaction classification catalog and pure resolver `resolveJournalPostingPolicy_(context, policy)`.
- The resolver supports `APPROVAL`, `RULE_BASED`, and `DIRECT` policy classes.
- Unknown/missing transaction types resolve to `PENDING_APPROVAL` with an explicit reason.
- Direct posting is denied unless the trusted policy explicitly enables it, supplies a non-negative maximum amount, and all applicable role, evidence, source-match, budget, exception, and system-job checks pass.
- `BPKP_DEV` and `SUPER_ADMIN` are not accepted as tenant financial actor roles.
- No tenant monetary thresholds or direct-post grants are enabled in the baseline catalog.

### Shadow integration
- `postJournalCore_()` invokes the resolver after the existing journal validations and before journal persistence.
- The result is written to Apps Script execution logs with prefix `[POSTING_POLICY_SHADOW]`.
- The observer is fail-safe: an instrumentation/logging error does not block the existing journal flow.
- The observer does not change `status_posting`, does not create a sheet, and does not write to a subledger.
- Transaction metadata is supplied by 31 reviewed journal call sites:
  - 24 in `AccountingEngine.gs`
  - 6 in `BillingEngine.gs`
  - 1 year-end close call in `ReportEngine.gs`

### Tests
- `runJournalPostingPolicyUnitTests_()` covers baseline no-direct-post, mandatory approval, unknown type fail-closed, platform-role exclusion, missing evidence, configured amount threshold, and system-job allowlist behavior.
- `TestSuite.gs` invokes this test under `00f_Journal_Posting_Policy_Shadow` when `runPreBetaSmokeTests()` is run.

## 2. Important interpretation of shadow results

A shadow recommendation is not an enforced decision.

The baseline catalog intentionally sets `direct_post_enabled: false` for all transaction families. Therefore, a correctly classified RULE_BASED operation will ordinarily recommend pending until a tenant policy is configured and approved. Mandatory APPROVAL classes always recommend pending.

The call-site metadata currently supplies the transaction type. Evidence can be observed from the existing supporting-document URL, but budget validation and source-document matching are not yet wired from every domain endpoint. Those checks therefore remain unverified and the resolver will not recommend direct posting.

Any call without recognized metadata is logged as `UNCLASSIFIED` and recommends pending. Do not interpret this as an actual pending journal: the existing journal status remains unchanged.

## 3. How to inspect

1. Run `runPreBetaSmokeTests()` in an isolated Apps Script test project/sandbox.
2. Inspect the execution log for `[POSTING_POLICY_SHADOW]`.
3. Group by `transaction_type`, `base_class`, `recommended_status`, `actual_status`, and `reasons`.
4. Identify missing transaction metadata, evidence/source-match signals, and role mismatches.
5. Do not enable enforcement based solely on shadow logs.

The current implementation uses execution logs only; it does not yet persist shadow observations in a tenant table. Logs may be subject to Apps Script retention/visibility limits and are not a durable audit register.

## 4. Known limitations and next gates

1. **No durable metrics:** Add a bounded, append-only shadow observation store only after defining retention, privacy, access, and quota strategy.
2. **No trusted tenant policy loader:** Define a versioned policy schema, BPKP_Dev publication workflow, policy checksum, effective date, and audit trail. Never accept policy JSON from the browser.
3. **Incomplete business predicates:** Wire budget validation, evidence validation, source matching, amount basis, related-party flags, and transaction exceptions from server-owned source records.
4. **System jobs:** Map stable job IDs and source/period allowlists. A generic `SYSTEM_CRON` label is not an allowlist.
5. **Approval safety:** Do not enable approval for coupled operations until their subledger effects are staged and idempotently committed with the journal.
6. **Maker-checker:** The approval endpoint still requires a separate hardening change for stable maker/approver identity comparison and operation-level state coordination.
7. **Runtime validation:** The Apps Script smoke suite has been wired but has not been executed in the live Apps Script runtime by this change.

## 5. Acceptance boundary

This stage is acceptable only as a non-enforcing observability step. Before enforcement:
- Shadow coverage must account for every production journal call site.
- Unknown/unclassified transaction types must be zero or explicitly waived.
- Each rule must be validated against actual server-side source records.
- Amount thresholds and roles must be approved and versioned.
- Operation/subledger lifecycle and maker-checker tests must pass in sandbox.
- Historical posted reports must remain unchanged.

**Do not remove the legacy POSTED default or alter current posting behavior until all gates above are met.**
