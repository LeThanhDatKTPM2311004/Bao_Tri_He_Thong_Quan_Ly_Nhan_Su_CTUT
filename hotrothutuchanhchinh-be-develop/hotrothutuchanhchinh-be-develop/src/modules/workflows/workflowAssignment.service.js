import mongoose from 'mongoose';
import { Workflow, WorkflowInstance } from './workflow.model.js';
import GeneratedFile from '../convertFileAndSubmit/GeneratedFile.model.js';
import GiangVien from '../organization/models/giangVien.model.js';
import User from '../users/user.model.js';
import { getCurrentStepDef, getStepDeadlineAt } from './engines/workflowEngine.js';
import { resolveSubmitterOrgContext } from './workflowScope.js';
import { ROLES } from '../../config/roles.js';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../../shared/errors/AppError.js';
import { parsePagination, buildPaginationMeta } from '../../shared/utils/pagination.js';
import { buildAccentInsensitiveOrFilter } from '../../shared/utils/vietnameseSearch.js';
import { writeAuditLog } from '../auditLogs/auditLog.service.js';

const ACTIVE_STATUSES = ['pending', 'in_progress', 'overdue'];
const DEPARTMENT_SCOPED_ROLES = new Set(['department_chair', 'deputy_department_chair', 'faculty_assistant']);
const idOf = (value) => String(value?._id || value || '');

const isObjectId = (value) => mongoose.Types.ObjectId.isValid(String(value || ''));

const requireActiveAdmin = async (userLike) => {
  const userId = idOf(userLike?.id || userLike?._id);
  const user = userId ? await User.findById(userId).select('role isActive').lean() : null;
  if (!user || user.isActive === false || user.role !== ROLES.ADMIN) {
    throw new ForbiddenError('Chỉ quản trị viên đang hoạt động được quản lý phân công.');
  }
  return userId;
};

const legacyOccurrenceId = (instance) =>
  `legacy-${idOf(instance)}-${instance.currentStepOrder}-${instance.currentStepEnteredAt?.getTime?.() || 0}`;

export const getStepOccurrenceId = (instance) =>
  idOf(instance.currentStepOccurrenceId) || legacyOccurrenceId(instance);

export const isAssignmentStepEligible = (step) =>
  step?.allowAssignment === true &&
  step.action === 'review' &&
  step.allowSign === false &&
  step.requiresSignature !== true;

const getAssignmentState = (instance) => ({
  stepOccurrenceId: getStepOccurrenceId(instance),
  version: Number(instance.assignmentVersion || 0),
  current: instance.currentAssignment?.userId
    ? {
        userId: idOf(instance.currentAssignment.userId),
        giangVienId: idOf(instance.currentAssignment.giangVienId),
        assignedBy: idOf(instance.currentAssignment.assignedBy),
        assignedAt: instance.currentAssignment.assignedAt || null,
      }
    : null,
});

const findInstance = async (fileOrInstanceId) => {
  if (!isObjectId(fileOrInstanceId)) throw new NotFoundError('Không tìm thấy quy trình cho hồ sơ này');
  const query = {
    $or: [
      { generatedFileId: fileOrInstanceId },
      { _id: fileOrInstanceId },
    ],
  };
  const instance = await WorkflowInstance.findOne(query)
    .populate('workflowId')
    .populate('currentAssignment.userId', 'fullName email')
    .populate('currentAssignment.giangVienId', 'maGV fullName')
    .populate({
      path: 'generatedFileId',
      populate: { path: 'submittedBy', select: 'fullName email role khoaId boMonId giangVienId' },
    });
  if (!instance) throw new NotFoundError('Không tìm thấy quy trình cho hồ sơ này');
  if (!instance.workflowId?.steps) {
    instance.workflowId = await Workflow.findById(instance.workflowId);
  }
  if (!instance.generatedFileId?.submittedBy) {
    const fileId = idOf(instance.generatedFileId);
    instance.generatedFileId = await GeneratedFile.findById(fileId).populate(
      'submittedBy',
      'fullName email role khoaId boMonId giangVienId',
    );
  }
  return instance;
};

