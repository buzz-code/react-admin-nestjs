import { getTeacherReportStatusComponents } from 'src/components/teacherReportStatusComponents';

export default getTeacherReportStatusComponents({
    fallbackMailSubject: 'תזכורת לשליחת דווח ציונים',
    fallbackMailBody: 'שלום המורה {0} היקרה, תזכורת לשלוח נתוני ציונים עבור השיעורים {2} בתודה ההנהלה',
});
