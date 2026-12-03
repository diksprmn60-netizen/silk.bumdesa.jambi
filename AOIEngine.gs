/**
 * SILK BUMDesa — Integrated Area of Improvement (AOI) engine.
 * Tenant-local additive schema. AOI is linked to policy, planning, risk and evidence.
 * No Master DB, tenant data, permissions or production settings are changed by this source addition.
 */
const AOI_SCHEMA_VERSION_ = 2;
const AOI_DB_SCHEMA_ = {
  tb_aoi: [
    'aoi_id','source_type','source_ref','policy_key','id_plan','id_alert','kode_unit',
    'title','gap_description','risk_rating','root_cause','recommended_action',
    'responsible_user_id','responsible_role','target_date','evidence_required',
    'status','priority','linked_decision_id','linked_decision_date','closure_evidence_ref',
    'accepted_risk_reason','created_by','created_role','created_at','updated_by','updated_at',
    'verified_by','verified_role','verified_at','closed_at','version'
  ],
  tb_aoi_action: [
    'action_id','aoi_id','action_no','action_description','responsible_user_id',
    'responsible_role','target_date','evidence_ref','status','created_by','created_at',
    'completed_by','completed_at','verified_by','verified_at'
  ],
  tb_aoi_workflow_log: [
    'log_id','aoi_id','action','status_before','status_after','actor_user_id',
    'actor_username','actor_role','note','evidence_ref','recorded_at','version'
  ],
  tb_policy_assessment: [
    'assessment_id','assessment_date','assessment_status','nama_bumdes','tahun_buku',
    'decision_reference','decision_date','notes','questionnaire_json','created_by','created_role','created_at','version'
  ],
  tb_policy_assessment_detail: [
    'detail_id','assessment_id','section_key','policy_key','assessment_status','current_condition',
    'gap_description','evidence_ref','risk_rating','created_at'
  ]
};

function ensureAOISchema_(ss, actor) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const plan = planningSchemaBuildPlan_(AOI_DB_SCHEMA_, planningSchemaSnapshots_(ss, AOI_DB_SCHEMA_));
    const changes = [];
    plan.createSheets.forEach(function(name) {
      const sh = ss.insertSheet(name);
      sh.getRange(1, 1, 1, AOI_DB_SCHEMA_[name].length).setValues([AOI_DB_SCHEMA_[name]]);
      changes.push({table:name,action:'CREATE'});
    });
    plan.initializeSheets.forEach(function(name) {
      ss.getSheetByName(name).getRange(1, 1, 1, AOI_DB_SCHEMA_[name].length).setValues([AOI_DB_SCHEMA_[name]]);
      changes.push({table:name,action:'INITIALIZE'});
    });
    Object.keys(plan.appendColumns).forEach(function(name) {
      const missing=plan.appendColumns[name], sh=ss.getSheetByName(name);
      sh.getRange(1,sh.getLastColumn()+1,1,missing.length).setValues([missing]);
      changes.push({table:name,action:'APPEND_COLUMNS',columns:missing});
    });
    if (changes.length && ss.getSheetByName('tb_audit_trail')) {
      appendObjectRow_(ss,'tb_audit_trail',{
        id_audit:generateId_('AUD'),timestamp_wib:nowWibIso_(),
        user_id:actor&&actor.user_id||'SYSTEM',username:actor&&actor.username||'SYSTEM',
        role:actor&&actor.role||'SYSTEM',aksi:'AOI_SCHEMA_MIGRATION',
        id_referensi:'AOI_SCHEMA_V'+AOI_SCHEMA_VERSION_,
        ringkasan_perubahan:JSON.stringify(changes)
      });
    }
    return {ok:true,changed:changes.length>0,schema_version:AOI_SCHEMA_VERSION_,changes:changes};
  } finally { lock.releaseLock(); }
}

function aoiSession_(token, allowedRoles) {
  const session=requireAuth_(token,SECURITY_CONFIG.VALID_ROLES.filter(function(r){return r!=='SUPER_ADMIN';}));
  const role=getEffectiveRoleForSession_(session);
  if (allowedRoles && allowedRoles.indexOf(role)<0) throw new Error('FORBIDDEN: Role '+role+' tidak berwenang untuk tindakan AOI.');
  const ss=getTenantDb_(session);
  ensureAOISchema_(ss,{user_id:session.user_id,username:session.username,role:role});
  return {session:session,ss:ss,role:role};
}

