"""Files the workspace can attach to emails it sends to leads (a brochure, a price list, a deck).

Sales emails carry the file itself, not a link: a link from a stranger looks suspicious to a lead and to spam filters.
Each file is stored whole in ``email_files`` (at most MAX_BYTES, so a document fits in one MongoDB record and in the
attachment limits of Gmail and most SMTP servers). An automation email step or the crew names files by id;
``load_attachments`` turns those ids into (name, mime, bytes) for connectors.send_workspace_email.
"""
import logging
import re
from datetime import datetime, timezone

from bson import Binary, ObjectId
from fastapi import APIRouter, File, HTTPException, Request, UploadFile
from fastapi.responses import Response

router = APIRouter(prefix="/workspaces/{ws_id}/email-files", tags=["Email files"])
logger = logging.getLogger(__name__)
COLLECTION = "email_files"
MAX_BYTES = 10 * 1024 * 1024        # per file
MAX_PER_EMAIL = 5
MAX_EMAIL_BYTES = 20 * 1024 * 1024  # all files of one email together, under Gmail's 25 MB once encoded
MAX_FILES = 100
TYPES = {
    ".pdf": "application/pdf",
    ".doc": "application/msword",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".xls": "application/vnd.ms-excel",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ".ppt": "application/vnd.ms-powerpoint",
    ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
}
# What the first bytes of each kind look like, so a renamed program cannot be sent to leads as a "PDF".
MAGIC = {".pdf": (b"%PDF-",), ".docx": (b"PK",), ".xlsx": (b"PK",), ".pptx": (b"PK",),
         ".doc": (b"\xd0\xcf\x11\xe0",), ".xls": (b"\xd0\xcf\x11\xe0",), ".ppt": (b"\xd0\xcf\x11\xe0",),
         ".png": (b"\x89PNG",), ".jpg": (b"\xff\xd8\xff",), ".jpeg": (b"\xff\xd8\xff",)}
UNSAFE_NAME = re.compile(r'[\x00-\x1f\x7f/\\:*?"<>|]+')


class MissingFile(Exception):
    """An email names a file that was removed from the library."""


def now_iso():
    return datetime.now(timezone.utc).isoformat()


def clean_name(filename):
    name = UNSAFE_NAME.sub(" ", str(filename or "")).strip(" .")
    return " ".join(name.split())[:120] or "file"


def extension(name):
    lower = str(name or "").lower()
    return next((ext for ext in TYPES if lower.endswith(ext)), "")


def checked_file(filename, data):
    """(clean name, mime) for a file leads may receive, or HTTPException. Nothing is opened or run."""
    name = clean_name(filename)
    ext = extension(name)
    if not ext:
        raise HTTPException(415, "Attach a PDF, Word, Excel, PowerPoint, PNG or JPG file.")
    if not data:
        raise HTTPException(422, "This file is empty.")
    if len(data) > MAX_BYTES:
        raise HTTPException(413, "This file is larger than 10 MB. Attach a smaller file.")
    if not data.startswith(MAGIC[ext]):
        raise HTTPException(415, f"This file is not a real {ext[1:].upper()} file.")
    return name, TYPES[ext]


def file_out(row):
    return {"id": str(row["_id"]), "name": row["name"], "mime": row["mime"], "size": row["size"],
            "source": row.get("source") or "upload", "created_at": row.get("created_at")}


def valid_ids(ids, limit=MAX_PER_EMAIL):
    """Unique valid ids, in order, at most ``limit``."""
    out = []
    for value in ids or []:
        value = str(value or "").strip()
        if ObjectId.is_valid(value) and value not in out:
            out.append(value)
    return out[:limit]


