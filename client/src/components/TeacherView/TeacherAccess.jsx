import { useEffect } from 'react';
import { useDataProvider, useNotify, useResetStore } from 'react-admin';
import { useObjectStore } from 'src/utils/storeUtil';
import { LoggedInLayout, TzLoginCard } from 'src/components/AccessGuard';

// Teacher login lives only in this tab (sessionStorage) and expires after idle time,
// so the next teacher on a shared computer must enter her ID again.
export const TEACHER_IDLE_TIMEOUT_MS = 15 * 60 * 1000;
const LAST_ACTIVE_KEY = 'teacherLastActive';
const ACTIVITY_EVENTS = ['mousedown', 'keydown', 'touchstart', 'scroll'];

const getLastActive = () => {
    try {
        return Number(sessionStorage.getItem(LAST_ACTIVE_KEY)) || 0;
    } catch {
        return 0;
    }
};
const touchLastActive = () => {
    try {
        sessionStorage.setItem(LAST_ACTIVE_KEY, String(Date.now()));
    } catch {}
};
const clearLastActive = () => {
    try {
        sessionStorage.removeItem(LAST_ACTIVE_KEY);
    } catch {}
};
const isSessionActive = () => Date.now() - getLastActive() < TEACHER_IDLE_TIMEOUT_MS;

export const TeacherGuard = ({ children }) => {
    const dataProvider = useDataProvider();
    const notify = useNotify();
    const reset = useResetStore();
    const { value: teacher, set: setTeacher, clear } = useObjectStore('teacher');
    const sessionActive = !!teacher && isSessionActive();

    const handleLogout = () => {
        clearLastActive();
        clear();
        reset();
    };

    useEffect(() => {
        if (teacher && !sessionActive) {
            handleLogout();
        }
    }, [teacher, sessionActive]);

    useEffect(() => {
        if (!sessionActive) {
            return;
        }
        ACTIVITY_EVENTS.forEach((event) => window.addEventListener(event, touchLastActive, { passive: true }));
        const interval = setInterval(() => {
            if (!isSessionActive()) {
                handleLogout();
            }
        }, 30 * 1000);
        return () => {
            ACTIVITY_EVENTS.forEach((event) => window.removeEventListener(event, touchLastActive));
            clearInterval(interval);
        };
    }, [sessionActive]);

    if (sessionActive) {
        return (
            <LoggedInLayout greeting="שלום המורה" name={teacher.name} onLogout={handleLogout}>
                {children}
            </LoggedInLayout>
        );
    }

    const handleSubmit = async (values) => {
        const { tz } = values;
        const result = await dataProvider.getList('teacher', {
            pagination: { page: 1, perPage: 1 },
            filter: { tz },
        });
        const teacher = result.data[0] || null;

        if (teacher) {
            touchLastActive();
            setTeacher(teacher);
        } else {
            notify('לא נמצאה מורה עם ת.ז. זו. יש לבדוק שהמספר נכון (כולל אפס בתחילתו), ואם הבעיה נמשכת לפנות להנהלת המוסד.', { type: 'warning' });
        }
    };

    return <TzLoginCard title="כניסת מורה" resource="teacher" onSubmit={handleSubmit} />;
};