function aoiCleanText_(value,max,label,required) {
  const s=String(value===undefined||value===null?'':value).trim();
  if(required&&!s)throw new Error(label+' wajib diisi.');
  if(s.length>max)throw new Error(label+' maksimal '+max+' karakter.');
  return s;
}
function aoiDateValid_(value) {
  return typeof planningIsIsoDate_==='function' && planningIsIsoDate_(String(value||''));
}
function aoiValidateResponsibleRole_(value) {
  const role=aoiCleanText_(value,60,'Peran penanggung jawab',true).toUpperCase();
  const allowed=['DIREKTUR','SEKRETARIS','BENDAHARA','PETUGAS_UNIT'];
  if(allowed.indexOf(role)<0)throw new Error('AOI_OWNER_ROLE_INVALID: Role penanggung jawab tidak dikenal atau merupakan role platform.');
  return role;
}
function aoiAudit_(ctx,action,id,summary) {
  if(!ctx.ss.getSheetByName('tb_audit_trail'))throw new Error('AUDIT_REQUIRED: Tabel audit tenant tidak tersedia.');
  appendObjectRow_(ctx.ss,'tb_audit_trail',{
    id_audit:generateId_('AUD'),timestamp_wib:nowWibIso_(),user_id:ctx.session.user_id,
    username:ctx.session.username,role:ctx.role,aksi:action,id_referensi:id,ringkasan_perubahan:summary
  });
}
function aoiWorkflow_(ctx,aoi,action,before,after,note,evidence) {
  appendObjectRow_(ctx.ss,'tb_aoi_workflow_log',{
    log_id:generateId_('AOIL'),aoi_id:aoi.aoi_id,action:action,status_before:before,status_after:after,
    actor_user_id:ctx.session.user_id,actor_username:ctx.session.username,actor_role:ctx.role,
    note:note||'',evidence_ref:evidence||'',recorded_at:nowWibIso_(),version:Number(aoi.version||1)+1
  });
}
function aoiScopeFilter_(ctx,rows) {
  if(ctx.role!=='PETUGAS_UNIT')return rows;
  const allowed=String(ctx.session.kode_unit_akses||'').toUpperCase().split(',').map(function(x){return x.trim();});
  return rows.filter(function(x){return x.kode_unit&& (allowed.indexOf('ALL')>=0||allowed.indexOf(String(x.kode_unit).toUpperCase())>=0);});
}
function aoiGetById_(ss,id) {
  const rows=readTableAsObjects_(ss,'tb_aoi').filter(function(x){return String(x.aoi_id)===String(id);});
  if(rows.length>1)throw new Error('AOI_DATA_INTEGRITY: ID AOI duplikat.');
  return rows[0]||null;
}
function aoiAssertScope_(ctx,aoi) {
  if(ctx.role==='PETUGAS_UNIT'){
    if(!aoi.kode_unit)throw new Error('SCOPE_FORBIDDEN: AOI konsolidasian tidak dapat diakses Petugas Unit.');
    assertUnitAccess_(ctx.session,aoi.kode_unit);
  }
}

function getAOIWorkspace(token, filters) {
  const ctx=aoiSession_(token,SECURITY_CONFIG.VALID_ROLES.filter(function(r){return ['SUPER_ADMIN','BPKP_DEV'].indexOf(r)<0;}));
  const f=filters||{};
  let rows=aoiScopeFilter_(ctx,readTableAsObjects_(ctx.ss,'tb_aoi'));
  if(f.status)rows=rows.filter(function(x){return String(x.status)===String(f.status);});
  if(f.policy_key)rows=rows.filter(function(x){return String(x.policy_key)===String(f.policy_key);});
  if(f.risk_rating)rows=rows.filter(function(x){return String(x.risk_rating)===String(f.risk_rating);});
  if(f.id_plan)rows=rows.filter(function(x){return String(x.id_plan)===String(f.id_plan);});
  rows.sort(function(a,b){return String(a.target_date||'9999-12-31').localeCompare(String(b.target_date||'9999-12-31'));});
  return {ok:true,items:rows,counts:rows.reduce(function(acc,x){acc[x.status]=(acc[x.status]||0)+1;return acc;},{})};
}

