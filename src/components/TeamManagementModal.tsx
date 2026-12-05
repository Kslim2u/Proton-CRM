import React, { useState } from 'react';
import { X, Shield, CheckCircle2, AlertCircle } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { USER_ROLES, UserRole } from '../types';

interface TeamManagementModalProps {
  open: boolean;
  onClose: () => void;
}

export const TeamManagementModal: React.FC<TeamManagementModalProps> = ({
  open,
  onClose,
}) => {
  const { teamMembers, user, isAdmin, updateTeamMemberRole } = useAuth();
  const [savingUid, setSavingUid] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );

  if (!open) return null;

  const handleRoleChange = async (uid: string, role: UserRole, isActive: boolean) => {
    setSavingUid(uid);
    setFeedback(null);
    try {
      await updateTeamMemberRole(uid, role, isActive);
      setFeedback({ type: 'ok', text: 'Permissions updated.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Update failed.',
      });
    } finally {
      setSavingUid(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-2xl bg-white border border-slate-200/80 rounded-2xl shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <Shield className="w-4 h-4 text-[#0A1428]" />
            <h3 className="text-base font-semibold text-slate-900">Team & Roles</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700 p-1 rounded-lg"
            aria-label="Close team modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 max-h-[70vh] overflow-y-auto">
          {feedback && (
            <div
              className={`mb-4 px-3 py-2.5 rounded-lg text-xs flex items-center gap-2 ${
                feedback.type === 'ok'
                  ? 'bg-emerald-50/80 text-emerald-700'
                  : 'bg-red-50/80 text-red-700'
              }`}
            >
              {feedback.type === 'ok' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" />
              )}
              <span>{feedback.text}</span>
            </div>
          )}

          <div className="border border-slate-200/80 rounded-xl overflow-hidden">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50/70 border-b border-slate-200/80 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <th className="py-2.5 px-4">Name</th>
                  <th className="py-2.5 px-4">Branch</th>
                  <th className="py-2.5 px-4">Role</th>
                  <th className="py-2.5 px-4">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {teamMembers.map((member) => {
                  const isSelf = member.uid === user?.uid;
                  return (
                    <tr key={member.uid} className="hover:bg-slate-50/60">
                      <td className="py-3 px-4 font-medium text-slate-900">
                        {member.displayName}
                        {isSelf && (
                          <span className="ml-2 text-xs text-slate-400 font-normal">
                            You
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-slate-500 text-xs">
                        {member.branch || 'Proton Edar HQ'}
                      </td>
                      <td className="py-3 px-4">
                        {isAdmin && !isSelf ? (
                          <select
                            value={member.role}
                            disabled={savingUid === member.uid}
                            onChange={(e) =>
                              handleRoleChange(
                                member.uid,
                                e.target.value as UserRole,
                                member.isActive
                              )
                            }
                            className="text-xs font-medium bg-white border border-slate-200 rounded-lg px-2.5 py-1 focus:border-[#0A1428]"
                          >
                            {USER_ROLES.map((r) => (
                              <option key={r} value={r}>
                                {r}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="text-xs font-medium text-slate-700">
                            {member.role}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        {isAdmin && !isSelf ? (
                          <button
                            type="button"
                            disabled={savingUid === member.uid}
                            onClick={() =>
                              handleRoleChange(
                                member.uid,
                                member.role,
                                !member.isActive
                              )
                            }
                            className={`inline-flex items-center gap-1.5 text-xs font-medium transition-colors ${
                              member.isActive
                                ? 'text-emerald-700 hover:text-emerald-800'
                                : 'text-slate-400 hover:text-slate-600'
                            }`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                member.isActive ? 'bg-emerald-600' : 'bg-slate-400'
                              }`}
                            />
                            {member.isActive ? 'Active' : 'Suspended'}
                          </button>
                        ) : (
                          <span
                            className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                              member.isActive ? 'text-emerald-700' : 'text-slate-400'
                            }`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                member.isActive ? 'bg-emerald-600' : 'bg-slate-400'
                              }`}
                            />
                            {member.isActive ? 'Active' : 'Suspended'}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {teamMembers.length === 0 && (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-sm text-slate-400">
                      No team members yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
