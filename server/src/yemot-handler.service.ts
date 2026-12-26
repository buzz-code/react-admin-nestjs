import { Injectable } from '@nestjs/common';
import { BaseYemotHandlerService } from '@shared/utils/yemot/v2/yemot-router.service';
import { hasPermission } from '@shared/utils/permissionsUtil';
import { getCurrentHebrewYear } from '@shared/utils/entity/year.util';
import { Student } from './db/entities/Student.entity';
import { Transportation } from './db/entities/Transportation.entity';
import { KnownAbsence } from './db/entities/KnownAbsence.entity';
import { StudentKlass } from './db/entities/StudentKlass.entity';
import { Teacher } from './db/entities/Teacher.entity';
import { Klass } from './db/entities/Klass.entity';
import { KlassTypeEnum } from './db/entities/KlassType.entity';
import { AttReport } from './db/entities/AttReport.entity';
import { ReportGroup } from './db/entities/ReportGroup.entity';
import { ReportGroupSession } from './db/entities/ReportGroupSession.entity';
import { LessonSchedule } from './db/entities/LessonSchedule.entity';
import { Lesson } from './db/entities/Lesson.entity';
import { Between, In } from 'typeorm';
import { HangupError } from 'yemot-router2';

const SCHEDULE_MATCH_TOLERANCE_MINUTES = 90;
/**
 * Yemot Handler Service for processing incoming Yemot calls.
 * Hangs up with a maintenance message when configured; otherwise routes to the
 * manager report status, seminar attendance, or transportation report flow.
 */

@Injectable()
export class YemotHandlerService extends BaseYemotHandlerService {
  // Stateless replay (see shared yemot-replay.ts) is off for now: calls are kept in
  // memory between Yemot requests (single server node). The flow stays replay-safe -
  // time-based branches read callStartedAt and DB writes only follow the last prompt -
  // so it can be turned back on with `static stateless = true`.
  static stateless = false;

  override async processCall(): Promise<void> {
    await this.getUserByDidPhone();
    this.logger.log(`Processing call with ID: ${this.call.callId} from phone: ${this.call.phone}`);

    if (this.user?.additionalData?.maintainanceMessage) {
      return this.hangupWithMessage(this.user.additionalData.maintainanceMessage);
    }

    if (hasPermission(this.user, 'seminarAttendanceYemot')) {
      if (this.isManagerCall()) {
        await this.processManagerReportCall();
      } else {
        await this.processSeminarAttendanceCall();
      }
    } else {
      await this.processTransportationCall();
    }
  }

  private isManagerCall(): boolean {
    const managerPhone = this.user.additionalData?.managerPhone;
    return Boolean(managerPhone) && managerPhone === this.call.phone;
  }

  private async processManagerReportCall(): Promise<void> {
    const todayDateOnly = this.getIsraelDateString(this.callStartedAt);

    const schedules = await this.dataSource.getRepository(LessonSchedule).find({
      where: { userId: this.user.id, scheduleDate: todayDateOnly as unknown as Date },
    });
    if (schedules.length === 0) {
      await this.hangupWithMessageByKey('MANAGER.NO_SCHEDULE_TODAY');
      return;
    }

    const teacherIds = [...new Set(schedules.map((schedule) => schedule.teacherReferenceId))];
    const teachers = await this.dataSource.getRepository(Teacher).findBy({ userId: this.user.id, id: In(teacherIds) });

    const reportedRows = await this.dataSource
      .getRepository(AttReport)
      .createQueryBuilder('att_report')
      .select('DISTINCT att_report.teacherReferenceId', 'teacherReferenceId')
      .where('att_report.userId = :userId', { userId: this.user.id })
      .andWhere('att_report.reportDate = :reportDate', { reportDate: todayDateOnly })
      .andWhere('att_report.teacherReferenceId IN (:...teacherIds)', { teacherIds })
      .getRawMany<{ teacherReferenceId: number }>();
    const reportedTeacherIds = new Set(reportedRows.map((row) => row.teacherReferenceId));

    const reportedNames = teachers.filter((teacher) => reportedTeacherIds.has(teacher.id)).map((teacher) => teacher.name);
    const notReportedNames = teachers.filter((teacher) => !reportedTeacherIds.has(teacher.id)).map((teacher) => teacher.name);

    await this.hangupWithMessageByKey('MANAGER.REPORT_STATUS_TODAY', {
      reportedList: reportedNames.length ? reportedNames.join(', ') : 'אין',
      notReportedList: notReportedNames.length ? notReportedNames.join(', ') : 'כולן',
    });
  }