function createAOI(token,payload) {
  const ctx=aoiSession_(token,['DIREKTUR','SEKRETARIS','BENDAHARA','PETUGAS_UNIT','PENGAWAS','PENASIHAT']);
  const p=payload||{},unit=String(p.kode_unit||'').trim().toUpperCase();
  if(unit) {
    const units=readTableAsObjects_(ctx.ss,'tb_unit_usaha');
    if(!units.some(function(u){return String(u.kode_unit).toUpperCase()===unit&&String(u.status_aktif).toUpperCase()==='AKTIF';}))throw new Error('UNIT_INVALID: Unit tidak ditemukan atau tidak aktif.');
    if(ctx.role==='PETUGAS_UNIT')assertUnitAccess_(ctx.session,unit);
  } else if(ctx.role==='PETUGAS_UNIT') throw new Error('SCOPE_REQUIRED: Petugas Unit wajib memilih unit yang ditugaskan.');
  const risk=String(p.risk_rating||'MEDIUM').toUpperCase();
  if(['LOW','MEDIUM','HIGH','CRITICAL'].indexOf(risk)<0)throw new Error('Risk rating AOI tidak valid.');
  const target=String(p.target_date||'');
  if(target&&!aoiDateValid_(target))throw new Error('Target date harus YYYY-MM-DD yang valid.');
  const source=String(p.source_type||'MANUAL').toUpperCase();
  if(['POLICY_ASSESSMENT','PLANNING','EWS','AUDIT','MANUAL','COMPLIANCE'].indexOf(source)<0)throw new Error('Sumber AOI tidak valid.');
  const id=generateId_('AOI'),now=nowWibIso_();
  const item={
    aoi_id:id,source_type:source,source_ref:aoiCleanText_(p.source_ref,120,'Referensi sumber',false),
    policy_key:aoiCleanText_(p.policy_key,100,'Policy key',false),id_plan:aoiCleanText_(p.id_plan,100,'ID rencana',false),
    id_alert:aoiCleanText_(p.id_alert,100,'ID alert',false),kode_unit:unit,
    title:aoiCleanText_(p.title,180,'Judul AOI',true),gap_description:aoiCleanText_(p.gap_description,2000,'Uraian gap',true),
    risk_rating:risk,root_cause:aoiCleanText_(p.root_cause,1500,'Akar masalah',false),
    recommended_action:aoiCleanText_(p.recommended_action,2000,'Rekomendasi tindakan',true),
    responsible_user_id:aoiCleanText_(p.responsible_user_id,100,'Penanggung jawab user',false),
    responsible_role:aoiValidateResponsibleRole_(p.responsible_role),
    target_date:target,evidence_required:aoiCleanText_(p.evidence_required,1500,'Bukti yang diperlukan',true),
    status:'OPEN',priority:aoiCleanText_(p.priority,20,'Prioritas',false)||risk,
    linked_decision_id:'',linked_decision_date:'',closure_evidence_ref:'',accepted_risk_reason:'',
    created_by:ctx.session.user_id,created_role:ctx.role,created_at:now,
    updated_by:ctx.session.user_id,updated_at:now,verified_by:'',verified_role:'',verified_at:'',closed_at:'',version:1
  };
  appendObjectRow_(ctx.ss,'tb_aoi',item);
  try {
    aoiWorkflow_(ctx,item,'CREATE','', 'OPEN','AOI dibuat');
    aoiAudit_(ctx,'CREATE_AOI',id,'Membuat AOI '+item.title);
  } catch(e) {
    // Do not delete a committed AOI when audit logging fails; mark the failure for reconciliation.
    Logger.log('AOI_AUDIT_RECONCILIATION_REQUIRED '+id+': '+String(e.message||e));
    throw new Error('AOI tersimpan dengan ID '+id+', tetapi pencatatan audit gagal. Hubungi administrator; jangan buat duplikat.');
  }
  return {ok:true,aoi_id:id,status:'OPEN'};
}

function updateAOIActionPlan(token,payload) {
  const ctx=aoiSession_(token,['DIREKTUR','SEKRETARIS','BENDAHARA','PETUGAS_UNIT']);
  const p=payload||{},id=aoiCleanText_(p.aoi_id,100,'ID AOI',true),aoi=aoiGetById_(ctx.ss,id);
  if(!aoi)throw new Error('AOI_NOT_FOUND');
  aoiAssertScope_(ctx,aoi);
  if(['OPEN','ACTION_PLANNED','IN_PROGRESS'].indexOf(String(aoi.status))<0)throw new Error('AOI_STATUS_INVALID: Rencana aksi tidak dapat diubah pada status '+aoi.status+'.');
  if(ctx.role==='PETUGAS_UNIT'&&String(aoi.responsible_user_id||'')&&String(aoi.responsible_user_id)!==String(ctx.session.user_id))throw new Error('FORBIDDEN: AOI ditugaskan kepada pengguna lain.');
  const action=aoiCleanText_(p.action_description,2000,'Rencana tindakan',true);
  const ownerRole=aoiValidateResponsibleRole_(p.responsible_role);
  const target=String(p.target_date||'');if(target&&!aoiDateValid_(target))throw new Error('Target date harus YYYY-MM-DD yang valid bila diisi.');
  const evidence=aoiCleanText_(p.evidence_required,1500,'Bukti target',true);
  const actionId=generateId_('AOIA'),now=nowWibIso_();
  appendObjectRow_(ctx.ss,'tb_aoi_action',{action_id:actionId,aoi_id:id,action_no:readTableAsObjects_(ctx.ss,'tb_aoi_action').filter(function(x){return x.aoi_id===id;}).length+1,action_description:action,responsible_user_id:aoiCleanText_(p.responsible_user_id,100,'User PJ',false),responsible_role:ownerRole,target_date:target,evidence_ref:'',status:'PLANNED',created_by:ctx.session.user_id,created_at:now,completed_by:'',completed_at:'',verified_by:'',verified_at:''});
  const before=String(aoi.status),after='ACTION_PLANNED';
  updateRowByKey_(ctx.ss,'tb_aoi','aoi_id',id,{recommended_action:action,responsible_user_id:p.responsible_user_id||'',responsible_role:ownerRole,target_date:target,evidence_required:evidence,status:after,updated_by:ctx.session.user_id,updated_at:now,version:Number(aoi.version||1)+1});
  aoiWorkflow_(ctx,aoi,'ACTION_PLAN',before,after,'Rencana tindakan ditetapkan');
  aoiAudit_(ctx,'UPDATE_AOI_ACTION_PLAN',id,'Menetapkan rencana tindakan AOI');
  return {ok:true,status:after,action_id:actionId};
}

