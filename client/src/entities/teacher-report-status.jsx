import { getTeacherReportStatusComponents } from 'src/components/teacherReportStatusComponents';

export default getTeacherReportStatusComponents({
    fallbackMailSubject: 'תזכורת לשליחת דווח נוכחות',
    fallbackMailBody: 'שלום המורה {0} היקרה, תזכורת לשלוח נתוני נוכחות עבור השיעורים {2} בתודה ההנהלה',
});
