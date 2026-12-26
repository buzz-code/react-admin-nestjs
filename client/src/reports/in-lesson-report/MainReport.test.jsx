import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { AdminContext, memoryStore } from 'react-admin';
import { MainReport } from './MainReport';
import { ReportContext, defaultContextValue } from './context';

jest.mock('src/utils/appPermissions', () => ({
    useIsLessonSignature: () => false,
    useIsPerDateLessonCount: () => false,
}));
jest.mock('../../components/LessonSignatureFields', () => () => null);
jest.mock('./FormActions', () => ({ FormActions: () => <button type="submit">save</button> }));
jest.mock('@shared/components/fields/CommonHebrewDateField', () => ({ CommonHebrewDateField: () => null }));

const renderReport = (handleSave = jest.fn()) => {
    render(
        <AdminContext store={memoryStore()}>
            <ReportContext.Provider
                value={{
                    ...defaultContextValue,
                    gradeMode: false,
                    isShowLate: true,
                    lesson: { name: 'lesson' },
                    students: [{ student: { id: 7, name: 'student' } }],
                }}
            >
                <MainReport gradeMode={false} handleSave={handleSave} storePrefix="test" />
            </ReportContext.Provider>
        </AdminContext>,
    );
    return screen.getByLabelText('מספר שיעורים');
};

describe('MainReport lesson count', () => {
    it('stops the number arrows at 0', () => {
        expect(renderReport().min).toBe('0');
    });

    it('keeps the page up and blocks saving when the count is negative', async () => {
        const handleSave = jest.fn();
        const input = renderReport(handleSave);

        fireEvent.change(input, { target: { value: '-2' } });
        expect(screen.getByText('student')).toBeTruthy();

        fireEvent.submit(input.form);
        await waitFor(() => expect(input.getAttribute('aria-invalid')).toBe('true'));
        expect(handleSave).not.toHaveBeenCalled();
    });

    it('saves a valid count', async () => {
        const handleSave = jest.fn();
        const input = renderReport(handleSave);

        fireEvent.change(input, { target: { value: '3' } });
        fireEvent.click(screen.getByText('save'));
        await waitFor(() => expect(handleSave).toHaveBeenCalled());
        expect(handleSave.mock.calls[0][0].howManyLessons).toBe(3);
    });
});