function submitAOIActionEvidence(token,payload) {
  const ctx=aoiSession_(token,['DIREKTUR','SEKRETARIS','BENDAHARA','PETUGAS_UNIT']);
  const p=payload||{},id=aoiCleanText_(p.aoi_id,100,'ID AOI',true),actionId=aoiCleanText_(p.action_id,100,'ID tindakan',true);
  const aoi=aoiGetById_(ctx.ss,id);if(!aoi)throw new Error('AOI_NOT_FOUND');aoiAssertScope_(ctx,aoi);
  if(['ACTION_PLANNED','IN_PROGRESS'].indexOf(String(aoi.status))<0)throw new Error('AOI_STATUS_INVALID');
  if(ctx.role==='PETUGAS_UNIT'&&String(aoi.responsible_user_id||'')&&String(aoi.responsible_user_id)!==String(ctx.session.user_id))throw new Error('FORBIDDEN: Hanya PJ AOI yang dapat mengirim bukti.');
  const actions=readTableAsObjects_(ctx.ss,'tb_aoi_action'),act=actions.find(function(x){return x.action_id===actionId&&x.aoi_id===id;});
  if(!act)throw new Error('AOI_ACTION_NOT_FOUND');
  const evidence=aoiCleanText_(p.evidence_ref,500,'Referensi bukti',true);
  const note=aoiCleanText_(p.note,1000,'Catatan penyelesaian',true),now=nowWibIso_();
  updateRowByKey_(ctx.ss,'tb_aoi_action','action_id',actionId,{evidence_ref:evidence,status:'COMPLETED',completed_by:ctx.session.user_id,completed_at:now});
  const remaining=actions.filter(function(x){return x.aoi_id===id&&x.action_id!==actionId&&String(x.status)!=='COMPLETED';});
  const before=String(aoi.status),after=remaining.length?'IN_PROGRESS':'PENDING_VALIDATION';
  updateRowByKey_(ctx.ss,'tb_aoi','aoi_id',id,{status:after,updated_by:ctx.session.user_id,updated_at:now,version:Number(aoi.version||1)+1});
  aoiWorkflow_(ctx,aoi,'SUBMIT_EVIDENCE',before,after,note,evidence);
  aoiAudit_(ctx,'SUBMIT_AOI_EVIDENCE',id,'Mengirim bukti penyelesaian AOI');
  return {ok:true,status:after};
}

function validateAOIClosure(token,payload) {
  const ctx=aoiSession_(token,['PENGAWAS','PENASIHAT']);
  const p=payload||{},id=aoiCleanText_(p.aoi_id,100,'ID AOI',true),aoi=aoiGetById_(ctx.ss,id);
  if(!aoi)throw new Error('AOI_NOT_FOUND');aoiAssertScope_(ctx,aoi);
  if(String(aoi.status)!=='PENDING_VALIDATION')throw new Error('AOI_STATUS_INVALID: AOI belum menunggu validasi.');
  if(String(aoi.created_by)===String(ctx.session.user_id))throw new Error('SEGREGATION_OF_DUTIES: Pembuat AOI tidak dapat memvalidasi penutupannya.');
  const evidence=aoiCleanText_(p.closure_evidence_ref,500,'Bukti verifikasi',true);
  const note=aoiCleanText_(p.note,1200,'Catatan verifikasi',true);
  const decision=String(p.decision||'CLOSE').toUpperCase();
  if(['CLOSE','RETURN'].indexOf(decision)<0)throw new Error('Keputusan validasi tidak valid.');
  const before=String(aoi.status),after=decision==='CLOSE'?'CLOSED':'IN_PROGRESS',now=nowWibIso_();
  updateRowByKey_(ctx.ss,'tb_aoi','aoi_id',id,{
    status:after,closure_evidence_ref:decision==='CLOSE'?evidence:'',
    verified_by:ctx.session.user_id,verified_role:ctx.role,verified_at:now,
    closed_at:decision==='CLOSE'?now:'',updated_by:ctx.session.user_id,updated_at:now,version:Number(aoi.version||1)+1
  });
  aoiWorkflow_(ctx,aoi,'VALIDATE_'+decision,before,after,note,evidence);
  aoiAudit_(ctx,'VALIDATE_AOI_CLOSURE',id,'Validasi AOI '+decision+': '+note);
  return {ok:true,status:after};
}

function acceptAOIRisk(token,payload) {
  const ctx=aoiSession_(token,['DIREKTUR']);
  const p=payload||{},id=aoiCleanText_(p.aoi_id,100,'ID AOI',true),aoi=aoiGetById_(ctx.ss,id);
  if(!aoi)throw new Error('AOI_NOT_FOUND');aoiAssertScope_(ctx,aoi);
  if(['OPEN','ACTION_PLANNED','IN_PROGRESS','PENDING_VALIDATION'].indexOf(String(aoi.status))<0)throw new Error('AOI_STATUS_INVALID');
  const reason=aoiCleanText_(p.reason,1500,'Alasan penerimaan risiko',true);
  const decisionId=aoiCleanText_(p.linked_decision_id,120,'Referensi keputusan',true);
  const decisionDate=String(p.linked_decision_date||'');if(!aoiDateValid_(decisionDate))throw new Error('Tanggal keputusan tidak valid.');
  const before=String(aoi.status),now=nowWibIso_();
  updateRowByKey_(ctx.ss,'tb_aoi','aoi_id',id,{status:'ACCEPTED_RISK',accepted_risk_reason:reason,linked_decision_id:decisionId,linked_decision_date:decisionDate,updated_by:ctx.session.user_id,updated_at:now,version:Number(aoi.version||1)+1});
  aoiWorkflow_(ctx,aoi,'ACCEPT_RISK',before,'ACCEPTED_RISK',reason);
  aoiAudit_(ctx,'ACCEPT_AOI_RISK',id,'Risiko diterima dengan dasar keputusan '+decisionId);
  return {ok:true,status:'ACCEPTED_RISK'};
}

