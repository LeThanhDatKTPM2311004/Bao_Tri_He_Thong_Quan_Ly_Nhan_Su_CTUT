import { Workflow, WorkflowInstance } from './workflow.model.js';
import GiangVien from '../organization/models/giangVien.model.js';
import { getCurrentStepDef } from './engines/workflowEngine.js';
import { ConflictError } from '../../shared/errors/AppError.js';

const id = (value) => String(value?._id || value || '');
export const ASSIGNMENT_ROLES = ['lecturer', 'academic_advisor'];
export const ACTIVE_ASSIGNMENT_STATUSES = ['pending', 'in_progress', 'overdue'];

export const isAssignableStep = (step) => step?.allowAssignment === true
  && step.action === 'review' && step.allowSign === false && step.requiresSignature !== true;

export const assignmentStepState = (instance) => ({
  stepOccurrenceId: instance.stepOccurrenceId
    || `${instance._id}:${instance.currentStepOrder}:${new Date(instance.currentStepEnteredAt || instance.startedAt || instance.createdAt || 0).getTime()}`,
  version: instance.assignmentVersion || 0,
});

export const assertAssignmentStepVersion = (instance, payload = {}) => {
  const current = assignmentStepState(instance);
  if (payload.stepOccurrenceId !== current.stepOccurrenceId
    || !Number.isSafeInteger(payload.version) || payload.version !== current.version) {
    throw new ConflictError();
  }
};

/** Assignment grants are revalidated on every read/action, including file access. */
export const getAssignmentAccess = async (user, file, knownInstance = null) => {
  const instance = knownInstance || await WorkflowInstance.findOne({ generatedFileId: file?._id });
  const assignment = instance?.currentAssignment;
  const active = Boolean(assignment && assignment.stepOccurrenceId === assignmentStepState(instance).stepOccurrenceId
    && ACTIVE_ASSIGNMENT_STATUSES.includes(instance.status)
    && ['cho_duyet', 'tre_han'].includes(file?.trangThai));
  if (!active) return { active: false, allowed: false };
  if (!user || user.isActive === false || !ASSIGNMENT_ROLES.includes(user.role)
    || id(assignment.userId) !== id(user.id || user._id)
    || id(assignment.giangVienId) !== id(user.giangVienId)) return { active: true, allowed: false };
  const workflow = instance.workflowId?.steps ? instance.workflowId : await Workflow.findById(instance.workflowId);
  if (!isAssignableStep(getCurrentStepDef(workflow, instance.currentStepOrder))) return { active: true, allowed: false };
  const { resolveSubmitterOrgContext } = await import('./workflowScope.js');
  const org = await resolveSubmitterOrgContext(file);
  const lecturer = await GiangVien.findById(assignment.giangVienId).lean();
  const allowed = Boolean(lecturer?.isActive && id(lecturer.userId) === id(user.id || user._id)
    && org.khoaId && org.boMonId && id(user.khoaId) === org.khoaId && id(user.boMonId) === org.boMonId
    && id(lecturer.khoaId) === org.khoaId && id(lecturer.boMonId) === org.boMonId);
  return { active: true, allowed };
};