  private async processTransportationCall(): Promise<void> {
    if (await this.isPastReportingDeadline()) {
      await this.hangupWithMessageByKey('SYSTEM.CLOSED');
      return;
    }
    if (this.isNoTransportDay()) {
      await this.hangupWithMessageByKey('TRANSPORT.NO_REPORT_TODAY');
      return;
    }
    const student = await this.getStudentByInput();
    if (!student) return;
    const alreadyReported = await this.hasReportedToday(student.id);
    if (alreadyReported) {
      await this.hangupWithMessageByKey('STUDENT.ALREADY_REPORTED');
      return;
    }
    const transportation = await this.getTransportByInput();
    if (!transportation) return;
    const isValid = await this.isDepartureTimeValid(transportation);
    if (isValid) {
      await this.createAbsenceRecord(student, transportation);
      await this.hangupWithMessageByKey('SYSTEM.REPORT_SUCCESS');
    } else {
      await this.hangupWithMessageByKey('SYSTEM.LATE_DEPARTURE');
    }
  }

  private async processSeminarAttendanceCall(): Promise<void> {
    let klass = await this.getKlassByPhone();
    let teacher: Teacher = null;
    while (!teacher) {
      if (!klass) {
        klass = await this.getKlassByInput();
      }
      await this.sendMessageByKey('SEMINAR.KLASS_CONFIRMED', { klassName: klass.name });
      const result = await this.getTeacherOrEscape(klass);
      if (result === 'ESCAPE') {
        klass = null;
        continue;
      }
      teacher = result;
    }
    await this.sendMessageByKey('SEMINAR.WELCOME', { teacherName: teacher.name });

    const schedule = await this.getScheduleForTeacherNow(teacher);
    const scheduledLessonId = schedule?.klassReferenceId === klass.id ? schedule.lessonReferenceId : undefined;
    const lessonReferenceId = scheduledLessonId ?? (await this.getLessonByInput())?.id;

    const shouldDeletePreviousLesson = lessonReferenceId
      ? await this.askDuplicateLessonChoice(teacher, klass, lessonReferenceId)
      : false;

    const roster = await this.getKlassRoster(klass.id);
    if (roster.length === 0) {
      await this.hangupWithMessageByKey('SEMINAR.NO_STUDENTS_IN_KLASS');
      return;
    }

    const absentStudentReferenceIds = await this.collectAbsentStudentIds(teacher, klass);
    await this.saveSeminarAttendance(teacher, klass, roster, absentStudentReferenceIds, lessonReferenceId, shouldDeletePreviousLesson);
    if (shouldDeletePreviousLesson) {
      await this.sendMessageByKey('SEMINAR.DUPLICATE_LESSON_DELETED');
    }
    await this.hangupWithMessageByKey('SYSTEM.REPORT_SUCCESS');
  }

  private async askDuplicateLessonChoice(teacher: Teacher, klass: Klass, lessonReferenceId: number): Promise<boolean> {
    const reportDate = this.getIsraelDateString(this.callStartedAt) as unknown as Date;
    const existing = await this.dataSource.getRepository(AttReport).findOneBy({
      userId: this.user.id,
      klassReferenceId: klass.id,
      teacherReferenceId: teacher.id,
      lessonReferenceId,
      reportDate,
    });
    if (!existing) return false;

    const choice = await this.askForInputByKey('SEMINAR.DUPLICATE_LESSON_PROMPT', undefined, {
      min_digits: 1,
      max_digits: 1,
      digits_allowed: ['1', '2'],
    });
    return choice === '2';
  }