async def save_file(db, ws_id, filename, data, *, source="upload", agent_id=""):
    """Store one checked file and return it as file_out. Raises HTTPException for a file leads may not receive."""
    name, mime = checked_file(filename, data)
    if await db[COLLECTION].count_documents({"workspace_id": ws_id}) >= MAX_FILES:
        raise HTTPException(409, f"Your file library is full ({MAX_FILES} files). Remove a file you no longer send.")
    doc = {"workspace_id": ws_id, "name": name, "mime": mime, "size": len(data), "data": Binary(data),
           "source": source, "agent_id": agent_id, "created_at": now_iso()}
    result = await db[COLLECTION].insert_one(doc)
    doc["_id"] = result.inserted_id
    return file_out(doc)


async def list_files(db, ws_id):
    rows = await db[COLLECTION].find({"workspace_id": ws_id}, {"data": 0}).sort("created_at", -1).to_list(MAX_FILES)
    return [file_out(row) for row in rows]


async def file_names(db, ws_id, ids):
    """{id: name} for the ids that still exist."""
    ids = valid_ids(ids, MAX_FILES)
    if not ids:
        return {}
    rows = await db[COLLECTION].find({"workspace_id": ws_id, "_id": {"$in": [ObjectId(value) for value in ids]}},
                                     {"name": 1}).to_list(len(ids))
    return {str(row["_id"]): row["name"] for row in rows}


async def load_attachments(db, ws_id, ids):
    """[{name, mime, data}] for an email, in the given order. Raises MissingFile when one was removed."""
    ids = valid_ids(ids)
    if not ids:
        return []
    rows = await db[COLLECTION].find({"workspace_id": ws_id, "_id": {"$in": [ObjectId(value) for value in ids]}}).to_list(len(ids))
    found = {str(row["_id"]): row for row in rows}
    missing = [value for value in ids if value not in found]
    if missing:
        raise MissingFile(f"{len(missing)} attached file(s) were removed from your file library")
    files = [{"name": found[value]["name"], "mime": found[value]["mime"], "data": bytes(found[value]["data"])} for value in ids]
    if sum(len(item["data"]) for item in files) > MAX_EMAIL_BYTES:
        raise MissingFile("The attached files are larger than 20 MB together")
    return files


async def member(request, ws_id, *, owner=False):
    from workspace_access import member_context
    if not ObjectId.is_valid(ws_id):
        raise HTTPException(404, "Workspace not found")
    _, workspace, membership = await member_context(request, request.app.state.db, ws_id)
    if owner and membership.get("role") != "owner":
        raise HTTPException(403, "Only the workspace owner can change the email file library")
    return request.app.state.db, workspace


@router.get("")
async def get_files(ws_id: str, request: Request):
    db, _ = await member(request, ws_id)
    return {"files": await list_files(db, ws_id), "max_bytes": MAX_BYTES, "max_per_email": MAX_PER_EMAIL, "types": sorted(TYPES)}


@router.post("")
async def upload_file(ws_id: str, request: Request, file: UploadFile = File(...)):
    db, _ = await member(request, ws_id, owner=True)
    data = await file.read(MAX_BYTES + 1)
    return {"file": await save_file(db, ws_id, file.filename, data)}


@router.get("/{file_id}")
async def download_file(ws_id: str, file_id: str, request: Request):
    db, _ = await member(request, ws_id)
    row = await db[COLLECTION].find_one({"_id": ObjectId(file_id), "workspace_id": ws_id}) if ObjectId.is_valid(file_id) else None
    if not row:
        raise HTTPException(404, "That file was removed")
    safe = row["name"].encode("ascii", "replace").decode().replace('"', "")
    return Response(bytes(row["data"]), media_type=row["mime"], headers={"Content-Disposition": f'attachment; filename="{safe}"',
                                                                        "X-Content-Type-Options": "nosniff"})


@router.delete("/{file_id}")
async def delete_file(ws_id: str, file_id: str, request: Request):
    db, _ = await member(request, ws_id, owner=True)
    removed = await db[COLLECTION].delete_one({"_id": ObjectId(file_id), "workspace_id": ws_id}) if ObjectId.is_valid(file_id) else None
    if not removed or not removed.deleted_count:
        raise HTTPException(404, "That file was already removed")
    return {"ok": True}
