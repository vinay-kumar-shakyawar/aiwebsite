import { useEffect, useRef, useState } from "react";
import { Paperclip, X } from "lucide-react";
import { toast } from "sonner";
import api, { formatError } from "../lib/api";
import "./EmailFiles.css";

export const FILE_TYPES = ".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.png,.jpg,.jpeg";
const MAX = 5;
const size = (bytes) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

/**
 * Files that go with an email as real attachments (not links). ``value`` is [{id, name}]. The owner picks from the
 * workspace's email file library or uploads a new file into it. ``onUploaded`` hears about each new library file.
 */
export default function EmailFiles({ wsId, value, onChange, library, onUploaded }) {
  const [open, setOpen] = useState(false);
  const [files, setFiles] = useState(library || null);
  const [busy, setBusy] = useState(false);
  const input = useRef(null);
  const base = `/workspaces/${wsId}/email-files`;

  useEffect(() => { if (library) setFiles(library); }, [library]);
  useEffect(() => {
    if (!open || files) return undefined;
    let live = true;
    api.get(base).then(({ data }) => { if (live) setFiles(data.files || []); }).catch(() => { if (live) setFiles([]); });
    return () => { live = false; };
  }, [open, files, base]);

  const add = (file) => { if (value.some((item) => item.id === file.id)) return; if (value.length >= MAX) { toast.error(`An email can carry at most ${MAX} files`); return; } onChange([...value, { id: file.id, name: file.name }]); setOpen(false); };
  const upload = async (file) => {
    if (!file) return;
    setBusy(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const { data } = await api.post(base, form);
      setFiles((current) => [data.file, ...(current || [])]);
      onUploaded?.(data.file);
      add(data.file);
    } catch (e) { toast.error(formatError(e.response?.data?.detail || e.message)); }
    setBusy(false);
    if (input.current) input.current.value = "";
  };
  const choices = (files || []).filter((file) => !value.some((item) => item.id === file.id));

  return <div className="ef">
    {value.length > 0 && <ul className="ef-chips" aria-label="Attached files">{value.map((file) => <li key={file.id}>
      <Paperclip size={13} aria-hidden="true" /><span>{file.name}</span>
      <button type="button" aria-label={`Remove ${file.name}`} onClick={() => onChange(value.filter((item) => item.id !== file.id))}><X size={13} /></button></li>)}</ul>}
    <div className="ef-bar">
      <button type="button" className="ef-attach" aria-expanded={open} disabled={busy || value.length >= MAX} onClick={() => setOpen((now) => !now)}>
        <Paperclip size={14} aria-hidden="true" />{busy ? "Uploading…" : "Attach a file"}</button>
      <span className="ef-note">Sent as a real attachment, not a link · up to 10 MB</span>
    </div>
    {open && <div className="ef-menu" role="dialog" aria-label="Attach a file">
      {files === null ? <p className="ef-empty" role="status">Loading your files…</p>
        : choices.length ? <ul>{choices.map((file) => <li key={file.id}><button type="button" onClick={() => add(file)}><Paperclip size={13} aria-hidden="true" /><span>{file.name}</span><small>{size(file.size)}</small></button></li>)}</ul>
          : <p className="ef-empty">{files.length ? "Every file in your library is attached." : "No files yet. Upload a brochure, price list or deck."}</p>}
      <button type="button" className="ef-upload" onClick={() => input.current?.click()}>Upload a new file</button>
      <input ref={input} type="file" hidden accept={FILE_TYPES} aria-label="Upload a file to attach" onChange={(event) => upload(event.target.files?.[0])} />
    </div>}
  </div>;
}
