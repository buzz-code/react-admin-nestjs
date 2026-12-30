import {
    NumberInput,
    TextField,
    TextInput,
    ReferenceField,
    DateField,
    required,
    maxLength,
} from 'react-admin';
import { CommonDatagrid } from '@shared/components/crudContainers/CommonList';
import { CommonRepresentation } from '@shared/components/CommonRepresentation';
import { getResourceComponents } from '@shared/components/crudContainers/CommonEntity';
import CommonReferenceInput from '@shared/components/fields/CommonReferenceInput';
import { adminUserFilter } from '@shared/components/fields/PermissionFilter';

const filters = [adminUserFilter, <NumberInput source="key" />, <TextInput source="name:$cont" alwaysOn />];

const Datagrid = ({ isAdmin, children, ...props }) => {
    return (
        <CommonDatagrid {...props}>
            {children}
            {isAdmin && <TextField source="id" />}
            {isAdmin && <ReferenceField source="userId" reference="user" />}
            <TextField source="key" />
            <TextField source="name" />
            {isAdmin && <DateField showDate showTime source="createdAt" />}
            {isAdmin && <DateField showDate showTime source="updatedAt" />}
        </CommonDatagrid>
    );
};

const Inputs = ({ isCreate, isAdmin }) => {
    return (
        <>
            {isAdmin && <CommonReferenceInput source="userId" reference="user" validate={required()} />}
            <NumberInput source="key" validate={required()} />
            <TextInput source="name" validate={[maxLength(500)]} />
        </>
    );
};

const Representation = CommonRepresentation;

const importer = {
    fields: ['key', 'name'],
};

const entity = {
    Datagrid,
    Inputs,
    Representation,
    filters,
    importer,
};

export default getResourceComponents(entity);