const getEligibleLecturers = async (instance, step, file, search = '') => {
  const org = await resolveSubmitterOrgContext(file);
  if (!org.khoaId) return [];

  const lecturerFilter = { isActive: true, khoaId: org.khoaId, userId: { $ne: null } };
  if (DEPARTMENT_SCOPED_ROLES.has(step.role)) {
    if (!org.boMonId) return [];
    lecturerFilter.boMonId = org.boMonId;
  }

  const searchFilter = buildAccentInsensitiveOrFilter(['maGV', 'fullName', 'email'], search);
  const lecturers = await GiangVien.find(searchFilter ? { ...lecturerFilter, ...searchFilter } : lecturerFilter)
    .select('maGV fullName email khoaId boMonId userId isActive')
    .sort({ fullName: 1, maGV: 1 })
    .lean();
  if (!lecturers.length) return [];

  const users = await User.find({
    _id: { $in: lecturers.map((lecturer) => lecturer.userId) },
    role: { $in: [ROLES.LECTURER, ROLES.ACADEMIC_ADVISOR] },
    isActive: true,
  })
    .select('fullName email role giangVienId isActive')
    .lean();
  const userById = new Map(users.map((user) => [idOf(user), user]));
  return lecturers
    .filter((lecturer) => {
      const user = userById.get(idOf(lecturer.userId));
      if (!user || idOf(user.giangVienId) !== idOf(lecturer)) return false;
      return true;
    })
    .map((lecturer) => ({
      giangVienId: idOf(lecturer),
      userId: idOf(lecturer.userId),
      maGV: lecturer.maGV,
      fullName: lecturer.fullName,
      email: lecturer.email,
      khoaId: idOf(lecturer.khoaId),
      boMonId: idOf(lecturer.boMonId),
    }));
};

const assertAssignmentEnabled = (instance, step) => {
  if (!ACTIVE_STATUSES.includes(instance.status)) {
    throw new ConflictError('Chỉ có thể phân công hồ sơ đang trong quy trình xử lý.');
  }
  if (!isAssignmentStepEligible(step)) {
    throw new ValidationError('Bước hiện tại không cho phép phân công giảng viên.');
  }
};

const assertInstanceActive = (instance) => {
  if (!ACTIVE_STATUSES.includes(instance.status)) {
    throw new ConflictError('Chỉ có thể quản lý phân công của hồ sơ đang trong quy trình xử lý.');
  }
};

export const isEligibleAssignedUser = async (user, instance, step, file = instance.generatedFileId) => {
  if (!isAssignmentStepEligible(step)) return false;
  const current = instance.currentAssignment;
  if (!current?.userId || idOf(current.userId) !== idOf(user)) return false;
  if (!current.stepOccurrenceId || idOf(current.stepOccurrenceId) !== idOf(instance.currentStepOccurrenceId)) return false;
  const candidates = await getEligibleLecturers(instance, step, file);
  return candidates.some((candidate) => candidate.userId === idOf(user) && candidate.giangVienId === idOf(current.giangVienId));
};

export const assertAssignedUserCanHandle = async (user, instance, step, file) => {
  if (!(await isEligibleAssignedUser(user, instance, step, file))) {
    throw new ForbiddenError('Bạn không còn quyền xử lý hồ sơ được phân công này. Vui lòng liên hệ quản trị viên.');
  }
};

const mapAssignmentItem = (instance, workflow) => {
  const file = instance.generatedFileId;
  const step = getCurrentStepDef(workflow, instance.currentStepOrder);
  return {
    workflowInstanceId: idOf(instance),
    fileId: idOf(file),
    submissionCode: idOf(file).slice(-6).toUpperCase(),
    formName: file?.tenDon || '',
    submittedBy: file?.tenNguoiGui || file?.submittedBy?.fullName || '',
    khoaId: idOf(file?.submittedBy?.khoaId),
    boMonId: idOf(file?.submittedBy?.boMonId),
    currentStepOrder: instance.currentStepOrder,
    currentStepName: step?.stepName || `Bước ${instance.currentStepOrder}`,
    currentStepRole: step?.role || '',
    status: instance.status,
    deadlineAt: getStepDeadlineAt(instance, step),
    assignment: getAssignmentState(instance),
    allowReject: step?.allowReject !== false,
    allowReturn: step?.allowReturn !== false,
    requiresSignature: step?.requiresSignature === true,
    allowedActions: instance.currentAssignment?.userId
      ? [
          'approve',
          ...(step?.allowReject === false ? [] : ['reject']),
          ...(step?.allowReturn === false ? [] : ['return']),
        ]
      : [],
    assignee: instance.currentAssignment?.userId
      ? {
          userId: idOf(instance.currentAssignment.userId),
          giangVienId: idOf(instance.currentAssignment.giangVienId),
          fullName: instance.currentAssignment.userId.fullName || '',
          email: instance.currentAssignment.userId.email || '',
          maGV: instance.currentAssignment.giangVienId?.maGV || '',
        }
      : null,
  };
};