  private async getScheduleForTeacherNow(teacher: Teacher): Promise<LessonSchedule | null> {
    const todayDateOnly = this.getIsraelDateString(this.callStartedAt);
    const schedules = await this.dataSource.getRepository(LessonSchedule).find({
      where: {
        userId: this.user.id,
        teacherReferenceId: teacher.id,
        scheduleDate: todayDateOnly as unknown as Date,
      },
    });
    if (schedules.length === 0) return null;

    const nowMinutes = this.getIsraelMinutesSinceMidnight(this.callStartedAt);
    let closest: LessonSchedule | null = null;
    let closestDiff = Infinity;
    for (const schedule of schedules) {
      if (!schedule.startTime) continue;
      const diff = Math.abs(this.timeStringToMinutes(schedule.startTime) - nowMinutes);
      if (diff < closestDiff) {
        closestDiff = diff;
        closest = schedule;
      }
    }
    return closestDiff <= SCHEDULE_MATCH_TOLERANCE_MINUTES ? closest : null;
  }

  private getIsraelMinutesSinceMidnight(date: Date): number {
    const timeString = date.toLocaleTimeString('en-GB', { timeZone: 'Asia/Jerusalem', hour12: false });
    return this.timeStringToMinutes(timeString);
  }

  private timeStringToMinutes(time: string): number {
    const [hours, minutes] = time.split(':').map(Number);
    return hours * 60 + minutes;
  }

  private async getKlassByPhone(): Promise<Klass> {
    return this.dataSource.getRepository(Klass).findOneBy({
      userId: this.user.id,
      phone: this.call.phone,
      year: getCurrentHebrewYear(),
    });
  }

  private async getTeacherOrEscape(klass: Klass): Promise<Teacher | 'ESCAPE'> {
    while (true) {
      const input = await this.askForInputByKey('SEMINAR.TEACHER_CODE_PROMPT', { klassName: klass.name });
      if (input === '*') return 'ESCAPE';
      const teacher = await this.dataSource.getRepository(Teacher).findOneBy({ userId: this.user.id, number: input });
      if (teacher) return teacher;
      await this.sendMessageByKey('SEMINAR.INVALID_TEACHER_CODE');
    }
  }

  private async getKlassByInput(): Promise<Klass> {
    let klass: Klass = null;
    while (!klass) {
      const key = await this.askForInputByKey('SEMINAR.KLASS_PROMPT');
      klass = await this.dataSource.getRepository(Klass).findOneBy({
        userId: this.user.id,
        key: Number(key),
        year: getCurrentHebrewYear(),
      });
      if (!klass) {
        await this.sendMessageByKey('SEMINAR.INVALID_KLASS');
      }
    }
    return klass;
  }

  private async getLessonByInput(): Promise<Lesson | null> {
    const lessonRepo = this.dataSource.getRepository(Lesson);
    const lessonCount = await lessonRepo.countBy({ userId: this.user.id, year: getCurrentHebrewYear() });
    if (lessonCount === 0) return null;

    let lesson: Lesson = null;
    while (!lesson) {
      const key = await this.askForInputByKey('SEMINAR.LESSON_PROMPT');
      lesson = /^\d+$/.test(key)
        ? await lessonRepo.findOneBy({ userId: this.user.id, key: Number(key), year: getCurrentHebrewYear() })
        : null;
      if (!lesson) {
        await this.sendMessageByKey('SEMINAR.INVALID_LESSON');
      }
    }
    return lesson;
  }

  private getIsraelDateString(date: Date): string {
    return date.toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
  }

  private async getKlassRoster(klassReferenceId: number): Promise<StudentKlass[]> {
    return this.dataSource.getRepository(StudentKlass).find({
      where: {
        userId: this.user.id,
        klassReferenceId,
        year: getCurrentHebrewYear(),
        student: { isActive: true },
      },
    });
  }

