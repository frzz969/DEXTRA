"""Work package, task, dan penugasan agen.

Aturan yang berlaku untuk seluruh operasi tulis di modul ini:

- `tenant_id` selalu berasal dari identitas pemanggil (`require_tenant`), tidak
  pernah dari body permintaan.
- Setiap resource dicari lewat `scope_to_tenant`, jadi resource tenant lain
  berakhir 404 — bukan 403, yang akan mengonfirmasi keberadaannya.
- Relasi yang menyeberang tenant (work package induk, agen yang ditugaskan)
  ditolak dengan 404 sebelum baris apa pun ditulis.
"""
from __future__ import annotations

from datetime import datetime, timezone

from pydantic import BaseModel, Field
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ...core.authz import require_tenant, scope_to_tenant
from ...core.security import CallerContext, get_caller, require_capability
from ...database.base import new_id
from ...database.session import get_db
from ...governance.mandate import MandateError, check_agent_enforcement
from ...models.governance import Mandate
from ...models.tasks import WORK_STATUSES, Task, WorkPackage
from ...models.workforce import Agent, AgentAssignment, effective_lifecycle_status
from ...repositories import audit as audit_repo

router = APIRouter(tags=["tasks"])

PRIORITIES = ("low", "normal", "high", "urgent")


class TaskCreate(BaseModel):
    work_package_id: str
    title: str = Field(min_length=1, max_length=200)
    description: str = ""
    mandate_id: str | None = None


class WorkPackageUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    status: str | None = None
    priority: str | None = None
    due_at: datetime | None = None
    mandate_id: str | None = None


class TaskUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=8000)
    status: str | None = None
    sort_order: int | None = Field(default=None, ge=0)
    mandate_id: str | None = None


class TransitionRequest(BaseModel):
    to_status: str
    mandate_id: str | None = None

class AssignmentCreate(BaseModel):
    agent_slug: str = Field(min_length=1, max_length=64)
    role: str = Field(default="executor", min_length=1, max_length=64)
    mandate_id: str | None = None


_TASK_MANDATE_ACTIONS = frozenset({"create_task", "task"})

# Per-operation mandate binding. operation -> (allowed mandate action_types,
# action_type passed to agent enforcement/delegation checks):
#   create     -> {create_task, task}                    -> create_task
#   update     -> {update_task, create_task, task}       -> update_task
#   delete     -> {delete_task, create_task, task}       -> delete_task
#   transition -> {transition_task, create_task, task}   -> transition_task
#   assign     -> {assign_task, create_task, task}       -> assign_task
# "create_task"/"task" remain accepted for every operation (blanket residual:
# a create mandate can still drive sibling operations), but a mandate issued
# for a narrower operation no longer satisfies unrelated operations.
_TASK_MANDATE_OPERATIONS: dict[str, tuple[frozenset[str], str]] = {
    "create": (frozenset({"create_task", "task"}), "create_task"),
    "update": (frozenset({"update_task", "create_task", "task"}), "update_task"),
    "delete": (frozenset({"delete_task", "create_task", "task"}), "delete_task"),
    "transition": (frozenset({"transition_task", "create_task", "task"}), "transition_task"),
    "assign": (frozenset({"assign_task", "create_task", "task"}), "assign_task"),
}


