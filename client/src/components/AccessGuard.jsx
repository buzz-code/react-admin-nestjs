import { SaveButton, SimpleForm, TextInput, Toolbar } from 'react-admin';
import Avatar from '@mui/material/Avatar';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import Paper from '@mui/material/Paper';
import Typography from '@mui/material/Typography';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import LogoutIcon from '@mui/icons-material/Logout';

// Page frame shown after a student / teacher entered her ID: greeting, logout button and the content.
export const LoggedInLayout = ({ greeting, name, onLogout, children }) => (
    <Box display="flex" flexDirection="column" width="100%">
        <Paper
            elevation={1}
            sx={{
                p: 2,
                mb: 2,
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
            }}
        >
            <Typography variant="h6" component="div">
                {greeting} <strong>{name}</strong>
            </Typography>
            <Button variant="outlined" color="secondary" onClick={onLogout} startIcon={<LogoutIcon />}>
                התנתק
            </Button>
        </Paper>
        <Box flexGrow={1}>{children}</Box>
    </Box>
);

// Full-page "enter your ID" card. onSubmit gets the form values ({ tz }).
export const TzLoginCard = ({ title, resource, onSubmit }) => (
    <Box
        display="flex"
        flexDirection="column"
        alignItems="center"
        justifyContent="center"
        minHeight="100vh"
        bgcolor="grey.100"
    >
        <Card sx={{ minWidth: 300, maxWidth: 400, p: 2, boxShadow: 3 }}>
            <Box display="flex" flexDirection="column" alignItems="center" mb={2}>
                <Avatar sx={{ m: 1, bgcolor: 'secondary.main' }}>
                    <LockOutlinedIcon />
                </Avatar>
                <Typography component="h1" variant="h5">
                    {title}
                </Typography>
            </Box>
            <CardContent>
                <SimpleForm
                    key="view-search-form"
                    onSubmit={onSubmit}
                    resource={resource}
                    toolbar={
                        <Toolbar
                            sx={{
                                display: 'flex',
                                justifyContent: 'center',
                                width: '100%',
                                bgcolor: 'transparent',
                                p: 0,
                            }}
                        >
                            <SaveButton label="כניסה" variant="contained" fullWidth color="secondary" />
                        </Toolbar>
                    }
                >
                    <TextInput source="tz" label="ת.ז" fullWidth variant="outlined" />
                </SimpleForm>
            </CardContent>
        </Card>
    </Box>
);
