import { MockCall, MockExitError, YemotScenarioBuilder, YemotScenarioRunner, createRealDataSource, useFakeDateOnly } from '@shared/utils/yemot/testing';
import { getCurrentHebrewYear } from '@shared/utils/entity/year.util';
import { HangupError } from 'yemot-router2';
import { YemotHandlerService } from './yemot-handler.service';

/**
 * Returns a Date that, when read with `toLocaleString` in Asia/Jerusalem,
 * represents the given local hour:minute on the current day.
 */
// A fixed summer day, when Israel is UTC+3 - "today" broke these tests once winter time began.
function israelTimeAt(hour: number, minute: number): Date {
  return new Date(Date.UTC(2026, 5, 15, hour - 3, minute));
}

// ---- Prompts reused across scenario steps ----

const TZ_PROMPT = /enter.*id/i;
const TRANSPORT_PROMPT = /transport/i;
const DEPARTURE_PROMPT = /departure.*07:30/i;
const KLASS_PROMPT = /enter klass number/i;
const ABSENT_STUDENT_PROMPT = /enter absent student number/i;
const CONFIRM_STUDENT_PROMPT = /confirm student/i;
const LESSON_PROMPT = /enter lesson number/i;

// ---- Generic scenario-step primitives — every step below is one of these ----

function ask(builder: YemotScenarioBuilder, prompt: RegExp, response: string): YemotScenarioBuilder {
  return builder.systemAsks(prompt).userResponds(response);
}

function askThenReject(builder: YemotScenarioBuilder, prompt: RegExp, response: string, errorMessage: RegExp): YemotScenarioBuilder {
  return ask(builder, prompt, response).systemSends(errorMessage);
}

// ---- Shared fixture data ----

const baseUser = { id: 1, phoneNumber: '099999999', name: 'Test User', effective_id: null, isPaid: true };

const baseTexts = [
  { userId: 0, name: 'STUDENT.TZ_PROMPT', description: '', value: 'Enter your ID number' },
  { userId: 0, name: 'STUDENT.INVALID_TZ', description: '', value: 'ID not found, try again' },
  { userId: 0, name: 'STUDENT.ALREADY_REPORTED', description: '', value: 'Already reported today' },
  { userId: 0, name: 'TRANSPORT.NUM_PROMPT', description: '', value: 'Enter transport number' },
  { userId: 0, name: 'TRANSPORT.INVALID_NUM', description: '', value: 'Invalid transport, try again' },
  { userId: 0, name: 'TRANSPORT.DEPARTURE_CONFIRM', description: '', value: 'Departure at {departureTime}?' },
  { userId: 0, name: 'SYSTEM.REPORT_SUCCESS', description: '', value: 'Report submitted successfully' },
  { userId: 0, name: 'SYSTEM.CLOSED', description: '', value: 'System closed' },
  { userId: 0, name: 'SYSTEM.LATE_DEPARTURE', description: '', value: 'Departure time passed' },
  { userId: 0, name: 'TRANSPORT.NO_REPORT_TODAY', description: '', value: 'No transport report today' },
  { userId: 0, name: 'STUDENT.NO_CLASS', description: '', value: 'No class found' },
  { userId: 0, name: 'GENERAL.YES', description: '', value: 'Yes' },
  { userId: 0, name: 'GENERAL.NO', description: '', value: 'No' },
];

// ---- Shared scenario setup — the one seeding primitive every flow-specific setup builds on ----
//
// Adding a call-wide requirement (a new entity every flow needs, a change to how User/Teacher
// rows are shaped) belongs here so every flow-specific setup (transportSetup, teacherSetup,
// managerSetup) picks it up without editing each one, let alone every test.

function baseSetup(
  name: string,
  opts: { user?: any; teachers?: any[]; texts?: any[]; extraSeeds?: Record<string, any[]> } = {},
): YemotScenarioBuilder {
  const { user = baseUser, teachers, texts = baseTexts, extraSeeds = {} } = opts;
  let builder = new YemotScenarioBuilder(name).seed('User', [user]);
  if (teachers) builder = builder.seed('Teacher', teachers);
  for (const [entityName, rows] of Object.entries(extraSeeds)) {
    builder = builder.seed(entityName, rows);
  }
  return builder.seed('Text', texts);
}

// ---- Transport-call setup + steps ----

const defaultStudent = { id: 100, userId: 1, tz: '123456789', name: 'Test Student' };
const defaultTransportation = { id: 10, userId: 1, key: 5, departureTime: '07:30' };
const defaultStudentKlass = { id: 50, userId: 1, studentReferenceId: 100, klassReferenceId: 200 };

// Common transport-call fixtures (Student/Transportation/StudentKlass), each overridable —
// pass `studentKlass: null` for the "no class" cases.
function transportSetup(
  name: string,
  opts: { student?: any; transportation?: any; studentKlass?: any | null; extraSeeds?: Record<string, any[]> } = {},
): YemotScenarioBuilder {
  const {
    student = defaultStudent,
    transportation = defaultTransportation,
    studentKlass = defaultStudentKlass,
    extraSeeds = {},
  } = opts;
  const seeds: Record<string, any[]> = { Student: [student], Transportation: [transportation] };
  if (studentKlass) seeds.StudentKlass = [studentKlass];
  Object.assign(seeds, extraSeeds);
  return baseSetup(name, { extraSeeds: seeds });
}

function respondToTz(builder: YemotScenarioBuilder, tz: string): YemotScenarioBuilder {
  return ask(builder, TZ_PROMPT, tz);
}

function respondToTransport(builder: YemotScenarioBuilder, num: string): YemotScenarioBuilder {
  return ask(builder, TRANSPORT_PROMPT, num);
}

function confirmDeparture(builder: YemotScenarioBuilder, confirm: boolean): YemotScenarioBuilder {
  return ask(builder, DEPARTURE_PROMPT, confirm ? '1' : '2');
}

// ---- Seminar-attendance steps ----

function welcomesTeacher(builder: YemotScenarioBuilder): YemotScenarioBuilder {
  return builder.systemSends(/hello teacher/i);
}

// Manual klass entry followed by the system's spoken confirmation.
function entersKlass(builder: YemotScenarioBuilder, klassKey: string): YemotScenarioBuilder {
  return ask(builder, KLASS_PROMPT, klassKey).systemSends(/confirmed klass/i);
}

// Enters a student number, then answers the name-confirmation prompt yes/no.
function confirmsStudentName(builder: YemotScenarioBuilder, studentNumber: string, accept: boolean): YemotScenarioBuilder {
  const answered = ask(ask(builder, ABSENT_STUDENT_PROMPT, studentNumber), CONFIRM_STUDENT_PROMPT, accept ? '1' : '2');
  return accept ? answered : answered.systemSends(/name rejected/i);
}