/** Admin queue; paginates the active working set and supports the initial FE filters. */
export const listAssignments = async (actorLike, query = {}) => {
  await requireActiveAdmin(actorLike);
  const { page, limit, skip } = parsePagination(query);
  const dbFilter = { status: { $in: ACTIVE_STATUSES } };
  if (query.assignmentStatus === 'assigned') dbFilter['currentAssignment.userId'] = { $ne: null };
  if (query.assignmentStatus === 'unassigned') dbFilter['currentAssignment.userId'] = null;
  if (query.status && ACTIVE_STATUSES.includes(query.status)) dbFilter.status = query.status;
  const formId = String(query.formId || '').trim();
  const facultyId = String(query.khoaId || '').trim();
  if (formId) {
    if (!isObjectId(formId)) throw new ValidationError('Mã biểu mẫu không hợp lệ.');
    dbFilter['generatedFileId'] = { $exists: true };
  }
  if (facultyId && !isObjectId(facultyId)) throw new ValidationError('Mã khoa không hợp lệ.');

  const pipeline = [
    { $match: dbFilter },
    {
      $lookup: {
        from: GeneratedFile.collection.name,
        localField: 'generatedFileId',
        foreignField: '_id',
        as: 'assignmentFile',
      },
    },
    { $unwind: '$assignmentFile' },
    {
      $lookup: {
        from: User.collection.name,
        localField: 'assignmentFile.submittedBy',
        foreignField: '_id',
        as: 'assignmentSubmitter',
      },
    },
    {
      $set: {
        generatedFileId: {
          $mergeObjects: [
            '$assignmentFile',
            { submittedBy: { $ifNull: [{ $arrayElemAt: ['$assignmentSubmitter', 0] }, '$assignmentFile.submittedBy'] } },
          ],
        },
      },
    },
    ...(formId ? [{ $match: { 'generatedFileId.loaiDonId': new mongoose.Types.ObjectId(formId) } }] : []),
    ...(facultyId ? [{ $match: { 'generatedFileId.submittedBy.khoaId': new mongoose.Types.ObjectId(facultyId) } }] : []),
    {
      $lookup: {
        from: Workflow.collection.name,
        localField: 'workflowId',
        foreignField: '_id',
        as: 'assignmentWorkflow',
      },
    },
    { $set: { workflowId: { $arrayElemAt: ['$assignmentWorkflow', 0] } } },
    {
      $set: {
        currentStepDefinition: {
          $arrayElemAt: [
            {
              $filter: {
                input: { $ifNull: ['$workflowId.steps', []] },
                as: 'step',
                cond: { $eq: ['$$step.stepOrder', '$currentStepOrder'] },
              },
            },
            0,
          ],
        },
      },
    },
    {
      $match: {
        $or: [
          { 'currentAssignment.userId': { $type: 'objectId' } },
          {
            'currentStepDefinition.allowAssignment': true,
            'currentStepDefinition.action': 'review',
            'currentStepDefinition.allowSign': false,
            'currentStepDefinition.requiresSignature': { $ne: true },
          },
        ],
      },
    },
    {
      $facet: {
        data: [
          { $sort: { updatedAt: -1 } },
          { $skip: skip },
          { $limit: limit },
          {
            $lookup: {
              from: User.collection.name,
              localField: 'currentAssignment.userId',
              foreignField: '_id',
              as: 'assignmentAssigneeUser',
            },
          },
          {
            $lookup: {
              from: GiangVien.collection.name,
              localField: 'currentAssignment.giangVienId',
              foreignField: '_id',
              as: 'assignmentAssigneeLecturer',
            },
          },
          {
            $set: {
              'currentAssignment.userId': { $ifNull: [{ $arrayElemAt: ['$assignmentAssigneeUser', 0] }, '$currentAssignment.userId'] },
              'currentAssignment.giangVienId': { $ifNull: [{ $arrayElemAt: ['$assignmentAssigneeLecturer', 0] }, '$currentAssignment.giangVienId'] },
            },
          },
          { $project: { assignmentFile: 0, assignmentSubmitter: 0, assignmentWorkflow: 0, currentStepDefinition: 0, assignmentAssigneeUser: 0, assignmentAssigneeLecturer: 0 } },
        ],
        meta: [{ $count: 'total' }],
      },
    },
  ];
  const [result] = await WorkflowInstance.aggregate(pipeline);
  const items = (result?.data || []).map((instance) => mapAssignmentItem(instance, instance.workflowId));
  const total = result?.meta?.[0]?.total || 0;
  return {
    data: items,
    meta: buildPaginationMeta(total, page, limit),
  };
};

