import { useDataProvider, useNotify, useResetStore } from 'react-admin';
import { useObjectStore } from 'src/utils/storeUtil';
import { LoggedInLayout, TzLoginCard } from 'src/components/AccessGuard';

export const StudentGuard = ({ children }) => {
    const dataProvider = useDataProvider();
    const notify = useNotify();
    const reset = useResetStore();
    const { value: student, set: setStudent, clear } = useObjectStore('student');

    const handleLogout = () => {
        clear();
        reset();
    };

    if (student) {
        return (
            <LoggedInLayout greeting="שלום התלמידה" name={student.name} onLogout={handleLogout}>
                {children}
            </LoggedInLayout>
        );
    }

    const handleSubmit = async (values) => {
        const { tz } = values;
        const result = await dataProvider.getList('student', {
            pagination: { page: 1, perPage: 1 },
            filter: { tz },
        });
        const student = result.data[0] || null;

        if (student) {
            setStudent(student);
        } else {
            notify('Student not found', { type: 'warning' });
        }
    };

    return <TzLoginCard title="כניסת תלמידה" resource="student" onSubmit={handleSubmit} />;
};
