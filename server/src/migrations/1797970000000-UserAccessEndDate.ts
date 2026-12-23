import { MigrationInterface, QueryRunner } from "typeorm"

// The access rule (server/shared) moves from isPaid and the additionalData keys to one column,
// accessEndDate. Everyone keeps their current access: whoever is read-only now (isPaid = 0 or
// readOnly) gets a past date, everyone else keeps their date. isPaid itself is left as is: it is no
// longer used, and the old server still reads it until the new one is up.
// A backup of additionalData is kept in users_backup_access_end_date for down().
const PAST_DATE = '2026-08-31';

const data = "COALESCE(NULLIF(additionalData, ''), '{}')";
const value = (key: string) => `JSON_UNQUOTE(JSON_EXTRACT(${data}, '$.${key}'))`;
const isReadOnly = `(isPaid = 0 OR COALESCE(${value('readOnly')}, '') IN ('true', '1'))`;

export class UserAccessEndDate1797970000000 implements MigrationInterface {

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query('CREATE TABLE `users_backup_access_end_date` AS SELECT `id`, `additionalData` FROM `users`');
        await queryRunner.query('ALTER TABLE `users` ADD `accessEndDate` date NULL, ADD `accessMessage` varchar(1000) NULL');

        await queryRunner.query(
            `UPDATE users SET accessEndDate = LEFT(${value('trialEndDate')}, 10)
             WHERE ${value('trialEndDate')} REGEXP '^[0-9]{4}-[0-9]{2}-[0-9]{2}'`,
        );
        await queryRunner.query(
            `UPDATE users SET accessEndDate = ?
             WHERE ${isReadOnly} AND (accessEndDate IS NULL OR accessEndDate >= CURDATE())`,
            [PAST_DATE],
        );

        await queryRunner.query(
            `UPDATE users SET additionalData = JSON_REMOVE(additionalData, '$.readOnly', '$.trialEndDate', '$.customTrialMessage', '$.customTrialEndedMessage')
             WHERE additionalData <> ''`,
        );
        // An empty string is not valid JSON and fails the user list
        await queryRunner.query("UPDATE users SET additionalData = NULL WHERE additionalData = ''");
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(
            'UPDATE `users` u JOIN `users_backup_access_end_date` b ON b.`id` = u.`id` SET u.`additionalData` = b.`additionalData`',
        );
        await queryRunner.query('ALTER TABLE `users` DROP COLUMN `accessMessage`, DROP COLUMN `accessEndDate`');
        await queryRunner.query('DROP TABLE `users_backup_access_end_date`');
    }
}
