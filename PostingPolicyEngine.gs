/**
 * Central journal posting policy engine.
 * Initial rollout is SHADOW ONLY: it calculates and logs a recommendation but
 * never changes status_posting, journal persistence, or subledger behavior.
 * Monetary limits and direct-post grants are disabled until a versioned
 * tenant policy is approved and loaded from a trusted server source.
 */
function journalPostingPolicyMode_() { return 'SHADOW'; }

function journalPostingPolicyCatalog_() {
  return {
    CASH_RECEIPT: { base_class: 'RULE_BASED', roles: ['DIREKTUR','BENDAHARA','PETUGAS_UNIT'], direct_post_enabled: false, evidence_required: true, source_match_required: true },
    OPERATING_EXPENSE: { base_class: 'RULE_BASED', roles: ['DIREKTUR','BENDAHARA','PETUGAS_UNIT'], direct_post_enabled: false, budget_required: true, evidence_required: true, source_match_required: true },
    CUSTOMER_PAYMENT: { base_class: 'RULE_BASED', roles: ['DIREKTUR','BENDAHARA','PETUGAS_UNIT'], direct_post_enabled: false, evidence_required: true, source_match_required: true },
    LKD_INSTALLMENT: { base_class: 'RULE_BASED', roles: ['DIREKTUR','BENDAHARA','PETUGAS_UNIT'], direct_post_enabled: false, evidence_required: true, source_match_required: true },
    INVENTORY_SALE: { base_class: 'RULE_BASED', roles: ['DIREKTUR','BENDAHARA','PETUGAS_UNIT'], direct_post_enabled: false, evidence_required: true, source_match_required: true },
    INVENTORY_PURCHASE: { base_class: 'RULE_BASED', roles: ['DIREKTUR','BENDAHARA','PETUGAS_UNIT'], direct_post_enabled: false, budget_required: true, evidence_required: true, source_match_required: true },
    CASH_BANK_TRANSFER: { base_class: 'RULE_BASED', roles: ['DIREKTUR','BENDAHARA','PETUGAS_UNIT'], direct_post_enabled: false, evidence_required: true, source_match_required: true },
    AGENCY_TRANSACTION: { base_class: 'RULE_BASED', roles: ['DIREKTUR','BENDAHARA','PETUGAS_UNIT'], direct_post_enabled: false, evidence_required: true, source_match_required: true },
    RECURRING_BILLING_BATCH: { base_class: 'RULE_BASED', roles: ['SYSTEM'], direct_post_enabled: false, evidence_required: true, source_match_required: true, system_job_required: true },
    DEPRECIATION_BATCH: { base_class: 'RULE_BASED', roles: ['SYSTEM'], direct_post_enabled: false, evidence_required: true, source_match_required: true, system_job_required: true },
    DEFERRAL_AMORTIZATION_BATCH: { base_class: 'RULE_BASED', roles: ['SYSTEM'], direct_post_enabled: false, evidence_required: true, source_match_required: true, system_job_required: true },
    GENERAL_JOURNAL: { base_class: 'APPROVAL', roles: ['DIREKTUR','BENDAHARA'], direct_post_enabled: false, evidence_required: true },
    CUSTOMER_MASTER_FEE: { base_class: 'APPROVAL', roles: ['DIREKTUR','BENDAHARA','PETUGAS_UNIT'], direct_post_enabled: false, evidence_required: true, source_match_required: true },
    JOURNAL_CORRECTION: { base_class: 'APPROVAL', roles: ['DIREKTUR','BENDAHARA'], direct_post_enabled: false, evidence_required: true },
    OPENING_BALANCE: { base_class: 'APPROVAL', roles: ['DIREKTUR','BENDAHARA'], direct_post_enabled: false, evidence_required: true, source_match_required: true },
    SUPPLIER_PAYABLE_RECOGNITION: { base_class: 'APPROVAL', roles: ['DIREKTUR','BENDAHARA'], direct_post_enabled: false, evidence_required: true, source_match_required: true },
    SUPPLIER_PAYABLE_SETTLEMENT: { base_class: 'RULE_BASED', roles: ['DIREKTUR','BENDAHARA'], direct_post_enabled: false, evidence_required: true, source_match_required: true },
    INTERNAL_RK_TRANSFER: { base_class: 'APPROVAL', roles: ['DIREKTUR','BENDAHARA'], direct_post_enabled: false, evidence_required: true, source_match_required: true },
    SALES_RETURN: { base_class: 'APPROVAL', roles: ['DIREKTUR','BENDAHARA'], direct_post_enabled: false, evidence_required: true, source_match_required: true },
    PRODUCTION_INPUT: { base_class: 'RULE_BASED', roles: ['DIREKTUR','BENDAHARA','PETUGAS_UNIT'], direct_post_enabled: false, evidence_required: true, source_match_required: true },
    PRODUCTION_COMPLETION: { base_class: 'RULE_BASED', roles: ['DIREKTUR','BENDAHARA','PETUGAS_UNIT'], direct_post_enabled: false, evidence_required: true, source_match_required: true },
    FIXED_ASSET_ACQUISITION: { base_class: 'APPROVAL', roles: ['DIREKTUR','BENDAHARA'], direct_post_enabled: false, evidence_required: true, source_match_required: true },
    KDP_CAPITALIZATION: { base_class: 'APPROVAL', roles: ['DIREKTUR','BENDAHARA'], direct_post_enabled: false, evidence_required: true, source_match_required: true },
    STOCKTAKE_ADJUSTMENT: { base_class: 'APPROVAL', roles: ['DIREKTUR','BENDAHARA'], direct_post_enabled: false, evidence_required: true, source_match_required: true },
    COLLECTOR_SETTLEMENT: { base_class: 'RULE_BASED', roles: ['DIREKTUR','BENDAHARA'], direct_post_enabled: false, evidence_required: true, source_match_required: true },
    LKD_DISBURSEMENT: { base_class: 'APPROVAL', roles: ['DIREKTUR','BENDAHARA'], direct_post_enabled: false, evidence_required: true, source_match_required: true },
    RECEIVABLE_ALLOWANCE: { base_class: 'APPROVAL', roles: ['DIREKTUR','BENDAHARA'], direct_post_enabled: false, evidence_required: true, source_match_required: true },
    YEAR_END_CLOSE: { base_class: 'APPROVAL', roles: ['DIREKTUR'], direct_post_enabled: false, evidence_required: true, source_match_required: true }
  };
}