def _require_mandate_for_nonhuman(
    db: Session, caller: CallerContext, mandate_id: str | None, operation: str = "create"
) -> str | None:
    """Non-session callers need a usable, tenant-scoped, task-action mandate.

    Session (human) callers unchanged. Mandates are single-use by design:
    each nonhuman task write needs its own mandate. The nonce is consumed
    atomically (``nonce_used_at IS NULL`` guard, rowcount must be 1) so a
    mandate cannot be replayed across two writes, even concurrently.
    Consumption commits immediately, before the handler body runs: the
    mandate burns on the attempted write and its allow audit survives a
    downstream 404/422; downstream failure does not refund the mandate.
    Reuse-denial likewise commits its audit before raising. Returns the
    consumed mandate_id (None for session callers).
    """
    if caller.auth_kind == "session":
        return None
    if not mandate_id:
        raise HTTPException(
            status_code=403,
            detail={"code": "MANDATE_REQUIRED", "message": "mandate_id wajib diisi untuk pemanggil non-sesi."},
        )
    allowed_actions, enforcement_action = _TASK_MANDATE_OPERATIONS.get(
        operation, _TASK_MANDATE_OPERATIONS["create"]
    )
    mandate = db.get(Mandate, mandate_id)
    if (
        mandate is None
        or mandate.tenant_id != caller.tenant_id
        or not mandate.is_usable()
        or (mandate.action_type or "").lower() not in allowed_actions
    ):
        raise HTTPException(
            status_code=403,
            detail={"code": "MANDATE_NOT_FOUND", "message": "Mandate tidak ditemukan atau tidak berlaku untuk aksi task."},
        )
    actor = caller.principal_id or caller.email or caller.scope
    # Owner binding: a mandate belongs to the plan creator principal stored
    # at issuance (owner_principal_id); another principal may not spend it.
    if mandate.owner_principal_id and mandate.owner_principal_id != caller.principal_id:
        audit_repo.append_event(
            db,
            event_type="mandate_owner_mismatch_denied",
            actor=actor,
            scope=caller.scope,
            action="consume_mandate",
            resource=mandate.id,
            decision="deny",
            plan_id=mandate.plan_id,
            mandate_id=mandate.id,
            tenant_id=caller.tenant_id,
            detail={"code": "MANDATE_OWNER_MISMATCH", "operation": operation},
        )
        db.commit()  # deny audit must survive; no business write follows
        raise HTTPException(
            status_code=403,
            detail={"code": "MANDATE_OWNER_MISMATCH", "message": "Mandate ini milik principal lain."},
        )
    # Agent enforcement at consume time: a mandate bound to an agent is
    # re-checked (lifecycle + delegation) for this operation before the
    # nonce burns, so suspension/revocation after issuance fails here too.
    if mandate.agent_id:
        agent = db.scalar(
            select(Agent).where(Agent.id == mandate.agent_id, Agent.tenant_id == caller.tenant_id)
        )
        agent_code = None
        if agent is None:
            agent_code = "AGENT_NOT_FOUND"
        else:
            try:
                check_agent_enforcement(
                    db, agent=agent, action_type=enforcement_action,
                    tenant_id=caller.tenant_id, now=datetime.now(timezone.utc),
                )
            except MandateError as exc:
                agent_code = exc.code
        if agent_code:
            audit_repo.append_event(
                db,
                event_type="agent_enforcement_denied",
                actor=actor,
                scope=caller.scope,
                action="consume_mandate",
                resource=mandate.agent_id,
                decision="deny",
                plan_id=mandate.plan_id,
                mandate_id=mandate.id,
                tenant_id=caller.tenant_id,
                detail={"code": agent_code, "agent_id": mandate.agent_id,
                        "action_type": enforcement_action, "operation": operation},
            )
            db.commit()  # deny audit must survive; no business write follows
            raise HTTPException(
                status_code=403,
                detail={"code": agent_code, "message": "Enforcement agen untuk aksi task ini ditolak."},
            )
    result = db.execute(
        update(Mandate)
        .where(Mandate.id == mandate.id, Mandate.nonce_used_at.is_(None))
        .values(nonce_used_at=datetime.now(timezone.utc))
        .execution_options(synchronize_session=False)
    )
    if result.rowcount != 1:
        audit_repo.append_event(
            db,
            event_type="mandate_reuse_denied",
            actor=actor,
            scope=caller.scope,
            action="consume_mandate",
            resource=mandate.id,
            decision="deny",
            plan_id=mandate.plan_id,
            mandate_id=mandate.id,
            tenant_id=caller.tenant_id,
            detail={"code": "MANDATE_REUSED"},
        )
        db.commit()  # deny audit must survive; no business write follows
        raise HTTPException(
            status_code=403,
            detail={"code": "MANDATE_REUSED", "message": "Mandate sudah pernah dipakai; setiap penulisan task non-sesi memerlukan mandate tersendiri."},
        )
    audit_repo.append_event(
        db,
        event_type="mandate_consumed",
        actor=actor,
        scope=caller.scope,
        action="consume_mandate",
        resource=mandate.id,
        decision="allow",
        plan_id=mandate.plan_id,
        mandate_id=mandate.id,
        tenant_id=caller.tenant_id,
        detail={"code": "MANDATE_CONSUMED"},
    )
    db.commit()  # consume commits before handler body; no refund on downstream failure
    return mandate.id