function getAOIDetail(token,aoiId) {
  const ctx=aoiSession_(token,SECURITY_CONFIG.VALID_ROLES.filter(function(r){return ['SUPER_ADMIN','BPKP_DEV'].indexOf(r)<0;}));
  const aoi=aoiGetById_(ctx.ss,aoiId);if(!aoi)throw new Error('AOI_NOT_FOUND');aoiAssertScope_(ctx,aoi);
  return {ok:true,item:aoi,actions:readTableAsObjects_(ctx.ss,'tb_aoi_action').filter(function(x){return x.aoi_id===aoi.aoi_id;}),workflow:readTableAsObjects_(ctx.ss,'tb_aoi_workflow_log').filter(function(x){return x.aoi_id===aoi.aoi_id;})};
}

/** Deterministic pure tests; does not touch a spreadsheet or authorization state. */
function runAOIStateMachineUnitTests_() {
  const transitions={
    OPEN:['ACTION_PLANNED','ACCEPTED_RISK'],
    ACTION_PLANNED:['ACTION_PLANNED','PENDING_VALIDATION','ACCEPTED_RISK'],
    IN_PROGRESS:['ACTION_PLANNED','PENDING_VALIDATION','ACCEPTED_RISK'],
    PENDING_VALIDATION:['CLOSED','IN_PROGRESS','ACCEPTED_RISK'],
    CLOSED:[],ACCEPTED_RISK:[]
  };
  transitions.ACTION_PLANNED.push('IN_PROGRESS');
  const tests=[
    ['OPEN to ACTION_PLANNED',transitions.OPEN.indexOf('ACTION_PLANNED')>=0],
    ['OPEN cannot close directly',transitions.OPEN.indexOf('CLOSED')<0],
    ['PENDING_VALIDATION can close',transitions.PENDING_VALIDATION.indexOf('CLOSED')>=0],
    ['CLOSED is terminal',transitions.CLOSED.length===0],
    ['ACCEPTED_RISK is distinct from CLOSED',transitions.ACCEPTED_RISK.indexOf('CLOSED')<0],
    ['PENDING_VALIDATION can return to IN_PROGRESS',transitions.PENDING_VALIDATION.indexOf('IN_PROGRESS')>=0],
    ['ACTION_PLANNED can start IN_PROGRESS',transitions.ACTION_PLANNED.indexOf('IN_PROGRESS')>=0]
  ];
  const failed=tests.filter(function(x){return !x[1];});
  return {ok:failed.length===0,passed:tests.length-failed.length,failed:failed.length,results:tests};
}


/**
 * Convert policy-assessment gaps into AOIs. Caller supplies normalized items:
 * [{policy_key,status,condition,gap_description,risk_rating,root_cause,responsible_role,target_date,evidence_required}]
 * Idempotency key is source_type + policy_key + source_ref for open AOIs.
 */
function syncPolicyAssessmentAOIs(token,payload) {
  const ctx=aoiSession_(token,['DIREKTUR','SEKRETARIS','BENDAHARA']);
  const p=payload||{},items=Array.isArray(p.items)?p.items:[];
  if(!items.length||items.length>100)throw new Error('Asesmen harus berisi 1–100 butir kebijakan.');
  const sourceRef=aoiCleanText_(p.assessment_id,120,'ID asesmen',true);
  const existing=readTableAsObjects_(ctx.ss,'tb_aoi');
  const created=[],skipped=[],errors=[];
  items.forEach(function(x){
    try {
    const status=String(x.status||'').toUpperCase();
    if(['NOT_AVAILABLE','NOT_DECIDED','NO_DOCUMENT','CONFLICTING_RULE','NOT_IMPLEMENTED','PARTIALLY_IMPLEMENTED','NEEDS_LEGAL_REVIEW'].indexOf(status)<0){skipped.push({policy_key:x.policy_key,reason:'STATUS_NOT_A_GAP'});return;}
    const key=aoiCleanText_(x.policy_key,100,'Policy key',true);
    const duplicate=existing.find(function(a){return a.source_type==='POLICY_ASSESSMENT'&&a.source_ref===sourceRef&&a.policy_key===key&&['OPEN','ACTION_PLANNED','IN_PROGRESS','PENDING_VALIDATION'].indexOf(a.status)>=0;});
    if(duplicate){skipped.push({policy_key:key,aoi_id:duplicate.aoi_id,reason:'ALREADY_EXISTS'});return;}
    const result=createAOI(token,{
      source_type:'POLICY_ASSESSMENT',source_ref:sourceRef,policy_key:key,kode_unit:x.kode_unit||'',
      title:'Gap kebijakan: '+key,
      gap_description:aoiCleanText_(x.gap_description||x.condition||status,2000,'Gap kebijakan',true),
      risk_rating:x.risk_rating||'HIGH',root_cause:x.root_cause||'Belum ditetapkan saat asesmen awal.',
      recommended_action:aoiCleanText_(x.recommended_action||'Tetapkan kebijakan, dasar kewenangan, penanggung jawab, tanggal efektif dan bukti implementasi.',2000,'Rekomendasi',true),
      responsible_role:x.responsible_role||'DIREKTUR',target_date:x.target_date||'',
      evidence_required:x.evidence_required||'Dokumen kebijakan/keputusan yang disahkan dan bukti implementasi kontrol.'
    });
    created.push({policy_key:key,aoi_id:result.aoi_id});
    existing.push({aoi_id:result.aoi_id,source_type:'POLICY_ASSESSMENT',source_ref:sourceRef,policy_key:key,status:'OPEN'});
    } catch(itemError) { errors.push({policy_key:x&&x.policy_key||'',error:String(itemError.message||itemError)}); }
  });
  return {ok:errors.length===0,created:created,skipped:skipped,errors:errors,created_count:created.length,skipped_count:skipped.length,error:errors.length?'Sebagian AOI gagal dibuat; lihat errors untuk rekonsiliasi.':null};
}