function normalizeJournalPostingPolicyKey_(value) {
  return String(value || '').toUpperCase().trim().replace(/[\\s-]+/g, '_');
}

function resolveJournalPostingPolicy_(context, policy) {
  const ctx = context || {};
  const rules = policy && policy.rules ? policy.rules : journalPostingPolicyCatalog_();
  const txType = normalizeJournalPostingPolicyKey_(ctx.transaction_type || ctx.operation_type);
  const rule = txType ? rules[txType] : null;
  const actorRole = normalizeJournalPostingPolicyKey_(ctx.effective_role || ctx.actor_role);
  const amount = Number(ctx.amount || 0);
  const exceptions = Array.isArray(ctx.exceptions) ? ctx.exceptions : [];
  const reasons = [];

  if (!txType || !rule) {
    return { transaction_type: txType || 'UNCLASSIFIED', base_class: 'UNKNOWN', recommended_status: 'PENDING_APPROVAL', direct_post: false, reasons: ['UNKNOWN_OR_MISSING_TRANSACTION_TYPE'], policy_version: policy && policy.version ? String(policy.version) : 'SHADOW-BASELINE' };
  }
  if (actorRole === 'BPKP_DEV' || actorRole === 'SUPER_ADMIN') reasons.push('PLATFORM_ROLE_NOT_TENANT_FINANCIAL_ACTOR');
  if (!actorRole || (rule.roles || []).indexOf(actorRole) < 0) reasons.push('ACTOR_ROLE_NOT_ALLOWED');
  if (rule.base_class === 'APPROVAL') reasons.push('TRANSACTION_CLASS_REQUIRES_APPROVAL');
  if (rule.base_class !== 'APPROVAL' && rule.base_class !== 'RULE_BASED' && rule.base_class !== 'DIRECT') reasons.push('INVALID_POLICY_CLASS');
  if (exceptions.length) reasons.push('TRANSACTION_EXCEPTION_PRESENT');
  if (rule.budget_required && ctx.budget_valid !== true) reasons.push('BUDGET_NOT_VALIDATED');
  if (rule.evidence_required && ctx.evidence_valid !== true) reasons.push('EVIDENCE_NOT_VALIDATED');
  if (rule.source_match_required && ctx.source_match_valid !== true) reasons.push('SOURCE_MATCH_NOT_VALIDATED');
  if (rule.system_job_required && (ctx.actor_type !== 'SYSTEM' || !ctx.system_job_id || (rule.allowed_system_jobs || []).indexOf(String(ctx.system_job_id)) < 0)) {
    reasons.push('SYSTEM_JOB_NOT_ALLOWLISTED');
  }
  if (!rule.system_job_required && ctx.actor_type === 'SYSTEM' && !ctx.system_job_id) reasons.push('SYSTEM_JOB_ID_REQUIRED');
  if (rule.direct_post_enabled !== true) reasons.push('DIRECT_POST_NOT_ENABLED_BY_POLICY');
  const maxAmount = Number(rule.max_direct_amount);
  if (!isFinite(amount) || amount <= 0) reasons.push('INVALID_AMOUNT');
  if (!isFinite(maxAmount) || maxAmount < 0 || amount > maxAmount) reasons.push('AMOUNT_LIMIT_MISSING_OR_EXCEEDED');

  const direct = reasons.length === 0 && (rule.base_class === 'DIRECT' || rule.base_class === 'RULE_BASED');
  return {
    transaction_type: txType, base_class: rule.base_class,
    recommended_status: direct ? 'POSTED' : 'PENDING_APPROVAL',
    direct_post: direct, reasons: reasons,
    policy_version: policy && policy.version ? String(policy.version) : 'SHADOW-BASELINE'
  };
}