def _audit_agent_write(
    db: Session,
    caller: CallerContext,
    *,
    mandate_id: str | None,
    resource: str,
    operation: str,
    event_type: str,
    detail: dict | None = None,
) -> None:
    """Audit a successful non-session write (3a). Session-human writes are
    not audited here: this module historically did not audit those paths,
    and adding noise there is out of scope."""
    if caller.auth_kind == "session":
        return
    actor = caller.principal_id or caller.email or caller.scope
    merged = {"mandate_id": mandate_id or "", "operation": operation}
    if detail:
        merged.update(detail)
    audit_repo.append_event(
        db,
        event_type=event_type,
        actor=actor,
        scope=caller.scope,
        action=operation,
        resource=resource,
        decision="allow",
        mandate_id=mandate_id or "",
        tenant_id=caller.tenant_id,
        detail=merged,
    )


def _resolve_package(db: Session, package_id: str, caller: CallerContext) -> WorkPackage:
    package = db.scalar(
        scope_to_tenant(select(WorkPackage).where(WorkPackage.id == package_id), WorkPackage, caller)
    )
    if package is None:
        raise HTTPException(status_code=404, detail="Work package tidak ditemukan.")
    return package


def _resolve_task(db: Session, task_id: str, caller: CallerContext) -> Task:
    task = db.scalar(scope_to_tenant(select(Task).where(Task.id == task_id), Task, caller))
    if task is None:
        raise HTTPException(status_code=404, detail="Task tidak ditemukan.")
    return task


def _serialize_task(task: Task) -> dict:
    return {
        "id": task.id,
        "work_package_id": task.work_package_id,
        "title": task.title,
        "status": task.status,
        "description": task.description,
        "sort_order": task.sort_order,
        "assigned_agent_id": task.assigned_agent_id,
        "created_at": task.created_at.isoformat() if task.created_at else None,
        "updated_at": task.updated_at.isoformat() if task.updated_at else None,
    }


def _drop_assignments(db: Session, task_ids: list[str]) -> None:
    """Hapus penugasan milik task yang akan ikut terhapus.

    Foreign key `ON DELETE CASCADE` menanganinya di PostgreSQL, tetapi SQLite
    tidak menegakkan FK secara default. Menghapusnya eksplisit membuat kedua
    dialek berperilaku sama, bukan bergantung pada pengaturan server.
    """
    if not task_ids:
        return
    rows = db.scalars(
        select(AgentAssignment).where(AgentAssignment.task_id.in_(task_ids))
    ).all()
    for row in rows:
        db.delete(row)


def _task_id(db: Session, package: WorkPackage) -> str:
    """ID deterministik, tetapi tidak menabrak baris yang sudah ada.

    Penghapusan task membuat `len(tasks) + 1` bisa menunjuk ID yang masih hidup,
    jadi kandidat diperiksa dulu.
    """
    candidate = f"tsk_{len(package.tasks) + 1:04d}_{package.id[-6:]}"
    if db.get(Task, candidate) is None:
        return candidate
    return new_id("tsk")


@router.get("/work-packages")
def list_work_packages(
    db: Session = Depends(get_db), caller: CallerContext = Depends(get_caller)
) -> dict:
    rows = db.scalars(
        scope_to_tenant(select(WorkPackage), WorkPackage, caller).order_by(WorkPackage.created_at.desc())
    ).all()
    return {
        "items": [
            {
                "id": wp.id,
                "title": wp.title,
                "status": wp.status,
                "priority": wp.priority,
                "task_count": len(wp.tasks),
                "due_at": wp.due_at.isoformat() if wp.due_at else None,
            }
            for wp in rows
        ]
    }