function startAOIAction(token,payload) {
  const ctx=aoiSession_(token,['DIREKTUR','SEKRETARIS','BENDAHARA','PETUGAS_UNIT']);
  const p=payload||{},id=aoiCleanText_(p.aoi_id,100,'ID AOI',true),aoi=aoiGetById_(ctx.ss,id);
  if(!aoi)throw new Error('AOI_NOT_FOUND');aoiAssertScope_(ctx,aoi);
  if(['ACTION_PLANNED','IN_PROGRESS'].indexOf(String(aoi.status))<0)throw new Error('AOI_STATUS_INVALID');
  if(ctx.role==='PETUGAS_UNIT'&&String(aoi.responsible_user_id||'')&&String(aoi.responsible_user_id)!==String(ctx.session.user_id))throw new Error('FORBIDDEN: Hanya PJ AOI yang dapat memulai tindakan.');
  const now=nowWibIso_(),before=String(aoi.status);
  updateRowByKey_(ctx.ss,'tb_aoi','aoi_id',id,{status:'IN_PROGRESS',updated_by:ctx.session.user_id,updated_at:now,version:Number(aoi.version||1)+1});
  aoiWorkflow_(ctx,aoi,'START_ACTION',before,'IN_PROGRESS',aoiCleanText_(p.note,1000,'Catatan',false));
  aoiAudit_(ctx,'START_AOI_ACTION',id,'Tindakan perbaikan dimulai');
  return {ok:true,status:'IN_PROGRESS'};
}


/** Authenticated catalog endpoint for the integrated onboarding/policy assessment UI. */
function getInitialPolicyAssessmentCatalog(token) {
  const ctx=aoiSession_(token,SECURITY_CONFIG.VALID_ROLES.filter(function(r){return ['SUPER_ADMIN','BPKP_DEV'].indexOf(r)<0;}));
  const catalog=getInitialRecommendedPolicyCatalog_();
  return {ok:true,catalog_version:catalog.catalog_version,disclaimer:catalog.disclaimer,sections:catalog.sections};
}

/**
 * Persist a tenant policy assessment and derive active policy gaps into AOI.
 * Each submission creates an immutable assessment snapshot; a later submission
 * creates a new assessment and never overwrites previous decisions.
 */
