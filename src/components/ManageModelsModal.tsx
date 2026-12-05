import React, { useState } from 'react';
import { Plus, Trash2, X, AlertCircle, CheckCircle2, Car } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useSalesData } from '../context/SalesDataContext';
import { CustomCarModel, SALES_CAR_MODELS } from '../types';
import { ConfirmDialog } from './ConfirmDialog';

interface ManageModelsModalProps {
  open: boolean;
  onClose: () => void;
  onModelAdded?: (name: string) => void;
}

export const ManageModelsModal: React.FC<ManageModelsModalProps> = ({
  open,
  onClose,
  onModelAdded,
}) => {
  const { user, isAdmin, isManager } = useAuth();
  const { customCarModels, addCarModel, deleteCarModel } = useSalesData();

  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );
  const [deleteTarget, setDeleteTarget] = useState<CustomCarModel | null>(null);
  const [deleting, setDeleting] = useState(false);

  if (!open) return null;

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const addedName = await addCarModel(name);
      setName('');
      if (onModelAdded) {
        onModelAdded(addedName);
        onClose();
        return;
      }
      setFeedback({
        type: 'ok',
        text: `Added "${addedName}" to Sales Report & CRM.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to add model.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setFeedback(null);
    try {
      await deleteCarModel(deleteTarget);
      setDeleteTarget(null);
      setFeedback({ type: 'ok', text: 'Model removed.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to remove model.',
      });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <>
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 backdrop-blur-[2px] p-4"
        role="dialog"
        aria-modal="true"
      >
        <div className="w-full max-w-md bg-white border border-slate-200/80 rounded-2xl shadow-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Car className="w-4 h-4 text-[#C8102E]" />
              <h3 className="text-base font-semibold text-[#0A1428]">New Model</h3>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="text-slate-400 hover:text-slate-700 p-1 rounded-lg"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="p-6 space-y-5">
            {feedback && (
              <div
                className={`p-3 rounded-xl text-xs flex items-start gap-2 ${
                  feedback.type === 'ok'
                    ? 'bg-emerald-50/80 text-emerald-700'
                    : 'bg-red-50/80 text-red-700'
                }`}
              >
                {feedback.type === 'ok' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                )}
                <span>{feedback.text}</span>
              </div>
            )}

            <form onSubmit={handleAdd} className="flex items-center gap-2">
              <input
                type="text"
                required
                maxLength={50}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. eMas 7, X50 SE"
                autoFocus
                className="flex-1 px-3 py-2 text-sm bg-[#F4F6FA]/70 border border-slate-200/90 rounded-xl focus:bg-white focus:border-[#0A1428]"
              />
              <button
                type="submit"
                disabled={saving || !name.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0A1428] hover:bg-[#132444] rounded-xl disabled:opacity-60 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                {saving ? 'Adding...' : 'Add'}
              </button>
            </form>

            {customCarModels.length > 0 && (
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-2">
                  Added Models ({customCarModels.length})
                </div>
                <div className="border border-slate-200/80 rounded-xl divide-y divide-slate-100 max-h-48 overflow-y-auto">
                  {customCarModels.map((item) => {
                    const canDelete =
                      isAdmin || isManager || item.ownerId === user?.uid;
                    return (
                      <div
                        key={item.id}
                        className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-sm"
                      >
                        <span className="font-medium text-[#0A1428] truncate">
                          {item.name}
                        </span>
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(item)}
                            className="p-1 text-slate-400 hover:text-[#C8102E] rounded-lg hover:bg-red-50"
                            title="Remove"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="pt-2 border-t border-slate-100">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
                Default Models
              </div>
              <p className="text-xs text-slate-500">
                {SALES_CAR_MODELS.join(' · ')}
              </p>
            </div>
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Remove Model?"
        description={`Remove "${deleteTarget?.name}" from active dropdowns? Existing records remain intact.`}
        confirmLabel="Remove"
        loading={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </>
  );
};
