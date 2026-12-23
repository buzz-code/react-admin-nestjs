import { DataSource } from 'typeorm';
import { BaseEntityService } from '@shared/base-entity/base-entity.service';
import { createRealDataSource } from '@shared/utils/yemot/testing/real-data-source';
import { AttReport } from 'src/db/entities/AttReport.entity';
import { Student } from 'src/db/entities/Student.entity';
import attReportConfig from '../att-report.config';

jest.setTimeout(60000);

describe('att-report update after an export (real sqlite)', () => {
  let ds: DataSource;
  let service: BaseEntityService<AttReport>;

  // Like the crud interceptor: a new request each time, over the route's one options object
  const routeOptions = {
    query: { ...attReportConfig.query },
    params: {},
    routes: { updateOneBase: { allowParamsOverride: false, returnShallow: false } },
  };
  const newReq = () =>
    ({
      auth: {},
      parsed: {
        fields: [],
        paramsFilter: [],
        authPersist: {},
        search: { id: 9 },
        filter: [],
        or: [],
        join: [],
        sort: [],
        limit: 0,
        offset: 0,
        page: 0,
        cache: 0,
        includeDeleted: 0,
        extra: {},
      },
      options: routeOptions,
    } as any);

  beforeEach(async () => {
    ds = await createRealDataSource();
    await ds.query('PRAGMA foreign_keys = OFF');
    // The real view's GROUP_CONCAT does not run on sqlite; an empty table means "no base class"
    await ds.query('DROP VIEW student_base_klass');
    await ds.query('CREATE TABLE student_base_klass (id, user_id, year, base_klass, base_klass_display_name)');
    await ds.getRepository(Student).insert({ id: 5, userId: 1, name: 'student', tz: '1' });
    await ds.getRepository(AttReport).insert({
      id: 9,
      userId: 1,
      year: 5787,
      studentReferenceId: 5,
      howManyLessons: 1,
      absCount: 1,
      reportDate: new Date(),
    });
    service = new BaseEntityService(ds.getRepository(AttReport), null);
    service.dataSource = ds;
    Object.defineProperty(service, 'exportDefinition', { value: attReportConfig.exporter });
  });

  afterEach(() => ds?.destroy());

  it('keeps the student of a report whose student has no base class', async () => {
    const exported = await service.getDataForExport(newReq());
    expect(exported[0].student.name).toBe('student');

    // The client sends every nested object of the loaded row back with the edited field
    const row = await service.getOne(newReq());
    const nested = Object.fromEntries(
      Object.entries(row).filter(([, value]) => value && typeof value === 'object' && !(value instanceof Date)),
    );
    await service.updateOne(newReq(), { ...nested, absCount: 0 });

    const saved = await ds.getRepository(AttReport).findOneBy({ id: 9 });
    expect(saved).toMatchObject({ studentReferenceId: 5, absCount: 0 });
  });
});
