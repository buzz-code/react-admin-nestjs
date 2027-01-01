import { CrudRequest } from '@dataui/crud';
import { BaseEntityService } from '@shared/base-entity/base-entity.service';
import { BaseEntityModuleOptions, Entity } from '@shared/base-entity/interface';
import { IHeader } from '@shared/utils/exporter/types';
import { BulkToZipReportGenerator } from '@shared/utils/report/bulk-to-zip.generator';
import { CommonReportData } from '@shared/utils/report/types';
import { getTeacherStatusFileReportParams, sendTeacherReportFileMail } from 'src/reports/reportGenerator';

/** Module options shared by the attendance and the grade teacher status views. */
export function getTeacherReportStatusConfig(
  entity: BaseEntityModuleOptions['entity'],
  service: BaseEntityModuleOptions['service'],
): BaseEntityModuleOptions {
  return {
    entity,
    exporter: {
      getExportHeaders(): IHeader[] {
        return [
          { value: 'teacherName', label: 'מורה' },
          { value: 'reportMonthName', label: 'תקופת דיווח' },
          { value: 'reportedLessonNames', label: 'שיעורים שדווחו' },
          { value: 'notReportedLessonNames', label: 'שיעורים שלא דווחו' },
        ];
      },
    },
    service,
  };
}

/** Downloads or mails the teacher report files; isGrades picks grade files over attendance files. */
export abstract class BaseTeacherReportStatusService<T extends Entity> extends BaseEntityService<T> {
  protected abstract readonly isGrades: boolean;
  abstract reportsDict: { teacherReportFile: BulkToZipReportGenerator };

  async getReportData(req: CrudRequest<any, any>): Promise<CommonReportData> {
    if (req.parsed.extra.report in this.reportsDict) {
      req.parsed.extra.isGrades = this.isGrades;
      const generator = this.reportsDict[req.parsed.extra.report];
      const params = getTeacherStatusFileReportParams(req);
      return {
        generator,
        params,
      };
    }
    return super.getReportData(req);
  }

  async doAction(req: CrudRequest<any, any>, body: unknown): Promise<unknown> {
    switch (req.parsed.extra.action) {
      case 'teacherReportFile': {
        req.parsed.extra.isGrades = this.isGrades;
        return sendTeacherReportFileMail(req, this.dataSource, this.mailSendService);
      }
    }
    return super.doAction(req, body);
  }
}
