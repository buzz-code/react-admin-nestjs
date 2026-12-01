import { MigrationInterface, QueryRunner } from "typeorm"

export class AddYemotTextTransportNoReportToday1794800000000 implements MigrationInterface {

    public async up(queryRunner: QueryRunner): Promise<void> {
        const text = 'אין דיווח איחורי הסעות ביום זה. המשך יום טוב.';
        await queryRunner.query(
            'INSERT INTO `texts` (`user_id`, `name`, `description`, `value`) VALUES (?, ?, ?, ?)',
            [0, 'TRANSPORT.NO_REPORT_TODAY', text, text],
        );
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(
            'DELETE FROM `texts` WHERE `user_id` = 0 AND `name` = ?',
            ['TRANSPORT.NO_REPORT_TODAY'],
        );
    }
}
