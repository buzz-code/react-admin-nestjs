import { MigrationInterface, QueryRunner } from "typeorm"

// Access rule (server/shared): isPaid = false is always blocked; an active user is blocked from the
// day after additionalData.trialEndDate (last day of access). This sets the dates for existing users.
// A backup of isPaid/additionalData is kept in users_backup_access_dates for down().
const PAYMENT_REQUEST_IDS = [35, 38, 47, 50, 51, 55, 58, 61, 63];
const PAYMENT_REQUEST_END = '2026-12-25';
const PAYMENT_REQUEST_MESSAGE = 'הגישה למערכת מסתיימת ביום שישי, ט"ו בטבת תשפ"ז (25.12.2026). להמשך השימוש יש להסדיר את התשלום לפי בקשת התשלום שנשלחה במייל.';
// Last years' duplicate accounts
const DEACTIVATE_IDS = [37, 57, 59, 66];
// Accounts in use that were never marked active
const ACTIVATE_IDS = [2, 4, 8, 33];
// Same last day, no payment request mail
const SAME_END_NO_MAIL_IDS = [2, 4, 8, 33, 65];
const SAME_END_NO_MAIL_MESSAGE = 'הגישה למערכת מסתיימת ביום שישי, ט"ו בטבת תשפ"ז (25.12.2026). להמשך השימוש יש להסדיר את התשלום.';
const SCHOOL_YEAR_END = '2027-08-31';

const ids = (list: number[]) => list.join(', ');
const setJson = (path: string) => `JSON_SET(COALESCE(NULLIF(additionalData, ''), '{}'), '${path}', ?)`;

export class SetUserAccessEndDates1797700000000 implements MigrationInterface {

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query('CREATE TABLE `users_backup_access_dates` AS SELECT `id`, `isPaid`, `additionalData` FROM `users`');

        await queryRunner.query(`UPDATE users SET isPaid = 0 WHERE id IN (${ids(DEACTIVATE_IDS)})`);
        await queryRunner.query(`UPDATE users SET isPaid = 1 WHERE id IN (${ids(ACTIVATE_IDS)})`);

        await queryRunner.query(
            `UPDATE users SET additionalData = JSON_SET(COALESCE(NULLIF(additionalData, ''), '{}'), '$.trialEndDate', ?, '$.customTrialMessage', ?, '$.customTrialEndedMessage', NULL)
             WHERE id IN (${ids(PAYMENT_REQUEST_IDS)})`,
            [PAYMENT_REQUEST_END, PAYMENT_REQUEST_MESSAGE],
        );

        await queryRunner.query(
            `UPDATE users SET additionalData = JSON_SET(COALESCE(NULLIF(additionalData, ''), '{}'), '$.trialEndDate', ?, '$.customTrialMessage', ?, '$.customTrialEndedMessage', NULL)
             WHERE id IN (${ids(SAME_END_NO_MAIL_IDS)})`,
            [PAYMENT_REQUEST_END, SAME_END_NO_MAIL_MESSAGE],
        );

        await queryRunner.query(
            `UPDATE users SET additionalData = ${setJson('$.trialEndDate')}
             WHERE isPaid = 1 AND id NOT IN (${ids([...PAYMENT_REQUEST_IDS, ...SAME_END_NO_MAIL_IDS])})`,
            [SCHOOL_YEAR_END],
        );
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(
            'UPDATE `users` u JOIN `users_backup_access_dates` b ON b.`id` = u.`id` SET u.`isPaid` = b.`isPaid`, u.`additionalData` = b.`additionalData`',
        );
        await queryRunner.query('DROP TABLE `users_backup_access_dates`');
    }
}