function evaluateJournalPostingPolicyShadow_(session, input) {
  try {
    const source = input || {};
    const meta = source._posting_policy_context || {};
    const lines = Array.isArray(source.lines) ? source.lines : [];
    const amount = lines.reduce(function (sum, line) {
      return sum + Math.max(Number(line.debit) || 0, Number(line.kredit) || 0);
    }, 0);
    const actorRole = meta.effective_role || (meta.actor_type === 'SYSTEM' || source.source_tag === 'SYSTEM_CRON' ? 'SYSTEM' : (session && session.role === 'BPKP_DEV' ? session.effective_role : session && session.role));
    const result = resolveJournalPostingPolicy_({
      transaction_type: meta.transaction_type || source.transaction_type || source.operation_type,
      effective_role: actorRole,
      actor_type: meta.actor_type || (source.source_tag === 'SYSTEM_CRON' ? 'SYSTEM' : 'USER'),
      system_job_id: meta.system_job_id || source.source_tag || '',
      amount: amount,
      budget_valid: meta.budget_valid,
      evidence_valid: !!String(source.url_bukti_dukung || '').trim() || meta.evidence_valid === true,
      source_match_valid: meta.source_match_valid,
      exceptions: meta.exceptions || []
    }, { version: 'SHADOW-BASELINE', rules: journalPostingPolicyCatalog_() });
    Logger.log('[POSTING_POLICY_SHADOW] ' + JSON.stringify({
      transaction_type: result.transaction_type, base_class: result.base_class,
      recommended_status: result.recommended_status,
      actual_status: String(source.status_posting || 'POSTED').toUpperCase(),
      effective_role: actorRole || 'UNKNOWN', amount: amount,
      reasons: result.reasons, policy_version: result.policy_version
    }));
    return result;
  } catch (err) {
    try { Logger.log('[POSTING_POLICY_SHADOW_ERROR] ' + String(err && err.message || err)); } catch (ignored) {}
    return null;
  }
}

