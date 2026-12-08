import React, { useEffect, useMemo, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import Avatar from "@mui/material/Avatar";
import Chip from "@mui/material/Chip";
import IconButton from "@mui/material/IconButton";
import InputAdornment from "@mui/material/InputAdornment";
import MenuItem from "@mui/material/MenuItem";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableContainer from "@mui/material/TableContainer";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import TextField from "@mui/material/TextField";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import AddIcon from "@mui/icons-material/Add";
import SearchIcon from "@mui/icons-material/Search";
import EditOutlinedIcon from "@mui/icons-material/EditOutlined";
import LockResetIcon from "@mui/icons-material/LockReset";
import PersonOffOutlinedIcon from "@mui/icons-material/PersonOffOutlined";
import HowToRegOutlinedIcon from "@mui/icons-material/HowToRegOutlined";
import GroupsRoundedIcon from "@mui/icons-material/GroupsRounded";
import VerifiedUserOutlinedIcon from "@mui/icons-material/VerifiedUserOutlined";
import PersonOffRoundedIcon from "@mui/icons-material/PersonOffRounded";
import KeyRoundedIcon from "@mui/icons-material/KeyRounded";
import api from "../../api/client";
import { useAuth } from "../../auth/AuthContext";
import useAsync from "../../hooks/useAsync";
import { PageHeader, EmptyState, ErrorAlert, LoadingBlock, ConfirmDialog, KpiCard } from "../../components";
import { tokens, darkPillSx, softCardSx } from "../../components/notifications/notificationUtils";
import { fmtDateTime } from "../../utils/format";
import UserDialog from "./components/UserDialog";
import AdminResetPasswordDialog from "./components/AdminResetPasswordDialog";
import Toast from "./components/Toast";
import { ROLE_OPTIONS, ROLE_COLORS, roleLabel, idOf, listOf, namesFor, initials } from "./components/formUtils";

// Toast text for the welcome email outcome returned by POST /users (meta.welcomeEmail.status).
function welcomeToast(saved, meta) {
  const name = saved?.name || "the user";
  const status = meta?.welcomeEmail?.status;
  const created = `User ${saved?.name || ""} created.`.replace("  ", " ");
  switch (status) {
    case "logged":
      return { message: `${created} Welcome email stored in the email outbox (Notifications > Email log).` };
    case "sent":
      return { message: `${created} Welcome email sent to ${saved?.email || name}.` };
    case "queued":
      return { message: `${created} Welcome email queued for ${saved?.email || name}.` };
    case "skipped":
      return { message: `${created} Welcome email skipped: demo address domain. Give ${name} the sign-in details yourself.`, severity: "warning" };
    case "failed":
      return { message: `${created} The welcome email could not be sent. Check Notifications > Email log.`, severity: "warning" };
    default:
      return { message: created };
  }
}

function useDebounced(value, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export default function UsersPage() {
  const { user: me } = useAuth();
  const [q, setQ] = useState("");
  const [role, setRole] = useState("");
  const [clinicId, setClinicId] = useState("");
  const [active, setActive] = useState("all");
  const dq = useDebounced(q.trim());

  const [dialog, setDialog] = useState({ open: false, user: null });
  const [resetFor, setResetFor] = useState(null);
  const [confirm, setConfirm] = useState(null); // { user, action: "deactivate" | "activate" }
  const [actionError, setActionError] = useState(null);
  const [toast, setToast] = useState(null);
  const [busy, setBusy] = useState(false);

  const users = useAsync(() => {
    const params = {};
    if (dq) params.q = dq;
    if (role) params.role = role;
    if (clinicId) params.clinicId = clinicId;
    if (active !== "all") params.active = active;
    return api.get("/users", params);
  }, [dq, role, clinicId, active]);
  const clinicsReq = useAsync(() => api.get("/clinics"), []);
  const providersReq = useAsync(() => api.get("/providers"), []);

  const clinics = useMemo(() => listOf(clinicsReq.data), [clinicsReq.data]);
  const providers = useMemo(() => listOf(providersReq.data), [providersReq.data]);
  const rows = listOf(users.data);
  const total = users.data?.total ?? rows.length;
  const filtersOn = Boolean(dq || role || clinicId || active !== "all");
  // Headline counts for the current list (the API returns up to 200 users per request).
  const stats = useMemo(() => ({
    active: rows.filter((u) => u.isActive !== false).length,
    inactive: rows.filter((u) => u.isActive === false).length,
    mustChange: rows.filter((u) => u.mustChangePassword).length,
  }), [rows]);

  const onSaved = (saved, isEdit, meta) => {
    setDialog({ open: false, user: null });
    setToast(isEdit ? { message: "User updated." } : welcomeToast(saved, meta));
    users.reload();
  };

  const runConfirm = async () => {
    if (!confirm) return;
    const { user, action } = confirm;
    setActionError(null);
    setBusy(true);
    try {
      await api.post(`/users/${idOf(user)}/${action}`);
      setToast({ message: action === "deactivate" ? `${user.name} deactivated.` : `${user.name} reactivated.` });
      users.reload();
    } catch (err) {
      setActionError(err);
    } finally {
      setBusy(false);
      setConfirm(null);
    }
  };

  const clearFilters = () => { setQ(""); setRole(""); setClinicId(""); setActive("all"); };

  return (
    <Box>
      <PageHeader
        title="Users"
        subtitle="Staff accounts, what each person can do, and which clinics they can see"
        actions={
          <Button variant="contained" startIcon={<AddIcon />} onClick={() => setDialog({ open: true, user: null })} sx={darkPillSx}>
            New user
          </Button>
        }
      />

      <Box sx={{ display: "grid", gap: 2, mb: 2.5, gridTemplateColumns: { xs: "1fr 1fr", md: "repeat(4, 1fr)" } }}>
        <KpiCard label={filtersOn ? "Matching accounts" : "Staff accounts"} value={users.data ? total : undefined} loading={users.loading && !users.data}
          icon={<GroupsRoundedIcon fontSize="small" />} hint={filtersOn ? "With the current filters" : "All roles"} />
        <KpiCard label="Active" value={users.data ? stats.active : undefined} loading={users.loading && !users.data}
          icon={<VerifiedUserOutlinedIcon fontSize="small" />} hint="Can sign in" tone="success" />
        <KpiCard label="Inactive" value={users.data ? stats.inactive : undefined} loading={users.loading && !users.data}
          icon={<PersonOffRoundedIcon fontSize="small" />} hint="Sign-in blocked" />
        <KpiCard label="Password change due" value={users.data ? stats.mustChange : undefined} loading={users.loading && !users.data}
          icon={<KeyRoundedIcon fontSize="small" />} hint="Temporary password set" tone={stats.mustChange ? "warning" : "default"} />
      </Box>

      <Card sx={{ ...softCardSx, p: { xs: 1.5, sm: 2 }, mb: 2.5 }}>
        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr", md: "2fr 1fr 1fr 1fr" } }}>
          <TextField
            label="Search"
            placeholder="Name or email"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            size="small"
            slotProps={{ input: { startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> } }}
          />
          <TextField select label="Role" size="small" value={role} onChange={(e) => setRole(e.target.value)} slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}>
            <MenuItem value="">All roles</MenuItem>
            {ROLE_OPTIONS.map((r) => <MenuItem key={r.value} value={r.value}>{r.label}</MenuItem>)}
          </TextField>
          <TextField select label="Clinic" size="small" value={clinicId} onChange={(e) => setClinicId(e.target.value)} slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}>
            <MenuItem value="">All clinics</MenuItem>
            {clinics.map((c) => <MenuItem key={idOf(c)} value={idOf(c)}>{c.name}</MenuItem>)}
          </TextField>
          <TextField select label="Status" size="small" value={active} onChange={(e) => setActive(e.target.value)}>
            <MenuItem value="all">All statuses</MenuItem>
            <MenuItem value="true">Active</MenuItem>
            <MenuItem value="false">Inactive</MenuItem>
          </TextField>
        </Box>
      </Card>

      {actionError && <ErrorAlert error={actionError} />}
      {users.error && <ErrorAlert error={users.error} />}

      {users.loading && !users.data ? (
        <LoadingBlock />
      ) : rows.length === 0 && !users.error ? (
        <EmptyState
          title={filtersOn ? "No users match these filters" : "No users yet"}
          message={filtersOn ? "Try a different search or clear the filters." : "Create the first staff account."}
          action={filtersOn
            ? <Button onClick={clearFilters}>Clear filters</Button>
            : <Button variant="contained" startIcon={<AddIcon />} onClick={() => setDialog({ open: true, user: null })} sx={darkPillSx}>New user</Button>}
        />
      ) : rows.length > 0 ? (
        <Card sx={{ ...softCardSx, overflow: "hidden" }}>
          <TableContainer sx={{ maxWidth: "100%", overflowX: "auto" }}>
            <Table size="small" aria-label="Users" sx={{ "& td, & th": { px: { xs: 1, sm: 2 } } }}>
              <TableHead>
                <TableRow>
                  <TableCell>Name</TableCell>
                  <TableCell sx={{ display: { xs: "none", md: "table-cell" } }}>Email</TableCell>
                  <TableCell sx={{ display: { xs: "none", sm: "table-cell" } }}>Role</TableCell>
                  <TableCell sx={{ display: { xs: "none", lg: "table-cell" } }}>Clinics</TableCell>
                  <TableCell sx={{ display: { xs: "none", sm: "table-cell" } }}>Status</TableCell>
                  <TableCell sx={{ display: { xs: "none", md: "table-cell" } }}>Last sign-in</TableCell>
                  <TableCell align="right">Actions</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {rows.map((u) => {
                  const isMe = me && idOf(me) === idOf(u);
                  const userClinics = u.clinics?.length ? u.clinics : namesFor(u.clinicIds, clinics);
                  return (
                    <TableRow key={idOf(u)} hover>
                      <TableCell sx={{ minWidth: 160 }}>
                        <Box sx={{ display: "flex", gap: 1.5, alignItems: "flex-start" }}>
                        <Avatar sx={{ width: 36, height: 36, fontSize: "0.85rem", fontWeight: 600, bgcolor: u.isActive === false ? "action.disabledBackground" : tokens.accentSoft, color: u.isActive === false ? "text.secondary" : tokens.accent, display: { xs: "none", sm: "flex" } }} aria-hidden="true">
                          {initials(u.name)}
                        </Avatar>
                        <Box sx={{ minWidth: 0 }}>
                        <Typography variant="body2" sx={{ fontWeight: 600, color: tokens.ink }}>
                          {u.name}{isMe ? " (you)" : ""}
                        </Typography>
                        <Typography variant="caption" color="text.secondary" sx={{ display: { xs: "block", md: "none" }, overflowWrap: "anywhere" }}>
                          {u.email}
                        </Typography>
                        {u.jobTitle && (
                          <Typography variant="caption" color="text.secondary" sx={{ display: "block" }}>{u.jobTitle}</Typography>
                        )}
                        <Chip size="small" label={roleLabel(u.role)} color={ROLE_COLORS[u.role] || "default"}
                          sx={{ mt: 0.5, mr: 0.5, display: { xs: "inline-flex", sm: "none" } }} />
                        {u.isActive === false && (
                          <Chip size="small" label="Inactive" variant="outlined" sx={{ mt: 0.5, mr: 0.5, display: { xs: "inline-flex", sm: "none" } }} />
                        )}
                        {u.mustChangePassword && <Chip size="small" color="warning" variant="outlined" label="Must change password" sx={{ mt: 0.5 }} />}
                        </Box>
                        </Box>
                      </TableCell>
                      <TableCell sx={{ display: { xs: "none", md: "table-cell" }, whiteSpace: "nowrap" }}>{u.email}</TableCell>
                      <TableCell sx={{ display: { xs: "none", sm: "table-cell" } }}>
                        <Chip size="small" label={roleLabel(u.role)} color={ROLE_COLORS[u.role] || "default"} />
                        {u.provider?.displayName && (
                          <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 0.5 }}>
                            {u.provider.displayName}
                          </Typography>
                        )}
                      </TableCell>
                      <TableCell sx={{ display: { xs: "none", lg: "table-cell" } }}>
                        {u.role === "Admin" && !(u.clinicIds || []).length ? (
                          <Typography variant="body2" color="text.secondary">All clinics</Typography>
                        ) : (
                          <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.5 }}>
                            {userClinics.map((c) => (
                              <Tooltip key={idOf(c) || c.code} title={c.name || ""}>
                                <Chip size="small" variant="outlined" label={c.code || c.name} />
                              </Tooltip>
                            ))}
                            {!userClinics.length && <Typography variant="body2" color="text.secondary">None</Typography>}
                          </Box>
                        )}
                      </TableCell>
                      <TableCell sx={{ display: { xs: "none", sm: "table-cell" } }}>
                        {u.isActive === false
                          ? <Chip size="small" label="Inactive" color="default" variant="outlined" />
                          : <Chip size="small" label="Active" color="success" variant="outlined" />}
                      </TableCell>
                      <TableCell sx={{ display: { xs: "none", md: "table-cell" }, whiteSpace: "nowrap" }}>
                        {u.lastLoginAt ? fmtDateTime(u.lastLoginAt) : <Typography variant="body2" color="text.secondary">Never</Typography>}
                      </TableCell>
                      <TableCell align="right" sx={{ whiteSpace: "nowrap" }}>
                        <Tooltip title="Edit">
                          <IconButton size="small" aria-label={`Edit ${u.name}`} onClick={() => setDialog({ open: true, user: u })}>
                            <EditOutlinedIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                        <Tooltip title="Reset password">
                          <IconButton size="small" aria-label={`Reset password for ${u.name}`} onClick={() => setResetFor(u)}>
                            <LockResetIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                        {u.isActive === false ? (
                          <Tooltip title="Activate">
                            <IconButton size="small" color="success" aria-label={`Activate ${u.name}`}
                              onClick={() => setConfirm({ user: u, action: "activate" })}>
                              <HowToRegOutlinedIcon fontSize="small" />
                            </IconButton>
                          </Tooltip>
                        ) : (
                          <Tooltip title={isMe ? "You cannot deactivate your own account" : "Deactivate"}>
                            <span>
                              <IconButton size="small" color="error" aria-label={`Deactivate ${u.name}`} disabled={isMe}
                                onClick={() => setConfirm({ user: u, action: "deactivate" })}>
                                <PersonOffOutlinedIcon fontSize="small" />
                              </IconButton>
                            </span>
                          </Tooltip>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableContainer>
          <Box sx={{ px: 2.5, py: 1.5, borderTop: `1px solid ${tokens.line}` }}>
            <Typography variant="caption" color="text.secondary">
              Showing {rows.length} of {total} user{total === 1 ? "" : "s"}
            </Typography>
          </Box>
        </Card>
      ) : null}

      <UserDialog
        open={dialog.open}
        user={dialog.user}
        isSelf={Boolean(me && dialog.user && idOf(me) === idOf(dialog.user))}
        clinics={clinics}
        providers={providers}
        onClose={() => setDialog({ open: false, user: null })}
        onSaved={onSaved}
      />
      <AdminResetPasswordDialog
        open={Boolean(resetFor)}
        user={resetFor}
        onClose={() => setResetFor(null)}
        onSaved={() => {
          setToast({ message: `Temporary password set for ${resetFor?.name}. They must change it at next sign-in.` });
          setResetFor(null);
          users.reload();
        }}
      />
      <ConfirmDialog
        open={Boolean(confirm)}
        title={confirm?.action === "deactivate" ? "Deactivate user?" : "Activate user?"}
        message={confirm?.action === "deactivate"
          ? `${confirm?.user?.name} will no longer be able to sign in. Their history and audit records are kept.`
          : `${confirm?.user?.name} will be able to sign in again with their existing password.`}
        confirmText={confirm?.action === "deactivate" ? "Deactivate" : "Activate"}
        onConfirm={runConfirm}
        onClose={() => { if (!busy) setConfirm(null); }}
        busy={busy}
        tone={confirm?.action === "deactivate" ? "error" : "primary"}
      />
      <Toast toast={toast} onClose={() => setToast(null)} />
    </Box>
  );
}
