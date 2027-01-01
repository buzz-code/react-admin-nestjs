import { Entity } from '@shared/base-entity/interface';
import { BulkToZipReportGenerator } from '@shared/utils/report/bulk-to-zip.generator';
import { TeacherReportStatus } from 'src/db/view-entities/TeacherReportStatus.entity';
import teacherReportFile from 'src/reports/teacherReportFile';
import { BaseTeacherReportStatusService, getTeacherReportStatusConfig } from 'src/utils/teacherReportStatusConfig.util';

class TeacherReportStatusService<T extends Entity | TeacherReportStatus> extends BaseTeacherReportStatusService<T> {
  protected readonly isGrades = false;
  reportsDict = {
    teacherReportFile: new BulkToZipReportGenerator(() => 'קבצי נוכחות למורות', teacherReportFile),
  };
}

export default getTeacherReportStatusConfig(TeacherReportStatus, TeacherReportStatusService);