export const listMyAssignments = async (userLike, query = {}) => {
  const userId = idOf(userLike?.id || userLike?._id);
  if (!userId) return { data: [], meta: buildPaginationMeta(0, 1, 10) };
  const { page, limit, skip } = parsePagination(query);
  const instances = await WorkflowInstance.find({
    status: { $in: ACTIVE_STATUSES },
    'currentAssignment.userId': userId,
  })
    .populate('workflowId')
    .populate('currentAssignment.userId', 'fullName email')
    .populate('currentAssignment.giangVienId', 'maGV fullName')
    .populate({ path: 'generatedFileId', populate: { path: 'submittedBy', select: 'fullName email role khoaId boMonId' } })
    .sort({ updatedAt: -1 })
    .lean();

  const user = await User.findById(userId).select('fullName email role giangVienId isActive').lean();
  const items = [];
  for (const instance of instances) {
    const step = getCurrentStepDef(instance.workflowId, instance.currentStepOrder);
    if (!step || !(await isEligibleAssignedUser(user, instance, step, instance.generatedFileId))) continue;
    items.push(mapAssignmentItem(instance, instance.workflowId));
  }
  return {
    data: items.slice(skip, skip + limit),
    meta: buildPaginationMeta(items.length, page, limit),
  };
};

export const listAssignmentCandidates = async (fileId, actorLike, query = {}) => {
  await requireActiveAdmin(actorLike);
  const instance = await findInstance(fileId);
  const step = getCurrentStepDef(instance.workflowId, instance.currentStepOrder);
  assertAssignmentEnabled(instance, step);
  const { page, limit, skip } = parsePagination(query);
  const candidates = await getEligibleLecturers(instance, step, instance.generatedFileId, query.search);
  return {
    data: candidates.slice(skip, skip + limit),
    meta: buildPaginationMeta(candidates.length, page, limit),
    step: {
      stepOrder: instance.currentStepOrder,
      stepOccurrenceId: getStepOccurrenceId(instance),
      version: Number(instance.assignmentVersion || 0),
      currentAssignment: getAssignmentState(instance).current,
      assignee: instance.currentAssignment?.userId
        ? {
            userId: idOf(instance.currentAssignment.userId),
            fullName: instance.currentAssignment.userId.fullName || '',
            email: instance.currentAssignment.userId.email || '',
            maGV: instance.currentAssignment.giangVienId?.maGV || '',
          }
        : null,
    },
  };
};