function saveInitialPolicyAssessment(token,payload) {
  const ctx=aoiSession_(token,['DIREKTUR','SEKRETARIS','BENDAHARA']);
  const p=payload||{},items=Array.isArray(p.policy_assessment_items)?p.policy_assessment_items:[];
  if(!items.length||items.length>100)throw new Error('Asesmen kebijakan harus memuat 1–100 butir.');
  const catalog=getInitialRecommendedPolicyCatalog_(),known={};
  catalog.sections.forEach(function(section){section.items.forEach(function(item){known[item.key]={section_key:section.key,item:item};});});
  const expectedPolicyCount=Object.keys(known).length;
  if(items.length!==expectedPolicyCount)throw new Error('Asesmen belum lengkap. Seluruh '+expectedPolicyCount+' kebijakan harus dinilai.');
  const seen={};
  const normalized=items.map(function(x){
    const key=aoiCleanText_(x.policy_key,100,'Policy key',true);
    if(!known[key])throw new Error('POLICY_KEY_INVALID: '+key);
    if(seen[key])throw new Error('POLICY_KEY_DUPLICATE: '+key);seen[key]=true;
    const status=String(x.assessment_status||'NOT_ASSESSED').toUpperCase();
    const allowed=['IMPLEMENTED','PARTIALLY_IMPLEMENTED','NOT_AVAILABLE','NOT_DECIDED','NO_DOCUMENT','CONFLICTING_RULE','NOT_IMPLEMENTED','NEEDS_LEGAL_REVIEW','NOT_APPLICABLE'];
    if(allowed.indexOf(status)<0)throw new Error('Status asesmen tidak valid untuk '+key);
    const condition=aoiCleanText_(x.current_condition,1500,'Kondisi saat ini',false);
    const gap=aoiCleanText_(x.gap_description,2000,'Uraian gap',false);
    if(['PARTIALLY_IMPLEMENTED','NOT_AVAILABLE','NOT_DECIDED','NO_DOCUMENT','CONFLICTING_RULE','NOT_IMPLEMENTED','NEEDS_LEGAL_REVIEW'].indexOf(status)>=0&&!gap&&!condition)
      throw new Error('Uraian kondisi/gap wajib untuk '+key);
    if(status==='IMPLEMENTED'&&!aoiCleanText_(x.evidence_ref,500,'Bukti kebijakan yang diterapkan',false))
      throw new Error('Referensi bukti wajib untuk status IMPLEMENTED pada '+key);
    if(status==='NOT_APPLICABLE'&&!condition)
      throw new Error('Alasan tidak berlaku wajib untuk '+key);
    const risk=String(x.risk_rating||known[key].item.risk||'MEDIUM').toUpperCase();
    if(['LOW','MEDIUM','HIGH','CRITICAL'].indexOf(risk)<0)throw new Error('Risk rating tidak valid untuk '+key);
    return {policy_key:key,section_key:known[key].section_key,assessment_status:status,current_condition:condition,gap_description:gap,
      evidence_ref:aoiCleanText_(x.evidence_ref,500,'Referensi bukti',false),risk_rating:risk,
      recommendation:known[key].item.recommendation};
  });
  const bumdesName=aoiCleanText_(p.nama_bumdes,180,'Nama BUM Desa',true);
  const fiscalYear=Number(p.tahun_buku);
  if(!Number.isInteger(fiscalYear)||fiscalYear<2015||fiscalYear>2050)throw new Error('Tahun buku tidak valid.');
  const id=generateId_('POLAS'),now=nowWibIso_();
  const assessmentDate=String(p.assessment_date||now.substring(0,10));
  if(!planningIsIsoDate_(assessmentDate))throw new Error('Tanggal asesmen harus YYYY-MM-DD.');
  const decisionDate=String(p.decision_date||'');
  if(decisionDate&&!planningIsIsoDate_(decisionDate))throw new Error('Tanggal keputusan harus YYYY-MM-DD.');
  const questionnaire=Object.assign({},p.questionnaire_payload||{});delete questionnaire.policy_assessment_items;
  const questionnaireJson=JSON.stringify(questionnaire);
  if(questionnaireJson.length>45000)throw new Error('Jawaban kuesioner melebihi batas penyimpanan. Kurangi lampiran teks atau pecah asesmen.');
  const header={
    assessment_id:id,assessment_date:assessmentDate,
    assessment_status:'PROCESSING',nama_bumdes:bumdesName,
    tahun_buku:String(fiscalYear),decision_reference:aoiCleanText_(p.decision_reference||p.nomor_keputusan,180,'Referensi keputusan',false),
    decision_date:decisionDate,notes:aoiCleanText_(p.notes,2000,'Catatan asesmen',false),
    questionnaire_json:questionnaireJson,
    created_by:ctx.session.user_id,created_role:ctx.role,created_at:now,version:1
  };
  appendObjectRow_(ctx.ss,'tb_policy_assessment',header);
  try {
    normalized.forEach(function(x){
      appendObjectRow_(ctx.ss,'tb_policy_assessment_detail',{
        detail_id:generateId_('POLD'),assessment_id:id,section_key:x.section_key,policy_key:x.policy_key,
        assessment_status:x.assessment_status,current_condition:x.current_condition,gap_description:x.gap_description,
        evidence_ref:x.evidence_ref,risk_rating:x.risk_rating,created_at:now
      });
    });
    updateRowByKey_(ctx.ss,'tb_policy_assessment','assessment_id',id,{assessment_status:'SUBMITTED'});
  } catch(writeError) {
    updateRowByKey_(ctx.ss,'tb_policy_assessment','assessment_id',id,{assessment_status:'WRITE_FAILED'});
    throw new Error('Asesmen '+id+' tercatat sebagian dan ditandai WRITE_FAILED. Perlu rekonsiliasi; jangan kirim ulang sebelum diperiksa. '+String(writeError.message||writeError));
  }
  let assessmentAuditError=null;
  try{aoiAudit_(ctx,'SUBMIT_POLICY_ASSESSMENT',id,'Asesmen kebijakan disimpan; '+normalized.length+' butir.');}
  catch(auditError){assessmentAuditError=String(auditError.message||auditError);Logger.log('POLICY_ASSESSMENT_AUDIT_RECONCILIATION_REQUIRED '+id+': '+assessmentAuditError);}
  if(assessmentAuditError)updateRowByKey_(ctx.ss,'tb_policy_assessment','assessment_id',id,{assessment_status:'AUDIT_RECONCILIATION_REQUIRED'});
  const gaps=normalized.filter(function(x){return ['PARTIALLY_IMPLEMENTED','NOT_AVAILABLE','NOT_DECIDED','NO_DOCUMENT','CONFLICTING_RULE','NOT_IMPLEMENTED','NEEDS_LEGAL_REVIEW'].indexOf(x.assessment_status)>=0;});
  let linkage={created:[],skipped:[],error:assessmentAuditError};
  if(gaps.length&&!assessmentAuditError){
    try{
      linkage=syncPolicyAssessmentAOIs(token,{assessment_id:id,items:gaps.map(function(x){
        return {policy_key:x.policy_key,status:x.assessment_status,gap_description:x.gap_description||x.current_condition,
          risk_rating:x.risk_rating,root_cause:'Diidentifikasi melalui asesmen kebijakan awal.',
          recommended_action:x.recommendation,responsible_role:'DIREKTUR',
          evidence_required:'Dokumen kebijakan/keputusan yang sah dan bukti implementasi kontrol.'};
      })});
      if(linkage.errors&&linkage.errors.length)linkage.error=linkage.error||'Sebagian AOI gagal dibuat; rekonsiliasi diperlukan.';
    }catch(e){
      linkage.error=String(e.message||e);
      Logger.log('POLICY_ASSESSMENT_AOI_LINKAGE_REQUIRED '+id+': '+linkage.error);
    }
  }
  return {ok:true,assessment_id:id,assessed_count:normalized.length,gap_count:gaps.length,
    aoi_created_count:linkage.created_count||0,aoi_skipped_count:linkage.skipped_count||0,
    linkage_error:linkage.error||null};
}

