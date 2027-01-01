import { Entity } from '@shared/base-entity/interface';
import { BulkToZipReportGenerator } from '@shared/utils/report/bulk-to-zip.generator';
import { TeacherGradeReportStatus } from 'src/db/view-entities/TeacherGradeReportStatus.entity';
import teacherReportFile from 'src/reports/teacherReportFile';
import { BaseTeacherReportStatusService, getTeacherReportStatusConfig } from 'src/utils/teacherReportStatusConfig.util';

class TeacherGradeReportStatusService<
  T extends Entity | TeacherGradeReportStatus,
> extends BaseTeacherReportStatusService<T> {
  protected readonly isGrades = true;
  reportsDict = {
    teacherReportFile: new BulkToZipReportGenerator(() => 'קבצי ציונים למורות', teacherReportFile),
  };
}

export default getTeacherReportStatusConfig(TeacherGradeReportStatus, TeacherGradeReportStatusService);
