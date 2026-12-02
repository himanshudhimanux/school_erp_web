import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.jsx';
import { api } from '../api/client.js';
import { useDebounced, useMutation, useQuery } from '../hooks/useApi.js';
import { useToast } from '../components/Toast.jsx';
import { PageHeader, StatusBadge, QueryState, EmptyState, DataTable, Pagination, SearchInput, FilterBar, FormField, FormError, Modal, ConfirmDialog, useDialog } from '../components/ui.jsx';
import { StudentPicker } from '../components/pickers.jsx';
import { money, date, titleCase, todayYmd } from '../utils/format.js';

export const CERT_TYPES = { transfer: 'Transfer Certificate (TC)', character: 'Character Certificate', no_dues: 'No Dues Certificate' };
const CERT_SHORT = { transfer: 'TC', character: 'Character', no_dues: 'No Dues' };
const CONDUCT = ['Excellent', 'Very good', 'Good', 'Satisfactory'];
const LEAVING = { transferred: 'Transferred to another school', alumni: 'Completed school (alumni)', withdrawn: 'Withdrawn' };
/** Types the signed-in member may issue (certificates.no_dues covers No Dues only). */
export const issuableTypes = (auth) => (auth.can('certificates.issue') ? Object.keys(CERT_TYPES) : auth.can('certificates.no_dues') ? ['no_dues'] : []);
const PROMOTION = { qualified: 'Yes', not_qualified: 'No', not_applicable: 'Not applicable' };

/* ------------------------------ list ------------------------------ */