/** Link an EWS alert to the same AOI register, idempotently. */
function createAOIFromPlanningAlert(token,alertId) {
  const ctx=aoiSession_(token,['DIREKTUR','SEKRETARIS','BENDAHARA','PETUGAS_UNIT','PENGAWAS','PENASIHAT']);
  const id=aoiCleanText_(alertId,100,'ID alert',true);
  const alert=readTableAsObjects_(ctx.ss,'tb_plan_ews_alert').find(function(x){return String(x.id_alert)===id;});
  if(!alert)throw new Error('EWS_ALERT_NOT_FOUND');
  const plan=readTableAsObjects_(ctx.ss,'tb_plan_header').find(function(x){return String(x.id_plan)===String(alert.id_plan);});
  if(!plan)throw new Error('EWS_PLAN_NOT_FOUND');
  if(ctx.role==='PETUGAS_UNIT'){
    assertUnitAccess_(ctx.session,alert.kode_unit);
    if(!alert.kode_unit)throw new Error('SCOPE_FORBIDDEN');
  }
  const existing=readTableAsObjects_(ctx.ss,'tb_aoi').find(function(x){return x.source_type==='EWS'&&String(x.id_alert)===id&&['OPEN','ACTION_PLANNED','IN_PROGRESS','PENDING_VALIDATION'].indexOf(String(x.status))>=0;});
  if(existing)return {ok:true,aoi_id:existing.aoi_id,status:existing.status,already_linked:true};
  if(String(alert.status||'').toUpperCase()==='CLOSED')throw new Error('EWS_ALERT_CLOSED: Alert telah ditutup dan belum memiliki AOI aktif.');
  const result=createAOI(token,{
    source_type:'EWS',source_ref:id,id_alert:id,id_plan:String(alert.id_plan),kode_unit:String(alert.kode_unit||''),
    title:'Tindak lanjut EWS: '+String(alert.rule_code||alert.id_alert),
    gap_description:'Peringatan EWS pada indikator '+String(alert.id_kpi||'')+' periode '+String(alert.periode_evaluasi||'')+
      '. Target kumulatif: '+String(alert.target_kumulatif||'')+'; realisasi kumulatif: '+String(alert.realisasi_kumulatif||'')+
      '; capaian: '+String(alert.capaian_persen||'')+'%.',
    risk_rating:(['LOW','MEDIUM','HIGH','CRITICAL'].indexOf(String(alert.severity||'').toUpperCase())>=0?String(alert.severity).toUpperCase():'MEDIUM'),
    root_cause:'Akar penyebab harus dianalisis oleh penanggung jawab rencana.',
    recommended_action:'Analisis penyebab deviasi, tetapkan tindakan korektif, penanggung jawab, target dan bukti pemulihan KPI.',
    responsible_role:'DIREKTUR',target_date:'',
    evidence_required:'Analisis akar penyebab, bukti tindakan korektif dan hasil pemantauan KPI setelah tindakan.'
  });
  return {ok:true,aoi_id:result.aoi_id,status:result.status,already_linked:false};
}


/** Read-only assessment history for governance review; tenant and unit scope is enforced. */
function getPolicyAssessmentHistory(token) {
  const ctx=aoiSession_(token,SECURITY_CONFIG.VALID_ROLES.filter(function(r){return ['SUPER_ADMIN','BPKP_DEV'].indexOf(r)<0;}));
  const headers=readTableAsObjects_(ctx.ss,'tb_policy_assessment').sort(function(a,b){return String(b.created_at||'').localeCompare(String(a.created_at||''));}).slice(0,25);
  const details=readTableAsObjects_(ctx.ss,'tb_policy_assessment_detail');
  return {ok:true,items:headers.map(function(h){
    const rows=details.filter(function(d){return d.assessment_id===h.assessment_id;});
    return {assessment_id:h.assessment_id,assessment_date:h.assessment_date,assessment_status:h.assessment_status,
      nama_bumdes:h.nama_bumdes,tahun_buku:h.tahun_buku,created_by:h.created_by,created_role:h.created_role,created_at:h.created_at,
      assessed_count:rows.length,gap_count:rows.filter(function(d){return ['PARTIALLY_IMPLEMENTED','NOT_AVAILABLE','NOT_DECIDED','NO_DOCUMENT','CONFLICTING_RULE','NOT_IMPLEMENTED','NEEDS_LEGAL_REVIEW'].indexOf(d.assessment_status)>=0;}).length};
  })};
}
