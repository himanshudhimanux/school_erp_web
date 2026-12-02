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