@router.get("/work-packages/{package_id}")
def get_work_package(
    package_id: str,
    db: Session = Depends(get_db),
    caller: CallerContext = Depends(get_caller),
) -> dict:
    package = _resolve_package(db, package_id, caller)
    return {
        "id": package.id,
        "title": package.title,
        "status": package.status,
        "priority": package.priority,
        "org_id": package.org_id,
        "tenant_id": package.tenant_id,
        "due_at": package.due_at.isoformat() if package.due_at else None,
        "created_at": package.created_at.isoformat() if package.created_at else None,
        "tasks": [
            {
                "id": task.id,
                "title": task.title,
                "description": task.description,
                "status": task.status,
                "assigned_agent_id": task.assigned_agent_id,
                "sort_order": task.sort_order,
            }
            for task in package.tasks
        ],
    }


@router.patch("/work-packages/{package_id}")
def update_work_package(
    package_id: str,
    payload: WorkPackageUpdate,
    db: Session = Depends(get_db),
    caller: CallerContext = Depends(require_capability("create_request")),
) -> dict:
    require_tenant(caller)
    consumed_mandate_id = _require_mandate_for_nonhuman(db, caller, payload.mandate_id, "update")
    package = _resolve_package(db, package_id, caller)

    if payload.status is not None and payload.status not in WORK_STATUSES:
        raise HTTPException(
            status_code=422,
            detail=f"Status work package tidak dikenal. Pilihan: {', '.join(WORK_STATUSES)}.",
        )
    if payload.priority is not None and payload.priority not in PRIORITIES:
        raise HTTPException(
            status_code=422,
            detail=f"Prioritas tidak dikenal. Pilihan: {', '.join(PRIORITIES)}.",
        )

    for name in ("title", "status", "priority", "due_at"):
        value = getattr(payload, name)
        if value is not None:
            setattr(package, name, value)

    _audit_agent_write(db, caller, mandate_id=consumed_mandate_id, resource=package.id,
                       operation="update_work_package", event_type="work_package_written_by_agent")
    db.commit()
    return {
        "id": package.id,
        "title": package.title,
        "status": package.status,
        "priority": package.priority,
    }


@router.delete("/work-packages/{package_id}")
def delete_work_package(
    package_id: str,
    mandate_id: str | None = None,
    db: Session = Depends(get_db),
    caller: CallerContext = Depends(require_capability("create_request")),
) -> dict:
    require_tenant(caller)
    consumed_mandate_id = _require_mandate_for_nonhuman(db, caller, mandate_id, "delete")
    package = _resolve_package(db, package_id, caller)
    _drop_assignments(db, [task.id for task in package.tasks])
    db.delete(package)
    _audit_agent_write(db, caller, mandate_id=consumed_mandate_id, resource=package_id,
                       operation="delete_work_package", event_type="work_package_written_by_agent")
    db.commit()
    return {"deleted": True, "id": package_id}


@router.get("/tasks")
def list_tasks(db: Session = Depends(get_db), caller: CallerContext = Depends(get_caller)) -> dict:
    rows = db.scalars(
        scope_to_tenant(select(Task), Task, caller).order_by(Task.sort_order, Task.created_at)
    ).all()
    return {"items": [_serialize_task(t) for t in rows]}


@router.post("/tasks", status_code=201)
def create_task(
    payload: TaskCreate,
    db: Session = Depends(get_db),
    caller: CallerContext = Depends(require_capability("create_request")),
) -> dict:
    tenant_id = require_tenant(caller)
    consumed_mandate_id = _require_mandate_for_nonhuman(db, caller, payload.mandate_id, "create")
    #: Relasi lintas tenant ditolak 404 (bukan 403) agar keberadaan package
    #: tenant lain tidak terkonfirmasi. tenant_id selalu dari caller.
    package = _resolve_package(db, payload.work_package_id, caller)
    task = Task(
        id=_task_id(db, package),
        work_package_id=package.id,
        title=payload.title,
        description=payload.description,
        tenant_id=tenant_id,
    )
    db.add(task)
    _audit_agent_write(db, caller, mandate_id=consumed_mandate_id, resource=task.id,
                       operation="create_task", event_type="task_written_by_agent",
                       detail={"work_package_id": package.id})
    db.commit()
    return {"id": task.id, "status": task.status}