  private async collectAbsentStudentIds(teacher: Teacher, klass: Klass): Promise<Set<number>> {
    const absentStudentReferenceIds = new Set<number>();
    try {
      let input = await this.askForInputByKey('SEMINAR.ABSENT_STUDENT_PROMPT');
      while (input !== '0') {
        const student = await this.dataSource.getRepository(Student).findOneBy({
          userId: this.user.id,
          studentNumber: input,
        });
        if (!student) {
          await this.sendMessageByKey('SEMINAR.INVALID_STUDENT_NUM');
        } else {
          const nameConfirmed = await this.askConfirmation('SEMINAR.CONFIRM_STUDENT_NAME', { studentName: student.name });
          if (nameConfirmed) {
            absentStudentReferenceIds.add(student.id);
          } else {
            await this.sendMessageByKey('SEMINAR.STUDENT_NAME_REJECTED');
          }
        }
        input = await this.askForInputByKey('SEMINAR.ABSENT_STUDENT_PROMPT');
      }
    } catch (e) {
      // Nothing is saved when the caller hangs up before finishing; log what was already
      // confirmed so the lost report can be traced. warn, not log: info logs are muted
      // while a stateless call replays its earlier steps.
      if (e instanceof HangupError) {
        this.logger.warn(
          `Call ${this.call.callId} hung up before finishing - not saved: klass ${klass.id}, teacher ${teacher.id}, ` +
          `${absentStudentReferenceIds.size} confirmed absent student(s) [${[...absentStudentReferenceIds].join(', ')}]`,
        );
      }
      throw e;
    }
    return absentStudentReferenceIds;
  }

  private async saveSeminarAttendance(
    teacher: Teacher,
    klass: Klass,
    roster: StudentKlass[],
    absentStudentReferenceIds: Set<number>,
    lessonReferenceId?: number,
    shouldDeletePreviousLesson?: boolean,
  ): Promise<void> {
    const now = this.callStartedAt;
    const reportDate = this.getIsraelDateString(now) as unknown as Date;
    const callTime = now.toLocaleTimeString('en-GB', { timeZone: 'Asia/Jerusalem', hour12: false });

    await this.dataSource.transaction(async (manager) => {
      const attReportRepo = manager.getRepository(AttReport);

      if (shouldDeletePreviousLesson) {
        await attReportRepo.delete({
          userId: this.user.id,
          klassReferenceId: klass.id,
          teacherReferenceId: teacher.id,
          lessonReferenceId,
          reportDate,
        });
      }

      let reportGroupSessionId: number | undefined;

      if (hasPermission(this.user, 'lessonSignature')) {
        const reportGroup = await manager.getRepository(ReportGroup).save({
          userId: this.user.id,
          name: `נוכחות סמינר - ${klass.name}`,
          topic: 'נוכחות סמינר',
          teacherReferenceId: teacher.id,
          klassReferenceId: klass.id,
          year: getCurrentHebrewYear(),
        });

        const reportGroupSession = await manager.getRepository(ReportGroupSession).save({
          userId: this.user.id,
          reportGroupId: reportGroup.id,
          sessionDate: reportDate,
          startTime: callTime,
        });

        reportGroupSessionId = reportGroupSession.id;
      }

      const rows = roster.map((studentKlass) =>
        attReportRepo.create({
          userId: this.user.id,
          studentReferenceId: studentKlass.studentReferenceId,
          teacherReferenceId: teacher.id,
          klassReferenceId: klass.id,
          lessonReferenceId,
          reportGroupSessionId,
          reportDate,
          howManyLessons: 1,
          absCount: absentStudentReferenceIds.has(studentKlass.studentReferenceId) ? 1 : 0,
        }),
      );
      await attReportRepo.save(rows);
    });
  }

  private isPastReportingDeadline(): boolean {
    const now = this.callStartedAt;
    const israelTime = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Jerusalem' }));

    const hour = israelTime.getHours();
    const minute = israelTime.getMinutes();

    return hour > 8 || (hour === 8 && minute >= 50);
  }

  // No morning transport on Wednesday and Friday, so lateness can't be reported then.
  private isNoTransportDay(): boolean {
    const weekday = this.callStartedAt.toLocaleDateString('en-US', { timeZone: 'Asia/Jerusalem', weekday: 'short' });
    return weekday === 'Wed' || weekday === 'Fri';
  }