function runJournalPostingPolicyUnitTests_() {
  const assert = function (condition, message) { if (!condition) throw new Error('POSTING_POLICY_TEST_FAILED: ' + message); };
  const base = { transaction_type: 'CASH_RECEIPT', effective_role: 'PETUGAS_UNIT', amount: 1000, evidence_valid: true, source_match_valid: true };
  const pending = resolveJournalPostingPolicy_(base, { version: 'T1', rules: journalPostingPolicyCatalog_() });
  assert(pending.recommended_status === 'PENDING_APPROVAL' && !pending.direct_post, 'Baseline must not grant direct posting before tenant policy is configured.');
  assert(pending.reasons.indexOf('DIRECT_POST_NOT_ENABLED_BY_POLICY') >= 0, 'Disabled direct posting must be explicit.');

  const approval = resolveJournalPostingPolicy_({ transaction_type: 'GENERAL_JOURNAL', effective_role: 'DIREKTUR', amount: 1000, evidence_valid: true }, { version: 'T1' });
  assert(approval.recommended_status === 'PENDING_APPROVAL', 'Manual journals must require approval.');
  const unknown = resolveJournalPostingPolicy_({ transaction_type: 'UNMAPPED', effective_role: 'DIREKTUR', amount: 1000 }, { version: 'T1' });
  assert(unknown.base_class === 'UNKNOWN' && unknown.recommended_status === 'PENDING_APPROVAL', 'Unknown operation must fail closed.');
  const platform = resolveJournalPostingPolicy_({ transaction_type: 'GENERAL_JOURNAL', effective_role: 'BPKP_DEV', amount: 1000 }, { version: 'T1' });
  assert(platform.reasons.indexOf('PLATFORM_ROLE_NOT_TENANT_FINANCIAL_ACTOR') >= 0, 'BPKP_Dev cannot act as tenant finance role.');
  const noEvidence = resolveJournalPostingPolicy_({ transaction_type: 'CASH_RECEIPT', effective_role: 'PETUGAS_UNIT', amount: 1000, source_match_valid: true }, { version: 'T1' });
  assert(noEvidence.reasons.indexOf('EVIDENCE_NOT_VALIDATED') >= 0, 'Missing evidence must prevent direct posting.');

  const enabledRules = journalPostingPolicyCatalog_();
  enabledRules.CASH_RECEIPT.direct_post_enabled = true;
  enabledRules.CASH_RECEIPT.max_direct_amount = 5000;
  const eligible = resolveJournalPostingPolicy_({ transaction_type: 'CASH_RECEIPT', effective_role: 'PETUGAS_UNIT', amount: 1000, evidence_valid: true, source_match_valid: true }, { version: 'T2', rules: enabledRules });
  assert(eligible.recommended_status === 'POSTED' && eligible.direct_post, 'Fully configured eligible rule may direct post.');
  const overLimit = resolveJournalPostingPolicy_({ transaction_type: 'CASH_RECEIPT', effective_role: 'PETUGAS_UNIT', amount: 6000, evidence_valid: true, source_match_valid: true }, { version: 'T2', rules: enabledRules });
  assert(overLimit.recommended_status === 'PENDING_APPROVAL' && overLimit.reasons.indexOf('AMOUNT_LIMIT_MISSING_OR_EXCEEDED') >= 0, 'Amount above limit must require approval.');

  const systemRules = journalPostingPolicyCatalog_();
  systemRules.DEPRECIATION_BATCH.direct_post_enabled = true;
  systemRules.DEPRECIATION_BATCH.max_direct_amount = 999999999;
  systemRules.DEPRECIATION_BATCH.allowed_system_jobs = ['DEPRECIATION_MONTHLY'];
  const job = resolveJournalPostingPolicy_({ transaction_type: 'DEPRECIATION_BATCH', effective_role: 'SYSTEM', actor_type: 'SYSTEM', system_job_id: 'DEPRECIATION_MONTHLY', amount: 100, evidence_valid: true, source_match_valid: true }, { version: 'T3', rules: systemRules });
  assert(job.recommended_status === 'POSTED', 'Allowlisted system job may direct post.');
  const badJob = resolveJournalPostingPolicy_({ transaction_type: 'DEPRECIATION_BATCH', effective_role: 'SYSTEM', actor_type: 'SYSTEM', system_job_id: 'UNKNOWN', amount: 100, evidence_valid: true, source_match_valid: true }, { version: 'T3', rules: systemRules });
  assert(badJob.recommended_status === 'PENDING_APPROVAL', 'Non-allowlisted system job must remain pending.');
  return { ok: true, assertions: 9 };
}
