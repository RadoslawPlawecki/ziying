"""Import, export and backups."""

from __future__ import annotations

import json
from datetime import datetime

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse, Response

from .. import (
    backup,
    db,
    importer,
)
from .common import clock, file_in, get_conn

router = APIRouter()


@router.post("/api/import")
def import_file(
    file: UploadFile = File(...),
    entity: str | None = Form(None),
    dry_run: bool = Form(True),
    conn=Depends(get_conn),
):
    """With `dry_run` only the report. Without it the file is checked the same way first; once nothing is wrong, a backup is made and
    then it is written."""
    data = importer.parse_upload(file.filename or "", file.file.read(), entity)
    checked = importer.import_content(conn, data, dry_run=True)
    if dry_run:
        return checked
    if checked["errors"]:
        return {**checked, "dry_run": False}
    backup.create_backup("before-import")
    return importer.import_content(conn, data, dry_run=False)


@router.get("/api/import/templates/{entity}.csv")
def csv_template(entity: str):
    if entity not in importer.CSV_HEADERS:
        raise HTTPException(404, "unknown entity")
    return Response(
        ",".join(importer.CSV_HEADERS[entity]) + "\n",
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{entity}.csv"'},
    )


@router.get("/api/export/words.csv")
def export_words_csv(conn=Depends(get_conn)):
    return Response(importer.words_csv(conn), media_type="text/csv", headers={"Content-Disposition": 'attachment; filename="words.csv"'})


@router.get("/api/export")
def export(now=Depends(clock), conn=Depends(get_conn)):
    data = importer.export_full(conn)
    stamp = datetime.now().strftime("%Y%m%d-%H%M")
    return Response(
        json.dumps(data, ensure_ascii=False, indent=1),
        media_type="application/json",
        headers={"Content-Disposition": f'attachment; filename="ziying-export-{stamp}.json"'},
    )


@router.post("/api/backups")
def make_backup():
    path = backup.create_backup("manual")
    return {"name": path.name, "path": str(path)}


@router.get("/api/backups")
def backups_list():
    return {"folder": str(db.backups_dir()), "data_folder": str(db.data_dir()), "backups": backup.list_backups()}


@router.get("/api/backups/{name}")
def backup_download(name: str):
    return FileResponse(file_in(db.backups_dir(), name), filename=name)
