import {
  getStepOccurrenceId,
  isAssignmentStepEligible,
} from '../../src/modules/workflows/workflowAssignment.service.js';
import { assertSafeTestDatabaseUri } from '../setup/testDb.js';
import { Workflow, WorkflowInstance } from '../../src/modules/workflows/workflow.model.js';

describe('workflow assignment eligibility', () => {
  test('allows an explicitly enabled non-signing review step', () => {
    expect(
      isAssignmentStepEligible({
        allowAssignment: true,
        action: 'review',
        allowSign: false,
        requiresSignature: false,
      }),
    ).toBe(true);
  });

  test.each([
    [{ action: 'review', allowSign: false }, false],
    [{ allowAssignment: true, action: 'approve', allowSign: false }, false],
    [{ allowAssignment: true, action: 'review', allowSign: true }, false],
    [{ allowAssignment: true, action: 'review', allowSign: false, requiresSignature: true }, false],
  ])('rejects unsupported or legacy step configuration %#', (step, expected) => {
    expect(isAssignmentStepEligible(step)).toBe(expected);
  });
});

describe('workflow assignment schema defaults', () => {
  test('keeps assignment disabled for existing and newly configured steps by default', () => {
    const workflow = new Workflow({
      name: 'Legacy-compatible workflow',
      steps: [{ stepOrder: 1, role: 'academic_advisor', action: 'review' }],
    });
    expect(workflow.steps[0].allowAssignment).toBe(false);
  });

  test('enables optimistic concurrency for workflow-instance writes', () => {
    expect(WorkflowInstance.schema.options.optimisticConcurrency).toBe(true);
  });
});

describe('workflow step occurrence identity', () => {
  test('uses the persisted occurrence ID when present', () => {
    expect(getStepOccurrenceId({ currentStepOccurrenceId: 'occurrence-1' })).toBe('occurrence-1');
  });

  test('derives a stable compatibility ID for older workflow instances', () => {
    const instance = {
      _id: 'instance-1',
      currentStepOrder: 2,
      currentStepEnteredAt: new Date('2026-12-03T00:00:00.000Z'),
    };
    expect(getStepOccurrenceId(instance)).toBe('legacy-instance-1-2-1796256000000');
    expect(getStepOccurrenceId(instance)).toBe(getStepOccurrenceId(instance));
  });
});

describe('test database safety guard', () => {
  test('accepts an explicitly named test database', () => {
    expect(assertSafeTestDatabaseUri('mongodb://localhost:27017/tthc_test')).toBe('tthc_test');
  });

  test('rejects a database name that could contain non-test data', () => {
    expect(() => assertSafeTestDatabaseUri('mongodb://localhost:27017/tthc')).toThrow(
      'Từ chối dùng test DB',
    );
  });
});
