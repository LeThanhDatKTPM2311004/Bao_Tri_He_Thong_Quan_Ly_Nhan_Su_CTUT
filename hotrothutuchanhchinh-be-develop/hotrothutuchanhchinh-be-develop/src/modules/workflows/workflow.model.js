import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';

const workflowStepSchema = new mongoose.Schema(
  {
    stepOrder: Number,
    stepName: String,
    role: String,
    /** Vai trò nguồn của chuyển tiếp (UI: combobox trái) */
    fromRole: { type: String, default: null },
    /**
     * Đơn vị / Phòng ban / Trung tâm gắn với bước (khớp User.department).
     * Bắt buộc với Trưởng/Phó phòng, Giám đốc/Phó GĐ trung tâm.
     */
    assigneeDepartment: { type: String, default: null, trim: true },
    action: { type: String, enum: ['review', 'approve', 'sign', 'forward'] },
    isRequired: { type: Boolean, default: true },
    allowReject: { type: Boolean, default: true },
    allowReturn: { type: Boolean, default: true },
    /** false = bước chỉ duyệt trên hệ thống, không đóng dấu PDF */
    allowSign: { type: Boolean, default: true },
    /** true = bắt buộc ký số hoặc ký tay mới được chuyển bước */
    requiresSignature: { type: Boolean, default: false },
    allowAssignment: { type: Boolean, default: false },
    /** student = trả hồ sơ cho sinh viên; previous = trả về bước ngay trước */
    returnTo: { type: String, enum: ['student', 'previous'], default: 'student' },
    /** Số ngày tối đa để xử lý bước này (trống / 0 = không giới hạn) */
    deadlineDays: { type: Number, default: null, min: 0 },
    slaHours: Number,
  },
  { _id: false },
);

const workflowSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    loaiDonId: { type: mongoose.Schema.Types.ObjectId, ref: 'LoaiDon' },
    isDefault: { type: Boolean, default: false },
    steps: [workflowStepSchema],
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true },
);

workflowSchema.index({ loaiDonId: 1 }, { unique: true, sparse: true });

const workflowInstanceSchema = new mongoose.Schema(
  {
    generatedFileId: { type: mongoose.Schema.Types.ObjectId, ref: 'GeneratedFile', sparse: true },
    workflowId: { type: mongoose.Schema.Types.ObjectId, ref: 'Workflow' },
    currentStepOrder: { type: Number, default: 1 },
    /** Thời điểm hồ sơ vào bước hiện tại — dùng tính hạn xử lý */
    currentStepEnteredAt: { type: Date, default: null },
    status: {
      type: String,
      enum: ['pending', 'in_progress', 'completed', 'rejected', 'overdue', 'cancelled'],
      default: 'pending',
    },
    steps: [
      {
        stepOrder: Number,
        stepName: String,
        assignedRole: String,
        handledBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        action: String,
        comment: String,
        handledAt: Date,
        signatureId: { type: mongoose.Schema.Types.ObjectId, ref: 'Signature', default: null },
      },
    ],
    startedAt: Date,
    completedAt: Date,
    stepOccurrenceId: { type: String, default: null },
    assignmentVersion: { type: Number, default: 0 },
    currentAssignment: {
      type: new mongoose.Schema({
        userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
        giangVienId: { type: mongoose.Schema.Types.ObjectId, ref: 'GiangVien', required: true },
        stepOccurrenceId: { type: String, required: true },
        assignedAt: { type: Date, required: true },
        assignedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
      }, { _id: false }),
      default: null,
    },
    assignmentHistory: [{
      action: { type: String, enum: ['assigned', 'reassigned', 'revoked'] },
      actorUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
      previousUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
      nextUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
      previousGiangVienId: { type: mongoose.Schema.Types.ObjectId, ref: 'GiangVien', default: null },
      nextGiangVienId: { type: mongoose.Schema.Types.ObjectId, ref: 'GiangVien', default: null },
      stepOccurrenceId: String,
      reason: String,
      createdAt: Date,
    }],
  },
  { timestamps: true, optimisticConcurrency: true },
);

// Raw legacy/demo inserts may not have a version key yet. Their first save must
// still compare-and-swap instead of overwriting a concurrent assignment.
workflowInstanceSchema.post('init', (doc) => {
  doc.$locals.legacyVersion = doc.__v == null;
});
workflowInstanceSchema.pre('save', function () {
  if (this.$locals.legacyVersion) this.$where = { ...this.$where, __v: { $exists: false } };
  if (!this.isNew && (this.isModified('currentStepOrder') || this.isModified('currentStepEnteredAt')
    || this.isModified('status') && ['completed', 'rejected', 'cancelled'].includes(this.status))) {
    this.currentAssignment = null;
    this.assignmentVersion = (this.assignmentVersion || 0) + 1;
    this.stepOccurrenceId = randomUUID();
  }
});
workflowInstanceSchema.post('save', (doc) => {
  if (doc.$locals.legacyVersion && doc.$where) delete doc.$where.__v;
  doc.$locals.legacyVersion = false;
});
workflowInstanceSchema.index({ 'currentAssignment.userId': 1, status: 1, updatedAt: -1 });

export const Workflow = mongoose.model('Workflow', workflowSchema);
export const WorkflowInstance = mongoose.model('WorkflowInstance', workflowInstanceSchema);
