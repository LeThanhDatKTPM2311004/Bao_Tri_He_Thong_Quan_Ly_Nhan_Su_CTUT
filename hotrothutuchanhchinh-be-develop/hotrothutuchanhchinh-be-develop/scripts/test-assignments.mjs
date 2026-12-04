import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import { PDFDocument } from 'pdf-lib';

// This runner creates its own database and refuses any existing/non-local DB.
const dbName = `tthc_assignments_test_${randomUUID().replaceAll('-', '')}`;
process.env.MONGO_URI = `mongodb://127.0.0.1:27017/${dbName}`;
process.env.JWT_SECRET = randomUUID();
process.env.JWT_REFRESH_SECRET = randomUUID();
for (const key of ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS', 'BREVO_API_KEY', 'SSL_KEY_PATH', 'SSL_CERT_PATH']) process.env[key] = '';
process.env.UPLOAD_DIR = await mkdtemp(path.join(os.tmpdir(), 'tthc-assignment-test-'));
process.env.CLIENT_URL = 'http://localhost:5173';
await import('dotenv/config');
const { createApp } = await import('../src/app.js');
const { Workflow, WorkflowInstance } = await import('../src/modules/workflows/workflow.model.js');
const { default: User } = await import('../src/modules/users/user.model.js');
const { default: GiangVien } = await import('../src/modules/organization/models/giangVien.model.js');
const { default: Khoa } = await import('../src/modules/organization/models/khoa.model.js');
const { default: BoMon } = await import('../src/modules/organization/models/boMon.model.js');
const { default: LoaiDon } = await import('../src/modules/importForms/LoaiDon.model.js');
const { default: GeneratedFile } = await import('../src/modules/convertFileAndSubmit/GeneratedFile.model.js');
let server;
let created = false;
let checks = 0;
const equal = (actual, expected) => { assert.deepEqual(actual, expected); checks += 1; };
try {
  await mongoose.connect(process.env.MONGO_URI);
  assert.equal(mongoose.connection.name, dbName);
  assert.equal(await mongoose.connection.db.listCollections().hasNext(), false);
  created = true;
  const khoa = await Khoa.create({ code: 'TESTCNTT', name: 'Khoa kiểm thử' });
  const otherKhoa = await Khoa.create({ code: 'TESTDVT', name: 'Khoa ngoài phạm vi' });
  const boMon = await BoMon.create({ code: 'TESTKHMT', name: 'Bộ môn kiểm thử', khoaId: khoa._id });
  const otherBoMon = await BoMon.create({ code: 'TESTOTHER', name: 'Bộ môn khác', khoaId: otherKhoa._id });
  const makeUser = (email, role, extra = {}) => User.create({ email, role, password: 'unused-hash', fullName: email.split('@')[0], khoaId: khoa._id, boMonId: boMon._id, isActive: true, ...extra });
  const admin = await makeUser('admin@example.test', 'admin');
  const advisor = await makeUser('advisor@example.test', 'academic_advisor');
  const student = await makeUser('student@student.ctuet.edu.vn', 'student', { studentId: 'TESTSV001' });
  const lecturers = [];
  for (let i = 0; i < 3; i += 1) {
    const outside = i === 2;
    const user = await makeUser(`lecturer${i}@example.test`, 'lecturer', outside ? { khoaId: otherKhoa._id, boMonId: otherBoMon._id } : {});
    const person = await GiangVien.create({ maGV: `TESTGV${i}`, fullName: `Giảng viên ${i}`, email: user.email, userId: user._id, khoaId: user.khoaId, boMonId: user.boMonId, isActive: true });
    user.giangVienId = person._id; await user.save(); lecturers.push({ user, person });
  }
  const steps = [
    { stepOrder: 1, stepName: 'Kiểm tra hồ sơ', role: 'academic_advisor', action: 'review', allowAssignment: true, allowSign: false, allowReject: true, allowReturn: true, requiresSignature: false, deadlineDays: 3 },
    { stepOrder: 2, stepName: 'Duyệt khoa', role: 'faculty_manager', action: 'approve', allowSign: true, deadlineDays: 5 },
  ];
  const form = await LoaiDon.collection.insertOne({ tenDon: 'Đơn kiểm thử', isActive: true });
  const workflow = await Workflow.create({ name: 'Quy trình kiểm thử', loaiDonId: form.insertedId, steps, isActive: true });
  await LoaiDon.collection.updateOne({ _id: form.insertedId }, { $set: { workflowId: workflow._id } });
  const pdf = await PDFDocument.create(); pdf.addPage(); const pdfPath = path.join(process.env.UPLOAD_DIR, 'test.pdf'); await writeFile(pdfPath, await pdf.save());
  const makeFile = async (legacy = false) => {
    const file = await GeneratedFile.create({ tenDon: 'Đơn kiểm thử', tenNguoiGui: student.fullName, duongDanFile: pdfPath, fileMimeType: 'application/pdf', submittedBy: student._id, loaiDonId: form.insertedId, trangThai: 'cho_duyet', currentStepOrder: 1 });
    const data = { generatedFileId: file._id, workflowId: workflow._id, currentStepOrder: 1, currentStepEnteredAt: new Date(), status: 'in_progress', startedAt: new Date(), steps: [] };
    const instance = legacy ? { _id: (await WorkflowInstance.collection.insertOne(data)).insertedId } : await WorkflowInstance.create(data);
    await GeneratedFile.updateOne({ _id: file._id }, { workflowInstanceId: instance._id });
    return String(file._id);
  };
  const fileId = await makeFile(true);
  server = createApp().listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/v1`;
  const token = user => jwt.sign({ id: String(user._id), role: user.role, email: user.email }, process.env.JWT_SECRET);
  const request = async (user, route, method = 'GET', body) => {
    const response = await fetch(base + route, { method, headers: { Authorization: `Bearer ${token(user)}`, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    const value = response.headers.get('content-type')?.includes('application/json') ? await response.json() : Buffer.from(await response.arrayBuffer());
    return { status: response.status, value };
  };
  const list = async () => (await request(admin, '/workflows/assignments?limit=100')).value.data;
  const state = async id => (await list()).data.find(row => row.fileId === id).assignment;
  const save = (id, payload) => request(admin, `/workflows/${id}/assignment`, 'PUT', payload);
  const mine = async user => (await request(user, '/workflows/assignments/mine')).value.data;
  const [one, two, outside] = lecturers;
  equal((await request(one.user, '/workflows/assignments')).status, 403);
  equal((await request(admin, '/workflows/not-an-id/assignment/candidates')).status, 422);
  equal((await list()).meta.total, 1);
  const candidates = await request(admin, `/workflows/${fileId}/assignment/candidates?search=Giang`);
  equal(candidates.status, 200); equal(candidates.value.data.meta.total, 2);
  equal((await save(fileId, { ...(await state(fileId)), giangVienId: String(outside.person._id) })).status, 422);
  const initial = await state(fileId);
  equal((await save(fileId, { ...initial, giangVienId: String(one.person._id) })).status, 200);
  equal((await mine(one.user)).meta.total, 1); equal((await mine(two.user)).meta.total, 0);
  equal((await request(one.user, `/workflows/${fileId}/approve`, 'POST', {})).status, 409);
  equal((await request(admin, `/workflows/config/forms/word/${form.insertedId}`, 'PUT', { steps: [{ ...steps[0], allowAssignment: false }, steps[1]] })).status, 422);
  equal((await save(fileId, { ...(await state(fileId)), giangVienId: String(one.person._id) })).status, 200);
  equal((await request(admin, `/workflows/${fileId}/assignment/history`)).value.data.length, 1);
  const viewRoute = '/convert-file-and-submit/view-file?url=' + encodeURIComponent(pdfPath);
  equal((await request(one.user, viewRoute)).status, 200); equal((await request(two.user, viewRoute)).status, 403);
  equal((await request(two.user, `/workflows/${fileId}/history`)).status, 403);
  equal((await request(one.user, `/workflows/${fileId}/assignment/history`)).status, 403);
  equal((await request(one.user, `/signatures/${fileId}/sign`, 'POST', { provider: 'handwritten' })).status, 403);
  equal((await save(fileId, { ...initial, giangVienId: String(two.person._id), reason: 'Đổi giảng viên' })).status, 409);
  equal((await save(fileId, { ...(await state(fileId)), giangVienId: String(two.person._id) })).status, 422);
  equal((await save(fileId, { ...(await state(fileId)), giangVienId: String(two.person._id), reason: 'Điều chỉnh lịch trực' })).status, 200);
  equal((await mine(one.user)).meta.total, 0); equal((await mine(two.user)).meta.total, 1);
  equal((await request(one.user, viewRoute)).status, 403);
  equal((await request(one.user, `/workflows/${fileId}/approve`, 'POST', await state(fileId))).status, 403);
  await User.updateOne({ _id: two.user._id }, { isActive: false });
  equal((await request(two.user, viewRoute)).status, 403);
  await User.updateOne({ _id: two.user._id }, { isActive: true, khoaId: otherKhoa._id });
  equal((await mine(two.user)).meta.total, 0); equal((await request(two.user, viewRoute)).status, 403);
  await User.updateOne({ _id: two.user._id }, { khoaId: khoa._id });
  equal((await save(fileId, { ...(await state(fileId)), giangVienId: null, reason: 'Thu hồi để kiểm tra' })).status, 200);
  equal((await mine(two.user)).meta.total, 0); equal((await request(two.user, viewRoute)).status, 403);
  equal((await request(two.user, '/workflows/bulk/process', 'POST', { submissionIds: [fileId], versions: { [fileId]: await state(fileId) } })).value.data.failedCount, 1);
  const concurrentState = await state(fileId);
  const races = await Promise.all([one, two].map(x => save(fileId, { ...concurrentState, giangVienId: String(x.person._id) })));
  equal(races.map(r => r.status).sort(), [200, 409]);
  equal((await request(admin, `/workflows/${fileId}/assignment/history`)).value.data.length, 4);
  let current = await WorkflowInstance.findOne({ generatedFileId: fileId });
  const winner = lecturers.find(x => String(x.user._id) === String(current.currentAssignment.userId));
  const beforeProcess = await state(fileId);
  equal((await request(winner.user, `/workflows/${fileId}/approve`, 'POST', beforeProcess)).status, 200);
  current = await WorkflowInstance.findOne({ generatedFileId: fileId });
  equal(current.currentStepOrder, 2); equal(current.currentAssignment, null);
  equal(current.assignmentVersion, beforeProcess.version + 1);
  assert.notEqual(current.stepOccurrenceId, beforeProcess.stepOccurrenceId); checks += 1;
  equal((await mine(winner.user)).meta.total, 0); equal((await request(winner.user, viewRoute)).status, 403);
  equal((await save(fileId, { ...beforeProcess, giangVienId: String(one.person._id) })).status, 409);
  // Returning to the same step creates a new occurrence; old assignment cannot revive.
  current.currentStepOrder = 1; current.currentStepEnteredAt = new Date(); await current.save();
  await GeneratedFile.updateOne({ _id: fileId }, { currentStepOrder: 1 });
  equal((await save(fileId, { ...beforeProcess, giangVienId: String(one.person._id) })).status, 409);
  equal((await mine(one.user)).meta.total, 0);
  const raceId = await makeFile();
  await save(raceId, { ...(await state(raceId)), giangVienId: String(one.person._id) });
  const raceState = await state(raceId);
  const processingRace = await Promise.all([
    request(one.user, `/workflows/${raceId}/approve`, 'POST', raceState),
    save(raceId, { ...raceState, giangVienId: String(two.person._id), reason: 'Đổi trong lúc xử lý' }),
  ]);
  equal(processingRace.filter(r => r.status === 200).length, 1);
  assert.ok(processingRace.every(r => [200, 403, 409].includes(r.status))); checks += 1;
  const returnId = await makeFile();
  await save(returnId, { ...(await state(returnId)), giangVienId: String(one.person._id) });
  equal((await request(one.user, `/workflows/${returnId}/return`, 'POST', { ...(await state(returnId)), comment: 'Thiếu giấy tờ cần bổ sung' })).status, 200);
  equal((await WorkflowInstance.findOne({ generatedFileId: returnId })).currentAssignment, null);
  const rejectId = await makeFile();
  await save(rejectId, { ...(await state(rejectId)), giangVienId: String(two.person._id) });
  equal((await request(two.user, `/workflows/${rejectId}/reject`, 'POST', { ...(await state(rejectId)), comment: 'Không đủ điều kiện' })).status, 200);
  equal((await WorkflowInstance.findOne({ generatedFileId: rejectId })).currentAssignment, null);
  const bulkId = await makeFile();
  await save(bulkId, { ...(await state(bulkId)), giangVienId: String(one.person._id) });
  equal((await request(one.user, '/workflows/bulk/process', 'POST', { submissionIds: [bulkId], versions: { [bulkId]: await state(bulkId) } })).value.data.successCount, 1);
  equal((await WorkflowInstance.findOne({ generatedFileId: bulkId })).currentAssignment, null);
  // Legacy workflow with feature disabled preserves its previous processing path.
  const legacyId = await makeFile(true);
  await Workflow.updateOne({ _id: workflow._id }, { $set: { 'steps.0.allowAssignment': false } });
  equal((await list()).meta.total, 0);
  equal((await request(admin, `/workflows/${legacyId}/approve`, 'POST', {})).status, 200);
  const configRoute = `/workflows/config/forms/word/${form.insertedId}`;
  equal((await request(admin, configRoute, 'PUT', { steps: [{ ...steps[0], allowSign: true }, steps[1]] })).status, 422);
  equal((await request(admin, configRoute, 'PUT', { steps })).status, 200);
  equal((await Workflow.findById(workflow._id)).steps[0].allowAssignment, true);
  console.log(`PASS: ${checks} assignment API, permission, file, history, lifecycle and concurrency checks (${dbName})`);
} finally {
  if (server) await new Promise(resolve => server.close(resolve));
  if (created && mongoose.connection.name === dbName && /^tthc_assignments_test_[a-f0-9]+$/.test(dbName)) await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
}
