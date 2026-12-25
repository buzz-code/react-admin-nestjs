import {
    ReferenceField,
    ReferenceArrayField,
    TextField,
    required,
    NullableBooleanInput,
    TextInput,
    useGetList,
} from 'react-admin';
import { CommonDatagrid } from '@shared/components/crudContainers/CommonList';
import { getResourceComponents } from '@shared/components/crudContainers/CommonEntity';
import { CommonReferenceInputFilter, filterByUserId } from '@shared/components/fields/CommonReferenceInputFilter';
import { BulkReportButton } from '@shared/components/crudContainers/BulkReportButton';
import { BulkActionButton } from '@shared/components/crudContainers/BulkActionButton';
import AttachEmailIcon from '@mui/icons-material/AttachEmail';
import BrowserUpdatedIcon from '@mui/icons-material/BrowserUpdated';
import { CommonRichTextInput } from '@shared/components/fields/CommonRichTextInput';
import { defaultYearFilter } from '@shared/utils/yearFilter';
import { CommonYearField, CommonYearInputFilter } from '@shared/components/fields/CommonYear';
import { adminUserFilter } from '@shared/components/fields/PermissionFilter';

const filters = [
    adminUserFilter,
    <CommonReferenceInputFilter source="teacherReferenceId" reference="teacher" dynamicFilter={filterByUserId} />,
    <CommonReferenceInputFilter
        source="reportMonthReferenceId"
        reference="report_month"
        dynamicFilter={filterByUserId}
    />,
    <CommonYearInputFilter />,
    <NullableBooleanInput source="hasNotReportedLessons" />,
];

const filterDefaultValues = {
    ...defaultYearFilter,
};

const StatusDatagrid = ({ isAdmin, fallbackMailSubject, fallbackMailBody, children, ...props }) => {
    const { data: subjectText } = useGetList('text_by_user', {
        page: 1,
        perPage: 1,
        filter: { name: 'teacherReportStatusEmailSubject' },
    });
    const { data: bodyText } = useGetList('text_by_user', {
        page: 1,
        perPage: 1,
        filter: { name: 'teacherReportStatusEmailBody1' },
    });
    const defaultMailSubject = subjectText?.[0]?.value ?? fallbackMailSubject;
    const defaultMailBody = bodyText?.[0]?.value ?? fallbackMailBody;
    const additionalBulkButtons = [
        <BulkReportButton label="הורדת אקסל למורה" icon={<BrowserUpdatedIcon />} name="teacherReportFile" />,
        <BulkActionButton label="שליחת אקסל למורה" icon={<AttachEmailIcon />} name="teacherReportFile">
            <TextInput
                key="mailSubject"
                source="mailSubject"
                label="נושא המייל"
                validate={required()}
                defaultValue={defaultMailSubject}
            />
            <CommonRichTextInput
                key="mailBody"
                source="mailBody"
                label="תוכן המייל"
                validate={required()}
                defaultValue={defaultMailBody}
            />
            <CommonReferenceInputFilter
                source="lessonReferenceId"
                reference="lesson"
                label="שיעור"
                dynamicFilter={filterByUserId}
            />
        </BulkActionButton>,
    ];

    return (
        <CommonDatagrid {...props} additionalBulkButtons={additionalBulkButtons}>
            {children}
            {isAdmin && <TextField source="id" />}
            {isAdmin && <ReferenceField source="userId" reference="user" />}
            <ReferenceField source="teacherReferenceId" reference="teacher" sortBy="teacherName" />
            <TextField source="teacherComment" />
            <ReferenceField source="reportMonthReferenceId" reference="report_month" sortBy="reportMonthName" />
            <CommonYearField />
            <ReferenceArrayField source="reportedLessons" reference="lesson" sortBy="reportedLessonsCount" sortByOrder="DESC" />
            <ReferenceArrayField source="notReportedLessons" reference="lesson" sortBy="notReportedLessonsCount" sortByOrder="DESC" />
        </CommonDatagrid>
    );
};

/**
 * Resource components for the two teacher status lists (attendance reports / grade reports).
 * They differ only in the default mail text, used when the user has no text of their own.
 */
export const getTeacherReportStatusComponents = ({ fallbackMailSubject, fallbackMailBody }) =>
    getResourceComponents({
        Datagrid: (props) => (
            <StatusDatagrid
                {...props}
                fallbackMailSubject={fallbackMailSubject}
                fallbackMailBody={fallbackMailBody}
            />
        ),
        filters,
        filterDefaultValues,
    });
