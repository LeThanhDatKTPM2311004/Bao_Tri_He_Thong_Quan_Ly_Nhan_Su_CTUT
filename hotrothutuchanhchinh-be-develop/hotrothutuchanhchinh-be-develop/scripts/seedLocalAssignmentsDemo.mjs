import 'dotenv/config';
import mongoose from 'mongoose';
import { writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import User from '../src/modules/users/user.model.js';
import GiangVien from '../src/modules/organization/models/giangVien.model.js';
import Khoa from '../src/modules/organization/models/khoa.model.js';
import BoMon from '../src/modules/organization/models/boMon.model.js';
import LoaiDon from '../src/modules/importForms/LoaiDon.model.js';
import '../src/modules/convertFileAndSubmit/GeneratedFile.model.js';
import { Workflow, WorkflowInstance } from '../src/modules/workflows/workflow.model.js';
import { assignmentStepState } from '../src/modules/workflows/assignmentAccess.js';
import { saveAssignment } from '../src/modules/workflows/assignment.service.js';
import { resolveSubmitterOrgContext } from '../src/modules/workflows/workflowScope.js';
import { hashPassword } from '../src/shared/utils/hashPassword.js';

if (process.env.MONGO_URI !== 'mongodb://127.0.0.1:27017/tthc_doan3_demo') {
  throw new Error('Chỉ chạy seed phân công trên DB local tthc_doan3_demo; không dùng DB khác');
}
try {
  await mongoose.connect(process.env.MONGO_URI);
  const admin = await User.findOne({ role: 'admin', isActive: true });
  const khoa = await Khoa.findOne({ code: 'CNTT', isActive: true });
  const departments = await BoMon.find({ khoaId: khoa?._id, isActive: true }).sort({ code: 1 });
  if (!admin || !khoa || departments.length < 2) throw new Error('Thiếu dữ liệu nền của demo');
  const names = ['Trần Hoàng Nam', 'Lê Thu Hà', 'Nguyễn Minh Anh', 'Phạm Hải Yến'];
  const password = await hashPassword('Lecturer@123');
  const demoLecturers = [];
  for (let i = 0; i < names.length; i += 1) {
    const email = `gv.demo${i + 1}@ctut.edu.vn`;
    const boMon = departments[Math.floor(i / 2)];
    let user = await User.findOne({ email });
    if (!user) user = await User.create({ email, password, fullName: names[i], role: 'lecturer', khoaId: khoa._id,
      boMonId: boMon._id, faculty: khoa.name, department: boMon.name, isActive: true });
    if (user.role !== 'lecturer' || String(user.boMonId) !== String(boMon._id)) throw new Error(`Tài khoản ${email} đã có cấu hình khác, không ghi đè`);
    let person = await GiangVien.findOne({ email });
    if (!person) person = await GiangVien.create({ maGV: `GVDEMOA0${i + 1}`, fullName: user.fullName, email,
      userId: user._id, khoaId: khoa._id, boMonId: boMon._id, isActive: true });
    if (String(person.userId) !== String(user._id)) throw new Error('Hồ sơ giảng viên đã gắn tài khoản khác');
    if (!user.giangVienId) { user.giangVienId = person._id; await user.save(); }
    demoLecturers.push({ user, person });
  }
  const forms = await LoaiDon.find({ tenDon: /\(demo\)$/, isActive: { $ne: false } });
  const workflows = await Workflow.find({ _id: { $in: forms.map(f => f.workflowId).filter(Boolean) } });
  const backupDir = path.join(os.tmpdir(), 'tthc-doan3-demo'); await mkdir(backupDir, { recursive: true });
  try { await writeFile(path.join(backupDir, 'workflows-before-real-assignments.json'), JSON.stringify(workflows.map(w => w.toObject()), null, 2), { flag: 'wx' }); }
  catch (error) { if (error.code !== 'EEXIST') throw error; }
  for (const workflow of workflows) {
    const review = workflow.steps.find(s => s.stepOrder === 1 && s.action === 'review');
    if (!review) continue;
    review.allowAssignment = true; review.allowSign = false; review.requiresSignature = false;
    await workflow.save();
  }
  const samples = [];
  for (const { user, person } of demoLecturers) {
    const existing = await WorkflowInstance.countDocuments({ 'currentAssignment.userId': user._id, status: { $in: ['pending', 'in_progress', 'overdue'] } });
    if (existing >= 2) { samples.push({ email: user.email, assigned: existing }); continue; }
    const instances = await WorkflowInstance.find({ workflowId: { $in: workflows.map(w => w._id) }, currentStepOrder: 1,
      status: { $in: ['pending', 'in_progress', 'overdue'] }, currentAssignment: null }).populate('generatedFileId').sort({ updatedAt: -1 });
    let assigned = existing;
    for (const instance of instances) {
      const file = instance.generatedFileId;
      if (!file?.duongDanFile?.includes('year-demo') || !['cho_duyet', 'tre_han'].includes(file.trangThai)) continue;
      const org = await resolveSubmitterOrgContext(file);
      if (org.boMonId !== String(user.boMonId) || org.khoaId !== String(user.khoaId)) continue;
      await saveAssignment({ id: admin._id }, String(file._id), { ...assignmentStepState(instance), giangVienId: String(person._id) });
      assigned += 1;
      if (assigned >= 2) break;
    }
    samples.push({ email: user.email, assigned });
  }
  console.log(JSON.stringify({ configuredForms: workflows.length, lecturers: samples }, null, 2));
} finally { await mongoose.disconnect(); }
