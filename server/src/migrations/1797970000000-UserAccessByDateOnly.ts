import { MigrationInterface, QueryRunner } from "typeorm"

// Access rule (server/shared): additionalData.trialEndDate alone decides who is read-only; isPaid is
// only a payment record and additionalData.readOnly is gone. This keeps everyone's current access:
// whoever is read-only now (isPaid = 0 or readOnly) gets a past date, everyone else keeps their date.
// A backup of isPaid/additionalData is kept in users_backup_access_by_date for down().
const PAST_DATE = '2026-08-31';
const VIEW_ONLY_MESSAGE = 'המערכת פתוחה לצפייה בלבד: אפשר לראות נתונים, לייצא ולהפיק דוחות, בלי להוסיף או לשנות';
// The date written by hand into the messages of SetUserAccessEndDates
const HARD_CODED_DATE = 'ביום שישי, ט"ו בטבת תשפ"ז (25.12.2026)';
const DATE_PLACEHOLDER = 'ב{תאריך}';
// From this day registration marked new users as isPaid = 1
const PAID_ON_REGISTRATION_SINCE = '2026-12-20';

const data = "COALESCE(NULLIF(additionalData, ''), '{}')";
const value = (key: string) => `JSON_UNQUOTE(JSON_EXTRACT(${data}, '$.${key}'))`;
const isEmpty = (key: string) => `COALESCE(${value(key)}, '') IN ('', 'null')`;
const isReadOnly = `COALESCE(${value('readOnly')}, '') IN ('true', '1')`;

export class UserAccessByDateOnly1797970000000 implements MigrationInterface {

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query('CREATE TABLE `users_backup_access_by_date` AS SELECT `id`, `isPaid`, `additionalData` FROM `users`');

        // A user marked as view-only sees that, not a payment message
        await queryRunner.query(
            `UPDATE users SET additionalData = JSON_SET(${data}, '$.customTrialEndedMessage', ?)
             WHERE ${isReadOnly} AND ${isEmpty('customTrialEndedMessage')}`,
            [VIEW_ONLY_MESSAGE],
        );

        await queryRunner.query(
            `UPDATE users SET additionalData = JSON_SET(${data}, '$.trialEndDate', ?)
             WHERE (isPaid = 0 OR ${isReadOnly})
               AND (${isEmpty('trialEndDate')} OR LEFT(${value('trialEndDate')}, 10) >= CURDATE())`,
            [PAST_DATE],
        );

        await queryRunner.query(
            `UPDATE users SET additionalData = JSON_REMOVE(${data}, '$.readOnly')
             WHERE JSON_CONTAINS_PATH(${data}, 'one', '$.readOnly')`,
        );

        // Registered with a free month, did not pay
        await queryRunner.query(
            `UPDATE users SET isPaid = 0
             WHERE isPaid = 1 AND created_at >= ? AND COALESCE(paymentMethod, '') = ''`,
            [PAID_ON_REGISTRATION_SINCE],
        );

        await queryRunner.query(
            `UPDATE users SET additionalData = JSON_SET(${data}, '$.customTrialMessage', REPLACE(${value('customTrialMessage')}, ?, ?))
             WHERE ${value('customTrialMessage')} LIKE ?`,
            [HARD_CODED_DATE, DATE_PLACEHOLDER, `%${HARD_CODED_DATE}%`],
        );
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(
            'UPDATE `users` u JOIN `users_backup_access_by_date` b ON b.`id` = u.`id` SET u.`isPaid` = b.`isPaid`, u.`additionalData` = b.`additionalData`',
        );
        await queryRunner.query('DROP TABLE `users_backup_access_by_date`');
    }
}
