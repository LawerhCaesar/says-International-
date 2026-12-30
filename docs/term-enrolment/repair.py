"""Backend integration helper. No connection or write is performed on import.
Call from an authenticated maintenance task with a fresh transaction and Head Admin.
"""
from pathlib import Path
from hashlib import sha256
from sqlalchemy import text, select
from app.models import ClassRegistration, Student, UserRole
from app.services.terminal_report_setup import link_registration
from app.services.change_audit import record_change

BASE = Path(__file__).with_name("audit.sql").read_text().split("SELECT school_id, finding, count(*)")[0]
PLAN = text(BASE + """
SELECT student_id, level, class_section, academic_year, term FROM review
WHERE finding='missing_ready' AND school_id=:school
ORDER BY student_id
""")


async def repair(db, actor, *, approved_digest=None):
    """Dry run by default. Caller owns transaction and must roll back on exception."""
    if actor.role not in {UserRole.ADMIN, UserRole.SIMS_ADMIN} or not actor.school_id:
        raise PermissionError("Head Admin required")
    if not db.in_transaction():
        raise RuntimeError("Start a transaction first")
    async def candidates():
        return (await db.execute(PLAN, {"school": actor.school_id})).all()

    rows = await candidates()
    digest = sha256(repr((actor.school_id, [tuple(r) for r in rows])).encode()).hexdigest()
    if approved_digest is None or not rows:
        return {"candidates": len(rows), "digest": digest, "inserted": 0}
    if approved_digest != digest:
        raise ValueError("Candidate list changed. Review a new dry run.")
    ids = [r.student_id for r in rows]
    await db.execute(select(Student.id).where(Student.school_id == actor.school_id,
        Student.id.in_(ids)).order_by(Student.id).with_for_update())
    if await candidates() != rows:
        raise ValueError("Placement changed. Abort and review.")
    for r in rows:
        registration = ClassRegistration(student_id=r.student_id, class_level=r.level,
            class_section=r.class_section, academic_year=r.academic_year, term=r.term,
            status="Active", school_id=actor.school_id, registered_by_id=actor.id)
        await link_registration(db, registration, actor)
        if not (registration.report_scope_verified and registration.period_id and
                registration.class_catalog_id and registration.subclass_catalog_id):
            raise ValueError("Unverified placement. Abort the entire repair.")
        db.add(registration)
        await db.flush()
        record_change(db, "student", r.student_id, "term_enrolment_repair",
                      "Verified missing term enrolment for existing exam registration",
                      {}, {"registration_id": str(registration.id), "period_id": str(registration.period_id),
                           "class_level": r.level, "class_section": r.class_section}, actor.id)
    await db.flush()
    if await candidates():
        raise ValueError("Incomplete repair. Roll back and rerun the audit.")
    return {"candidates": len(rows), "inserted": len(rows), "digest": digest}