  private async getStudentByInput(): Promise<Student> {
    let student = null;
    while (!student) {
      student = await this.getStudentByTz();

      if (!student) {
        await this.sendMessageByKey('STUDENT.INVALID_TZ');
      }
    }
    return student;
  }
  private async getStudentByTz(): Promise<Student> {
    const tz = await this.askForInputByKey('STUDENT.TZ_PROMPT');
    const student = await this.dataSource.getRepository(Student).findOneBy({
      userId: this.user.id,
      tz: tz,
    });
    return student;
  }

  private async hasReportedToday(studentId: number): Promise<boolean> {
    const absenceRepo = this.dataSource.getRepository(KnownAbsence);

    const startOfDay = new Date(this.callStartedAt);
    startOfDay.setHours(0, 0, 0, 0);

    const endOfDay = new Date(this.callStartedAt);
    endOfDay.setHours(23, 59, 59, 999);

    const existingReport = await absenceRepo.findOne({
      where: {
        userId: this.user.id,
        studentReferenceId: studentId,
        reportDate: Between(startOfDay, endOfDay),
      },
    });
    return !!existingReport;
  }

  private async getTransportByInput(): Promise<Transportation> {
    let transportation = null;

    while (!transportation) {
      transportation = await this.getTransportByNum();

      if (!transportation) {
        await this.sendMessageByKey('TRANSPORT.INVALID_NUM');
      }
    }

    return transportation;
  }

  private async getTransportByNum(): Promise<Transportation> {
    const num = await this.askForInputByKey('TRANSPORT.NUM_PROMPT');
    const transportation = await this.dataSource.getRepository(Transportation).findOneBy({
      userId: this.user.id,
      key: Number(num),
    });
    return transportation;
  }

  private async isDepartureTimeValid(transportation: Transportation): Promise<boolean> {
    return this.askConfirmation('TRANSPORT.DEPARTURE_CONFIRM', { departureTime: transportation.departureTime });
  }

  private async createAbsenceRecord(student: Student, transportation: Transportation) {
    const absenceRepo = this.dataSource.getRepository(KnownAbsence);
    const studentKlasses = await this.dataSource.getRepository(StudentKlass).find({
      where: { userId: this.user.id, studentReferenceId: student.id },
      relations: { klass: { klassType: true } },
      order: { id: 'ASC' },
    });
    if (!studentKlasses.length) {
      await this.hangupWithMessageByKey('STUDENT.NO_CLASS');
      return;
    }
    // Transport lateness belongs to the student's base klass, never to her morning klass ("בוקר ...")
    const currentKlasses = studentKlasses.filter(
      ({ klass }) => klass?.year === getCurrentHebrewYear() && !klass.name.startsWith('בוקר'),
    );
    const baseKlass =
      currentKlasses.find(({ klass }) => klass.klassType?.klassTypeEnum === KlassTypeEnum.baseKlass) ??
      currentKlasses[0] ??
      studentKlasses[0];
    // Her morning lesson is named after the base klass ("בוקר ה1" for "ה1"); without one the lesson stays empty
    const morningLesson =
      baseKlass.klass &&
      (await this.dataSource.getRepository(Lesson).findOne({
        where: { userId: this.user.id, year: getCurrentHebrewYear(), name: `בוקר ${baseKlass.klass.name}` },
        select: { id: true },
        order: { id: 'ASC' },
      }));
    const newAbsence = absenceRepo.create({
      userId: this.user.id,
      studentTz: student.tz,
      studentReferenceId: student.id,
      reportDate: new Date(),
      absnceCount: 1,
      isApproved: true,
      comment: `איחור של הסעה  ${transportation.key}`,
      klassReferenceId: baseKlass.klassReferenceId,
      lessonReferenceId: morningLesson?.id ?? null,
      absnceCode: Number(this.user.additionalData?.transportAbsenceCode) || null,
    });
    await absenceRepo.save(newAbsence);
  }
}