export const updateAssignment = async (fileId, actorLike, payload = {}, auditContext = {}) => {
  const actorId = await requireActiveAdmin(actorLike);
  const instance = await findInstance(fileId);
  const step = getCurrentStepDef(instance.workflowId, instance.currentStepOrder);
  assertInstanceActive(instance);
  if (!step) throw new ConflictError('Không xác định được bước hiện tại của hồ sơ.');

  if (payload.version === undefined || payload.version === null || payload.version === '') {
    throw new ValidationError('Thiếu version phân công hợp lệ.');
  }
  const expectedVersion = Number(payload.version);
  if (!Number.isInteger(expectedVersion) || expectedVersion < 0) throw new ValidationError('Thiếu version phân công hợp lệ.');
  const expectedOccurrence = String(payload.stepOccurrenceId || '');
  if (!expectedOccurrence || expectedOccurrence !== getStepOccurrenceId(instance)) {
    throw new ConflictError('Hồ sơ đã chuyển bước. Vui lòng tải lại trước khi phân công.');
  }
  const currentUserId = idOf(instance.currentAssignment?.userId);
  const currentGiangVienId = idOf(instance.currentAssignment?.giangVienId);
  const requestedGiangVienId = payload.giangVienId == null ? null : String(payload.giangVienId);
  if (requestedGiangVienId && !isObjectId(requestedGiangVienId)) throw new ValidationError('Mã giảng viên không hợp lệ.');
  if (requestedGiangVienId === (currentGiangVienId || null)) {
    return mapAssignmentItem(instance, instance.workflowId);
  }
  if (!currentUserId && !requestedGiangVienId) return mapAssignmentItem(instance, instance.workflowId);
  if (expectedVersion !== Number(instance.assignmentVersion || 0)) {
    throw new ConflictError('Phân công đã thay đổi. Vui lòng tải lại trước khi thử lại.');
  }
  if (requestedGiangVienId) assertAssignmentEnabled(instance, step);

  const reason = String(payload.reason || '').trim();
  if (currentUserId && (!reason || reason.length < 5 || reason.length > 500)) {
    throw new ValidationError('Khi đổi hoặc thu hồi phân công, vui lòng nhập lý do từ 5 đến 500 ký tự.');
  }

  let selected = null;
  if (requestedGiangVienId) {
    const candidates = await getEligibleLecturers(instance, step, instance.generatedFileId);
    selected = candidates.find((candidate) => candidate.giangVienId === requestedGiangVienId);
    if (!selected) throw new ValidationError('Giảng viên phải đang hoạt động, có tài khoản liên kết và đúng phạm vi hồ sơ.');
  }

  const occurrenceId = instance.currentStepOccurrenceId || new mongoose.Types.ObjectId();
  const action = !requestedGiangVienId ? 'revoked' : currentUserId ? 'reassigned' : 'assigned';
  const event = {
    stepOccurrenceId: occurrenceId,
    stepOrder: instance.currentStepOrder,
    action,
    actorUserId: actorId,
    previousUserId: currentUserId || null,
    nextUserId: selected?.userId || null,
    previousGiangVienId: currentGiangVienId || null,
    nextGiangVienId: selected?.giangVienId || null,
    reason,
    createdAt: new Date(),
  };
  const versionFilter = [
    { __v: Number(instance.__v || 0) },
    { __v: { $exists: false } },
  ];
  const assignmentVersionFilter = [
    { assignmentVersion: expectedVersion },
    { assignmentVersion: { $exists: false } },
  ];
  const occurrenceFilter = instance.currentStepOccurrenceId
    ? [{ currentStepOccurrenceId: instance.currentStepOccurrenceId }]
    : [{ currentStepOccurrenceId: null }, { currentStepOccurrenceId: { $exists: false } }];
  const updated = await WorkflowInstance.findOneAndUpdate(
    {
      _id: instance._id,
      currentStepOrder: instance.currentStepOrder,
      status: { $in: ACTIVE_STATUSES },
      $and: [
        { $or: versionFilter },
        { $or: assignmentVersionFilter },
        { $or: occurrenceFilter },
      ],
    },
    {
      $set: {
        currentStepOccurrenceId: occurrenceId,
        currentAssignment: selected
          ? {
              stepOccurrenceId: occurrenceId,
              userId: selected.userId,
              giangVienId: selected.giangVienId,
              assignedBy: actorId,
              assignedAt: new Date(),
            }
          : { stepOccurrenceId: null, userId: null, giangVienId: null, assignedBy: null, assignedAt: null },
      },
      $inc: { assignmentVersion: 1, __v: 1 },
      $push: { assignmentHistory: event },
    },
    { new: true, runValidators: true },
  );
  if (!updated) throw new ConflictError('Hồ sơ vừa được cập nhật bởi người khác hoặc đã chuyển bước. Tải lại rồi thử lại.');

  await writeAuditLog({
    userId: actorId,
    action: `workflow.assignment.${action}`,
    entityType: 'GeneratedFile',
    entityId: idOf(instance.generatedFileId),
    metadata: { stepOrder: instance.currentStepOrder, previousUserId: currentUserId || null, nextUserId: selected?.userId || null, reason },
    ...auditContext,
  });
  const result = mapAssignmentItem(instance, instance.workflowId);
  result.assignment = {
    stepOccurrenceId: idOf(updated.currentStepOccurrenceId),
    version: updated.assignmentVersion,
    current: selected
      ? {
          userId: selected.userId,
          giangVienId: selected.giangVienId,
          assignedBy: actorId,
          assignedAt: updated.currentAssignment.assignedAt,
        }
      : null,
  };
  result.assignee = selected
    ? {
        userId: selected.userId,
        giangVienId: selected.giangVienId,
        fullName: selected.fullName,
        email: selected.email,
        maGV: selected.maGV,
      }
    : null;
  return result;
};

export const getAssignmentHistory = async (fileId, actorLike) => {
  await requireActiveAdmin(actorLike);
  const instance = await findInstance(fileId);
  await instance.populate([
    { path: 'assignmentHistory.actorUserId', select: 'fullName email' },
    { path: 'assignmentHistory.previousUserId', select: 'fullName email' },
    { path: 'assignmentHistory.nextUserId', select: 'fullName email' },
    { path: 'assignmentHistory.previousGiangVienId', select: 'maGV fullName' },
    { path: 'assignmentHistory.nextGiangVienId', select: 'maGV fullName' },
  ]);
  return instance.assignmentHistory || [];
};
