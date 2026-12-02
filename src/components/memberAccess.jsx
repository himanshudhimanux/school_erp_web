import { useState } from 'react';
import { api } from '../api/client.js';
import { useMutation } from '../hooks/useApi.js';
import { useToast } from './Toast.jsx';
import { FormField, FormError, Modal, NewPasswordInput, PASSWORD_HINT } from './ui.jsx';

/**
 * Admin sets a staff member's password (users.update). The server signs them out everywhere and
 * refuses accounts shared with another school (SHARED_ACCOUNT), which is shown as the form error.
 */
export function SetPasswordForm({ memberId, onDone }) {
  const toast = useToast();
  const [password, setPassword] = useState('');
  const save = useMutation((p) => api.post(`/members/${memberId}/password`, { password: p }));
  const fe = save.error?.fieldErrors?.() || {};
  return (
    <div>
      <div className="form-label">Set a new password</div>
      <FormError error={save.error} />
      <FormField name={`pw-${memberId}`} error={fe.password} hint={`${PASSWORD_HINT} They will be signed out of all devices.`} className="mb-2">
        <NewPasswordInput id={`pw-${memberId}`} value={password} onChange={setPassword} disabled={save.pending} />
      </FormField>
      <button type="button" className="btn btn-outline-primary btn-sm" disabled={save.pending || password.length < 8} onClick={() => save.mutate(password).then(() => { setPassword(''); save.reset(); toast.success('Password changed. They have been signed out of all devices.'); onDone?.(); }).catch(() => {})}>
        Change password
      </button>
    </div>
  );
}

/** Login controls for one staff member: allow or block sign-in to this school, and reset the password. */
export function LoginAccessModal({ member, onClose, onChanged }) {
  const toast = useToast();
  const status = useMutation((s) => api.patch(`/members/${member.id}`, { status: s }));
  const active = member.status === 'active';
  return (
    <Modal title={`Login access: ${member.user.name}`} onClose={onClose} footer={<button className="btn btn-outline-secondary" onClick={onClose}>Close</button>}>
      <div className="small text-muted mb-3">Signs in with <strong>{member.user.email}</strong></div>
      <FormError error={status.error} />
      <div className="d-flex align-items-center justify-content-between border rounded p-3 mb-3">
        <div>
          <div className="fw-semibold">{active ? 'Can sign in' : 'Deactivated'}</div>
          <div className="small text-muted">{active ? 'Deactivate to block sign-in to this school right away. Their records are kept.' : 'They cannot sign in to this school until reactivated.'}</div>
        </div>
        <button type="button" className={`btn btn-sm ${active ? 'btn-outline-danger' : 'btn-success'}`} disabled={status.pending} onClick={() => status.mutate(active ? 'suspended' : 'active').then(() => { toast.success(active ? 'Login deactivated' : 'Login reactivated'); onChanged?.(); onClose(); }).catch(() => {})}>
          {active ? 'Deactivate' : 'Reactivate'}
        </button>
      </div>
      <SetPasswordForm memberId={member.id} />
    </Modal>
  );
}

/**
 * Parent or student app login. `basePath` is `/students/:id` or `/parents/:id`. Not enabled: the
 * admin enters the login email and a password (no email is sent). Enabled: change the password
 * or deactivate the login (removes the portal role; records stay).
 */
export function PortalLoginModal({ title, basePath, portal, defaultEmail, canGrant, canManage, onChanged, onClose }) {
  const toast = useToast();
  const [f, setF] = useState({ email: portal.email || defaultEmail || '', password: '' });
  const [confirmOff, setConfirmOff] = useState(false);
  const grant = useMutation((b) => api.post(`${basePath}/portal-access`, b));
  const pw = useMutation((p) => api.post(`${basePath}/portal-password`, { password: p }));
  const off = useMutation(() => api.del(`${basePath}/portal-access`));
  const fe = { ...(grant.error?.fieldErrors?.() || {}), ...(pw.error?.fieldErrors?.() || {}) };
  const done = (msg, r) => { toast.success(msg); onChanged?.(r); onClose(); };

  if (!portal.enabled) {
    return (
      <Modal title={`App login: ${title}`} onClose={onClose} footer={<>
        <button className="btn btn-outline-secondary" onClick={onClose}>Cancel</button>
        {canGrant && <button className="btn btn-primary" disabled={grant.pending || !f.email} onClick={() => grant.mutate({ email: f.email, password: f.password || undefined }).then((r) => done(r.isNewUser ? 'Login created. They can sign in with the password you set.' : 'Login enabled. This email already had an account, so they sign in with their existing password.', r)).catch(() => {})}>Enable login</button>}
      </>}>
        <FormError error={grant.error} />
        <FormField label="Login email" name="pl-email" required error={fe.email}><input id="pl-email" type="email" className="form-control" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></FormField>
        <FormField label="Password" name="pl-pw" required error={fe.password} hint={`${PASSWORD_HINT} If this email already has an account, they keep their existing password.`} className="mb-0">
          <NewPasswordInput id="pl-pw" value={f.password} onChange={(v) => setF({ ...f, password: v })} />
        </FormField>
      </Modal>
    );
  }

  return (
    <Modal title={`App login: ${title}`} onClose={onClose} footer={<button className="btn btn-outline-secondary" onClick={onClose}>Close</button>}>
      <div className="small text-muted mb-3">Signs in with <strong>{portal.email || defaultEmail}</strong>{portal.lastLoginAt === null ? ' · has not signed in yet' : ''}</div>
      {canManage ? (
        <>
          <FormError error={pw.error || off.error} />
          <FormField label="Set a new password" name="pl-new" error={fe.password} hint={`${PASSWORD_HINT} They will be signed out of all devices.`} className="mb-2">
            <NewPasswordInput id="pl-new" value={f.password} onChange={(v) => setF({ ...f, password: v })} disabled={pw.pending} />
          </FormField>
          <button type="button" className="btn btn-outline-primary btn-sm" disabled={pw.pending || f.password.length < 8} onClick={() => pw.mutate(f.password).then((r) => done('Password changed. They have been signed out of all devices.', r)).catch(() => {})}>Change password</button>
          <div className="d-flex align-items-center justify-content-between border rounded p-3 mt-3">
            <div><div className="fw-semibold">Deactivate login</div><div className="small text-muted">They can no longer sign in to the app for this school. Their records are kept, and you can enable the login again later.</div></div>
            {confirmOff
              ? <button type="button" className="btn btn-sm btn-danger" disabled={off.pending} onClick={() => off.mutate().then((r) => done('Login deactivated', r)).catch(() => {})}>Confirm</button>
              : <button type="button" className="btn btn-sm btn-outline-danger" onClick={() => setConfirmOff(true)}>Deactivate</button>}
          </div>
        </>
      ) : <div className="text-muted small">You do not have permission to change this login.</div>}
    </Modal>
  );
}
