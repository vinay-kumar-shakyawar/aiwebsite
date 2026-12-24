import { useEffect, useState } from "react";
import { toast } from "sonner";
import api, { formatError } from "../lib/api";
import { useAuth } from "../context/AuthContext";
import { canManage } from "./SettingsNav";
import SalesTeam from "./SalesTeam";
import Modal from "./Modal";
import "../pages/sections/LeadSources.css";

const ROLE = { sales_agent: ["Sales Agent", "Leads assigned to them"], channel_partner: ["Channel Partner", "Leads they introduced"] };

function InviteLink({ wsId, people, onClose, onManage }) {
  const [invite, setInvite] = useState({ person: "", email: "", link: "", busy: false });
  const create = async (event) => {
    event.preventDefault();
    setInvite((now) => ({ ...now, busy: true }));
    try {
      const { data } = await api.post(`/workspaces/${wsId}/members/invite`, { sales_person_id: invite.person, email: invite.email });
      setInvite((now) => ({ ...now, busy: false, link: `${window.location.origin}${data.invite_path}` }));
      window.dispatchEvent(new Event("crm:sales-team-updated"));
    } catch (e) { toast.error(formatError(e.response?.data?.detail || e.message)); setInvite((now) => ({ ...now, busy: false })); }
  };
  const copy = async () => { try { await navigator.clipboard.writeText(invite.link); toast.success("Invite link copied"); } catch { toast.error("Select the link and copy it"); } };
  if (!people.length) return <Modal title="Create Invite Link" onClose={onClose}
    footer={<><button type="button" className="st-btn" onClick={onClose}>Close</button><button type="button" className="st-btn" data-kind="primary" onClick={onManage}>Manage Team</button></>}>
    <p className="st-muted">Everyone on the team already has a login, or nobody has been added yet. Add a sales agent or channel partner first, then create their link.</p></Modal>;
  if (invite.link) return <Modal title="Invite Link Ready" subtitle={`Send it to ${invite.email}. It works once and expires in 7 days.`} onClose={onClose}
    footer={<><button type="button" className="st-btn" onClick={onClose}>Done</button><button type="button" className="st-btn" data-kind="primary" onClick={copy}>Copy link</button></>}>
    <input className="sm-input" aria-label="Invite link" readOnly value={invite.link} onFocus={(event) => event.target.select()} /></Modal>;
  return <Modal as="form" title="Create Invite Link" subtitle="The link gives one person a login that shows only their leads. You send it yourself." onClose={onClose} locked={invite.busy} onSubmit={create}
    footer={<><button type="button" className="st-btn" onClick={onClose} disabled={invite.busy}>Cancel</button><button className="st-btn" data-kind="primary" disabled={invite.busy || !invite.person}>{invite.busy ? "Creating…" : "Create link"}</button></>}>
    <label className="ls-field">Person
      <select className="sm-input" aria-label="Person to invite" required value={invite.person} onChange={(event) => setInvite({ ...invite, person: event.target.value, email: people.find((person) => person.id === event.target.value)?.email || "" })}><option value="" label="Choose a person" />{people.map((person) => <option key={person.id} value={person.id} label={`${person.name} (${ROLE[person.role]?.[0] || person.role})`} />)}</select></label>
    <label className="ls-field">Their login email
      <input className="sm-input" aria-label="Their login email" type="email" required placeholder="name@company.com" value={invite.email} onChange={(event) => setInvite({ ...invite, email: event.target.value })} /></label>
  </Modal>;
}

/** Settings > Workspace: who works in this workspace and which leads each person sees. */
export default function TeamAccess({ ws, plan }) {
  const { user } = useAuth() || {};
  const owner = canManage(ws, user);
  const [people, setPeople] = useState([]);
  const [access, setAccess] = useState({ items: [], invitations: [] });
  const [open, setOpen] = useState("");   // invite | team
  useEffect(() => {
    if (!owner) return undefined;
    let live = true;
    const load = () => {
      api.get(`/workspaces/${ws.id}/crm/sales-team`).then(({ data }) => { if (live) setPeople(data.items || []); }).catch(() => {});
      api.get(`/workspaces/${ws.id}/members`).then(({ data }) => { if (live) setAccess({ items: [], invitations: [], ...data }); }).catch(() => {});
    };
    load();
    window.addEventListener("crm:sales-team-updated", load);
    return () => { live = false; window.removeEventListener("crm:sales-team-updated", load); };
  }, [ws.id, owner]);
  const canInvite = people.filter((person) => person.active && !access.items.some((item) => item.sales_person_id === person.id && item.active));
  const status = (person) => {
    if (!person.active) return ["Inactive", ""];
    const member = access.items.find((item) => item.sales_person_id === person.id);
    if (member) return member.active ? ["Active", "ok"] : ["Access revoked", ""];
    return access.invitations.some((item) => item.sales_person_id === person.id) ? ["Invite sent", "warn"] : ["No login yet", ""];
  };
  const activePeople = people.filter((person) => person.active).length;
  const seats = plan?.limits?.team ? `${plan.usage.team} of ${plan.limits.team} seats used` : people.length ? `${activePeople} team member${activePeople === 1 ? "" : "s"}` : "";
  const close = () => setOpen("");

  return <section className="st-card" aria-label="Team & Access"><div className="st-head"><h2>Team & Access</h2>{seats && <span>{seats}</span>}</div>
    {!owner ? <p className="st-muted">Only the workspace owner can invite people.</p> : <>
      <div className="st-scroll"><table className="st-people"><thead><tr><th scope="col">Person</th><th scope="col">Role</th><th scope="col">Sees</th><th scope="col"><span className="sr-only">Status</span></th></tr></thead>
        <tbody>
          {ws.access_role !== "sales_agent" && <tr><td>{!ws.access_role || ws.access_role === "owner" ? user?.name || user?.email : "Workspace owner"}</td><td>Owner</td><td>All leads</td><td><span className="st-pill" data-tone="amber">Owner</span></td></tr>}
          {people.map((person) => { const [text, tone] = status(person); return <tr key={person.id}><td>{person.name}</td><td>{ROLE[person.role]?.[0] || person.role}</td><td>{ROLE[person.role]?.[1] || "Shared leads"}</td><td><span className="st-pill" data-tone={tone || undefined}>{text}</span></td></tr>; })}
        </tbody></table></div>
      <div className="st-foot"><button type="button" className="st-btn" data-kind="primary" onClick={() => setOpen("invite")}>Create Invite Link</button>
        <button type="button" className="st-btn" onClick={() => setOpen("team")}>Manage Team</button>
        <span>Links expire after 7 days.</span></div></>}
    {open === "invite" && owner && <InviteLink wsId={ws.id} people={canInvite} onClose={close} onManage={() => setOpen("team")} />}
    {open === "team" && owner && <Modal title="Manage Team" size="lg" onClose={close}><SalesTeam wsId={ws.id} invite={false} /></Modal>}
  </section>;
}