function entersLesson(builder: YemotScenarioBuilder, lessonKey: string): YemotScenarioBuilder {
  return ask(builder, LESSON_PROMPT, lessonKey);
}

function finishAbsentStudentEntry(builder: YemotScenarioBuilder): YemotScenarioBuilder {
  return ask(builder, ABSENT_STUDENT_PROMPT, '0');
}

describe('YemotHandlerService — react-admin-nestjs', () => {
  const runner = new YemotScenarioRunner(YemotHandlerService as any);

  // Lesson has a MySQL-only generated column (klass_reference_ids_json) that sqlite rejects on
  // repository save, so seed Lesson rows with a raw insert that skips it.
  const seedData = (runner as any).seedData.bind(runner);
  (runner as any).seedData = async (ds: any, seed: Record<string, any[]>) => {
    const { Lesson: lessons = [], ...rest } = seed;
    await seedData(ds, rest);
    for (const lesson of lessons) {
      await ds.query('INSERT INTO `lessons` (`id`, `user_id`, `key`, `name`, `year`) VALUES (?, ?, ?, ?, ?)', [
        lesson.id,
        lesson.userId,
        lesson.key,
        lesson.name,
        lesson.year,
      ]);
    }
  };

  beforeEach(() => useFakeDateOnly());
  afterEach(() => jest.useRealTimers());

  it('maintenance message — immediate hangup, no call routing', async () => {
    const scenario = baseSetup('Maintenance message', {
      user: { ...baseUser, additionalData: { maintainanceMessage: 'System under maintenance' } },
    })
      .systemHangsUp('System under maintenance')
      .build();

    const result = await runner.run(scenario);
    expect(result.passed).toBe(true);
    expect(result.hungup).toBe(true);
  });

  it('past deadline — immediate hangup with CLOSED', async () => {
    jest.setSystemTime(israelTimeAt(9, 0));

    const scenario = baseSetup('Past deadline').systemHangsUp(/closed/i).build();

    const result = await runner.run(scenario);
    expect(result.passed).toBe(true);
    expect(result.hungup).toBe(true);
  });

  it('happy path — valid TZ, valid transport, confirmed departure', async () => {
    jest.setSystemTime(israelTimeAt(7, 0));

    const builder = transportSetup('Transport happy path');
    respondToTz(builder, '123456789');
    respondToTransport(builder, '5');
    confirmDeparture(builder, true);
    const scenario = builder.systemHangsUp(/success/i).build();

    const result = await runner.run(scenario);
    expect(result.passed).toBe(true);
    expect(result.hungup).toBe(true);
  });

  it('invalid TZ — error message then retry with valid TZ', async () => {
    jest.setSystemTime(israelTimeAt(7, 0));

    const builder = transportSetup('Invalid TZ retry');
    askThenReject(builder, TZ_PROMPT, '999', /not found|invalid/i);
    respondToTz(builder, '123456789');
    respondToTransport(builder, '5');
    confirmDeparture(builder, true);
    const scenario = builder.systemHangsUp(/success/i).build();

    const result = await runner.run(scenario);
    expect(result.passed).toBe(true);
  });

  it('already reported today — hangup with ALREADY_REPORTED', async () => {
    jest.setSystemTime(israelTimeAt(7, 0));
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const builder = baseSetup('Already reported', {
      extraSeeds: {
        Student: [defaultStudent],
        KnownAbsence: [
          {
            userId: 1,
            studentReferenceId: 100,
            studentTz: '123456789',
            reportDate: today,
            absnceCount: 1,
            isApproved: true,
            comment: 'test',
            klassReferenceId: 200,
          },
        ],
      },
    });
    respondToTz(builder, '123456789');
    const scenario = builder.systemHangsUp(/already reported/i).build();

    const result = await runner.run(scenario);
    expect(result.passed).toBe(true);
    expect(result.hungup).toBe(true);
  });

  it('invalid transport — error message then retry with valid transport', async () => {
    jest.setSystemTime(israelTimeAt(7, 0));

    const builder = transportSetup('Invalid transport retry');
    respondToTz(builder, '123456789');
    askThenReject(builder, TRANSPORT_PROMPT, '99', /invalid|try again/i);
    respondToTransport(builder, '5');
    confirmDeparture(builder, true);
    const scenario = builder.systemHangsUp(/success/i).build();

    const result = await runner.run(scenario);
    expect(result.passed).toBe(true);
  });

  it('late departure — user says no to confirmation, hangup with LATE_DEPARTURE', async () => {
    jest.setSystemTime(israelTimeAt(7, 0));

    const builder = transportSetup('Late departure', { studentKlass: null });
    respondToTz(builder, '123456789');
    respondToTransport(builder, '5');
    confirmDeparture(builder, false);
    const scenario = builder.systemHangsUp(/departure time passed/i).build();

    const result = await runner.run(scenario);
    expect(result.passed).toBe(true);
    expect(result.hungup).toBe(true);
  });

  // ---- Previously skipped tests for uncovered branches ----

  it('no class found — hangup with STUDENT.NO_CLASS', async () => {
    jest.setSystemTime(israelTimeAt(7, 0));

    const builder = transportSetup('No class found', { studentKlass: null });
    respondToTz(builder, '123456789');
    respondToTransport(builder, '5');
    confirmDeparture(builder, true);
    const scenario = builder.systemHangsUp(/no class/i).build();

    const result = await runner.run(scenario);
    expect(result.passed).toBe(true);
    expect(result.hungup).toBe(true);
  });

  it.each([
    ['typed base klass wins over other klasses', 'כיתת אם', 202],
    ['no typed base klass — first klass that is not the morning one', 'אחר', 203],
  ])('transport lateness saved on the base klass, not the "בוקר" klass: %s', async (_case, klassTypeEnum, expected) => {
    jest.setSystemTime(israelTimeAt(7, 0));
    const year = getCurrentHebrewYear();

    const builder = transportSetup('Base klass', {
      extraSeeds: {
        KlassType: [{ id: 300, userId: 1, key: 1, name: 'type', klassTypeEnum }],
        Klass: [
          { id: 200, userId: 1, key: 1, name: 'ד1', year: year - 1, klassTypeReferenceId: 300 },
          { id: 201, userId: 1, key: 2, name: 'בוקר ה1', year, klassTypeReferenceId: 300 },
          { id: 203, userId: 1, key: 3, name: 'מסלול', year },
          { id: 202, userId: 1, key: 4, name: 'ה1', year, klassTypeReferenceId: 300 },
        ],
        StudentKlass: [
          { id: 50, userId: 1, studentReferenceId: 100, klassReferenceId: 200, year: year - 1 },
          { id: 51, userId: 1, studentReferenceId: 100, klassReferenceId: 201, year },
          { id: 52, userId: 1, studentReferenceId: 100, klassReferenceId: 203, year },
          { id: 53, userId: 1, studentReferenceId: 100, klassReferenceId: 202, year },
        ],
        KnownAbsence: [],
      },
    });
    respondToTz(builder, '123456789');
    respondToTransport(builder, '5');
    confirmDeparture(builder, true);
    const scenario = builder.systemHangsUp(/success/i).build();

    const result = await runner.run(scenario);
    expect(result.passed).toBe(true);
    expect(result.saved['KnownAbsence']).toHaveLength(1);
    expect(result.saved['KnownAbsence'][0].klassReferenceId).toBe(expected);
  });

  it.each([
    ['filled with the morning lesson of the base klass', 'בוקר ה1', 801],
    ['left empty when the base klass has no morning lesson', 'בוקר ה2', null],
  ])('transport lateness lesson: %s', async (_case, lessonName, expected) => {
    jest.setSystemTime(israelTimeAt(7, 0));
    const year = getCurrentHebrewYear();

    const builder = transportSetup('Morning lesson', {
      studentKlass: { ...defaultStudentKlass, year },
      extraSeeds: {
        Klass: [{ id: 200, userId: 1, key: 1, name: 'ה1', year }],
        Lesson: [
          { id: 800, userId: 1, key: 5, name: 'בוקר ה1', year: year - 1 },
          { id: 801, userId: 1, key: 5, name: lessonName, year },
        ],
        KnownAbsence: [],
      },
    });
    respondToTz(builder, '123456789');
    respondToTransport(builder, '5');
    confirmDeparture(builder, true);
    const scenario = builder.systemHangsUp(/success/i).build();

    const result = await runner.run(scenario);
    expect(result.passed).toBe(true);
    expect(result.saved['KnownAbsence'][0].klassReferenceId).toBe(200);
    expect(result.saved['KnownAbsence'][0].lessonReferenceId).toBe(expected);
  });

  it('transport lateness gets the absence code from settings', async () => {
    jest.setSystemTime(israelTimeAt(7, 0));

    const builder = transportSetup('Transport absence code', {
      extraSeeds: { KnownAbsence: [] },
    });
    builder.seed('User', [{ ...baseUser, additionalData: { transportAbsenceCode: 2 } }]);
    respondToTz(builder, '123456789');
    respondToTransport(builder, '5');
    confirmDeparture(builder, true);
    const scenario = builder.systemHangsUp(/success/i).build();

    const result = await runner.run(scenario);
    expect(result.passed).toBe(true);
    expect(result.saved['KnownAbsence'][0].absnceCode).toBe(2);
  });

  it('transport lateness without absence code setting saves no code', async () => {
    jest.setSystemTime(israelTimeAt(7, 0));

    const builder = transportSetup('Transport no absence code', { extraSeeds: { KnownAbsence: [] } });
    respondToTz(builder, '123456789');
    respondToTransport(builder, '5');
    confirmDeparture(builder, true);
    const scenario = builder.systemHangsUp(/success/i).build();

    const result = await runner.run(scenario);
    expect(result.passed).toBe(true);
    expect(result.saved['KnownAbsence'][0].absnceCode ?? null).toBeNull();
  });

  it('single klass — transport lateness saved on it', async () => {
    jest.setSystemTime(israelTimeAt(7, 0));
    const year = getCurrentHebrewYear();

    const builder = transportSetup('No morning klass', {
      studentKlass: { ...defaultStudentKlass, year },
      extraSeeds: { Klass: [{ id: 200, userId: 1, key: 1, name: 'ה1', year }], KnownAbsence: [] },
    });
    respondToTz(builder, '123456789');
    respondToTransport(builder, '5');
    confirmDeparture(builder, true);
    const scenario = builder.systemHangsUp(/success/i).build();

    const result = await runner.run(scenario);
    expect(result.passed).toBe(true);
    expect(result.saved['KnownAbsence'][0].klassReferenceId).toBe(200);
  });

  it('past deadline — exactly at 8:50, hangup with CLOSED', async () => {
    jest.setSystemTime(israelTimeAt(8, 50));

    const scenario = baseSetup('Past deadline at 8:50').systemHangsUp(/closed/i).build();

    const result = await runner.run(scenario);
    expect(result.passed).toBe(true);
    expect(result.hungup).toBe(true);
  });

  // 2026-06-17 is a Wednesday, 2026-06-19 a Friday (Israel is UTC+3).
  it.each([
    ['Wednesday', 17],
    ['Friday', 19],
  ])('no transport day — %s, hangup with NO_REPORT_TODAY before asking for ID', async (_day, date) => {
    jest.setSystemTime(new Date(Date.UTC(2026, 5, date, 4, 0)));

    const scenario = transportSetup('No transport day').systemHangsUp(/no transport report today/i).build();

    const result = await runner.run(scenario);
    expect(result.passed).toBe(true);
    expect(result.hungup).toBe(true);
    expect(result.saved['KnownAbsence'] ?? []).toHaveLength(0);
  });

  it('no transport day — Tuesday 23:30 UTC is Wednesday in Israel, hangup with NO_REPORT_TODAY', async () => {
    jest.setSystemTime(new Date(Date.UTC(2026, 5, 16, 23, 30)));

    const scenario = transportSetup('Wednesday by Israel time').systemHangsUp(/no transport report today/i).build();

    const result = await runner.run(scenario);
    expect(result.passed).toBe(true);
  });

  it('Thursday — transport lateness still reported', async () => {
    jest.setSystemTime(new Date(Date.UTC(2026, 5, 18, 4, 0)));

    const builder = transportSetup('Thursday report');
    respondToTz(builder, '123456789');
    respondToTransport(builder, '5');
    confirmDeparture(builder, true);
    const scenario = builder.systemHangsUp(/success/i).build();

    const result = await runner.run(scenario);
    expect(result.passed).toBe(true);
  });

  it('before deadline — at 8:49, continues to student input', async () => {
    jest.setSystemTime(israelTimeAt(8, 49));

    const builder = transportSetup('Before deadline at 8:49');
    respondToTz(builder, '123456789');
    respondToTransport(builder, '5');
    confirmDeparture(builder, true);
    const scenario = builder.systemHangsUp(/success/i).build();

    const result = await runner.run(scenario);
    expect(result.passed).toBe(true);
  });

  describe('seminar attendance flow', () => {
    const seminarTexts = [
      { userId: 0, name: 'SEMINAR.KLASS_PROMPT', description: '', value: 'Enter klass number' },
      { userId: 0, name: 'SEMINAR.INVALID_KLASS', description: '', value: 'Invalid klass, try again' },
      { userId: 0, name: 'SEMINAR.ALREADY_REPORTED', description: '', value: 'Already reported for this klass today' },
      { userId: 0, name: 'SEMINAR.ABSENT_STUDENT_PROMPT', description: '', value: 'Enter absent student number, or 0 to finish' },
      { userId: 0, name: 'SEMINAR.INVALID_STUDENT_NUM', description: '', value: 'Invalid student number, try again' },
      { userId: 0, name: 'SEMINAR.NO_STUDENTS_IN_KLASS', description: '', value: 'No students found for this klass' },
      { userId: 0, name: 'SEMINAR.CONFIRM_STUDENT_NAME', description: '', value: 'Confirm student {studentName}' },
      { userId: 0, name: 'SEMINAR.STUDENT_NAME_REJECTED', description: '', value: 'Name rejected, try again' },
      { userId: 0, name: 'SEMINAR.WELCOME', description: '', value: 'Hello teacher {teacherName}' },
      { userId: 0, name: 'SEMINAR.KLASS_CONFIRMED', description: '', value: 'Confirmed klass {klassName}' },
      { userId: 0, name: 'SEMINAR.TEACHER_CODE_PROMPT', description: '', value: 'Enter teacher code' },
      { userId: 0, name: 'SEMINAR.INVALID_TEACHER_CODE', description: '', value: 'Invalid teacher code, try again' },
      { userId: 0, name: 'SEMINAR.DUPLICATE_LESSON_PROMPT', description: '', value: 'Lesson already reported. Press 1 to add another lesson, 2 to delete the previous' },
      { userId: 0, name: 'SEMINAR.DUPLICATE_LESSON_DELETED', description: '', value: 'Previous report deleted' },
      { userId: 0, name: 'SEMINAR.LESSON_PROMPT', description: '', value: 'Enter lesson number' },
      { userId: 0, name: 'SEMINAR.INVALID_LESSON', description: '', value: 'Invalid lesson, try again' },
    ];
    const allTexts = [...baseTexts, ...seminarTexts];

    const TEACHER_CODE_PROMPT = /enter teacher code/i;
    const DUPLICATE_LESSON_PROMPT = /already reported.*1.*2/i;
    const DUPLICATE_LESSON_DELETED = /previous report deleted/i;

    const teacher = { id: 1, userId: 1, tz: '900000001', name: 'Teacher One', number: '1' };
    const roster = () => [
      { id: 101, userId: 1, tz: '300000001', name: 'Student A', studentNumber: '11' },
      { id: 102, userId: 1, tz: '300000002', name: 'Student B', studentNumber: '12' },
      { id: 103, userId: 1, tz: '300000003', name: 'Student C', studentNumber: '13' },
    ];
    const studentKlasses = (klassReferenceId: number, year: number) => [
      { id: 501, userId: 1, studentReferenceId: 101, klassReferenceId, year },
      { id: 502, userId: 1, studentReferenceId: 102, klassReferenceId, year },
      { id: 503, userId: 1, studentReferenceId: 103, klassReferenceId, year },
    ];

    // Shared teacher-call setup: seeds the teacher (identified by keyed-in code, not caller
    // phone) + seminar text set.
    function teacherSetup(
      name: string,
      opts: { permissions?: Record<string, boolean>; teachers?: any[]; extraSeeds?: Record<string, any[]> } = {},
    ): YemotScenarioBuilder {
      const { permissions = { seminarAttendanceYemot: true }, teachers = [teacher], extraSeeds = {} } = opts;
      return baseSetup(name, { user: { ...baseUser, permissions }, teachers, texts: allTexts, extraSeeds });
    }

    // teacherSetup + a Klass + full student roster — the common seminar-call opening. Pass a
    // `phone` on the klass fixture to have it auto-resolve from the (fixed) mock caller number
    // '0501234567'; omit it to exercise the manual-klass-entry fallback.
    function seminarBuilder(
      name: string,
      klass: { id: number; year: number },
      permissions: Record<string, boolean> = { seminarAttendanceYemot: true },
    ): YemotScenarioBuilder {
      return teacherSetup(name, {
        permissions,
        extraSeeds: {
          Klass: [klass],
          Student: roster(),
          StudentKlass: studentKlasses(klass.id, klass.year),
          Lesson: [{ id: 800, userId: 1, key: 5, name: 'Lesson Five', year: klass.year }],
        },
      });
    }

    function entersTeacherCode(builder: YemotScenarioBuilder, code: string): YemotScenarioBuilder {
      return ask(builder, TEACHER_CODE_PROMPT, code);
    }

    // Manual klass entry (klass phone unrecognized/absent), then teacher code, ending with the
    // system's welcome — the common opening for a call that doesn't auto-resolve by phone.
    function startsSeminarCall(builder: YemotScenarioBuilder, klassKey: string, teacherCode: string): YemotScenarioBuilder {
      return welcomesTeacher(entersTeacherCode(entersKlass(builder, klassKey), teacherCode));
    }

    it('happy path with lessonSignature permission — creates a ReportGroup/Session and AttReport rows', async () => {
      jest.setSystemTime(israelTimeAt(7, 0));
      const year = getCurrentHebrewYear();
      const klass = { id: 200, userId: 1, key: 7, name: 'Klass Seven', year };

      const builder = seminarBuilder('Seminar happy path with report group', klass, {
        seminarAttendanceYemot: true,
        lessonSignature: true,
      })
        .seed('AttReport', [])
        .seed('ReportGroup', [])
        .seed('ReportGroupSession', []);
      startsSeminarCall(builder, '7', '1');
      entersLesson(builder, '5');
      confirmsStudentName(builder, '11', true);
      finishAbsentStudentEntry(builder);
      const scenario = builder.systemHangsUp(/success/i).build();

      const result = await runner.run(scenario);
      expect(result.passed).toBe(true);
      expect(result.hungup).toBe(true);

      expect(result.saved['AttReport']).toHaveLength(3);
      expect(result.saved['ReportGroup']).toHaveLength(1);
      expect(result.saved['ReportGroupSession']).toHaveLength(1);

      const session = result.saved['ReportGroupSession'][0];
      expect(session.startTime).toBeTruthy();

      const byStudent = Object.fromEntries(
        result.saved['AttReport'].map((r: any) => [r.studentReferenceId, r]),
      );
      expect(byStudent[101].absCount).toBe(1);
      expect(byStudent[102].absCount).toBe(0);
      expect(byStudent[103].absCount).toBe(0);
      for (const report of result.saved['AttReport']) {
        expect(report.reportGroupSessionId).toBe(session.id);
        expect(report.howManyLessons).toBe(1);
      }
    });

    it('happy path without lessonSignature permission — saves AttReport rows without a report group', async () => {
      jest.setSystemTime(israelTimeAt(7, 0));
      const year = getCurrentHebrewYear();
      const klass = { id: 210, userId: 1, key: 8, name: 'Klass Eight', year };

      const builder = seminarBuilder('Seminar happy path without report group', klass)
        .seed('AttReport', [])
        .seed('ReportGroup', [])
        .seed('ReportGroupSession', []);
      startsSeminarCall(builder, '8', '1');
      entersLesson(builder, '5');
      confirmsStudentName(builder, '11', true);
      finishAbsentStudentEntry(builder);
      const scenario = builder.systemHangsUp(/success/i).build();

      const result = await runner.run(scenario);
      expect(result.passed).toBe(true);
      expect(result.hungup).toBe(true);

      expect(result.saved['AttReport']).toHaveLength(3);
      expect(result.saved['ReportGroup']).toHaveLength(0);
      expect(result.saved['ReportGroupSession']).toHaveLength(0);
      for (const report of result.saved['AttReport']) {
        expect(report.reportGroupSessionId).toBeFalsy();
      }
    });

    it('klass phone recognized — resolves klass automatically, skips manual klass prompt', async () => {
      jest.setSystemTime(israelTimeAt(7, 0));
      const year = getCurrentHebrewYear();
      const klass = { id: 280, userId: 1, key: 16, name: 'Klass Sixteen', year, phone: '0501234567' };

      const builder = seminarBuilder('Seminar klass phone recognized', klass).seed('AttReport', []);
      builder.systemSends(/confirmed klass/i);
      entersTeacherCode(builder, '1');
      welcomesTeacher(builder);
      entersLesson(builder, '5');
      finishAbsentStudentEntry(builder);
      const scenario = builder.systemHangsUp(/success/i).build();

      const result = await runner.run(scenario);
      expect(result.passed).toBe(true);
      expect(result.hungup).toBe(true);
      expect(result.saved['AttReport']).toHaveLength(3);
    });

    it('star during teacher code — switches to manual klass selection', async () => {
      jest.setSystemTime(israelTimeAt(7, 0));
      const year = getCurrentHebrewYear();
      const phoneKlass = { id: 281, userId: 1, key: 17, name: 'Klass Seventeen', year, phone: '0501234567' };
      const manualKlass = { id: 282, userId: 1, key: 18, name: 'Klass Eighteen', year };

      const builder = teacherSetup('Seminar star escape to manual klass', {
        extraSeeds: {
          Klass: [phoneKlass, manualKlass],
          Student: roster(),
          StudentKlass: studentKlasses(282, year),
          Lesson: [{ id: 800, userId: 1, key: 5, name: 'Lesson Five', year }],
        },
      }).seed('AttReport', []);
      builder.systemSends(/confirmed klass/i);
      ask(builder, TEACHER_CODE_PROMPT, '*');
      entersKlass(builder, '18');
      entersTeacherCode(builder, '1');
      welcomesTeacher(builder);
      entersLesson(builder, '5');
      finishAbsentStudentEntry(builder);
      const scenario = builder.systemHangsUp(/success/i).build();

      const result = await runner.run(scenario);
      expect(result.passed).toBe(true);
      expect(result.hungup).toBe(true);
      expect(result.saved['AttReport']).toHaveLength(3);
    });

    it('inactive student — excluded from the roster, gets no AttReport row', async () => {
      jest.setSystemTime(israelTimeAt(7, 0));
      const year = getCurrentHebrewYear();
      const klass = { id: 284, userId: 1, key: 20, name: 'Klass Twenty', year };

      const builder = teacherSetup('Seminar skips inactive student', {
        extraSeeds: {
          Klass: [klass],
          Student: roster().map((s) => (s.id === 103 ? { ...s, isActive: false } : s)),
          StudentKlass: studentKlasses(klass.id, year),
          Lesson: [{ id: 800, userId: 1, key: 5, name: 'Lesson Five', year }],
        },
      }).seed('AttReport', []);
      startsSeminarCall(builder, '20', '1');
      entersLesson(builder, '5');
      finishAbsentStudentEntry(builder);
      const scenario = builder.systemHangsUp(/success/i).build();

      const result = await runner.run(scenario);
      expect(result.passed).toBe(true);
      expect(result.saved['AttReport'].map((r: any) => r.studentReferenceId).sort()).toEqual([101, 102]);
    });

    it('invalid teacher code — error message then retry with valid code', async () => {
      jest.setSystemTime(israelTimeAt(7, 0));
      const year = getCurrentHebrewYear();
      const klass = { id: 283, userId: 1, key: 19, name: 'Klass Nineteen', year };

      const builder = seminarBuilder('Seminar invalid teacher code retry', klass).seed('AttReport', []);
      entersKlass(builder, '19');
      askThenReject(builder, TEACHER_CODE_PROMPT, '99', /invalid teacher code/i);
      entersTeacherCode(builder, '1');
      welcomesTeacher(builder);
      entersLesson(builder, '5');
      finishAbsentStudentEntry(builder);
      const scenario = builder.systemHangsUp(/success/i).build();

      const result = await runner.run(scenario);
      expect(result.passed).toBe(true);
    });

    it('invalid klass number — error message then retry with valid klass', async () => {
      jest.setSystemTime(israelTimeAt(7, 0));
      const year = getCurrentHebrewYear();
      const klass = { id: 220, userId: 1, key: 9, name: 'Klass Nine', year };

      const builder = seminarBuilder('Seminar invalid klass retry', klass);
      askThenReject(builder, KLASS_PROMPT, '99', /invalid klass/i);
      entersKlass(builder, '9');
      entersTeacherCode(builder, '1');
      welcomesTeacher(builder);
      entersLesson(builder, '5');
      finishAbsentStudentEntry(builder);
      const scenario = builder.systemHangsUp(/success/i).build();

      const result = await runner.run(scenario);
      expect(result.passed).toBe(true);
    });

    it('invalid student number — error message then retry with valid student number', async () => {
      jest.setSystemTime(israelTimeAt(7, 0));
      const year = getCurrentHebrewYear();
      const klass = { id: 230, userId: 1, key: 10, name: 'Klass Ten', year };

      const builder = seminarBuilder('Seminar invalid student number retry', klass);
      startsSeminarCall(builder, '10', '1');
      entersLesson(builder, '5');
      askThenReject(builder, ABSENT_STUDENT_PROMPT, '999', /invalid student number/i);
      confirmsStudentName(builder, '11', true);
      finishAbsentStudentEntry(builder);
      const scenario = builder.systemHangsUp(/success/i).build();

      const result = await runner.run(scenario);
      expect(result.passed).toBe(true);
    });

    it('name confirmation rejected — retries the student number prompt', async () => {
      jest.setSystemTime(israelTimeAt(7, 0));
      const year = getCurrentHebrewYear();
      const klass = { id: 235, userId: 1, key: 15, name: 'Klass Fifteen', year };

      const builder = seminarBuilder('Seminar name confirmation rejected', klass).seed('AttReport', []);
      startsSeminarCall(builder, '15', '1');
      entersLesson(builder, '5');
      confirmsStudentName(builder, '11', false);
      confirmsStudentName(builder, '12', true);
      finishAbsentStudentEntry(builder);
      const scenario = builder.systemHangsUp(/success/i).build();

      const result = await runner.run(scenario);
      expect(result.passed).toBe(true);
      expect(result.hungup).toBe(true);

      const byStudent = Object.fromEntries(result.saved['AttReport'].map((r: any) => [r.studentReferenceId, r]));
      expect(byStudent[101].absCount).toBe(0);
      expect(byStudent[102].absCount).toBe(1);
    });

    it('allows reporting again for the same klass on the same day', async () => {
      jest.setSystemTime(israelTimeAt(7, 0));
      const year = getCurrentHebrewYear();
      const klass = { id: 240, userId: 1, key: 11, name: 'Klass Eleven', year };
      const today = new Date();
      today.setHours(0, 0, 0, 0);

      const builder = seminarBuilder('Seminar repeated report for klass', klass)
        .seed('AttReport', [
          { id: 900, userId: 1, studentReferenceId: 101, klassReferenceId: 240, reportDate: today, absCount: 0 },
        ]);
      startsSeminarCall(builder, '11', '1');
      entersLesson(builder, '5');
      finishAbsentStudentEntry(builder);
      const scenario = builder.systemHangsUp(/success/i).build();

      const result = await runner.run(scenario);
      expect(result.passed).toBe(true);
      expect(result.hungup).toBe(true);
      expect(result.saved['AttReport']).toHaveLength(3);
    });

    it('schedule matches teacher and resolved klass — sets lessonReferenceId', async () => {
      jest.setSystemTime(israelTimeAt(7, 0));
      const year = getCurrentHebrewYear();
      const klass = { id: 260, userId: 1, key: 13, name: 'Klass Thirteen', year };
      const today = new Date();
      today.setHours(0, 0, 0, 0);

      const builder = seminarBuilder('Seminar schedule match sets lessonReferenceId', klass)
        .seed('LessonSchedule', [
          {
            userId: 1,
            year,
            teacherReferenceId: teacher.id,
            klassReferenceId: 260,
            lessonReferenceId: 700,
            scheduleDate: today,
            startTime: '07:00',
          },
        ])
        .seed('AttReport', []);
      startsSeminarCall(builder, '13', '1');
      finishAbsentStudentEntry(builder);
      const scenario = builder.systemHangsUp(/success/i).build();

      const result = await runner.run(scenario);
      expect(result.passed).toBe(true);
      expect(result.hungup).toBe(true);

      expect(result.saved['AttReport']).toHaveLength(3);
      for (const report of result.saved['AttReport']) {
        expect(report.klassReferenceId).toBe(260);
        expect(report.lessonReferenceId).toBe(700);
      }
    });

    it('duplicate lesson exists — answering 1 keeps the previous report and saves new rows', async () => {
      jest.setSystemTime(israelTimeAt(7, 0));
      const year = getCurrentHebrewYear();
      const klass = { id: 285, userId: 1, key: 21, name: 'Klass Twenty One', year };
      const today = new Date();
      today.setHours(0, 0, 0, 0);

      const builder = seminarBuilder('Seminar duplicate lesson add', klass)
        .seed('LessonSchedule', [
          {
            userId: 1,
            year,
            teacherReferenceId: teacher.id,
            klassReferenceId: 285,
            lessonReferenceId: 700,
            scheduleDate: today,
            startTime: '07:00',
          },
        ])
        .seed('AttReport', [
          { id: 901, userId: 1, studentReferenceId: 101, klassReferenceId: 285, teacherReferenceId: 1, lessonReferenceId: 700, reportDate: today, absCount: 0 },
          { id: 902, userId: 1, studentReferenceId: 102, klassReferenceId: 285, teacherReferenceId: 1, lessonReferenceId: 700, reportDate: today, absCount: 0 },
          { id: 903, userId: 1, studentReferenceId: 103, klassReferenceId: 285, teacherReferenceId: 1, lessonReferenceId: 700, reportDate: today, absCount: 0 },
        ]);
      startsSeminarCall(builder, '21', '1');
      ask(builder, DUPLICATE_LESSON_PROMPT, '1');
      finishAbsentStudentEntry(builder);
      const scenario = builder.systemHangsUp(/success/i).build();

      const result = await runner.run(scenario);
      expect(result.passed).toBe(true);
      expect(result.hungup).toBe(true);

      expect(result.saved['AttReport']).toHaveLength(3);
      for (const report of result.saved['AttReport']) {
        expect(report.lessonReferenceId).toBe(700);
        expect(report.absCount).toBe(0);
      }
    });

    it('duplicate lesson exists — answering 2 deletes all prior rows for that lesson and saves fresh rows', async () => {
      jest.setSystemTime(israelTimeAt(7, 0));
      const year = getCurrentHebrewYear();
      const today = new Date();
      today.setHours(0, 0, 0, 0);

      const ds = await createRealDataSource();
      try {
        const repo = (entityName: string) => ds.getRepository(entityName);
        await repo('User').save({ ...baseUser, permissions: { seminarAttendanceYemot: true } });
        await repo('Text').save(allTexts);
        await repo('Teacher').save(teacher);
        await repo('Klass').save({ id: 286, userId: 1, key: 22, name: 'Klass Twenty Two', year });
        await repo('Student').save(roster());
        await repo('StudentKlass').save(studentKlasses(286, year));
        await repo('LessonSchedule').save([
          {
            userId: 1,
            year,
            teacherReferenceId: teacher.id,
            klassReferenceId: 286,
            lessonReferenceId: 700,
            scheduleDate: today,
            startTime: '07:00',
          },
        ]);
        await repo('ReportGroup').save([
          { id: 800, userId: 1, name: 'prior group', topic: 'prior', teacherReferenceId: teacher.id, klassReferenceId: 286, year },
          { id: 801, userId: 1, name: 'fully deleted group', topic: 'prior', teacherReferenceId: teacher.id, klassReferenceId: 286, year },
        ]);
        await repo('ReportGroupSession').save([
          { id: 900, userId: 1, reportGroupId: 800, sessionDate: today, startTime: '07:30' },
          { id: 901, userId: 1, reportGroupId: 800, sessionDate: today, startTime: '08:00' },
          { id: 902, userId: 1, reportGroupId: 801, sessionDate: today, startTime: '08:30' },
        ]);
        await repo('AttReport').save([
          { id: 910, userId: 1, studentReferenceId: 101, klassReferenceId: 286, teacherReferenceId: 1, lessonReferenceId: 700, reportDate: today, absCount: 1, reportGroupSessionId: 900 },
          { id: 911, userId: 1, studentReferenceId: 102, klassReferenceId: 286, teacherReferenceId: 1, lessonReferenceId: 700, reportDate: today, absCount: 0, reportGroupSessionId: 900 },
          { id: 912, userId: 1, studentReferenceId: 103, klassReferenceId: 286, teacherReferenceId: 1, lessonReferenceId: 700, reportDate: today, absCount: 0, reportGroupSessionId: 900 },
          { id: 913, userId: 1, studentReferenceId: 102, klassReferenceId: 286, teacherReferenceId: 1, lessonReferenceId: 701, reportDate: today, absCount: 0, reportGroupSessionId: 901 },
          { id: 914, userId: 1, studentReferenceId: 101, klassReferenceId: 286, teacherReferenceId: 1, lessonReferenceId: 700, reportDate: today, absCount: 0, reportGroupSessionId: 902 },
        ]);

        const call = new MockCall({ ApiDID: '099999999', ApiPhone: '0501234567', ApiCallId: 'test-call-2' });
        call.setInputs(['22', '1', '2', '0']);
        const tracker = {
          logConversationStep: jest.fn().mockResolvedValue(undefined),
          initializeCall: jest.fn().mockResolvedValue(undefined),
          finalizeCall: jest.fn().mockResolvedValue(undefined),
          markCallError: jest.fn().mockResolvedValue(undefined),
        };
        const handler = new YemotHandlerService(ds as any, call as any, tracker as any);
        await handler.processCall().catch((e) => {
          if (!(e instanceof MockExitError)) throw e;
        });

        expect(call.getMessages().flat().map((m) => m.data)).toEqual(
          expect.arrayContaining([expect.stringMatching(DUPLICATE_LESSON_DELETED)]),
        );

        // Prior rows for the lesson (910-912, 914 — every row matching user+klass+teacher+
        // lesson+date, regardless of student) are gone; only the fresh report plus the
        // unrelated row for lesson 701 remain.
        const reports = await repo('AttReport').find();
        expect(reports).toHaveLength(4);
        const freshRows = reports.filter((r: any) => r.lessonReferenceId === 700);
        expect(freshRows.map((r: any) => r.studentReferenceId).sort()).toEqual([101, 102, 103]);
        for (const report of freshRows) {
          expect(report.absCount).toBe(0);
          expect(report.reportGroupSessionId).toBeFalsy();
        }
        expect(reports.some((r: any) => r.id === 913)).toBe(true);

        // Report groups/sessions are left untouched — deleting a duplicate report only
        // removes AttReport rows, it never cascades into ReportGroup/ReportGroupSession.
        const sessions = await repo('ReportGroupSession').find();
        expect(sessions.map((s: any) => s.id).sort()).toEqual([900, 901, 902]);
        const groups = await repo('ReportGroup').find();
        expect(groups.map((g: any) => g.id).sort()).toEqual([800, 801]);
      } finally {
        await ds.destroy();
      }
    });

    it('schedule matches teacher but not the resolved klass — asks for lesson number', async () => {
      jest.setSystemTime(israelTimeAt(7, 0));
      const year = getCurrentHebrewYear();
      const klass = { id: 284, userId: 1, key: 20, name: 'Klass Twenty', year };
      const today = new Date();
      today.setHours(0, 0, 0, 0);

      const builder = seminarBuilder('Seminar schedule for different klass', klass)
        .seed('LessonSchedule', [
          {
            userId: 1,
            year,
            teacherReferenceId: teacher.id,
            klassReferenceId: 9999,
            lessonReferenceId: 701,
            scheduleDate: today,
            startTime: '07:00',
          },
        ])
        .seed('AttReport', []);
      startsSeminarCall(builder, '20', '1');
      entersLesson(builder, '5');
      finishAbsentStudentEntry(builder);
      const scenario = builder.systemHangsUp(/success/i).build();

      const result = await runner.run(scenario);
      expect(result.passed).toBe(true);
      expect(result.hungup).toBe(true);

      expect(result.saved['AttReport']).toHaveLength(3);
      for (const report of result.saved['AttReport']) {
        expect(report.lessonReferenceId).toBe(800);
      }
    });

    it('no schedule for teacher today — asks for lesson number and sets lessonReferenceId', async () => {
      jest.setSystemTime(israelTimeAt(7, 0));
      const year = getCurrentHebrewYear();
      const klass = { id: 270, userId: 1, key: 14, name: 'Klass Fourteen', year };

      const builder = seminarBuilder('Seminar no schedule', klass).seed('AttReport', []);
      startsSeminarCall(builder, '14', '1');
      entersLesson(builder, '5');
      finishAbsentStudentEntry(builder);
      const scenario = builder.systemHangsUp(/success/i).build();

      const result = await runner.run(scenario);
      expect(result.passed).toBe(true);
      expect(result.hungup).toBe(true);

      expect(result.saved['AttReport']).toHaveLength(3);
      for (const report of result.saved['AttReport']) {
        expect(report.lessonReferenceId).toBe(800);
      }
    });

    it('invalid lesson number — error message then retry with valid lesson', async () => {
      jest.setSystemTime(israelTimeAt(7, 0));
      const year = getCurrentHebrewYear();
      const klass = { id: 287, userId: 1, key: 23, name: 'Klass Twenty Three', year };

      const builder = seminarBuilder('Seminar invalid lesson retry', klass).seed('AttReport', []);
      startsSeminarCall(builder, '23', '1');
      askThenReject(builder, LESSON_PROMPT, '99', /invalid lesson/i);
      askThenReject(builder, LESSON_PROMPT, '*', /invalid lesson/i);
      entersLesson(builder, '5');
      finishAbsentStudentEntry(builder);
      const scenario = builder.systemHangsUp(/success/i).build();

      const result = await runner.run(scenario);
      expect(result.passed).toBe(true);
      for (const report of result.saved['AttReport']) {
        expect(report.lessonReferenceId).toBe(800);
      }
    });

    it('no lessons for current year — skips lesson prompt, saves without lessonReferenceId', async () => {
      jest.setSystemTime(israelTimeAt(7, 0));
      const year = getCurrentHebrewYear();
      const klass = { id: 289, userId: 1, key: 25, name: 'Klass Twenty Five', year };

      const builder = teacherSetup('Seminar no lessons configured', {
        extraSeeds: { Klass: [klass], Student: roster(), StudentKlass: studentKlasses(289, year) },
      }).seed('AttReport', []);
      startsSeminarCall(builder, '25', '1');
      finishAbsentStudentEntry(builder);
      const scenario = builder.systemHangsUp(/success/i).build();

      const result = await runner.run(scenario);
      expect(result.passed).toBe(true);
      expect(result.saved['AttReport']).toHaveLength(3);
      for (const report of result.saved['AttReport']) {
        expect(report.lessonReferenceId).toBeFalsy();
      }
    });

    it('typed lesson already reported — asks duplicate question, answering 1 adds another lesson', async () => {
      jest.setSystemTime(israelTimeAt(7, 0));
      const year = getCurrentHebrewYear();
      const klass = { id: 288, userId: 1, key: 24, name: 'Klass Twenty Four', year };
      const today = new Date();
      today.setHours(0, 0, 0, 0);

      const builder = seminarBuilder('Seminar typed lesson duplicate', klass).seed('AttReport', [
        { id: 920, userId: 1, studentReferenceId: 101, klassReferenceId: 288, teacherReferenceId: 1, lessonReferenceId: 800, reportDate: today, absCount: 1 },
      ]);
      startsSeminarCall(builder, '24', '1');
      entersLesson(builder, '5');
      ask(builder, DUPLICATE_LESSON_PROMPT, '1');
      finishAbsentStudentEntry(builder);
      const scenario = builder.systemHangsUp(/success/i).build();

      const result = await runner.run(scenario);
      expect(result.passed).toBe(true);
      expect(result.saved['AttReport']).toHaveLength(3);
      for (const report of result.saved['AttReport']) {
        expect(report.lessonReferenceId).toBe(800);
        expect(report.absCount).toBe(0);
      }
    });

    it('no students in klass — hangup with SEMINAR.NO_STUDENTS_IN_KLASS', async () => {
      jest.setSystemTime(israelTimeAt(7, 0));
      const year = getCurrentHebrewYear();
      const klass = { id: 250, userId: 1, key: 12, name: 'Klass Twelve', year };

      const builder = teacherSetup('Seminar no students in klass', {
        extraSeeds: { Klass: [klass], Lesson: [{ id: 800, userId: 1, key: 5, name: 'Lesson Five', year }] },
      });
      startsSeminarCall(builder, '12', '1');
      entersLesson(builder, '5');
      const scenario = builder.systemHangsUp(/no students/i).build();

      const result = await runner.run(scenario);
      expect(result.passed).toBe(true);
      expect(result.hungup).toBe(true);
    });
  });

  describe('manager report call', () => {
    const managerTexts = [
      { userId: 0, name: 'MANAGER.NO_SCHEDULE_TODAY', description: '', value: 'No teachers scheduled today' },
      {
        userId: 0,
        name: 'MANAGER.REPORT_STATUS_TODAY',
        description: '',
        value: 'Reported: {reportedList}. Not reported: {notReportedList}.',
      },
    ];
    const managerAllTexts = [...baseTexts, ...managerTexts];

    // Shared manager-call setup: manager User (identified by managerPhone) + two teachers.
    function managerSetup(
      name: string,
      opts: { managerPhone?: string; extraSeeds?: Record<string, any[]> } = {},
    ): YemotScenarioBuilder {
      const { managerPhone = '0501234567', extraSeeds = {} } = opts;
      return baseSetup(name, {
        user: { ...baseUser, permissions: { seminarAttendanceYemot: true }, additionalData: { managerPhone } },
        teachers: [
          { id: 1, userId: 1, tz: '900000001', name: 'Teacher A', phone: '0509999999' },
          { id: 2, userId: 1, tz: '900000002', name: 'Teacher B', phone: '0508888888' },
        ],
        texts: managerAllTexts,
        extraSeeds,
      });
    }

    it('reports which teachers reported today and which did not', async () => {
      jest.setSystemTime(israelTimeAt(10, 0));
      const year = getCurrentHebrewYear();
      const today = new Date();
      today.setHours(0, 0, 0, 0);

      const scenario = managerSetup('Manager report status', {
        extraSeeds: {
          LessonSchedule: [
            {
              userId: 1,
              year,
              teacherReferenceId: 1,
              klassReferenceId: 200,
              lessonReferenceId: 700,
              scheduleDate: today,
              startTime: '08:00',
            },
            {
              userId: 1,
              year,
              teacherReferenceId: 2,
              klassReferenceId: 201,
              lessonReferenceId: 701,
              scheduleDate: today,
              startTime: '09:00',
            },
          ],
          AttReport: [
            { id: 900, userId: 1, teacherReferenceId: 1, klassReferenceId: 200, reportDate: today, absCount: 0 },
          ],
        },
      })
        .systemHangsUp(/Teacher A[\s\S]*Teacher B/)
        .build();

      const result = await runner.run(scenario);
      expect(result.passed).toBe(true);
      expect(result.hungup).toBe(true);
    });

    it('no lesson schedules today — hangup with MANAGER.NO_SCHEDULE_TODAY', async () => {
      jest.setSystemTime(israelTimeAt(10, 0));

      const scenario = managerSetup('Manager no schedule today').systemHangsUp(/no teachers scheduled/i).build();

      const result = await runner.run(scenario);
      expect(result.passed).toBe(true);
      expect(result.hungup).toBe(true);
    });
  });
});

describe('YemotHandlerService — seminar caller hangs up mid-call', () => {
  it('logs the confirmed absent students it could not save, then rethrows the hangup', async () => {
    const students: Record<string, { id: number; name: string }> = { '513': { id: 21239, name: 'A' }, '814': { id: 21376, name: 'B' } };
    const dataSource = { getRepository: () => ({ findOneBy: async ({ studentNumber }) => students[studentNumber] ?? null }) };
    const call = { callId: 'call-1' };
    const handler: any = new YemotHandlerService(dataSource as any, call as any, {} as any);
    handler.user = { id: 1 };
    const inputs = ['513', '814'];
    handler.askForInputByKey = jest.fn(async () => {
      if (inputs.length) return inputs.shift();
      throw new HangupError(call as any);
    });
    handler.askConfirmation = jest.fn(async () => true);
    const warn = jest.spyOn(handler.logger, 'warn').mockImplementation(() => undefined);

    await expect(handler.collectAbsentStudentIds({ id: 7 }, { id: 200 })).rejects.toBeInstanceOf(HangupError);

    expect(warn).toHaveBeenCalledWith(
      'Call call-1 hung up before finishing - not saved: klass 200, teacher 7, 2 confirmed absent student(s) [21239, 21376]',
    );
  });
});
