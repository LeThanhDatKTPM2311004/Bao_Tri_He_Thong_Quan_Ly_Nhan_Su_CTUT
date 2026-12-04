import mongoose from 'mongoose';
import { WorkflowInstance } from './workflow.model.js';
import User from '../users/user.model.js';
import GiangVien from '../organization/models/giangVien.model.js';
import Notification from '../notifications/notification.model.js';
import { resolveSubmitterOrgContext } from './workflowScope.js';
import { getCurrentStepDef, getStepDeadlineAt } from './engines/workflowEngine.js';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../../shared/errors/AppError.js';
import { parsePagination, buildPaginationMeta } from '../../shared/utils/pagination.js';
import { writeAuditLog } from '../auditLogs/auditLog.service.js';
import { ACTIVE_ASSIGNMENT_STATUSES, ASSIGNMENT_ROLES, assignmentStepState, assertAssignmentStepVersion, isAssignableStep } from './assignmentAccess.js';

const id = (value) => String(value?._id || value || '');
const checkId = (value) => {
  if (!mongoose.isObjectIdOrHexString(value)) throw new ValidationError('Mã hồ sơ hoặc giảng viên không hợp lệ');
};
const populateInstance = (query) => query.populate('workflowId').populate({
  path: 'generatedFileId', populate: { path: 'submittedBy', select: 'fullName email khoaId boMonId lopId sinhVienId studentId' },
});
const assertAdmin = async (userLike) => {
  const user = await User.findById(userLike.id || userLike._id);
  if (!user?.isActive || user.role !== 'admin') throw new ForbiddenError('Chỉ quản trị viên được quản lý phân công');
  return user;
};
const loadInstance = async (fileId) => {
  checkId(fileId);
  const instance = await populateInstance(WorkflowInstance.findOne({ generatedFileId: fileId }));
  if (!instance?.generatedFileId) throw new NotFoundError('Không tìm thấy hồ sơ');
  return instance;
};
const assertAssignable = (instance) => {
  const step = getCurrentStepDef(instance.workflowId, instance.currentStepOrder);
  if (!ACTIVE_ASSIGNMENT_STATUSES.includes(instance.status)
    || !['cho_duyet', 'tre_han'].includes(instance.generatedFileId.trangThai) || !isAssignableStep(step)) {
    throw new ConflictError('Hồ sơ không còn ở bước kiểm tra cho phép phân công. Vui lòng tải lại.');
  }
  return step;
};
const paginate = (rows, query) => {
  const { page, limit, skip } = parsePagination(query);
  return { data: rows.slice(skip, skip + limit), meta: buildPaginationMeta(rows.length, page, limit) };
};
const lecturerDto = (person) => ({
  giangVienId: id(person), maGV: person.maGV, fullName: person.fullName,
  boMonName: person.boMonId?.name || '',
});

const eligibleCandidates = async (instance) => {
  const org = await resolveSubmitterOrgContext(instance.generatedFileId);
  if (!org.khoaId || !org.boMonId) return [];
  const people = await GiangVien.find({ khoaId: org.khoaId, boMonId: org.boMonId, isActive: true })
    .populate('boMonId', 'name').sort({ fullName: 1 });
  const users = await User.find({
    _id: { $in: people.map(p => p.userId).filter(Boolean) }, role: { $in: ASSIGNMENT_ROLES },
    isActive: true, khoaId: org.khoaId, boMonId: org.boMonId,
  });
  return people.flatMap((person) => {
    const user = users.find(u => id(u) === id(person.userId) && id(u.giangVienId) === id(person));
    return user ? [{ person, user }] : [];
  });
};

export const listAssignments = async (user, query = {}) => {
  await assertAdmin(user);
  if (query.assignmentStatus && !['assigned', 'unassigned'].includes(query.assignmentStatus)) {
    throw new ValidationError('Tình trạng phân công không hợp lệ');
  }
  const instances = await populateInstance(WorkflowInstance.find({ status: { $in: ACTIVE_ASSIGNMENT_STATUSES }, currentStepOrder: { $gte: 1 } }).sort({ updatedAt: -1 }));
  const rows = [];
  for (const instance of instances) {
    const file = instance.generatedFileId;
    const step = getCurrentStepDef(instance.workflowId, instance.currentStepOrder);
    if (!file || !['cho_duyet', 'tre_han'].includes(file.trangThai) || !isAssignableStep(step)) continue;
    const org = await resolveSubmitterOrgContext(file);
    if (!org.khoaId || !org.boMonId) continue;
    if (query.khoaId && query.khoaId !== org.khoaId) continue;
    if (query.formId && query.formId !== id(file.loaiDonId)) continue;
    const assignment = assignmentStepState(instance);
    const assigned = instance.currentAssignment?.stepOccurrenceId === assignment.stepOccurrenceId;
    if (query.assignmentStatus === 'assigned' && !assigned || query.assignmentStatus === 'unassigned' && assigned) continue;
    const person = assigned ? await GiangVien.findById(instance.currentAssignment.giangVienId).populate('boMonId', 'name') : null;
    rows.push({ fileId: id(file), submissionCode: id(file).slice(-6).toUpperCase(), formId: id(file.loaiDonId),
      formName: file.tenDon, khoaId: org.khoaId, currentStepName: step.stepName,
      deadlineAt: getStepDeadlineAt(instance, step), assignee: person ? lecturerDto(person) : assigned ? {
        giangVienId: id(instance.currentAssignment.giangVienId), maGV: '', fullName: 'Giảng viên không còn hoạt động',
      } : null, assignment });
  }
  return paginate(rows, query);
};

