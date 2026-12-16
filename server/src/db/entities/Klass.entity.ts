import {
  BeforeInsert,
  BeforeUpdate,
  Column,
  DataSource,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { IHasUserId } from '@shared/base-entity/interface';
import { KlassType } from './KlassType.entity';
import { Teacher } from './Teacher.entity';
import { User } from './User.entity';
import { findOneAndAssignReferenceId, getDataSource } from '@shared/utils/entity/foreignKey.util';
import { IsOptional, ValidateIf } from 'class-validator';
import { CrudValidationGroups } from '@dataui/crud';
import { IsNotEmpty, IsNumber, IsUniqueCombination, MaxLength, IsDigitsOnly, IsHebrewYear } from '@shared/utils/validation/class-validator-he';
import { NumberType, StringType } from '@shared/utils/entity/class-transformer';
import { fillDefaultYearValue } from '@shared/utils/entity/year.util';
import { CreatedAtColumn, UpdatedAtColumn } from '@shared/utils/entity/column-types.util';

@Index('klasses_users_idx', ['userId'], {})
@Index(['userId', 'key', 'year'], { unique: true })
@Index('klasses_user_id_key_idx', ['userId', 'key'])
@Index('klasses_user_id_phone_year_unique', ['userId', 'phone', 'year'], { unique: true })
@Entity('klasses')
export class Klass implements IHasUserId {
  @BeforeInsert()
  @BeforeUpdate()
  async fillFields() {
    if (this.phone === '') this.phone = null;

    let dataSource: DataSource;
    try {
      fillDefaultYearValue(this);
      dataSource = await getDataSource([KlassType, Teacher, User]);

      this.klassTypeReferenceId = await findOneAndAssignReferenceId(
        dataSource,
        KlassType,
        { key: this.klassTypeId },
        this.userId,
        this.klassTypeReferenceId,
        this.klassTypeId,
      );
      this.teacherReferenceId = await findOneAndAssignReferenceId(
        dataSource,
        Teacher,
        { tz: this.teacherId },
        this.userId,
        this.teacherReferenceId,
        this.teacherId,
      );
    } finally {
      dataSource?.destroy();
    }
  }

  @PrimaryGeneratedColumn({ type: 'int', name: 'id' })
  id: number;

  @Column('int', { name: 'user_id' })
  userId: number;

  @IsOptional({ always: true })
  @NumberType
  @IsNumber({ maxDecimalPlaces: 0 }, { always: true })
  @IsHebrewYear({ always: true })
  @Column({ nullable: true })
  year: number;

  @IsUniqueCombination(['userId', 'year'], [Klass, KlassType, User, Teacher], { always: true })
  @IsNotEmpty({ groups: [CrudValidationGroups.CREATE] })
  @IsOptional({ groups: [CrudValidationGroups.UPDATE] })
  @NumberType
  @IsNumber({ maxDecimalPlaces: 0 }, { always: true })
  @Column('int', { name: 'key' })
  key: number;

  @IsOptional({ groups: [CrudValidationGroups.UPDATE] })
  @StringType
  @MaxLength(500, { always: true })
  @IsNotEmpty({ groups: [CrudValidationGroups.CREATE] })
  @Column('varchar', { name: 'name', length: 500 })
  name: string;

  @IsOptional({ always: true })
  @StringType
  @MaxLength(500, { always: true })
  @Column('varchar', { name: 'display_name', length: 500, nullable: true })
  displayName: string;

  @ValidateIf((attReport: Klass) => !Boolean(attReport.klassTypeReferenceId), { always: true })
  @IsNotEmpty({ groups: [CrudValidationGroups.CREATE] })
  @IsOptional({ groups: [CrudValidationGroups.UPDATE] })
  @NumberType
  @IsNumber({ maxDecimalPlaces: 0 }, { always: true })
  @Column('int', { name: 'klass_type_id', nullable: true })
  klassTypeId: number | null;

  @ValidateIf(
    (attReport: Klass) => attReport.klassTypeReferenceId !== undefined && attReport.klassTypeReferenceId !== null,
    {
      always: true,
    },
  )
  @IsNotEmpty({ groups: [CrudValidationGroups.CREATE] })
  @IsNumber({ maxDecimalPlaces: 0 }, { always: true })
  @Column({ nullable: true })
  @Index('klasses_klass_type_reference_id_idx')
  klassTypeReferenceId: number;

  @IsDigitsOnly(10, { always: true })
  @Column('varchar', { name: 'teacher_id', nullable: true, length: 10 })
  teacherId: string | null;

  @IsOptional({ always: true })
  @StringType
  @MaxLength(20, { always: true })
  @IsUniqueCombination(['userId', 'year'], [Klass, KlassType, User, Teacher], { always: true })
  @Column('varchar', { name: 'phone', nullable: true, length: 20 })
  phone: string | null;

  @IsOptional({ groups: [CrudValidationGroups.UPDATE] })
  @StringType
  @MaxLength(50, { always: true })
  @IsNotEmpty({ groups: [CrudValidationGroups.CREATE] })
  @Column('varchar', { name: 'grade', nullable: true, length: 50 })
  grade: string | null;

  @IsOptional({ always: true })
  @IsNumber({ maxDecimalPlaces: 0 }, { always: true })
  @Column({ nullable: true })
  @Index('klasses_teacher_reference_id_idx')
  teacherReferenceId: number;

  @IsOptional({ always: true })
  @NumberType
  @IsNumber({ maxDecimalPlaces: 0 }, { always: true })
  @Column('int', { name: 'order', nullable: true, default: null })
  order: number | null;

  @CreatedAtColumn()
  createdAt: Date;

  @UpdatedAtColumn()
  updatedAt: Date;

  @ManyToOne(() => KlassType, { createForeignKeyConstraints: false })
  @JoinColumn({ name: 'klassTypeReferenceId' })
  klassType: KlassType;

  @ManyToOne(() => Teacher, { createForeignKeyConstraints: false })
  @JoinColumn({ name: 'teacherReferenceId' })
  teacher: Teacher;
}
