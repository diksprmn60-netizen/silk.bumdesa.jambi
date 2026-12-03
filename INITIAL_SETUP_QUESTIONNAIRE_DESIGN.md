# Initial Governance & Accounting Setup Questionnaire

Status: UI component draft on `feature/ui-redesign-v3`. Not yet wired to tenant persistence, approval workflow, or transaction lock.

## Objective
Require each newly registered BUM Desa to define its initial governance, accounting, procurement, approval, cash/bank, operating model, and reporting policies before operational transaction entry.

## UX
- Seven progressive sections: identity/governance; accounting; procurement; authority/thresholds; cash/bank; business operations; reporting/approval.
- One section per screen, progress indicator, browser-side required-field validation, threshold row repeater, and final summary.
- Use plain-language labels and examples; do not pre-populate legally consequential decisions with assumed values.
- Answers are draft inputs only until server validation and formal approval.

## Activation lifecycle
1. Registry creates tenant with `setup_status=SETUP_REQUIRED`.
2. Tenant admin completes questionnaire; saves `DRAFT`.
3. Server validates mandatory fields, threshold overlaps/gaps, role separation, required evidence, legal basis, and enabled module compatibility.
4. Authorized reviewer reviews and returns or submits for formal approval.
5. Authorized organ approves; system stores actor, role, timestamp, policy version, evidence reference, and immutable before/after audit record.
6. Only then set `setup_status=SETUP_APPROVED` and allow operational transaction endpoints.

## Required controls
- UI hiding is not authorization. Every transaction endpoint must enforce setup state server-side.
- No self-approval; initiator and approver must be different users for controlled transactions.
- Thresholds must be scoped by transaction class and effective period. Validate non-overlap and coverage; define boundary inclusivity explicitly.
- Special approvals can be triggered irrespective of amount: related-party transactions, out-of-budget spending, asset disposal, borrowing, write-offs, and other reserved matters.
- Procurement controls distinguish purchase request, sourcing/quotation, approval, purchase order, receipt/BAST, invoice, and payment.
- Separate transaction approval from formal ratification/endorsement by the village deliberative forum or other legally authorized body.
- Accounting policy choices must be checked against the accounting framework and applicable law; incompatible selections block activation pending review.
- Policy changes after activation require a new version, effective date, approval, and audit trail. Never rewrite historical policy snapshots.

## Integration contract
The HTML component expects the parent page to provide:
`window.handleInitialSetupQuestionnaireSubmit(payload)`
The handler must upload evidence through the existing secure evidence workflow, validate server-side, persist versioned setup records, and return a review status. Do not treat the browser payload as trusted.

## Important implementation gap
This component currently provides the progressive UI and client-side validation only. It does not save to Google Sheets, upload documents, enforce `SETUP_REQUIRED`, or approve/activate policy. Those require server-side schema, endpoints, bootstrap routing, and endpoint guards. Do not release as a production gate until those pieces and Apps Script runtime tests are complete.