export const listCandidates = async (user, fileId, query = {}) => {
  await assertAdmin(user);
  const instance = await loadInstance(fileId);
  assertAssignable(instance);
  const search = String(query.search || '').trim().toLocaleLowerCase('vi').normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/đ/g, 'd');
  const people = (await eligibleCandidates(instance)).map(x => lecturerDto(x.person)).filter(p =>
    id(instance.currentAssignment?.giangVienId) !== p.giangVienId
    && `${p.maGV} ${p.fullName}`.toLocaleLowerCase('vi').normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/đ/g, 'd').includes(search));
  return { ...paginate(people, query), step: assignmentStepState(instance) };
};

export const saveAssignment = async (userLike, fileId, payload = {}, auditContext = {}) => {
  const actor = await assertAdmin(userLike);
  const instance = await loadInstance(fileId);
  assertAssignable(instance);
  assertAssignmentStepVersion(instance, payload);
  if (payload.giangVienId !== null) checkId(payload.giangVienId);
  const previous = instance.currentAssignment;
  const previousId = id(previous?.giangVienId);
  // A retry with the current version is idempotent; stale versions still return 409.
  if (previousId === id(payload.giangVienId)) return assignmentStepState(instance);
  if (payload.reason != null && typeof payload.reason !== 'string') throw new ValidationError('Lý do phải là chuỗi ký tự');
  const reason = String(payload.reason || '').trim();
  if (previous && (reason.length < 5 || reason.length > 500)) throw new ValidationError('Vui lòng nhập lý do từ 5 đến 500 ký tự');
  if (reason.length > 500) throw new ValidationError('Lý do tối đa 500 ký tự');
  const candidate = payload.giangVienId ? (await eligibleCandidates(instance)).find(x => id(x.person) === payload.giangVienId) : null;
  if (payload.giangVienId && !candidate) throw new ValidationError('Giảng viên phải có tài khoản hoạt động và thuộc cùng khoa, bộ môn của hồ sơ');
  const state = assignmentStepState(instance);
  const now = new Date();
  const event = {
    action: candidate ? previous ? 'reassigned' : 'assigned' : 'revoked', actorUserId: actor._id,
    previousUserId: previous?.userId || null, nextUserId: candidate?.user._id || null,
    previousGiangVienId: previous?.giangVienId || null, nextGiangVienId: candidate?.person._id || null,
    stepOccurrenceId: state.stepOccurrenceId, reason, createdAt: now,
  };
  const updated = await WorkflowInstance.findOneAndUpdate({
    _id: instance._id, __v: instance.__v == null ? { $exists: false } : instance.__v,
    currentStepOrder: instance.currentStepOrder, status: { $in: ACTIVE_ASSIGNMENT_STATUSES },
  }, { $set: { stepOccurrenceId: state.stepOccurrenceId, currentAssignment: candidate ? {
    userId: candidate.user._id, giangVienId: candidate.person._id, stepOccurrenceId: state.stepOccurrenceId,
    assignedBy: actor._id, assignedAt: now,
  } : null }, $inc: { assignmentVersion: 1, __v: 1 }, $push: { assignmentHistory: event } }, { new: true, runValidators: true });
  if (!updated) throw new ConflictError();
  await writeAuditLog({ userId: actor._id, action: `workflow.assignment.${event.action}`, entityType: 'GeneratedFile', entityId: instance.generatedFileId._id, metadata: event, ...auditContext });
  const recipients = [...new Set([id(previous?.userId), id(candidate?.user)].filter(Boolean))];
  try {
    if (recipients.length) await Notification.insertMany(recipients.map(recipientId => ({
      recipientId, type: 'system', title: candidate && recipientId === id(candidate.user) ? 'Bạn được giao kiểm tra hồ sơ' : 'Phân công hồ sơ đã thay đổi',
      message: `${instance.generatedFileId.tenDon} - mã ${id(instance.generatedFileId).slice(-6).toUpperCase()}. ${reason}`.trim(),
      entityType: 'GeneratedFile', entityId: instance.generatedFileId._id, channels: ['in_app'],
    })));
  } catch (error) { console.error('[Assignment notification]', error.message); }
  return assignmentStepState(updated);
};

export const getAssignmentHistory = async (user, fileId) => {
  // Full assignment audit (including previous recipients) is an administrator view.
  await assertAdmin(user);
  const instance = await loadInstance(fileId);
  await instance.populate(['assignmentHistory.actorUserId', 'assignmentHistory.previousUserId', 'assignmentHistory.nextUserId'].map(path => ({ path, select: 'fullName email' })));
  await instance.populate(['assignmentHistory.previousGiangVienId', 'assignmentHistory.nextGiangVienId'].map(path => ({ path, select: 'fullName email' })));
  return instance.assignmentHistory;
};