@router.patch("/tasks/{task_id}")
def update_task(
    task_id: str,
    payload: TaskUpdate,
    db: Session = Depends(get_db),
    caller: CallerContext = Depends(require_capability("create_request")),
) -> dict:
    require_tenant(caller)
    consumed_mandate_id = _require_mandate_for_nonhuman(db, caller, payload.mandate_id, "update")
    task = _resolve_task(db, task_id, caller)

    if payload.status is not None and payload.status not in WORK_STATUSES:
        raise HTTPException(
            status_code=422,
            detail=f"Status task tidak dikenal. Pilihan: {', '.join(WORK_STATUSES)}.",
        )

    for name in ("title", "description", "status", "sort_order"):
        value = getattr(payload, name)
        if value is not None:
            setattr(task, name, value)

    _audit_agent_write(db, caller, mandate_id=consumed_mandate_id, resource=task.id,
                       operation="update_task", event_type="task_written_by_agent")
    db.commit()
    return _serialize_task(task)


@router.delete("/tasks/{task_id}")
def delete_task(
    task_id: str,
    mandate_id: str | None = None,
    db: Session = Depends(get_db),
    caller: CallerContext = Depends(require_capability("create_request")),
) -> dict:
    require_tenant(caller)
    consumed_mandate_id = _require_mandate_for_nonhuman(db, caller, mandate_id, "delete")
    task = _resolve_task(db, task_id, caller)
    _drop_assignments(db, [task.id])
    db.delete(task)
    _audit_agent_write(db, caller, mandate_id=consumed_mandate_id, resource=task_id,
                       operation="delete_task", event_type="task_written_by_agent")
    db.commit()
    return {"deleted": True, "id": task_id}


@router.get("/tasks/{task_id}/assignments")
def list_assignments(
    task_id: str, db: Session = Depends(get_db), caller: CallerContext = Depends(get_caller)
) -> dict:
    task = _resolve_task(db, task_id, caller)
    rows = db.scalars(
        select(AgentAssignment).where(AgentAssignment.task_id == task.id).order_by(AgentAssignment.id)
    ).all()
    return {
        "items": [
            {"id": row.id, "task_id": row.task_id, "agent_id": row.agent_id, "role": row.role}
            for row in rows
        ]
    }


@router.post("/tasks/{task_id}/assignments", status_code=201)
def assign_agent(
    task_id: str,
    payload: AssignmentCreate,
    db: Session = Depends(get_db),
    caller: CallerContext = Depends(require_capability("create_request")),
) -> dict:
    """Tugaskan agen ke task. Keduanya harus milik tenant pemanggil.

    Idempoten: menugaskan agen yang sama dengan peran yang sama mengembalikan
    baris yang sudah ada, bukan menggandakannya.
    """
    tenant_id = require_tenant(caller)
    consumed_mandate_id = _require_mandate_for_nonhuman(db, caller, payload.mandate_id, "assign")
    task = _resolve_task(db, task_id, caller)
    agent = db.scalar(
        scope_to_tenant(select(Agent).where(Agent.slug == payload.agent_slug), Agent, caller)
    )
    if agent is None:
        raise HTTPException(status_code=404, detail="Agen tidak ditemukan.")
    lifecycle = effective_lifecycle_status(agent.lifecycle_status)
    if lifecycle != "ACTIVE":
        audit_repo.append_event(
            db,
            event_type="agent_assignment_denied",
            actor=caller.principal_id or caller.email or caller.scope,
            scope=caller.scope,
            action="assign_agent",
            resource=task.id,
            decision="deny",
            mandate_id=consumed_mandate_id or "",
            tenant_id=caller.tenant_id,
            detail={"code": "AGENT_NOT_ACTIVE", "agent_id": agent.id, "lifecycle_status": lifecycle},
        )
        db.commit()  # deny audit must survive; no business write follows
        raise HTTPException(
            status_code=409,
            detail={"code": "AGENT_NOT_ACTIVE", "message": "Agen tidak berstatus ACTIVE efektif; penugasan ditolak."},
        )

    existing = db.scalar(
        select(AgentAssignment).where(
            AgentAssignment.task_id == task.id,
            AgentAssignment.agent_id == agent.id,
            AgentAssignment.role == payload.role,
        )
    )
    if existing is not None:
        return {
            "id": existing.id,
            "task_id": existing.task_id,
            "agent_id": existing.agent_id,
            "role": existing.role,
            "created": False,
        }

    assignment = AgentAssignment(
        id=new_id("asg"),
        task_id=task.id,
        agent_id=agent.id,
        role=payload.role,
        #: Dari caller, bukan dari body — dan hanya setelah agen & task lolos
        #: pemeriksaan tenant di atas.
        tenant_id=tenant_id,
    )
    db.add(assignment)
    task.assigned_agent_id = agent.id
    _audit_agent_write(db, caller, mandate_id=consumed_mandate_id, resource=assignment.id,
                       operation="assign_agent", event_type="task_assignment_written_by_agent",
                       detail={"task_id": task.id, "agent_id": agent.id, "role": payload.role})
    try:
        db.commit()
    except IntegrityError:
        # Permintaan lain menang balapan dan sudah menulis baris yang sama.
        # Itu hasil yang diinginkan, bukan kegagalan: kembalikan baris itu.
        db.rollback()
        existing = db.scalar(
            select(AgentAssignment).where(
                AgentAssignment.task_id == task.id,
                AgentAssignment.agent_id == agent.id,
                AgentAssignment.role == payload.role,
            )
        )
        if existing is None:
            raise
        return {
            "id": existing.id,
            "task_id": existing.task_id,
            "agent_id": existing.agent_id,
            "role": existing.role,
            "created": False,
        }
    return {
        "id": assignment.id,
        "task_id": assignment.task_id,
        "agent_id": assignment.agent_id,
        "role": assignment.role,
        "created": True,
    }


