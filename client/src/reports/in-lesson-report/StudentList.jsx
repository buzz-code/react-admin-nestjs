import { useCallback, useContext, useMemo, useRef, useState, useLayoutEffect } from 'react';
import {
    NumberInput,
    DateInput,
    minValue,
    maxValue,
    useRecordContext,
    TextInput,
    maxLength,
    required,
} from 'react-admin';
import Table from '@mui/material/Table';
import { CommonTimeInput } from '@shared/components/fields/CommonTimeInput';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Paper from '@mui/material/Paper';
import Typography from '@mui/material/Typography';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import DeleteIcon from '@mui/icons-material/Delete';
import { CommonSliderInput } from '../../../shared/components/fields/CommonSliderInput';
import { ReportContext } from './context';
import { CommonHebrewDateField } from '@shared/components/fields/CommonHebrewDateField';
import { useIsLessonSignature, useIsPerDateLessonCount } from 'src/utils/appPermissions';

export const getDefaultReportDate = () => new Date().toISOString().split('T')[0];

export const StudentList = ({ reportDates, setReportDates }) => {
    const { gradeMode, isShowLate, students } = useContext(ReportContext);
    const record = useRecordContext();
    const hasLessonSignaturePermission = useIsLessonSignature();
    const hasPerDateLessonCountPermission = useIsPerDateLessonCount();
    const today = useMemo(() => new Date().toISOString().split('T')[0], []);

    // The date/lesson-info header row has variable height (permission-gated fields,
    // date wrapping), so the column-labels row below it needs its sticky `top` measured
    // at runtime - a static offset would drift out of sync and the two rows would overlap.
    const firstHeaderRowRef = useRef(null);
    const [firstHeaderRowHeight, setFirstHeaderRowHeight] = useState(0);

    useLayoutEffect(() => {
        const node = firstHeaderRowRef.current;
        if (!node || typeof ResizeObserver === 'undefined') {
            return undefined;
        }
        const updateHeight = () => setFirstHeaderRowHeight(node.getBoundingClientRect().height);
        updateHeight();
        const observer = new ResizeObserver(updateHeight);
        observer.observe(node);
        return () => observer.disconnect();
    }, []);

    const columns = useMemo(() => {
        const cols = [];
        if (gradeMode) {
            cols.push({ id: 'grade', label: 'ציון', type: 'number' });
            cols.push({ id: 'comments', label: 'הערה', type: 'text' });
        } else {
            cols.push({ id: 'absence', label: 'חיסורים', type: 'slider' });
            if (isShowLate) {
                cols.push({ id: 'late', label: 'איחורים', type: 'slider' });
            }
        }
        return cols;
    }, [gradeMode, isShowLate]);

    const handleDateChange = useCallback(
        (index) => (event) => {
            setReportDates((reportDates) => {
                const newDates = [...reportDates];
                newDates[index] = event.target.value;
                return newDates;
            });
        },
        [setReportDates],
    );

    const addReportDate = useCallback(() => {
        setReportDates((reportDates) => [...reportDates, getDefaultReportDate()]);
    }, [setReportDates]);

    const removeReportDate = useCallback(
        (index) => {
            setReportDates((reportDates) => {
                const newDates = [...reportDates];
                newDates.splice(index, 1);
                return newDates;
            });
        },
        [setReportDates],
    );

    return (
        <TableContainer component={Paper} sx={{ maxHeight: '70vh' }}>
            <Table stickyHeader size="small">
                <TableHead>
                    <TableRow ref={firstHeaderRowRef}>
                        <TableCell sx={{ position: 'sticky', insetInlineStart: 0, zIndex: 3 }}>
                            <Button onClick={addReportDate}>הוסף תאריך חדש</Button>
                        </TableCell>
                        {reportDates.map((date, index) => (
                            <TableCell key={`date-${index}`} colSpan={columns.length}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                    <div style={{ flex: 1 }}>
                                        <DateInput
                                            source={`reportDates[${index}]`}
                                            label={`תאריך דוח ${index + 1}`}
                                            defaultValue={date}
                                            onChange={handleDateChange(index)}
                                            validate={maxValue(today)}
                                            fullWidth
                                            helperText={false}
                                        />
                                        <CommonHebrewDateField source={`reportDates[${index}]`} />
                                    </div>
                                    {index === reportDates.length - 1 && (
                                        <IconButton
                                            onClick={() => removeReportDate(index)}
                                            color="error"
                                            size="small"
                                            aria-label="מחק תאריך"
                                            title="מחק תאריך"
                                        >
                                            <DeleteIcon />
                                        </IconButton>
                                    )}
                                </div>

                                {!gradeMode && hasPerDateLessonCountPermission && (
                                    <NumberInput
                                        source={`lessonDetails[${index}].howManyLessons`}
                                        label="מספר שיעורים לתאריך זה"
                                        helperText="ריק = לפי מספר השיעורים המשותף למעלה"
                                        min={0}
                                        validate={[minValue(0), maxValue(1_000_000)]}
                                        fullWidth
                                    />
                                )}

                                {hasLessonSignaturePermission && (
                                    <>
                                        <CommonTimeInput
                                            source={`lessonDetails[${index}].lessonStartTime`}
                                            label="זמן תחילת השיעור"
                                            fullWidth
                                            validate={[required()]}
                                        />
                                        <CommonTimeInput
                                            source={`lessonDetails[${index}].lessonEndTime`}
                                            label="זמן סיום השיעור"
                                            fullWidth
                                        />
                                        <TextInput
                                            source={`lessonDetails[${index}].lessonTopic`}
                                            label="נושא השיעור"
                                            fullWidth
                                            validate={[required()]}
                                        />
                                    </>
                                )}
                            </TableCell>
                        ))}
                    </TableRow>
                    <TableRow>
                        <TableCell
                            sx={{ position: 'sticky', top: firstHeaderRowHeight, insetInlineStart: 0, zIndex: 3 }}
                        >
                            <Text>שם התלמידה</Text>
                        </TableCell>
                        {reportDates.map((date, index) =>
                            columns.map((column) => (
                                <TableCell key={`header-${index}-${column.id}`} sx={{ top: firstHeaderRowHeight }}>
                                    <Text>{column.label}</Text>
                                </TableCell>
                            )),
                        )}
                    </TableRow>
                </TableHead>
                <TableBody>
                    {students &&
                        students
                            .filter((student) => student.student)
                            .map((student) => (
                                <TableRow key={student.student.id}>
                                    <TableCell
                                        sx={{
                                            position: 'sticky',
                                            insetInlineStart: 0,
                                            zIndex: 1,
                                            backgroundColor: 'background.paper',
                                        }}
                                    >
                                        <Text>{student.student.name}</Text>
                                    </TableCell>
                                    {reportDates.map((date, index) => (
                                        <ReportItemInputs
                                            key={`report-${student.student.id}-${index}`}
                                            index={index}
                                            columns={columns}
                                            studentId={student.student.id}
                                            lessonCount={
                                                (hasPerDateLessonCountPermission &&
                                                    record.lessonDetails?.[index]?.howManyLessons) ||
                                                record.howManyLessons
                                            }
                                        />
                                    ))}
                                </TableRow>
                            ))}
                </TableBody>
            </Table>
        </TableContainer>
    );
};

const Text = ({ children }) => (
    <Typography variant="body1" component="div">
        {children}
    </Typography>
);

const ReportItemInputs = ({ index, columns, studentId, lessonCount, ...rest }) =>
    columns.map((column) => (
        <TableCell key={column.id}>
            {column.type === 'number' ? (
                <NumberInput
                    source={`${studentId}.${column.id}_${index}`}
                    label={column.label}
                    validate={[minValue(0), maxValue(1_000_000)]}
                    helperText={false}
                    {...rest}
                />
            ) : column.type === 'text' ? (
                <TextInput
                    source={`${studentId}.${column.id}_${index}`}
                    label={column.label}
                    validate={[maxLength(500)]}
                    fullWidth
                    multiline
                    helperText={false}
                    {...rest}
                />
            ) : (
                // MUI Slider throws "Invalid array length" on a negative max, which takes down the whole page
                <CommonSliderInput
                    source={`${studentId}.${column.id}_${index}`}
                    max={lessonCount < 0 ? 0 : lessonCount}
                    {...rest}
                />
            )}
        </TableCell>
    ));