export function Certificates() {
  const auth = useAuth();
  const navigate = useNavigate();
  const [f, setF] = useState({ type: '', status: '', search: '', page: 1 });
  const search = useDebounced(f.search.trim());
  const q = useQuery(() => api.list('/certificates', { type: f.type, status: f.status, search, page: f.page, limit: 20 }), [f.type, f.status, search, f.page]);
  const settings = useDialog();
  const set = (k) => (v) => setF({ ...f, [k]: v, page: 1 });
  return (
    <>
      <PageHeader
        title="Certificates"
        description="Transfer, character and no-dues certificates"
        actions={
          <>
            {auth.can('school.update') && <button className="btn btn-outline-secondary" onClick={() => settings.open()}><i className="bi bi-gear me-1" />Settings</button>}
            {issuableTypes(auth).length > 0 && <Link className="btn btn-primary" to="/certificates/new"><i className="bi bi-award me-1" />Issue certificate</Link>}
          </>
        }
      />
      <FilterBar hasFilters={f.type || f.status || f.search} onReset={() => setF({ type: '', status: '', search: '', page: 1 })}>
        <SearchInput value={f.search} onChange={set('search')} placeholder="Certificate no., student name or admission no." className="flex-grow-1" />
        <select className="form-select w-auto" aria-label="Type" value={f.type} onChange={(e) => set('type')(e.target.value)}>
          <option value="">All types</option>
          {Object.entries(CERT_TYPES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <select className="form-select w-auto" aria-label="Status" value={f.status} onChange={(e) => set('status')(e.target.value)}>
          <option value="">Any status</option>
          <option value="issued">Issued</option>
          <option value="cancelled">Cancelled</option>
        </select>
      </FilterBar>
      <div className="card table-card">
        <DataTable
          loading={q.loading}
          rows={q.data?.items || []}
          onRowClick={(r) => navigate(`/certificates/${r._id}`)}
          empty={<EmptyState icon="award" title="No certificates yet" message={issuableTypes(auth).length ? 'Issue a TC, character or no-dues certificate from here or from a student’s profile.' : undefined} />}
          columns={[
            { key: 'certificateNo', label: 'Certificate no.', render: (r) => <span className="fw-semibold">{r.certificateNo}</span> },
            { key: 'type', label: 'Type', render: (r) => CERT_SHORT[r.type] },
            { key: 'student', label: 'Student', render: (r) => <>{r.student?.name} <span className="text-muted small">{r.student?.admissionNo}</span></> },
            { key: 'issuedOn', label: 'Issued', render: (r) => date(r.issuedOn) },
            { key: 'status', label: 'Status', render: (r) => <><StatusBadge status={r.status} />{r.duesOverride && <span className="badge text-bg-warning ms-1" title="Issued while dues were open">Dues open</span>}</> },
          ]}
        />
        {q.data?.meta && <Pagination meta={q.data.meta} onPage={(page) => setF({ ...f, page })} />}
      </div>
      {settings.isOpen && <CertificateSettings onClose={settings.close} />}
    </>
  );
}

function CertificateSettings({ onClose }) {
  const toast = useToast();
  const q = useQuery(() => api.get('/certificates/settings'), []);
  const [form, setForm] = useState(null);
  const save = useMutation((b) => api.patch('/certificates/settings', b));
  const values = form ?? { affiliationNo: q.data?.affiliationNo || '', schoolCode: q.data?.schoolCode || '' };
  const errors = save.error?.fieldErrors?.() || {};
  return (
    <Modal
      title="Certificate settings"
      onClose={onClose}
      footer={<><button className="btn btn-outline-secondary" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={save.pending || q.loading} onClick={() => save.mutate({ affiliationNo: values.affiliationNo.trim() || null, schoolCode: values.schoolCode.trim() || null }).then(() => { toast.success('Certificate settings saved'); onClose(); }).catch(() => {})}>Save</button></>}
    >
      <FormError error={save.error} />
      <p className="small text-muted">Printed in the header of certificates issued from now on. The school name, address and logo come from the Institution page.</p>
      <FormField label="Board affiliation no." name="affiliationNo" error={errors.affiliationNo}>
        <input id="affiliationNo" className="form-control" maxLength={40} value={values.affiliationNo} onChange={(e) => setForm({ ...values, affiliationNo: e.target.value })} />
      </FormField>
      <FormField label="School code (UDISE)" name="schoolCode" error={errors.schoolCode} className="mb-0">
        <input id="schoolCode" className="form-control" maxLength={40} value={values.schoolCode} onChange={(e) => setForm({ ...values, schoolCode: e.target.value })} />
      </FormField>
    </Modal>
  );
}

/* ------------------------------ issue ------------------------------ */

export function IssueCertificate() {
  const auth = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const [params] = useSearchParams();
  const [studentId, setStudentId] = useState(params.get('studentId') || '');
  const allowed = issuableTypes(auth);
  const [type, setType] = useState(allowed.includes(params.get('type')) ? params.get('type') : allowed[0] || 'no_dues');
  const [form, setForm] = useState({ leavingDate: todayYmd(), leavingStatus: 'transferred', reason: '', conduct: 'Good', promotion: 'qualified', lastExamResult: '', applicationDate: '', remarks: '', purpose: '', duesOverrideReason: '' });
  const [override, setOverride] = useState(false);
  const draft = useQuery(() => api.get(`/certificates/students/${studentId}/draft`), [studentId], { enabled: Boolean(studentId) });
  const issue = useMutation((b) => api.post('/certificates', b));
  const errors = issue.error?.fieldErrors?.() || {};
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const d = draft.data;
  const blockers = d ? (type === 'transfer' ? d.dues.leavingBlockers : type === 'no_dues' ? d.dues.noDuesBlockers : []) : [];
  const tcExists = type === 'transfer' && d?.hasValidTransfer;
  const canIssueTc = auth.can('students.update');
  const blocked = !d || !allowed.includes(type) || tcExists || (type === 'no_dues' && blockers.length > 0) || (type === 'transfer' && (!canIssueTc || (blockers.length > 0 && (!override || form.duesOverrideReason.trim().length < 5))));

  const submit = (e) => {
    e.preventDefault();
    const opt = (v) => (v.trim() ? v.trim() : undefined);
    let body;
    if (type === 'transfer') {
      body = { type, studentId, leavingDate: form.leavingDate, leavingStatus: form.leavingStatus, reason: form.reason.trim(), conduct: form.conduct, promotion: form.promotion, lastExamResult: opt(form.lastExamResult), applicationDate: form.applicationDate || undefined, remarks: opt(form.remarks), duesOverrideReason: blockers.length && override ? form.duesOverrideReason.trim() : undefined };
    } else if (type === 'character') {
      body = { type, studentId, conduct: form.conduct, purpose: opt(form.purpose), remarks: opt(form.remarks) };
    } else {
      body = { type, studentId, purpose: opt(form.purpose), remarks: opt(form.remarks) };
    }
    issue
      .mutate(body)
      .then((c) => {
        toast.success(`${CERT_SHORT[c.type]} ${c.certificateNo} issued${c.type === 'transfer' && d.student.status === 'active' ? ' · student marked as left' : ''}`);
        navigate(`/certificates/${c._id}`);
      })
      .catch((err) => (err.code === 'DUES_PENDING' || err.code === 'TC_ALREADY_ISSUED') && draft.reload());
  };

  return (
    <>
      <PageHeader title="Issue certificate" breadcrumbs={[{ label: 'Certificates', to: '/certificates' }, { label: 'Issue' }]} />
      <div className="row g-3">
        <div className="col-lg-5">
          <div className="card mb-3"><div className="card-body">
            <FormField label="Student" required>
              {d ? (
                <div className="d-flex justify-content-between align-items-start">
                  <div>
                    <div className="fw-semibold">{d.student.name}</div>
                    <div className="small text-muted">{d.student.admissionNo}{d.lastClass ? ` · ${d.lastClass.className} - ${d.lastClass.section} (${d.lastClass.session})` : ' · Not enrolled'}</div>
                    {d.student.status !== 'active' && <StatusBadge status={d.student.status} />}
                  </div>
                  <button type="button" className="btn btn-link btn-sm p-0" onClick={() => { setStudentId(''); issue.reset(); }}>Change</button>
                </div>
              ) : draft.loading ? <div className="text-muted small">Loading…</div> : <StudentPicker status="" autoFocus onSelect={(s) => { setStudentId(s._id); issue.reset(); }} placeholder="Search any student (current or former)…" />}
            </FormField>
            <div className="mb-0">
              <div className="form-label">Certificate</div>
              <div className="list-group">
                {Object.entries(CERT_TYPES).filter(([k]) => allowed.includes(k)).map(([k, l]) => (
                  <label key={k} className={`list-group-item d-flex gap-2 ${type === k ? 'active' : ''}`} style={{ cursor: 'pointer' }}>
                    <input className="form-check-input flex-shrink-0" type="radio" name="certType" checked={type === k} onChange={() => { setType(k); issue.reset(); }} />
                    <span>{l}</span>
                  </label>
                ))}
              </div>
            </div>
          </div></div>
          {d && <DuesPanel dues={d.dues} type={type} />}
        </div>

        <div className="col-lg-7">
          {!d ? (
            <div className="card"><div className="card-body"><EmptyState icon="person-badge" title="Choose a student" message="Pick the student first. Their details and dues are filled in from school records." /></div></div>
          ) : (
            <form className="card" onSubmit={submit} noValidate>
              <div className="card-header fw-semibold">{CERT_TYPES[type]}</div>
              <div className="card-body">
                <FormError error={issue.error} />
                {tcExists && <div className="alert alert-warning">This student already has a TC ({d.certificates.find((c) => c.type === 'transfer' && c.status === 'issued')?.certificateNo}). <Link to={`/certificates/${d.certificates.find((c) => c.type === 'transfer' && c.status === 'issued')?._id}`}>Open it</Link> to print or cancel it.</div>}
                {type === 'transfer' && !canIssueTc && <div className="alert alert-warning">Issuing a TC also marks the student as left, which needs permission to update students.</div>}
                <PrefillSummary d={d} />

                {type === 'transfer' && (
                  <>
                    {d.student.status !== 'active' && d.student.status !== 'inactive' && <div className="alert alert-info small py-2">The student is already marked {titleCase(d.student.status)}. Their status will not change.</div>}
                    <div className="row g-3">
                      <FormField className="col-sm-6" label="Date of leaving" name="leavingDate" required error={errors.leavingDate}>
                        <input id="leavingDate" type="date" className="form-control" max={todayYmd()} value={form.leavingDate} onChange={set('leavingDate')} />
                      </FormField>
                      <FormField className="col-sm-6" label="Mark student as" name="leavingStatus" error={errors.leavingStatus}>
                        <select id="leavingStatus" className="form-select" value={form.leavingStatus} onChange={set('leavingStatus')} disabled={d.student.status !== 'active' && d.student.status !== 'inactive'}>
                          {Object.entries(LEAVING).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                        </select>
                      </FormField>
                      <FormField className="col-12" label="Reason for leaving" name="reason" required error={errors.reason}>
                        <input id="reason" className="form-control" maxLength={300} placeholder="e.g. Parents relocating" value={form.reason} onChange={set('reason')} />
                      </FormField>
                      <FormField className="col-sm-6" label="General conduct" name="conduct" required error={errors.conduct}>
                        <select id="conduct" className="form-select" value={form.conduct} onChange={set('conduct')}>{CONDUCT.map((c) => <option key={c}>{c}</option>)}</select>
                      </FormField>
                      <FormField className="col-sm-6" label="Qualified for promotion?" name="promotion" error={errors.promotion}>
                        <select id="promotion" className="form-select" value={form.promotion} onChange={set('promotion')}>{Object.entries(PROMOTION).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                      </FormField>
                      <FormField className="col-sm-6" label="Last examination result" name="lastExamResult" error={errors.lastExamResult}>
                        <input id="lastExamResult" className="form-control" maxLength={120} placeholder="e.g. Passed Class 5 (Annual 2026)" value={form.lastExamResult} onChange={set('lastExamResult')} />
                      </FormField>
                      <FormField className="col-sm-6" label="Date of application" name="applicationDate" error={errors.applicationDate}>
                        <input id="applicationDate" type="date" className="form-control" max={todayYmd()} value={form.applicationDate} onChange={set('applicationDate')} />
                      </FormField>
                      <FormField className="col-12" label="Other remarks" name="remarks" error={errors.remarks}>
                        <textarea id="remarks" className="form-control" rows={2} maxLength={500} value={form.remarks} onChange={set('remarks')} />
                      </FormField>
                    </div>
                    {blockers.length > 0 && (
                      <div className="border rounded p-3 bg-warning-subtle">
                        <div className="form-check">
                          <input id="override" className="form-check-input" type="checkbox" checked={override} onChange={(e) => setOverride(e.target.checked)} />
                          <label htmlFor="override" className="form-check-label">Issue the TC although dues are still open</label>
                        </div>
                        {override && (
                          <FormField className="mt-2 mb-0" label="Reason (recorded on the certificate file and in the audit log)" name="duesOverrideReason" required error={errors.duesOverrideReason} hint="At least 5 characters.">
                            <input id="duesOverrideReason" className="form-control" maxLength={300} placeholder="e.g. State rules do not allow withholding a TC" value={form.duesOverrideReason} onChange={set('duesOverrideReason')} />
                          </FormField>
                        )}
                      </div>
                    )}
                  </>
                )}

                {type === 'character' && (
                  <div className="row g-3">
                    <FormField className="col-sm-6" label="Conduct" name="conduct" required error={errors.conduct}>
                      <select id="conduct" className="form-select" value={form.conduct} onChange={set('conduct')}>{CONDUCT.map((c) => <option key={c}>{c}</option>)}</select>
                    </FormField>
                    <FormField className="col-sm-6" label="Purpose" name="purpose" error={errors.purpose}>
                      <input id="purpose" className="form-control" maxLength={150} placeholder="e.g. Admission to another school" value={form.purpose} onChange={set('purpose')} />
                    </FormField>
                    <FormField className="col-12 mb-0" label="Remarks" name="remarks" error={errors.remarks}>
                      <textarea id="remarks" className="form-control" rows={2} maxLength={500} value={form.remarks} onChange={set('remarks')} />
                    </FormField>
                  </div>
                )}

                {type === 'no_dues' && (
                  <div className="row g-3">
                    {blockers.length > 0 && <div className="col-12"><div className="alert alert-danger mb-0">A No Dues certificate can be issued once everything listed under <strong>Dues</strong> is cleared.</div></div>}
                    <FormField className="col-12" label="Purpose" name="purpose" error={errors.purpose}>
                      <input id="purpose" className="form-control" maxLength={150} placeholder="e.g. Board exam registration" value={form.purpose} onChange={set('purpose')} />
                    </FormField>
                    <FormField className="col-12 mb-0" label="Remarks" name="remarks" error={errors.remarks}>
                      <textarea id="remarks" className="form-control" rows={2} maxLength={500} value={form.remarks} onChange={set('remarks')} />
                    </FormField>
                  </div>
                )}
              </div>
              <div className="card-footer d-flex justify-content-end gap-2">
                <Link className="btn btn-outline-secondary" to="/certificates">Cancel</Link>
                <button className="btn btn-primary" disabled={blocked || issue.pending}>
                  {issue.pending && <span className="spinner-border spinner-border-sm me-2" />}
                  Issue {CERT_SHORT[type]}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </>
  );
}

/** Details read from school records that will be printed (not editable here). */
function PrefillSummary({ d }) {
  const rows = [
    ['Father', d.fatherName],
    ['Mother', d.motherName],
    !d.fatherName && !d.motherName && ['Guardian', d.guardianName],
    ['Date of birth', d.student.dateOfBirth ? date(d.student.dateOfBirth) : null],
    ['Admitted', `${date(d.student.admissionDate)}${d.admittedClass ? ` · ${d.admittedClass}` : ''}`],
    ['Attendance', d.attendance ? `${d.attendance.present} of ${d.attendance.workingDays} days` : null],
  ].filter(Boolean);
  const missing = rows.filter(([, v]) => !v).map(([k]) => k);
  return (
    <div className="bg-body-tertiary rounded p-3 mb-3 small">
      <div className="row g-2">{rows.map(([k, v]) => <div key={k} className="col-sm-6"><span className="text-muted">{k}:</span> {v || '—'}</div>)}</div>
      {missing.length > 0 && <div className="text-muted mt-2">Missing details print as “—”. Add them on the student’s profile first if needed.</div>}
    </div>
  );
}

function DuesPanel({ dues, type }) {
  const auth = useAuth();
  const list = type === 'transfer' ? dues.leavingBlockers : type === 'no_dues' ? dues.noDuesBlockers : [];
  const clear = list.length === 0;
  return (
    <div className="card">
      <div className="card-header d-flex justify-content-between align-items-center">
        <span className="fw-semibold">Dues</span>
        {type !== 'character' && (clear ? <span className="badge text-bg-success">Clear</span> : <span className="badge text-bg-danger">{list.length} open</span>)}
      </div>
      <ul className="list-group list-group-flush small">
        <li className="list-group-item">
          <div className="d-flex justify-content-between"><span>Fees due now</span><strong className={dues.fees.dueAmount ? 'text-danger' : ''}>{money(dues.fees.dueAmount, auth.currency)}</strong></div>
          {dues.fees.due.map((i) => <div key={i.id} className="text-muted ps-2">{auth.can('fees.read') ? <Link to={`/fees/invoices/${i.id}`}>{i.invoiceNo}</Link> : i.invoiceNo} · {i.title} · due {date(i.dueDate)} · {money(i.balance, auth.currency)}</div>)}
        </li>
        <li className="list-group-item">
          <div className="d-flex justify-content-between"><span>Fees not yet due</span><strong>{money(dues.fees.upcomingAmount, auth.currency)}</strong></div>
          {dues.fees.upcoming.map((i) => <div key={i.id} className="text-muted ps-2">{auth.can('fees.read') ? <Link to={`/fees/invoices/${i.id}`}>{i.invoiceNo}</Link> : i.invoiceNo} · due {date(i.dueDate)} · {money(i.balance, auth.currency)}</div>)}
          {type === 'transfer' && dues.fees.upcomingAmount > 0 && <div className="text-muted ps-2 fst-italic">Cancel instalments that no longer apply once the student leaves.</div>}
        </li>
        <li className="list-group-item">
          <div className="d-flex justify-content-between"><span>Library books not returned</span><strong className={dues.library.booksOut.length ? 'text-danger' : ''}>{dues.library.booksOut.length}</strong></div>
          {dues.library.booksOut.map((b) => <div key={b.issueId} className="text-muted ps-2">{b.title} · due {date(b.dueDate)}</div>)}
        </li>
        <li className="list-group-item d-flex justify-content-between"><span>Unpaid library fines</span><strong className={dues.library.fineCount ? 'text-danger' : ''}>{money(dues.library.pendingFines, auth.currency)}</strong></li>
        <li className="list-group-item d-flex justify-content-between"><span>Hostel room</span><strong>{dues.hostel ? [dues.hostel.hostel, dues.hostel.room].filter(Boolean).join(', ') : 'None'}</strong></li>
      </ul>
      {type === 'character' && <div className="card-footer small text-muted">Dues do not affect a character certificate.</div>}
    </div>
  );
}

/* ------------------------------ view & print ------------------------------ */

export function CertificateView() {
  const { id } = useParams();
  const auth = useAuth();
  const toast = useToast();
  const q = useQuery(() => api.get(`/certificates/${id}`), [id]);
  const cancel = useDialog();
  const [reason, setReason] = useState('');
  const doCancel = useMutation((b) => api.post(`/certificates/${id}/cancel`, b));
  return (
    <QueryState query={q}>
      {(c) => (
        <>
          <div className="no-print">
            <PageHeader
              title={`${CERT_SHORT[c.type]} ${c.certificateNo}`}
              description={`${c.student.name} · issued ${date(c.issuedOn)}${c.issuedByName ? ` by ${c.issuedByName}` : ''}`}
              breadcrumbs={[{ label: 'Certificates', to: '/certificates' }, { label: c.certificateNo }]}
              actions={
                <>
                  <StatusBadge status={c.status} />
                  <Link className="btn btn-outline-secondary" to={`/students/${c.studentId}`}>Student profile</Link>
                  {c.status === 'issued' && auth.can('certificates.cancel') && <button className="btn btn-outline-danger" onClick={() => cancel.open()}>Cancel certificate</button>}
                  <button className="btn btn-primary" onClick={() => window.print()}><i className="bi bi-printer me-1" />Print</button>
                </>
              }
            />
            {c.status === 'cancelled' && <div className="alert alert-danger">Cancelled {date(c.cancelledAt)}{c.cancelledByName ? ` by ${c.cancelledByName}` : ''}: {c.cancelReason}</div>}
            {c.duesOverride && <div className="alert alert-warning">Issued while dues were open. Reason given: {c.duesOverride.reason}</div>}
          </div>
          <CertificateDocument c={c} />
          {cancel.isOpen && (
            <ConfirmDialog
              title={`Cancel ${c.certificateNo}?`}
              tone="danger"
              confirmLabel="Cancel certificate"
              pending={doCancel.pending}
              onCancel={() => { cancel.close(); doCancel.reset(); }}
              onConfirm={() => doCancel.mutate({ reason: reason.trim() }).then((r) => { q.setData(r); cancel.close(); toast.success('Certificate cancelled'); }).catch(() => {})}
            >
              <FormError error={doCancel.error} />
              <FormField label="Reason" name="cancelReason" required error={doCancel.error?.fieldErrors?.().reason} className="mb-2">
                <input id="cancelReason" className="form-control" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
              </FormField>
              <p className="small text-muted mb-0">The certificate stays on file marked as cancelled.{c.type === 'transfer' && ' The student stays marked as left; change their status on the profile if they are re-joining.'}</p>
            </ConfirmDialog>
          )}
        </>
      )}
    </QueryState>
  );
}

const pronouns = (gender) => (gender === 'male' ? { child: 'son', sub: 'He', pos: 'his' } : gender === 'female' ? { child: 'daughter', sub: 'She', pos: 'her' } : { child: 'ward', sub: 'They', pos: 'their' });

/** The printable certificate. Everything comes from the snapshot taken at issue. */
export function CertificateDocument({ c }) {
  const auth = useAuth();
  const d = c.data;
  const s = d.student;
  const cls = d.lastClass ? `${d.lastClass.className}${d.lastClass.section ? ` - ${d.lastClass.section}` : ''}` : null;
  const parent = d.fatherName || d.motherName || d.guardianName;
  const p = pronouns(s.gender);
  return (
    <div className={`certificate mx-auto ${c.status === 'cancelled' ? 'is-cancelled' : ''}`}>
      {c.status === 'cancelled' && <div className="certificate-stamp" aria-hidden="true">CANCELLED</div>}
      <header className="certificate-head">
        {d.school.logoUrl && <img src={d.school.logoUrl} alt="" className="certificate-logo" />}
        <div>
          <div className="certificate-school">{d.school.name}</div>
          {d.school.address && <div>{d.school.address}</div>}
          {(d.school.phone || d.school.email) && <div>{[d.school.phone, d.school.email].filter(Boolean).join(' · ')}</div>}
          {(d.school.affiliationNo || d.school.schoolCode) && <div>{[d.school.affiliationNo && `Affiliation No. ${d.school.affiliationNo}`, d.school.schoolCode && `School Code ${d.school.schoolCode}`].filter(Boolean).join(' · ')}</div>}
        </div>
      </header>
      <h2 className="certificate-title">{CERT_TYPES[c.type].replace(' (TC)', '')}</h2>
      <div className="d-flex justify-content-between mb-3">
        <span>Certificate No. <strong>{c.certificateNo}</strong></span>
        <span>Admission No. <strong>{s.admissionNo}</strong></span>
      </div>

      {c.type === 'transfer' && (
        <table className="certificate-table">
          <tbody>
            {[
              ['Name of the student', s.name],
              ['Father’s name', d.fatherName],
              ['Mother’s name', d.motherName],
              !d.fatherName && !d.motherName && ['Guardian’s name', d.guardianName],
              ['Date of birth (as per admission register)', s.dateOfBirth ? `${date(s.dateOfBirth)} (${s.dateOfBirthInWords})` : null],
              ['Nationality', s.nationality],
              ['Category', s.category],
              ['Date of first admission in the school, with class', `${date(s.admissionDate)}${d.admittedClass ? `, ${d.admittedClass}` : ''}`],
              ['Class in which the student last studied', cls ? `${cls}${d.lastClass.session ? ` (session ${d.lastClass.session})` : ''}` : null],
              ['Subjects studied', d.subjects?.length ? d.subjects.join(', ') : null],
              ['Whether qualified for promotion to a higher class', PROMOTION[d.promotion]],
              ['Last examination result', d.lastExamResult],
              ['Total working days / days present', d.attendance ? `${d.attendance.workingDays} / ${d.attendance.present}` : null],
              ['Whether all dues to the school have been paid', d.feesOwed ? `No (${money(d.feesOwed, auth.currency)} outstanding)` : 'Yes'],
              ['General conduct', d.conduct],
              ['Date of application for the certificate', d.applicationDate ? date(d.applicationDate) : null],
              ['Date of leaving the school', date(d.leavingDate)],
              ['Reason for leaving', d.reason],
              ['Any other remarks', d.remarks],
            ]
              .filter(Boolean)
              .map(([k, v], i) => <tr key={k}><td className="n">{i + 1}.</td><td className="k">{k}</td><td className="v">{v || '—'}</td></tr>)}
          </tbody>
        </table>
      )}

      {c.type === 'character' && (
        <div className="certificate-text">
          <p>
            This is to certify that <strong>{s.name}</strong>{parent ? <>, {p.child} of <strong>{parent}</strong>,</> : ''} (Admission No. {s.admissionNo}){' '}
            {s.leftOn ? <>was a bonafide student of this school from <strong>{date(s.admissionDate)}</strong> to <strong>{date(s.leftOn)}</strong>{cls ? <> and last studied in <strong>{cls}</strong></> : ''}.</> : <>has been a bonafide student of this school since <strong>{date(s.admissionDate)}</strong>{cls ? <> and is at present studying in <strong>{cls}</strong></> : ''}.</>}
          </p>
          {s.dateOfBirth && <p>{p.sub === 'They' ? 'Their' : p.pos.charAt(0).toUpperCase() + p.pos.slice(1)} date of birth as per the school records is <strong>{date(s.dateOfBirth)}</strong> ({s.dateOfBirthInWords}).</p>}
          <p>During {p.pos} period of study in this school, {p.pos} conduct and character {s.leftOn ? 'were' : 'have been'} <strong>{d.conduct.toLowerCase()}</strong>.</p>
          {d.remarks && <p>{d.remarks}</p>}
          <p>{d.purpose ? <>This certificate is issued on request for the purpose of <strong>{d.purpose}</strong>.</> : 'This certificate is issued on request.'} We wish {p.sub === 'They' ? 'them' : p.sub === 'He' ? 'him' : 'her'} every success.</p>
        </div>
      )}

      {c.type === 'no_dues' && (
        <div className="certificate-text">
          <p>
            This is to certify that <strong>{s.name}</strong>{parent ? <>, {p.child} of <strong>{parent}</strong>,</> : ''} (Admission No. {s.admissionNo}){cls ? <>, {s.status === 'active' ? 'studying' : 'last studied'} in <strong>{cls}</strong>,</> : ''} has no dues outstanding towards the school as on <strong>{date(c.issuedOn)}</strong>.
          </p>
          <table className="certificate-table mb-3">
            <thead><tr><th>Department</th><th>Status</th><th>Note</th></tr></thead>
            <tbody>{d.clearance.map((r) => <tr key={r.department}><td>{r.department}</td><td>{r.status}</td><td>{r.note || '—'}</td></tr>)}</tbody>
          </table>
          {d.upcomingFees > 0 && <p className="small">Instalments not yet due ({money(d.upcomingFees, auth.currency)}) are payable on their due dates.</p>}
          {d.remarks && <p>{d.remarks}</p>}
          {d.purpose && <p>This certificate is issued on request for the purpose of <strong>{d.purpose}</strong>.</p>}
        </div>
      )}

      <div className="certificate-foot">
        <div>Date of issue: <strong>{date(c.issuedOn)}</strong></div>
        <div className="certificate-signs">
          {(c.type === 'transfer' ? ['Prepared by', 'Checked by', 'Principal'] : c.type === 'no_dues' ? ['Accounts', 'Librarian', 'Principal'] : ['Class Teacher', 'Principal']).map((x) => <div key={x}><div className="line" />{x}</div>)}
        </div>
      </div>
    </div>
  );
}

/** Certificates of one student (student profile tab). */
export function StudentCertificates({ studentId }) {
  const auth = useAuth();
  const navigate = useNavigate();
  const q = useQuery(() => api.list('/certificates', { studentId, limit: 50 }), [studentId]);
  return (
    <div className="card table-card">
      <div className="card-header d-flex justify-content-between align-items-center">
        <span>Certificates</span>
        {issuableTypes(auth).length > 0 && <Link className="btn btn-sm btn-primary" to={`/certificates/new?studentId=${studentId}`}>Issue certificate</Link>}
      </div>
      <DataTable
        loading={q.loading}
        rows={q.data?.items || []}
        onRowClick={(r) => navigate(`/certificates/${r._id}`)}
        empty={<EmptyState icon="award" title="No certificates issued" />}
        columns={[
          { key: 'certificateNo', label: 'Certificate no.' },
          { key: 'type', label: 'Type', render: (r) => CERT_TYPES[r.type] },
          { key: 'issuedOn', label: 'Issued', render: (r) => date(r.issuedOn) },
          { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
        ]}
      />
    </div>
  );
}