@router.delete("/tasks/{task_id}/assignments/{assignment_id}")
def unassign_agent(
    task_id: str,
    assignment_id: str,
    mandate_id: str | None = None,
    db: Session = Depends(get_db),
    caller: CallerContext = Depends(require_capability("create_request")),
) -> dict:
    require_tenant(caller)
    consumed_mandate_id = _require_mandate_for_nonhuman(db, caller, mandate_id, "assign")
    task = _resolve_task(db, task_id, caller)
    assignment = db.scalar(
        scope_to_tenant(
            select(AgentAssignment).where(
                AgentAssignment.id == assignment_id, AgentAssignment.task_id == task.id
            ),
            AgentAssignment,
            caller,
        )
    )
    if assignment is None:
        raise HTTPException(status_code=404, detail="Penugasan tidak ditemukan.")

    if task.assigned_agent_id == assignment.agent_id:
        task.assigned_agent_id = None
    db.delete(assignment)
    _audit_agent_write(db, caller, mandate_id=consumed_mandate_id, resource=assignment_id,
                       operation="unassign_agent", event_type="task_assignment_written_by_agent",
                       detail={"task_id": task.id, "agent_id": assignment.agent_id})
    db.commit()
    return {"deleted": True, "id": assignment_id}


_ALLOWED_TRANSITIONS = {
    "draft": {"assigned", "cancelled", "rejected"},
    "assigned": {"in_progress", "cancelled", "rejected"},
    "in_progress": {"review", "cancelled", "rejected"},
    "review": {"completed", "cancelled", "rejected"},
}


@router.post("/tasks/{task_id}/transition")
def transition_task(
    task_id: str,
    payload: TransitionRequest,
    db: Session = Depends(get_db),
    caller: CallerContext = Depends(require_capability("create_request")),
) -> dict:
    require_tenant(caller)
    consumed_mandate_id = _require_mandate_for_nonhuman(db, caller, payload.mandate_id, "transition")
    task = _resolve_task(db, task_id, caller)
    if payload.to_status not in WORK_STATUSES:
        raise HTTPException(status_code=422, detail="Status tidak dikenal.")
    allowed = _ALLOWED_TRANSITIONS.get(task.status, set()) | {"cancelled", "rejected"}
    if payload.to_status not in allowed:
        raise HTTPException(status_code=422, detail="Transisi tidak diizinkan.")
    task.status = payload.to_status
    _audit_agent_write(db, caller, mandate_id=consumed_mandate_id, resource=task.id,
                       operation="transition_task", event_type="task_written_by_agent",
                       detail={"to_status": payload.to_status})
    db.commit()
    return _serialize_task(task)
