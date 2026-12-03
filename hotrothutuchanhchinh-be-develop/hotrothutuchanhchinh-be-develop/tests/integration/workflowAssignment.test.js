import mongoose from 'mongoose';
import { setupTestDb, teardownTestDb } from '../setup/testDb.js';
import User from '../../src/modules/users/user.model.js';
import GiangVien from '../../src/modules/organization/models/giangVien.model.js';
import GeneratedFile from '../../src/modules/convertFileAndSubmit/GeneratedFile.model.js';
import Notification from '../../src/modules/notifications/notification.model.js';
import { Workflow, WorkflowInstance } from '../../src/modules/workflows/workflow.model.js';
import * as assignmentService from '../../src/modules/workflows/workflowAssignment.service.js';
import * as workflowService from '../../src/modules/workflows/workflow.service.js';
import { userCanViewSubmission } from '../../src/modules/workflows/workflowScope.js';
import { ROLES } from '../../src/config/roles.js';

const describeWithMongo = process.env.MONGO_URI_TEST ? describe : describe.skip;

describeWithMongo('workflow lecturer assignment integration', () => {
  let admin;
  let submitter;
  let lecturerOne;
  let lecturerTwo;
  let outsideLecturer;
  let generatedFile;
  let workflowInstance;
  const khoaId = new mongoose.Types.ObjectId();
  const boMonId = new mongoose.Types.ObjectId();

  beforeAll(async () => {
    await setupTestDb();

    [admin, submitter] = await Promise.all([
      User.create({
        email: 'assignment-admin@ctuet.edu.vn',
        password: 'test-only-password',
        fullName: 'Assignment Admin',
        role: ROLES.ADMIN,
      }),
      User.create({
        email: 'integration.student@student.ctuet.edu.vn',
        password: 'test-only-password',
        fullName: 'Integration Student',
        role: ROLES.STUDENT,
        khoaId,
        boMonId,
      }),
    ]);

    const createLecturer = async ({ email, maGV, fullName, facultyId = khoaId, departmentId = boMonId }) => {
      const giangVienId = new mongoose.Types.ObjectId();
      const user = await User.create({
        email,
        password: 'test-only-password',
        fullName,
        role: ROLES.LECTURER,
        khoaId: facultyId,
        boMonId: departmentId,
        giangVienId,
      });
      await GiangVien.create({
        _id: giangVienId,
        maGV,
        fullName,
        email,
        khoaId: facultyId,
        boMonId: departmentId,
        userId: user._id,
      });
      return { user, giangVienId };
    };

    const [one, two, outsider] = await Promise.all([
      createLecturer({ email: 'assignment.one@ctuet.edu.vn', maGV: 'GVTEST01', fullName: 'Lecturer One' }),
      createLecturer({ email: 'assignment.two@ctuet.edu.vn', maGV: 'GVTEST02', fullName: 'Lecturer Two' }),
      createLecturer({
        email: 'assignment.outside@ctuet.edu.vn',
        maGV: 'GVTEST03',
        fullName: 'Outside Lecturer',
        facultyId: new mongoose.Types.ObjectId(),
        departmentId: new mongoose.Types.ObjectId(),
      }),
    ]);
    lecturerOne = one;
    lecturerTwo = two;
    outsideLecturer = outsider;

    const workflow = await Workflow.create({
      name: 'Assignment integration workflow',
      isActive: true,
      steps: [
        {
          stepOrder: 1,
          stepName: 'Kiểm tra bộ môn',
          role: ROLES.DEPARTMENT_CHAIR,
          action: 'review',
          allowSign: false,
          requiresSignature: false,
          allowAssignment: true,
          allowReject: false,
          allowReturn: false,
        },
      ],
    });
    generatedFile = await GeneratedFile.create({
      tenDon: 'Integration assignment form',
      tenNguoiGui: submitter.fullName,
      duongDanFile: '/tmp/workflow-assignment-integration.pdf',
      submittedBy: submitter._id,
      trangThai: 'cho_duyet',
    });
    workflowInstance = await WorkflowInstance.create({
      generatedFileId: generatedFile._id,
      workflowId: workflow._id,
      currentStepOrder: 1,
      currentStepEnteredAt: new Date(),
      currentStepOccurrenceId: new mongoose.Types.ObjectId(),
      assignmentVersion: 0,
      status: 'in_progress',
      startedAt: new Date(),
    });
    generatedFile.workflowInstanceId = workflowInstance._id;
    await generatedFile.save();
  });

  afterAll(async () => {
    await teardownTestDb();
  });

  test('filters candidates, assigns/reassigns with history, and rejects stale writes', async () => {
    const candidates = await assignmentService.listAssignmentCandidates(
      generatedFile._id,
      { id: admin._id, role: ROLES.ADMIN },
      { search: 'Lecturer', page: 1, limit: 20 },
    );
    expect(candidates.data.map((candidate) => candidate.giangVienId)).toEqual([String(lecturerOne.giangVienId), String(lecturerTwo.giangVienId)]);
    expect(candidates.data.some((candidate) => candidate.userId === String(outsideLecturer.user._id))).toBe(false);

    const first = await assignmentService.updateAssignment(
      generatedFile._id,
      { id: admin._id, role: ROLES.ADMIN },
      {
        giangVienId: lecturerOne.giangVienId,
        stepOccurrenceId: candidates.step.stepOccurrenceId,
        version: candidates.step.version,
      },
    );
    expect(first.assignee.userId).toBe(String(lecturerOne.user._id));
    expect(first.assignment.version).toBe(1);

    await assignmentService.updateAssignment(
      generatedFile._id,
      { id: admin._id, role: ROLES.ADMIN },
      {
        giangVienId: lecturerOne.giangVienId,
        stepOccurrenceId: candidates.step.stepOccurrenceId,
        version: candidates.step.version,
      },
    );
    expect(await WorkflowInstance.findById(workflowInstance._id).then((doc) => doc.assignmentHistory)).toHaveLength(1);

    const reassigned = await assignmentService.updateAssignment(
      generatedFile._id,
      { id: admin._id, role: ROLES.ADMIN },
      {
        giangVienId: lecturerTwo.giangVienId,
        stepOccurrenceId: first.assignment.stepOccurrenceId,
        version: first.assignment.version,
        reason: 'Điều chỉnh người trực kiểm tra',
      },
    );
    expect(reassigned.assignee.userId).toBe(String(lecturerTwo.user._id));
    expect(reassigned.assignment.version).toBe(2);

    await expect(
      assignmentService.updateAssignment(
        generatedFile._id,
        { id: admin._id, role: ROLES.ADMIN },
        {
          giangVienId: lecturerOne.giangVienId,
          stepOccurrenceId: first.assignment.stepOccurrenceId,
          version: first.assignment.version,
        },
      ),
    ).rejects.toMatchObject({ statusCode: 409, code: 'CONFLICT' });

    const history = await assignmentService.getAssignmentHistory(generatedFile._id, {
      id: admin._id,
      role: ROLES.ADMIN,
    });
    expect(history.map((event) => event.action)).toEqual(['assigned', 'reassigned']);
  });

  test('restricts visibility and processing to the currently assigned lecturer', async () => {
    const assignedLecturer = await User.findById(lecturerTwo.user._id);
    const previousLecturer = await User.findById(lecturerOne.user._id);
    const outsider = await User.findById(outsideLecturer.user._id);
    const file = await GeneratedFile.findById(generatedFile._id);

    expect(await userCanViewSubmission(assignedLecturer, file)).toBe(true);
    expect(await userCanViewSubmission(previousLecturer, file)).toBe(false);
    expect(await userCanViewSubmission(outsider, file)).toBe(false);

    const mine = await assignmentService.listMyAssignments({ id: assignedLecturer._id });
    expect(mine.data).toHaveLength(1);
    expect(mine.data[0].allowedActions).toEqual(['approve']);

    await expect(
      workflowService.approve(generatedFile._id, {
        id: previousLecturer._id,
        role: previousLecturer.role,
      }),
    ).rejects.toMatchObject({ statusCode: 403 });

    const processed = await workflowService.approve(generatedFile._id, {
      id: assignedLecturer._id,
      role: assignedLecturer.role,
    });
    expect(processed.instance.status).toBe('completed');
    expect(processed.instance.currentAssignment.userId).toBeNull();

    let completionNotification = null;
    for (let attempt = 0; attempt < 20 && !completionNotification; attempt += 1) {
      completionNotification = await Notification.findOne({
        recipientId: admin._id,
        entityId: generatedFile._id,
        type: 'submission_approved',
      }).lean();
      if (!completionNotification) await new Promise((resolve) => setTimeout(resolve, 50));
    }
    expect(completionNotification).not.toBeNull();
  });
});
